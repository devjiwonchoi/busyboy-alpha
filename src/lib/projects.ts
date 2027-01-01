import "server-only";

import { createScopedDb } from "./db/scoped";
import {
  cancelNeedsYouReminders,
  emitProjectPlanNeedsYou,
} from "./notifications/emit";
import { writeLayeredMemory } from "./memory";
import {
  extractProjectName,
  matchProjectByName,
  parseHandoffTargets,
} from "./agent/project-intent";
import { wakeProjectAgent } from "./agent/project-agent";
import { withInReplyTo } from "./reply-progress";
import {
  groupProjectWork,
  milestoneCompletion,
  nextProjectStep,
  projectCounts,
  projectRowSummary,
} from "./project-model";
import { extractGithubRepoFullName } from "./agent/sandbox-security";
import { resolveProjectRepoFullName } from "./github-read";
import { isOpenConfirmationDecision } from "./confirmation-card";
import type { ProjectRoadmapPlan } from "./agent/project-roadmap";
import {
  hashProjectPlanScope,
  projectPlanScopesEqual,
  type ProjectPlanScope,
} from "./agent/project-plan-scope";

export async function createProjectFromChat(
  userId: string,
  message: string,
  input?: {
    name?: string;
    goal?: string;
    typedRequest?: string;
    roadmap?: ProjectRoadmapPlan | null;
  },
) {
  const db = createScopedDb(userId);
  await db.getOrCreateMainAgent();
  const typedRequest = (input?.typedRequest ?? message).trim();
  const baseName = (input?.name?.trim() || extractProjectName(message)).slice(0, 80);
  let name = baseName;
  let suffix = 2;
  while (await db.getProjectByName(name)) {
    name = `${baseName} ${suffix}`;
    suffix += 1;
  }
  const repoFullName = await resolveProjectRepoFullName(
    userId,
    extractGithubRepoFullName([typedRequest, message, input?.goal ?? ""].join("\n")),
  );
  const project = await db.insertProject({
    name,
    kind: "project",
    status: "planning",
    goal: (input?.goal ?? typedRequest).trim() || message.trim(),
    typedRequest,
    repoFullName,
  });
  const agent = await db.insertAgent({ kind: "project", projectId: project.id });
  await db.updateProject(project.id, { agentId: agent.id });
  await writeLayeredMemory(db, {
    scope: "project",
    writer: "project",
    projectId: project.id,
    agentId: agent.id,
    kind: "decision",
    content: `Created project ${name} and assigned a dedicated project agent.`,
  });
  await promoteCrossProjectLesson(
    userId,
    `User started project ${name}. Keep roadmaps in one plan card before work begins.`,
  );
  const planned = await wakeProjectAgent(userId, project.id, {
    type: "plan_requested",
    message: typedRequest,
    roadmap: input?.roadmap ?? undefined,
  });
  return {
    project: (await db.getProject(project.id))!,
    agent,
    plan: planned.plan!,
    tainted: Boolean(planned && "tainted" in planned && planned.tainted),
  };
}

export async function insertProjectPlanCard(
  userId: string,
  input: {
    projectId: string;
    planId: string;
    name: string;
    goal: string;
    completionCriterion: string;
    milestones: ProjectRoadmapPlan["milestones"];
    repoFullName?: string | null;
    reviewHash?: string | null;
    inReplyTo?: string;
    started?: boolean;
    tainted?: boolean;
  },
) {
  const db = createScopedDb(userId);
  await db.insertMessage({
    role: "assistant",
    kind: "assistant",
    content:
      input.started === false
        ? `The ${input.name} project agent broke the roadmap into milestones. Approve the plan to start independent tasks.`
        : `The ${input.name} project agent broke the roadmap into milestones. Independent tasks are starting.`,
    payload: input.inReplyTo ? withInReplyTo(input.inReplyTo) : null,
    tainted: input.tainted === true,
  });
  const card = await db.insertMessage({
    role: "assistant",
    kind: "confirmation",
    content: input.completionCriterion,
    tainted: input.tainted === true,
    payload: input.inReplyTo
      ? withInReplyTo(input.inReplyTo, {
          projectPlanId: input.planId,
          projectId: input.projectId,
          name: input.name,
          goal: input.goal,
          completionCriterion: input.completionCriterion,
          milestones: input.milestones,
          repoFullName: input.repoFullName ?? null,
          reviewHash: input.reviewHash ?? null,
          status: "needs_you",
        })
      : {
          projectPlanId: input.planId,
          projectId: input.projectId,
          name: input.name,
          goal: input.goal,
          completionCriterion: input.completionCriterion,
          milestones: input.milestones,
          repoFullName: input.repoFullName ?? null,
          reviewHash: input.reviewHash ?? null,
          status: "needs_you",
        },
  });
  await emitProjectPlanNeedsYou({
    userId,
    projectId: input.projectId,
    projectPlanId: input.planId,
    messageId: card.id,
    detail: input.name,
  });
}

function planScopeFromStored(
  plan: {
    goal: string;
    completionCriterion: string;
    milestones: ProjectPlanScope["milestones"];
  },
  repoFullName: string | null,
): ProjectPlanScope {
  return {
    goal: plan.goal,
    completionCriterion: plan.completionCriterion,
    repoFullName,
    milestones: plan.milestones,
  };
}

export async function applyProjectPlanConfirmation(
  userId: string,
  planId: string,
  action: "approve" | "edit" | "hold",
  inReplyTo?: string,
  reviewHash?: string,
) {
  const db = createScopedDb(userId);
  const plan = await db.getProjectPlan(planId);
  if (!plan) throw new Error("Project plan not found");
  const project = await db.getProject(plan.projectId);
  if (!project) throw new Error("Project not found");

  if (action === "hold") {
    await db.updateProjectPlan(planId, { status: "held" });
    await db.setProjectPlanDecision(planId, "hold");
    await cancelNeedsYouReminders(userId, { projectPlanId: planId });
    await db.insertMessage({
      role: "assistant",
      kind: "status",
      content: `Held the ${project.name} roadmap. It will wait until you resume it.`,
      payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
    });
    return db.getProjectPlan(planId);
  }

  if (action === "edit") {
    await db.updateProjectPlan(planId, { status: "needs_you" });
    await db.setProjectPlanDecision(planId, "edit");
    await cancelNeedsYouReminders(userId, { projectPlanId: planId });
    await db.insertMessage({
      role: "assistant",
      kind: "assistant",
      content: `Send the change you want for ${project.name}. I will update the roadmap and ask again.`,
      payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
    });
    return db.getProjectPlan(planId);
  }

  if (plan.status === "approved") return plan;
  const currentScope = planScopeFromStored(plan, project.repoFullName ?? null);
  const currentHash = hashProjectPlanScope(currentScope);
  if (plan.reviewHash && plan.reviewHash !== currentHash) {
    throw new Error("The project plan changed after it was shown for review.");
  }
  if (reviewHash && reviewHash !== currentHash) {
    throw new Error("The approved roadmap does not match the reviewed plan.");
  }
  const card = (await db.listMainMessages()).find(
    (row) => row.kind === "confirmation" && row.payload?.projectPlanId === planId,
  );
  const cardMilestones = Array.isArray(card?.payload?.milestones)
    ? (card?.payload?.milestones as ProjectPlanScope["milestones"])
    : null;
  if (
    cardMilestones &&
    !projectPlanScopesEqual(currentScope, {
      goal: typeof card?.payload?.goal === "string" ? card.payload.goal : plan.goal,
      completionCriterion:
        typeof card?.payload?.completionCriterion === "string"
          ? card.payload.completionCriterion
          : plan.completionCriterion,
      repoFullName:
        typeof card?.payload?.repoFullName === "string" || card?.payload?.repoFullName === null
          ? (card.payload.repoFullName as string | null)
          : project.repoFullName ?? null,
      milestones: cardMilestones,
    })
  ) {
    throw new Error("The approved roadmap does not match the reviewed plan card.");
  }
  const claimed = await db.claimProjectPlanApproval(planId);
  if (!claimed) {
    const current = await db.getProjectPlan(planId);
    if (current?.status === "approved") return current;
    throw new Error(`Cannot approve a project plan in status ${current?.status ?? "missing"}`);
  }
  await db.updateProjectPlan(planId, {
    reviewHash: currentHash,
    approvedHash: currentHash,
    approvedSnapshot: plan.milestones,
  });
  await db.setProjectPlanDecision(planId, "approve");
  await cancelNeedsYouReminders(userId, { projectPlanId: planId });
  await wakeProjectAgent(userId, project.id, {
    type: "plan_approved",
    planId,
  });
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: `Approved the ${project.name} roadmap. Independent tasks are starting.`,
    payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
  });
  return db.getProjectPlan(planId);
}

export async function handoffBetweenProjects(
  userId: string,
  message: string,
  inReplyTo?: string,
  tainted = false,
) {
  const db = createScopedDb(userId);
  const listed = await db.listListedProjects();
  const parsed = parseHandoffTargets(message);
  const from =
    matchProjectByName(parsed.fromName, listed) ??
    listed.find((project) => message.toLowerCase().includes(project.name.toLowerCase())) ??
    null;
  const to =
    matchProjectByName(parsed.toName, listed) ??
    listed.find(
      (project) =>
        project.id !== from?.id && message.toLowerCase().includes(project.name.toLowerCase()),
    ) ??
    null;
  if (!from?.agentId || !to?.agentId) {
    throw new Error("Name both projects to hand off context, for example: Hand off context from Alpha to Beta.");
  }
  const fromMemories = await db.listMemories("project", from.id);
  const content = [
    `Handoff from ${from.name} to ${to.name}.`,
    from.goal ? `Goal: ${from.goal}` : "",
    from.completionCriterion ? `Done when: ${from.completionCriterion}` : "",
    ...fromMemories.slice(-6).map((row) => row.content),
  ]
    .filter(Boolean)
    .join("\n");
  const handoff = await db.insertHandoff({
    fromAgentId: from.agentId,
    toAgentId: to.agentId,
    fromProjectId: from.id,
    toProjectId: to.id,
    content,
  });
  await wakeProjectAgent(userId, to.id, {
    type: "handoff_received",
    handoffId: handoff.id,
  });
  const sourceThread = await db.listProjectMessages(from.id);
  const handoffTainted =
    tainted ||
    Boolean(from.repoFullName) ||
    sourceThread.some((row) => row.tainted === true);
  await db.insertMessage({
    role: "assistant",
    kind: "assistant",
    content: `Handed context from ${from.name} to ${to.name}. The ${to.name} project agent can read it now.`,
    payload: inReplyTo ? withInReplyTo(inReplyTo) : null,
    tainted: handoffTainted,
  });
  return { ...handoff, tainted: handoffTainted };
}

export async function promoteCrossProjectLesson(userId: string, lesson: string) {
  const db = createScopedDb(userId);
  const main = await db.getOrCreateMainAgent();
  return writeLayeredMemory(db, {
    scope: "global",
    writer: "main",
    agentId: main.id,
    kind: "lesson",
    content: lesson,
  });
}

export async function listProjectOverviews(userId: string) {
  const db = createScopedDb(userId);
  const [listed, tasks, plans, allMilestones, memoryCounts, mainMessages, unansweredNotify] =
    await Promise.all([
      db.listListedProjects(),
      db.listTasks(),
      db.listAwaitingProjectPlans(),
      db.listMilestonesForUser(),
      db.countProjectMemories(),
      db.listMainMessages(),
      db.listUnansweredNotifyEvents(),
    ]);
  const milestonesByProject = new Map<string, typeof allMilestones>();
  for (const milestone of allMilestones) {
    const list = milestonesByProject.get(milestone.projectId) ?? [];
    list.push(milestone);
    milestonesByProject.set(milestone.projectId, list);
  }
  const memoryCountByProject = new Map(
    memoryCounts
      .filter((row) => row.projectId)
      .map((row) => [row.projectId as string, Number(row.count) || 0]),
  );
  const projects = listed.map((project) => {
    const projectTasks = tasks.filter((task) => task.projectId === project.id);
    const counts = projectCounts(projectTasks);
    const milestones = milestonesByProject.get(project.id) ?? [];
    const progress = milestoneCompletion(milestones, projectTasks);
    return {
      ...project,
      counts,
      summary: projectRowSummary(counts),
      nextStep: nextProjectStep(projectTasks, project.nextStep),
      milestoneCompleted: progress.completed,
      milestoneTotal: progress.total,
      currentMilestone: progress.currentTitle,
      milestones: milestones.map((milestone) => {
        const milestoneTasks = projectTasks.filter(
          (task) => task.milestoneId === milestone.id,
        );
        const milestoneCounts = projectCounts(milestoneTasks);
        const done =
          milestoneCounts.total > 0 && milestoneCounts.done === milestoneCounts.total;
        const status = done
          ? "done"
          : milestoneCounts.needsYou > 0
            ? "needs_you"
            : milestoneCounts.inProgress > 0
              ? "in_progress"
              : milestoneCounts.total === 0
                ? "todo"
                : "todo";
        return {
          id: milestone.id,
          title: milestone.title,
          status,
          completed: milestoneCounts.done,
          total: milestoneCounts.total,
        };
      }),
      agentName: "Project agent",
      memoryCount: memoryCountByProject.get(project.id) ?? 0,
      workingCount: counts.inProgress,
    };
  });
  const pendingTaskIds = pendingDecisionTaskIds(tasks, mainMessages, unansweredNotify);
  const needsYou = [
    ...plans.map((plan) => {
      const project = listed.find((row) => row.id === plan.projectId);
      return {
        id: plan.id,
        kind: "plan" as const,
        title: `Approve the ${project?.name ?? "project"} roadmap`,
        subtitle: "The project agent is waiting for your decision",
        projectId: plan.projectId,
        taskId: null as string | null,
      };
    }),
    ...tasks
      .filter((task) => pendingTaskIds.has(task.id))
      .map((task) => ({
        id: task.id,
        kind: "task" as const,
        title: task.intention,
        subtitle: "Needs you",
        projectId: task.projectId,
        taskId: task.id,
      })),
  ];
  return {
    projects,
    needsYou,
    stats: {
      activeProjects: projects.filter((project) => project.status !== "done").length,
      working: tasks.filter((task) => task.status === "in_progress").length,
      needsYou: needsYou.length,
    },
  };
}

export async function getProjectDetail(userId: string, projectId: string) {
  const db = createScopedDb(userId);
  const project = await db.getProject(projectId);
  if (!project || project.kind !== "project") return null;
  const [milestones, tasks, memories, decisions, thread, mainThread] = await Promise.all([
    db.listMilestones(projectId),
    db.listTasks(),
    db.listMemories("project", projectId),
    db.listMemories("project", projectId),
    db.listProjectMessages(projectId),
    db.listMainMessages(),
  ]);
  const projectTasks = tasks.filter((task) => task.projectId === projectId);
  const counts = projectCounts(projectTasks);
  const progress = milestoneCompletion(milestones, projectTasks);
  const grouped = groupProjectWork(projectTasks);
  const milestoneTitle = (milestoneId: string | null | undefined) =>
    milestones.find((milestone) => milestone.id === milestoneId)?.title ?? null;
  const withMilestone = <T extends { milestoneId?: string | null }>(rows: T[]) =>
    rows.map((task) => ({ ...task, milestoneTitle: milestoneTitle(task.milestoneId) }));
  return {
    project: {
      ...project,
      counts,
      summary: projectRowSummary(counts),
      nextStep: nextProjectStep(projectTasks, project.nextStep),
      milestoneCompleted: progress.completed,
      milestoneTotal: progress.total,
      currentMilestone: progress.currentTitle,
    },
    agent: {
      name: "Project agent",
      memoryCount: memories.length,
    },
    milestones: milestones.map((milestone) => ({
      ...milestone,
      tasks: projectTasks.filter((task) => task.milestoneId === milestone.id),
    })),
    now: withMilestone(grouped.now),
    next: withMilestone(grouped.next),
    remaining: withMilestone(grouped.remaining),
    done: withMilestone(grouped.done),
    memories,
    decisions: decisions.filter((row) =>
      ["decision", "retro", "roadmap", "handoff"].includes(row.kind ?? "note"),
    ),
    thread,
    mainCanReadThread: mainThread.length >= 0,
  };
}

function pendingDecisionTaskIds(
  tasks: Array<{ id: string; status: string; editRequested?: boolean }>,
  messages: Array<{
    id: string;
    kind: string;
    taskId?: string | null;
    payload?: Record<string, unknown> | null;
  }>,
  unansweredNotify: Array<{
    type: string;
    taskId?: string | null;
    messageId?: string | null;
  }>,
) {
  const tasksById = new Map(tasks.map((task) => [task.id, task]));
  const pending = new Set<string>();
  for (const message of messages) {
    if (!message.taskId) continue;
    const task = tasksById.get(message.taskId);
    if (
      isOpenConfirmationDecision({
        kind: message.kind,
        payload: message.payload,
        taskId: message.taskId,
        task,
      })
    ) {
      pending.add(message.taskId);
    }
  }
  for (const event of unansweredNotify) {
    if (!event.taskId) continue;
    if (!["needs_you", "plan_change", "reminder"].includes(event.type)) continue;
    const task = tasksById.get(event.taskId);
    if (!task || task.status !== "needs_you" || task.editRequested) continue;
    const related = messages.filter(
      (message) =>
        message.taskId === event.taskId &&
        message.kind === "confirmation" &&
        (!event.messageId || message.id === event.messageId),
    );
    if (
      related.some((message) =>
        isOpenConfirmationDecision({
          kind: message.kind,
          payload: message.payload,
          taskId: message.taskId,
          task,
        }),
      )
    ) {
      pending.add(event.taskId);
    }
  }
  return pending;
}
