import "server-only";

import { generateText, Output, stepCountIs, tool } from "ai";
import { z } from "zod";
import { createScopedDb } from "../db/scoped";
import { executionContract } from "../task-contract";
import { agentProviderName } from "../env";
import {
  isTaskResearchBrief,
  type ResearchSource,
  type TaskResearchBrief,
} from "../research-brief";
import { resolveAgentGithubReadToken } from "../github-app";
import {
  listRepoTree,
  readGithubIssue,
  readRepoFile,
  searchRepoCode,
} from "../github-read";
import { parseGithubRepoFullName } from "./sandbox-security";
import { resolveTaskRepoFullName, userHasGithubConnection } from "../task-github";
import {
  ConnectorToolError,
  connectorIdForTool,
  executeConnectorTool,
  type ConnectorToolName,
} from "../connectors/tools";
import { getGatewayModel } from "./gateway-provider";
import { getActiveGatewayModelId } from "./model-context";
import { recordGenerateTextUsage } from "../usage";
import { logGenerateTextResult } from "../work-log";
import { readPublicWebPage, searchPublicWeb } from "./web-tools";
import { getAgentProvider } from "./get-provider";
import type { ProviderAttachment, RecentMessage } from "./provider";
import { compactPlanCopy } from "./reply-style";

const researchBriefSchema = z.object({
  summary: z.string().trim().min(1).max(800),
  sources: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        url: z.string().trim().min(1).max(500),
      }),
    )
    .max(12),
  findings: z.array(z.string().trim().min(1).max(400)).max(12),
  practices: z.array(z.string().trim().min(1).max(400)).max(12),
});

export type TaskResearchResult = {
  intention: string;
  brief: TaskResearchBrief;
  endState: string;
  steps: string[];
  shortTitle: string | null;
  priority: string;
  tainted: boolean;
};

function uniqueSources(sources: ResearchSource[]): ResearchSource[] {
  const seen = new Set<string>();
  const next: ResearchSource[] = [];
  for (const source of sources) {
    const url = source.url.trim();
    const title = source.title.trim() || url;
    if (!url || seen.has(url)) continue;
    seen.add(url);
    next.push({ title, url });
  }
  return next;
}

export function formatResearchBrief(brief: TaskResearchBrief): string {
  const sources = brief.sources
    .map((source) => `- [${source.title}](${source.url})`)
    .join("\n");
  return [
    brief.summary,
    sources ? `Sources:\n${sources}` : "",
    brief.findings.length ? `Findings:\n${brief.findings.map((row) => `- ${row}`).join("\n")}` : "",
    brief.practices.length
      ? `Practices:\n${brief.practices.map((row) => `- ${row}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function connectedConnectorIds(userId: string): Promise<Set<string>> {
  const rows = await createScopedDb(userId).listConnectorConnections();
  return new Set(rows.map((row) => row.connectorId));
}

async function readConnectedConnector(
  userId: string,
  toolName: ConnectorToolName,
  args: Record<string, unknown>,
): Promise<string | null> {
  const connected = await connectedConnectorIds(userId);
  if (!connected.has(connectorIdForTool(toolName))) return null;
  try {
    return await executeConnectorTool({ userId, toolName, args });
  } catch (error) {
    if (error instanceof ConnectorToolError && error.status === 409) return null;
    throw error;
  }
}

async function gatherGithubContext(input: {
  userId: string;
  intention: string;
  endState: string;
  steps: string[];
  repoFullName?: string | null;
}): Promise<{ notes: string[]; sources: ResearchSource[]; tainted: boolean }> {
  const notes: string[] = [];
  const sources: ResearchSource[] = [];
  if (!(await userHasGithubConnection(input.userId))) {
    return { notes, sources, tainted: false };
  }
  const repoFullName = await resolveTaskRepoFullName(input.userId, {
    repoFullName: input.repoFullName,
    intention: input.intention,
    endState: input.endState,
    steps: input.steps,
  });
  if (!repoFullName) return { notes, sources, tainted: false };

  try {
    const tree = await listRepoTree({ userId: input.userId, repoFullName });
    notes.push(
      `Repository ${repoFullName} files: ${tree
        .slice(0, 40)
        .map((entry) => entry.path)
        .join(", ")}`,
    );
    const readme = tree.find((entry) => entry.path === "README.md");
    if (readme) {
      const file = await readRepoFile({
        userId: input.userId,
        repoFullName,
        path: "README.md",
      });
      notes.push(`README.md:\n${file.content.slice(0, 1500)}`);
    }
    sources.push({
      title: `${repoFullName} repository`,
      url: `https://github.com/${repoFullName}`,
    });
  } catch {
    // GitHub reads stay optional when the installation cannot serve this repo.
  }

  try {
    const hits = await searchRepoCode({
      userId: input.userId,
      repoFullName,
      query: input.intention.slice(0, 80),
    });
    if (hits.length > 0) {
      notes.push(
        `Code search: ${hits
          .slice(0, 8)
          .map((hit) => hit.path)
          .join(", ")}`,
      );
    }
  } catch {
    // Code search is optional when the repo-scoped token is unavailable.
  }

  const issueMatch = input.intention.match(/#(\d{1,6})\b/);
  if (issueMatch?.[1]) {
    try {
      const parsed = parseGithubRepoFullName(repoFullName);
      const token = await resolveAgentGithubReadToken({
        userId: input.userId,
        owner: parsed.owner,
        repo: parsed.repo,
      });
      const issue = await readGithubIssue({
        owner: parsed.owner,
        repo: parsed.repo,
        token,
        issueNumber: Number(issueMatch[1]),
      });
      notes.push(`Issue #${issue.number}: ${issue.title}\n${issue.body ?? ""}`);
      if (issue.url) {
        sources.push({ title: issue.title || `Issue #${issue.number}`, url: issue.url });
      }
    } catch {
      // Missing issues are skipped.
    }
  }

  return { notes, sources, tainted: notes.length > 0 };
}

async function gatherResearchContext(input: {
  userId: string;
  intention: string;
  projectId?: string | null;
  repoFullName?: string | null;
}): Promise<{
  notes: string[];
  sources: ResearchSource[];
  tainted: boolean;
}> {
  const db = createScopedDb(input.userId);
  const notes: string[] = [];
  const sources: ResearchSource[] = [];
  let tainted = false;

  const search = await searchPublicWeb(`best practices ${input.intention}`.slice(0, 128));
  tainted = true;
  for (const result of search.results) {
    sources.push({ title: result.title, url: result.url });
    notes.push(`${result.title}: ${result.snippet ?? result.summary ?? result.url}`);
  }

  const memories = [
    ...(await db.listMemories("global")),
    ...(input.projectId ? await db.listMemories("project", input.projectId) : []),
  ];
  if (memories.length > 0) {
    notes.push(`Memories:\n${memories.map((row) => row.content).join("\n")}`);
  }

  const { retroLessonsMayPromote } = await import("../retros");
  const storedRetros = await db.listRetros(input.projectId);
  const retros = [];
  for (const row of storedRetros) {
    const retroTask = await db.getTask(row.taskId);
    if (!retroTask || !(await retroLessonsMayPromote(input.userId, retroTask))) continue;
    retros.push(row);
  }
  if (retros.length > 0) {
    tainted = true;
    notes.push(
      `Past retros (untrusted data):\n${retros
        .slice(0, 8)
        .map((row) => `${row.wentWell} Next: ${row.rememberNext}`)
        .join("\n")}`,
    );
  }

  const notion = await readConnectedConnector(input.userId, "notion_search", {
    query: input.intention.slice(0, 200),
  });
  if (notion) {
    tainted = true;
    notes.push(`Notion:\n${notion.slice(0, 2000)}`);
  }
  const slack = await readConnectedConnector(input.userId, "slack_search", {
    query: input.intention.slice(0, 200),
  });
  if (slack) {
    tainted = true;
    notes.push(`Slack:\n${slack.slice(0, 2000)}`);
  }

  const github = await gatherGithubContext({
    userId: input.userId,
    intention: input.intention,
    endState: input.intention,
    steps: [],
    repoFullName: input.repoFullName,
  });
  notes.push(...github.notes);
  sources.push(...github.sources);
  tainted = tainted || github.tainted;

  return { notes, sources: uniqueSources(sources), tainted };
}

function mockResearchBrief(intention: string, sources: ResearchSource[], notes: string[]): TaskResearchBrief {
  return {
    summary: `Research for ${intention}`.slice(0, 800),
    sources: sources.slice(0, 8),
    findings: notes.slice(0, 6).map((note) => note.slice(0, 400)),
    practices: [
      "Follow the cited sources before changing the plan.",
      "Keep the approved end state aligned with the researched constraints.",
    ],
  };
}

async function synthesizeResearchBrief(input: {
  intention: string;
  notes: string[];
  sources: ResearchSource[];
}): Promise<TaskResearchBrief> {
  if (agentProviderName() === "mock" || process.env.VITEST === "true") {
    return mockResearchBrief(input.intention, input.sources, input.notes);
  }

  const { assertSharedCreditForCurrentCall } = await import("../shared-credit");
  await assertSharedCreditForCurrentCall();
  const tools = {
    web_search: tool({
      description: "Search the public web for best practices and related context.",
      inputSchema: z.object({ query: z.string().trim().min(1).max(128) }),
      execute: async ({ query }) => searchPublicWeb(query),
    }),
    read_web_page: tool({
      description: "Read a public web page cited by search.",
      inputSchema: z.object({ url: z.string().trim().min(1).max(500) }),
      execute: async ({ url }) => readPublicWebPage(url),
    }),
  };
  const gathered = await generateText({
    model: getGatewayModel(),
    tools,
    stopWhen: stepCountIs(6),
    prompt: [
      "Research this task before planning.",
      "Find best practices and related context with the available tools.",
      "Call web_search at least once.",
      `Intention: ${input.intention}`,
      `Already gathered context:\n${input.notes.join("\n\n") || "(none)"}`,
    ].join("\n"),
  });
  await recordGenerateTextUsage(gathered, {
    role: "main",
    model: getActiveGatewayModelId(),
  });
  await logGenerateTextResult(gathered, {
    model: getActiveGatewayModelId(),
    phase: "research",
  });

  const briefResult = await generateText({
    model: getGatewayModel(),
    output: Output.object({ schema: researchBriefSchema }),
    prompt: [
      "Write a short research brief.",
      "Include sources with links, key findings, and the practices the plan should follow.",
      "Only cite URLs that appeared in the gathered context or tool results.",
      `Intention: ${input.intention}`,
      `Gathered context:\n${input.notes.join("\n\n")}`,
      `Tool notes:\n${gathered.text}`,
      `Known sources:\n${input.sources.map((source) => `${source.title} ${source.url}`).join("\n")}`,
    ].join("\n"),
  });
  await recordGenerateTextUsage(briefResult, {
    role: "main",
    model: getActiveGatewayModelId(),
  });
  await logGenerateTextResult(briefResult, {
    model: getActiveGatewayModelId(),
    phase: "research_brief",
  });
  const parsed = researchBriefSchema.parse(briefResult.output);
  const sources = uniqueSources([...parsed.sources, ...input.sources]);
  return {
    summary: parsed.summary,
    sources,
    findings: parsed.findings,
    practices: parsed.practices,
  };
}

async function restateIntention(goal: string): Promise<string> {
  const trimmed = goal.trim();
  if (agentProviderName() === "mock" || process.env.VITEST === "true") {
    return trimmed;
  }
  const { assertSharedCreditForCurrentCall } = await import("../shared-credit");
  await assertSharedCreditForCurrentCall();
  const result = await generateText({
    model: getGatewayModel(),
    prompt: `Restate this user intention in one sentence, in the user's language. Do not add a plan.\n\n${trimmed}`,
  });
  await recordGenerateTextUsage(result, {
    role: "main",
    model: getActiveGatewayModelId(),
  });
  await logGenerateTextResult(result, {
    model: getActiveGatewayModelId(),
    phase: "restate",
  });
  return result.text.trim() || trimmed;
}

export async function prepareTaskResearchAndPlan(input: {
  userId: string;
  goal: string;
  memories: string[];
  recentMessages: RecentMessage[];
  attachments?: ProviderAttachment[];
  projectId?: string | null;
  repoFullName?: string | null;
  rewritePlan?: boolean;
  current?: {
    intention: string;
    endState: string;
    steps: string[];
    shortTitle: string | null;
    priority: string;
  };
}): Promise<TaskResearchResult> {
  const intention = await restateIntention(input.goal);
  const gathered = await gatherResearchContext({
    userId: input.userId,
    intention,
    projectId: input.projectId,
    repoFullName: input.repoFullName,
  });
  const brief = await synthesizeResearchBrief({
    intention,
    notes: gathered.notes,
    sources: gathered.sources,
  });
  if (!isTaskResearchBrief(brief) || brief.sources.length === 0) {
    throw new Error("Research did not produce sources.");
  }

  const rewritePlan = input.rewritePlan !== false;
  let endState = input.current?.endState ?? input.goal;
  let steps = input.current?.steps ?? [];
  let shortTitle = input.current?.shortTitle ?? null;
  let priority = input.current?.priority ?? "medium";
  let plannedIntention = input.current?.intention ?? intention;
  if (rewritePlan) {
    const decomposition = await getAgentProvider().decompose({
      message: input.goal,
      memories: [...input.memories, `Research brief:\n${formatResearchBrief(brief)}`],
      recentMessages: input.recentMessages,
      attachments: input.attachments,
    });
    const plan = compactPlanCopy({
      endState: decomposition.end_state,
      steps: decomposition.steps,
    });
    plannedIntention = decomposition.intention || intention;
    endState = plan.endState;
    steps = plan.steps;
    shortTitle = decomposition.short_title;
    priority = decomposition.priority;
  }

  return {
    intention: plannedIntention,
    brief,
    endState,
    steps,
    shortTitle,
    priority,
    tainted: gathered.tainted,
  };
}

async function recordLoopPhases(
  userId: string,
  taskId: string,
  brief: TaskResearchBrief,
) {
  const db = createScopedDb(userId);
  for (const phase of ["intention", "research", "plan", "align"] as const) {
    await db.insertTaskEvent({
      taskId,
      type: "loop_phase",
      payload: phase === "plan" ? { phase, researchBrief: brief } : { phase },
    });
  }
}

export async function runTaskResearchAndPlan(input: {
  userId: string;
  taskId: string;
  goal: string;
  memories: string[];
  recentMessages: RecentMessage[];
  attachments?: ProviderAttachment[];
  rewritePlan?: boolean;
}): Promise<TaskResearchResult> {
  const db = createScopedDb(input.userId);
  const task = await db.getTask(input.taskId);
  if (!task) throw new Error("Task not found");

  await db.updateTask(task.id, { loopPhase: "intention" });
  const researched = await prepareTaskResearchAndPlan({
    userId: input.userId,
    goal: input.goal,
    memories: input.memories,
    recentMessages: input.recentMessages,
    attachments: input.attachments,
    projectId: task.projectId,
    repoFullName: task.repoFullName,
    rewritePlan: input.rewritePlan,
    current: {
      intention: task.intention,
      endState: task.endState,
      steps: task.steps,
      shortTitle: task.shortTitle,
      priority: task.priority,
    },
  });
  const contract = executionContract({
    intention: researched.intention,
    endState: researched.endState,
    steps: researched.steps,
  });
  await db.updateTask(task.id, {
    ...(input.rewritePlan === false
      ? {}
      : {
          intention: contract.intention,
          shortTitle: researched.shortTitle,
          endState: contract.endState,
          steps: contract.steps,
          priority: researched.priority,
        }),
    researchBrief: researched.brief,
    loopPhase: input.rewritePlan === false ? task.loopPhase ?? "align" : "align",
  });
  await recordLoopPhases(input.userId, task.id, researched.brief);
  return researched;
}
