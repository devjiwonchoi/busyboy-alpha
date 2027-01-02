import "server-only";

import { createScopedDb } from "../db/scoped";
import type { ProjectPlanMilestone } from "../db/schema";
import { writeLayeredMemory } from "../memory";
import { nextProjectStep, projectCounts } from "../project-model";
import { getAgentProvider } from "./get-provider";
import {
  getRoadmapDesignerForTests,
  mockProjectRoadmap,
  parseProjectRoadmap,
  projectRoadmapSchema,
  ROADMAP_DESIGN_INSTRUCTIONS,
  type ProjectRoadmapPlan,
} from "./project-roadmap";
import { agentProviderName } from "../env";
import { generateText, Output } from "ai";
import { getGatewayModel } from "./gateway-provider";
import { getCapturedGatewayOidcToken } from "./gateway-auth";
import { getActiveGatewayModelId } from "./model-context";
import { recordGenerateTextUsage } from "../usage";
import { logGenerateTextResult, withAgentRun } from "../work-log";
import { startApprovedTask } from "./start-task";
import { scheduleBackground } from "../schedule";
import {
  formatRepoCodeContext,
  gatherRepoCodeContext,
} from "../github-read";
import { historyHasTaint, repoContextIsUntrusted } from "./taint";
import { hashProjectPlanScope } from "./project-plan-scope";
import { hashTaskFields } from "./task-approval";

export type ProjectAgentEvent =
  | { type: "user_message"; message: string; thread: "main" | "project" }
  | { type: "plan_requested"; message: string; roadmap?: ProjectRoadmapPlan }
  | { type: "plan_approved"; planId: string }
  | { type: "task_completed"; taskId: string }
  | { type: "task_retro"; taskId: string; retro: TaskRetro }
  | { type: "handoff_received"; handoffId: string };

export type TaskRetro = {
  summary: string;
  learnings?: string[];
  outcome?: string;
  prUrl?: string | null;
  merged?: boolean;
};

export type ProjectRoadmap = {
  goal: string;
  completionCriterion: string;
  milestones: ProjectPlanMilestone[];
};

async function incomingHandoffIsTainted(
  db: ReturnType<typeof createScopedDb>,
  agentId: string,
  handoffs: Array<{ toAgentId: string; fromProjectId: string | null }>,
) {
  for (const handoff of handoffs) {
    if (handoff.toAgentId !== agentId || !handoff.fromProjectId) continue;
    const sourceProject = await db.getProject(handoff.fromProjectId);
    if (sourceProject?.repoFullName) return true;
    const source = await db.listProjectMessages(handoff.fromProjectId);
    if (historyHasTaint(source)) return true;
  }
  return false;
}

async function loadProjectContext(userId: string, projectId: string) {
  const db = createScopedDb(userId);
  const project = await db.getProject(projectId);
  if (!project) throw new Error("Project not found");
  const agent = project.agentId
    ? await db.getAgent(project.agentId)
    : await db.getProjectAgent(projectId);
  if (!agent || agent.status !== "active") {
    throw new Error("Project agent is not active");
  }
  const [globalMemories, agentMemories, tasks, milestones, thread, handoffs] =
    await Promise.all([
      db.listMemories("global"),
      db.listMemories("project", projectId),
      db.listTasks(),
      db.listMilestones(projectId),
      db.listProjectMessages(projectId),
      db.listHandoffs(agent.id),
    ]);
  return {
    db,
    project,
    agent,
    globalMemories,
    agentMemories,
    tasks: tasks.filter((task) => task.projectId === projectId),
    milestones,
    thread,
    handoffs,
  };
}

async function designRoadmap(
  userId: string,
  projectName: string,
  message: string,
  memories: string[],
  repoFullName?: string | null,
  provided?: ProjectRoadmapPlan | null,
): Promise<{ roadmap: ProjectRoadmap; tainted: boolean }> {
  if (provided) {
    return { roadmap: provided, tainted: false };
  }
  const code = await gatherRepoCodeContext({
    userId,
    repoFullName,
    message,
  });
  const tainted = repoContextIsUntrusted(code);
  const repoContext = formatRepoCodeContext(code);
  // Repo files are attacker-controlled. When this planner reads them, private
  // memories stay out of the prompt so injected README/AGENTS text cannot steer
  // the model into copying those memories into task end states that later land
  // in a pull request. The user reviews the full task bodies on the plan card.
  const planningMemories = tainted ? [] : memories;
  const testDesigner = getRoadmapDesignerForTests();
  if (testDesigner) {
    return {
      tainted,
      roadmap: await testDesigner({
        projectName,
        message,
        memories: planningMemories,
        repoContext,
      }),
    };
  }
  if (agentProviderName() === "mock" || process.env.VITEST === "true") {
    return { roadmap: mockProjectRoadmap(projectName, code, message), tainted };
  }
  const { assertSharedCreditAvailable } = await import("../shared-credit");
  await assertSharedCreditAvailable(userId);
  const result = await generateText({
    model: getGatewayModel(getCapturedGatewayOidcToken(), getActiveGatewayModelId()),
    instructions: ROADMAP_DESIGN_INSTRUCTIONS,
    output: Output.object({ schema: projectRoadmapSchema }),
    prompt: [
      `Project name: ${projectName}`,
      `User request: ${message}`,
      `Memories:\n${planningMemories.join("\n") || "(none)"}`,
      repoContext,
    ].join("\n"),
  });
  await recordGenerateTextUsage(result, {
    role: "main",
    model: getActiveGatewayModelId(),
  });
  await logGenerateTextResult(result, {
    model: getActiveGatewayModelId(),
    phase: "roadmap",
  });
  const roadmap = parseProjectRoadmap(result.output);
  if (!roadmap) {
    throw new Error("The model did not return a usable project roadmap.");
  }
  return { tainted, roadmap };
}

export async function wakeProjectAgent(
  userId: string,
  projectId: string,
  event: ProjectAgentEvent,
) {
  const { runWithUsageContext } = await import("../usage-context");
  const { runWithUserModels } = await import("./model-context");
  return runWithUsageContext({ userId, role: "main", taskId: null }, () =>
    runWithUserModels(userId, "main", () =>
      withAgentRun(
        {
          userId,
          role: "project",
          context: { projectId, eventType: event.type },
        },
        () => wakeProjectAgentInContext(userId, projectId, event),
      ),
    ),
  );
}

async function wakeProjectAgentInContext(
  userId: string,
  projectId: string,
  event: ProjectAgentEvent,
) {
  const ctx = await loadProjectContext(userId, projectId);
  const { db, project, agent } = ctx;
  const readable = [
    ...ctx.globalMemories.map((row) => row.content),
    ...ctx.agentMemories.map((row) => row.content),
    ...ctx.handoffs
      .filter((row) => row.toAgentId === agent.id)
      .map((row) => `Handoff: ${row.content}`),
  ];

  if (event.type === "plan_requested") {
    const designed = await designRoadmap(
      userId,
      project.name,
      event.message,
      readable,
      project.repoFullName,
      event.roadmap,
    );
    const roadmap = designed.roadmap;
    const planTainted =
      designed.tainted ||
      historyHasTaint(ctx.thread) ||
      (await incomingHandoffIsTainted(db, agent.id, ctx.handoffs));
    await db.updateProject(projectId, {
      goal: roadmap.goal,
      completionCriterion: roadmap.completionCriterion,
      nextStep: "Approve the roadmap to start independent tasks.",
      status: "planning",
    });
    await writeLayeredMemory(db, {
      scope: "project",
      writer: "project",
      projectId,
      agentId: agent.id,
      kind: "roadmap",
      content: `Roadmap for ${project.name}: ${roadmap.goal} Done when: ${roadmap.completionCriterion}`,
    });
    await writeLayeredMemory(db, {
      scope: "project",
      writer: "project",
      projectId,
      agentId: agent.id,
      kind: "decision",
      content: `Proposed ${roadmap.milestones.length} milestones for ${project.name}.`,
    });
    const plan = await db.insertProjectPlan({
      projectId,
      goal: roadmap.goal,
      completionCriterion: roadmap.completionCriterion,
      milestones: roadmap.milestones,
      reviewHash: hashProjectPlanScope({
        goal: roadmap.goal,
        completionCriterion: roadmap.completionCriterion,
        repoFullName: project.repoFullName ?? null,
        milestones: roadmap.milestones,
      }),
    });
    return { plan, roadmap, tainted: planTainted };
  }

  if (event.type === "plan_approved") {
    const stored = await db.getProjectPlan(event.planId);
    if (!stored) throw new Error("Project plan not found");
    const { bindLegacyApprovedPlan } = await import("./approved-task-scope");
    const plan = (await bindLegacyApprovedPlan(userId, stored.id)) ?? stored;
    const snapshot = plan.approvedSnapshot ?? plan.milestones;
    const currentHash = hashProjectPlanScope({
      goal: plan.goal,
      completionCriterion: plan.completionCriterion,
      repoFullName: project.repoFullName ?? null,
      milestones: plan.milestones,
    });
    const snapshotHash = hashProjectPlanScope({
      goal: plan.goal,
      completionCriterion: plan.completionCriterion,
      repoFullName: project.repoFullName ?? null,
      milestones: snapshot,
    });
    if (!plan.approvedHash || plan.approvedHash !== currentHash || plan.approvedHash !== snapshotHash) {
      throw new Error("The project plan changed after approval, so tasks were not started.");
    }
    const createdTaskIds: string[] = [];
    const keyToTaskId = new Map<string, string>();

    for (const [index, milestone] of snapshot.entries()) {
      const row = await db.insertMilestone({
        projectId,
        title: milestone.title,
        completionCriterion: milestone.completionCriterion,
        sortOrder: index,
      });
      for (const taskPlan of milestone.tasks) {
        const parentTaskId = taskPlan.dependsOn
          ? (keyToTaskId.get(taskPlan.dependsOn) ?? null)
          : null;
        const task = await db.insertTask({
          projectId,
          milestoneId: row.id,
          parentTaskId,
          intention: taskPlan.intention,
          shortTitle: taskPlan.intention,
          endState: taskPlan.endState,
          steps: taskPlan.steps,
          status: parentTaskId ? "todo" : "in_progress",
          typedRequest: project.typedRequest ?? "",
          approvedHash: hashTaskFields({
            intention: taskPlan.intention,
            endState: taskPlan.endState,
            steps: taskPlan.steps,
          }),
        });
        keyToTaskId.set(taskPlan.key, task.id);
        createdTaskIds.push(task.id);
        await db.insertTaskEvent({
          taskId: task.id,
          type: parentTaskId ? "blocked" : "approved",
          payload: {
            projectId,
            planId: plan.id,
            milestoneId: row.id,
            typedRequest: project.typedRequest ?? "",
          },
        });
      }
    }

    const tasks = (await db.listTasks()).filter((task) => task.projectId === projectId);
    await db.updateProject(projectId, {
      status: "active",
      goal: plan.goal,
      completionCriterion: plan.completionCriterion,
      nextStep: nextProjectStep(tasks),
    });
    await writeLayeredMemory(db, {
      scope: "project",
      writer: "project",
      projectId,
      agentId: agent.id,
      kind: "decision",
      content: `Approved the ${project.name} roadmap and started independent tasks.`,
    });

    const starters = tasks.filter((task) => task.status === "in_progress");
    const { runTaskResearchAndPlan } = await import("./task-research");
    const memories = (await db.listMemories("project", projectId)).map((row) => row.content);
    const run = async () => {
      for (const task of starters) {
        await runTaskResearchAndPlan({
          userId,
          taskId: task.id,
          goal: task.intention,
          memories,
          recentMessages: [],
          rewritePlan: false,
        });
      }
      await Promise.all(starters.map((task) => startApprovedTask(userId, task.id)));
    };
    if (agentProviderName() === "mock" || process.env.VITEST === "true") {
      await run();
    } else {
      scheduleBackground(async () => {
        await run();
      });
    }
    return { taskIds: createdTaskIds };
  }

  if (event.type === "task_retro" || event.type === "task_completed") {
    const taskId = event.taskId;
    const task = await db.getTask(taskId);
    const retro =
      event.type === "task_retro"
        ? event.retro
        : {
            summary: task?.result?.trim() || `${task?.intention ?? "Task"} finished.`,
            learnings: task?.result ? [task.result] : [],
            outcome: task?.status,
          };
    await writeLayeredMemory(db, {
      scope: "project",
      writer: "project",
      projectId,
      agentId: agent.id,
      taskId,
      kind: "retro",
      content: [
        `Retro for ${task?.intention ?? taskId}: ${retro.summary}`,
        ...(retro.learnings ?? []),
        retro.prUrl ? `PR: ${retro.prUrl}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    });
    await db.deleteTempMemoriesForTask(taskId);
    const tasks = (await db.listTasks()).filter((row) => row.projectId === projectId);
    const counts = projectCounts(tasks);
    const done = counts.total > 0 && counts.done === counts.total;
    await db.updateProject(projectId, {
      status: done ? "done" : "active",
      nextStep: nextProjectStep(tasks),
    });
    if (done) {
      await writeLayeredMemory(db, {
        scope: "project",
        writer: "project",
        projectId,
        agentId: agent.id,
        kind: "decision",
        content: `${project.name} reached its planned tasks. Completion criterion: ${project.completionCriterion ?? "n/a"}`,
      });
    }
    return { counts };
  }

  if (event.type === "handoff_received") {
    const handoff = ctx.handoffs.find((row) => row.id === event.handoffId);
    if (handoff) {
      await writeLayeredMemory(db, {
        scope: "project",
        writer: "project",
        projectId,
        agentId: agent.id,
        kind: "handoff",
        content: handoff.content,
      });
    }
    return { ok: true };
  }

  if (event.type === "user_message") {
    const counts = projectCounts(ctx.tasks);
    const code = await gatherRepoCodeContext({
      userId,
      repoFullName: project.repoFullName,
      message: event.message,
    });
    const codeNote =
      code?.files[0] && code.repoFullName
        ? ` I read ${code.files[0].path} in ${code.repoFullName}.`
        : code?.note
          ? ` ${code.note}`
          : "";
    const replyTainted =
      repoContextIsUntrusted(code) ||
      historyHasTaint(ctx.thread) ||
      (await incomingHandoffIsTainted(db, agent.id, ctx.handoffs));
    const reply =
      agentProviderName() === "mock" || process.env.VITEST === "true"
        ? `Project agent for ${project.name}: ${event.message.trim()}. ${projectRowLine(counts)} Next: ${nextProjectStep(ctx.tasks, project.nextStep)}${codeNote}`
        : await getAgentProvider().chat({
            message: [
              `You are the dedicated project agent for ${project.name}.`,
              `Goal: ${project.goal ?? "(none)"}`,
              `Completion criterion: ${project.completionCriterion ?? "(none)"}`,
              formatRepoCodeContext(code),
              `User: ${event.message}`,
            ].join("\n"),
            memories: readable,
            recentMessages: ctx.thread.map((row) => ({
              role: row.role,
              kind: row.kind,
              content: row.content,
              taskId: row.taskId,
              tainted: row.tainted === true,
            })),
          });
    if (event.thread === "project") {
      await db.insertMessage({
        role: "assistant",
        kind: "assistant",
        content: reply,
        projectId,
        thread: "project",
        tainted: replyTainted,
      });
    }
    await writeLayeredMemory(db, {
      scope: "project",
      writer: "project",
      projectId,
      agentId: agent.id,
      kind: "note",
      content: `User asked the ${project.name} agent: ${event.message.trim()}`,
    });
    return { reply, tainted: replyTainted };
  }

  return { ok: true };
}

function projectRowLine(counts: ReturnType<typeof projectCounts>) {
  return `${counts.done}/${counts.total} done.`;
}

export async function ingestTaskRetro(
  userId: string,
  taskId: string,
  retro: TaskRetro,
) {
  const db = createScopedDb(userId);
  const task = await db.getTask(taskId);
  if (!task?.projectId) return null;
  const { retroLessonsMayPromote } = await import("../retros");
  if (!(await retroLessonsMayPromote(userId, task))) return null;
  const project = await db.getProject(task.projectId);
  if (!project || project.kind !== "project") return null;
  return wakeProjectAgent(userId, project.id, {
    type: "task_retro",
    taskId,
    retro,
  });
}
