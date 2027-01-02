import "server-only";

import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { getDb } from "./client";
import { storedStatusToProgress } from "../task-check-rows";
import { withCardOptions } from "@/lib/card-options";
import {
  hasInternalJargon,
  PLAIN_NEEDS_YOU_REASON,
  sanitizeConfirmationPayload,
} from "@/lib/card-copy";
import { isOpenTaskActionCard } from "@/lib/open-task-card";
import {
  agentHandoffs,
  agents,
  attachments,
  connectorActions,
  connectorConnections,
  connectorOauthPending,
  githubInstallations,
  memories,
  messages,
  milestones,
  notifyEvents,
  projectPlans,
  projects,
  pushSubscriptions,
  runner,
  streamMeta,
  taskChecks,
  taskEvents,
  taskRetroClaims,
  taskRetros,
  taskSteps,
  tasks,
  usageLogs,
  user,
  userSettings,
  type MemoryKind,
  type MemoryScope,
  type MemoryWriter,
  type MessageKind,
  type MessageThread,
  type ProjectKind,
  type ProjectPlanMilestone,
  type ProjectStatus,
  type RunnerCapabilities,
  type RunnerKind,
  type TaskCheckEvidenceRef,
  type TaskCheckKind,
  type TaskCheckStatus,
  type TaskPriority,
  type TaskStatus,
} from "./schema";
import { newId } from "../ids";
import { normalizeShortTitle } from "../short-title";
import {
  DEFAULT_TASK_PRIORITY,
  normalizePriority,
  normalizeStatus,
  sortTasks,
} from "../task-model";
import { normalizeLoopPhase } from "../loop-model";
import type { TaskResearchBrief } from "../research-brief";

function requireUserId(userId: string): string {
  const value = userId.trim();
  if (!value) {
    throw new Error("userId is required");
  }
  return value;
}

function asNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function hydrateTask<
  T extends {
    status: string;
    priority: unknown;
    costUsd?: unknown;
    loopPhase?: string | null;
  },
>(row: T) {
  return {
    ...row,
    status: normalizeStatus(row.status),
    priority: normalizePriority(row.priority),
    costUsd: asNumber(row.costUsd, 0),
    loopPhase: row.loopPhase ? (normalizeLoopPhase(row.loopPhase) ?? row.loopPhase) : row.loopPhase,
  };
}

function isUniqueOpenTaskCardError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    const record = current as { code?: unknown; constraint?: unknown; message?: unknown; cause?: unknown };
    const code = String(record.code ?? "");
    const constraint = String(record.constraint ?? "");
    const message = typeof record.message === "string" ? record.message : "";
    if (
      code === "23505" ||
      constraint === "messages_one_open_task_card_idx" ||
      /messages_one_open_task_card_idx/.test(message)
    ) {
      return true;
    }
    current = record.cause;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /messages_one_open_task_card_idx|duplicate key value/.test(message);
}

function rowsFromExecute(result: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(result)) return result as Array<Record<string, unknown>>;
  if (result && typeof result === "object" && "rows" in result) {
    const rows = (result as { rows?: unknown }).rows;
    if (Array.isArray(rows)) return rows as Array<Record<string, unknown>>;
  }
  return [];
}

async function supersedeOpenTaskCards(
  db: Awaited<ReturnType<typeof getDb>>,
  userId: string,
  taskId: string,
) {
  await db.execute(sql`
    UPDATE messages
    SET payload = COALESCE(payload, '{}'::jsonb) || '{"superseded": true}'::jsonb
    WHERE user_id = ${userId}
      AND task_id = ${taskId}
      AND kind = 'confirmation'
      AND (payload->>'decision' IS NULL OR payload->>'decision' = '')
      AND COALESCE(payload->>'superseded', 'false') <> 'true'
      AND COALESCE(payload->>'skipped', 'false') <> 'true'
  `);
}

export async function nextSeq(): Promise<number> {
  const db = await getDb();
  const rows = await db
    .update(streamMeta)
    .set({ nextSeq: sql`${streamMeta.nextSeq} + 1` })
    .where(eq(streamMeta.id, "global"))
    .returning({ nextSeq: streamMeta.nextSeq });
  const next = rows[0]?.nextSeq;
  if (!next) {
    await db.insert(streamMeta).values({ id: "global", nextSeq: 2 });
    return 1;
  }
  return next - 1;
}

export function createScopedDb(userId: string) {
  const uid = requireUserId(userId);

  return {
    userId: uid,

    async listProjects() {
      const db = await getDb();
      return db.select().from(projects).where(eq(projects.userId, uid)).orderBy(asc(projects.createdAt));
    },

    async listListedProjects() {
      const db = await getDb();
      return db
        .select()
        .from(projects)
        .where(and(eq(projects.userId, uid), eq(projects.kind, "project")))
        .orderBy(asc(projects.createdAt));
    },

    async getProject(projectId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(projects)
        .where(and(eq(projects.userId, uid), eq(projects.id, projectId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async getProjectByName(name: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(projects)
        .where(and(eq(projects.userId, uid), eq(projects.name, name)))
        .limit(1);
      return rows[0] ?? null;
    },

    async getOrCreateProject(name: string) {
      const db = await getDb();
      const existing = await db
        .select()
        .from(projects)
        .where(and(eq(projects.userId, uid), eq(projects.name, name)))
        .limit(1);
      if (existing[0]) return existing[0];
      const now = new Date();
      const row = {
        id: newId(),
        userId: uid,
        name,
        kind: "workspace" as ProjectKind,
        status: "active" as ProjectStatus,
        goal: null,
        completionCriterion: null,
        nextStep: null,
        agentId: null,
        repoFullName: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(projects).values(row);
      return row;
    },

    async insertProject(input: {
      name: string;
      kind?: ProjectKind;
      status?: ProjectStatus;
      goal?: string | null;
      completionCriterion?: string | null;
      nextStep?: string | null;
      agentId?: string | null;
      repoFullName?: string | null;
      typedRequest?: string | null;
    }) {
      const db = await getDb();
      const now = new Date();
      const row = {
        id: newId(),
        userId: uid,
        name: input.name,
        kind: input.kind ?? "project",
        status: input.status ?? "planning",
        goal: input.goal ?? null,
        completionCriterion: input.completionCriterion ?? null,
        nextStep: input.nextStep ?? null,
        agentId: input.agentId ?? null,
        repoFullName: input.repoFullName ?? null,
        typedRequest: input.typedRequest ?? null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(projects).values(row);
      return row;
    },

    async updateProject(
      projectId: string,
      patch: Partial<{
        name: string;
        kind: ProjectKind;
        status: ProjectStatus;
        goal: string | null;
        completionCriterion: string | null;
        nextStep: string | null;
        agentId: string | null;
        repoFullName: string | null;
        typedRequest: string | null;
      }>,
    ) {
      const db = await getDb();
      const rows = await db
        .update(projects)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(projects.userId, uid), eq(projects.id, projectId)))
        .returning();
      return rows[0] ?? null;
    },

    async insertAgent(input: {
      kind: "main" | "project";
      projectId?: string | null;
      status?: string;
    }) {
      const db = await getDb();
      const row = {
        id: newId(),
        userId: uid,
        kind: input.kind,
        projectId: input.projectId ?? null,
        status: input.status ?? "active",
        createdAt: new Date(),
        endedAt: null,
      };
      await db.insert(agents).values(row);
      return row;
    },

    async getAgent(agentId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(agents)
        .where(and(eq(agents.userId, uid), eq(agents.id, agentId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async getProjectAgent(projectId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(agents)
        .where(
          and(
            eq(agents.userId, uid),
            eq(agents.projectId, projectId),
            eq(agents.kind, "project"),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async getOrCreateMainAgent() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(agents)
        .where(and(eq(agents.userId, uid), eq(agents.kind, "main")))
        .limit(1);
      if (rows[0]) return rows[0];
      return this.insertAgent({ kind: "main" });
    },

    async endAgent(agentId: string) {
      const db = await getDb();
      const rows = await db
        .update(agents)
        .set({ status: "ended", endedAt: new Date() })
        .where(and(eq(agents.userId, uid), eq(agents.id, agentId)))
        .returning();
      return rows[0] ?? null;
    },

    async insertMilestone(input: {
      projectId: string;
      title: string;
      completionCriterion: string;
      sortOrder: number;
    }) {
      const db = await getDb();
      const row = {
        id: newId(),
        userId: uid,
        projectId: input.projectId,
        title: input.title,
        completionCriterion: input.completionCriterion,
        sortOrder: input.sortOrder,
        createdAt: new Date(),
      };
      await db.insert(milestones).values(row);
      return row;
    },

    async listMilestones(projectId: string) {
      const db = await getDb();
      return db
        .select()
        .from(milestones)
        .where(and(eq(milestones.userId, uid), eq(milestones.projectId, projectId)))
        .orderBy(asc(milestones.sortOrder), asc(milestones.createdAt));
    },

    async listMilestonesForUser() {
      const db = await getDb();
      return db
        .select()
        .from(milestones)
        .where(eq(milestones.userId, uid))
        .orderBy(asc(milestones.sortOrder), asc(milestones.createdAt));
    },

    async insertProjectPlan(input: {
      projectId: string;
      goal: string;
      completionCriterion: string;
      milestones: ProjectPlanMilestone[];
      reviewHash?: string | null;
      status?: string;
    }) {
      const db = await getDb();
      const now = new Date();
      const row = {
        id: newId(),
        userId: uid,
        projectId: input.projectId,
        status: input.status ?? "needs_you",
        goal: input.goal,
        completionCriterion: input.completionCriterion,
        milestones: input.milestones,
        reviewHash: input.reviewHash ?? null,
        approvedHash: null,
        approvedSnapshot: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(projectPlans).values(row);
      return row;
    },

    async getProjectPlan(planId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(projectPlans)
        .where(and(eq(projectPlans.userId, uid), eq(projectPlans.id, planId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async listProjectPlansForUser() {
      const db = await getDb();
      return db
        .select()
        .from(projectPlans)
        .where(eq(projectPlans.userId, uid))
        .orderBy(asc(projectPlans.createdAt));
    },

    async listProjectPlans(projectId: string) {
      const db = await getDb();
      return db
        .select()
        .from(projectPlans)
        .where(and(eq(projectPlans.userId, uid), eq(projectPlans.projectId, projectId)))
        .orderBy(asc(projectPlans.createdAt));
    },

    async listAwaitingProjectPlans() {
      const db = await getDb();
      return db
        .select()
        .from(projectPlans)
        .where(and(eq(projectPlans.userId, uid), eq(projectPlans.status, "needs_you")))
        .orderBy(asc(projectPlans.createdAt));
    },

    async updateProjectPlan(
      planId: string,
      patch: Partial<{
        status: string;
        goal: string;
        completionCriterion: string;
        milestones: ProjectPlanMilestone[];
        reviewHash: string | null;
        approvedHash: string | null;
        approvedSnapshot: ProjectPlanMilestone[] | null;
      }>,
    ) {
      const db = await getDb();
      const rows = await db
        .update(projectPlans)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(projectPlans.userId, uid), eq(projectPlans.id, planId)))
        .returning();
      return rows[0] ?? null;
    },

    async claimProjectPlanApproval(planId: string) {
      const db = await getDb();
      const rows = await db
        .update(projectPlans)
        .set({ status: "approved", updatedAt: new Date() })
        .where(
          and(
            eq(projectPlans.userId, uid),
            eq(projectPlans.id, planId),
            eq(projectPlans.status, "needs_you"),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    async insertHandoff(input: {
      fromAgentId: string;
      toAgentId: string;
      fromProjectId?: string | null;
      toProjectId?: string | null;
      content: string;
    }) {
      const db = await getDb();
      const row = {
        id: newId(),
        userId: uid,
        fromAgentId: input.fromAgentId,
        toAgentId: input.toAgentId,
        fromProjectId: input.fromProjectId ?? null,
        toProjectId: input.toProjectId ?? null,
        content: input.content,
        createdAt: new Date(),
      };
      await db.insert(agentHandoffs).values(row);
      return row;
    },

    async listHandoffs(agentId?: string) {
      const db = await getDb();
      const filters = [eq(agentHandoffs.userId, uid)];
      if (agentId) {
        filters.push(
          or(
            eq(agentHandoffs.fromAgentId, agentId),
            eq(agentHandoffs.toAgentId, agentId),
          )!,
        );
      }
      return db
        .select()
        .from(agentHandoffs)
        .where(and(...filters))
        .orderBy(asc(agentHandoffs.createdAt));
    },

    async nextRefNumber() {
      const db = await getDb();
      const rows = await db
        .select({ refNumber: tasks.refNumber })
        .from(tasks)
        .where(eq(tasks.userId, uid));
      return rows.reduce((max, row) => Math.max(max, row.refNumber ?? 0), 0) + 1;
    },

    async listTasks() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, uid), isNull(tasks.deletedAt)))
        .orderBy(desc(tasks.createdAt));
      return sortTasks(rows.map(hydrateTask));
    },

    async listTasksIncludingDeleted() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(eq(tasks.userId, uid))
        .orderBy(desc(tasks.createdAt));
      return sortTasks(rows.map(hydrateTask));
    },

    async getTask(taskId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, uid), eq(tasks.id, taskId)))
        .limit(1);
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async getTaskByRef(refNumber: number) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(and(eq(tasks.userId, uid), eq(tasks.refNumber, refNumber)))
        .limit(1);
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async listChildTasks(parentTaskId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.parentTaskId, parentTaskId),
            isNull(tasks.deletedAt),
          ),
        )
        .orderBy(asc(tasks.createdAt));
      return sortTasks(rows.map(hydrateTask));
    },

    async insertTask(input: {
      id?: string;
      projectId?: string | null;
      milestoneId?: string | null;
      parentTaskId?: string | null;
      intention: string;
      endState: string;
      steps: string[];
      priority?: TaskPriority | number | string;
      status: TaskStatus | string;
      editRequested?: boolean;
      repoFullName?: string | null;
      typedRequest?: string | null;
      approvedHash?: string | null;
      shortTitle?: string | null;
    }) {
      const db = await getDb();
      const row = {
        id: input.id ?? newId(),
        userId: uid,
        projectId: input.projectId ?? null,
        milestoneId: input.milestoneId ?? null,
        parentTaskId: input.parentTaskId ?? null,
        refNumber: await this.nextRefNumber(),
        intention: input.intention,
        endState: input.endState,
        steps: input.steps,
        priority: normalizePriority(input.priority ?? DEFAULT_TASK_PRIORITY),
        status: normalizeStatus(input.status),
        editRequested: input.editRequested ?? false,
        result: null,
        currentStep: 0,
        lastSeenMemoryAt: null,
        tokensUsed: 0,
        costUsd: 0,
        repoFullName: input.repoFullName ?? null,
        loopPhase: "align",
        researchBrief: null,
        prUrl: null,
        prNumber: null,
        headBranch: null,
        ciState: null,
        prDraft: false,
        loopAttempt: 0,
        loopError: null,
        typedRequest: input.typedRequest ?? null,
        approvedHash: input.approvedHash ?? null,
        leasedBy: null,
        leaseExpiresAt: null,
        attempt: 0,
        headCommit: null,
        lastProgressAt: null,
        workflowRunId: null,
        recoveryAttempt: 0,
        recoveryActive: false,
        recoveryStartedAt: null,
        recoveryStrategy: null,
        preferredRunner: null,
        recoveryWorkerModel: null,
        recoveryFreshSandbox: false,
        needsYouAction: null,
        shortTitle: normalizeShortTitle(input.shortTitle, input),
        prState: null,
        codingSessions: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      await db.insert(tasks).values(row);
      const { syncTaskProgress } = await import("../task-progress");
      await syncTaskProgress(uid, row.id);
      return row;
    },

    async updateTask(
      taskId: string,
      patch: Partial<{
        projectId: string | null;
        milestoneId: string | null;
        parentTaskId: string | null;
        intention: string;
        endState: string;
        steps: string[];
        priority: TaskPriority | number | string;
        status: TaskStatus | string;
        editRequested: boolean;
        result: string | null;
        currentStep: number;
        lastSeenMemoryAt: Date | null;
        tokensUsed: number;
        costUsd: number;
        repoFullName: string | null;
        loopPhase: string | null;
        researchBrief: TaskResearchBrief | null;
        prUrl: string | null;
        prNumber: number | null;
        headBranch: string | null;
        ciState: string | null;
        prDraft: boolean;
        loopAttempt: number;
        loopError: string | null;
        typedRequest: string | null;
        approvedHash: string | null;
        headCommit: string | null;
        lastProgressAt: Date | null;
        workflowRunId: string | null;
        recoveryAttempt: number;
        recoveryActive: boolean;
        recoveryStartedAt: Date | null;
        recoveryStrategy: string | null;
        preferredRunner: string | null;
        recoveryWorkerModel: string | null;
        recoveryFreshSandbox: boolean;
        needsYouAction: {
          label: string;
          kind: "reconnect_github" | "add_env_var" | "switch_runner" | "approve_scope" | "add_gateway_key" | "custom";
          payload: Record<string, unknown>;
          reason: string;
          attempts: Array<{ what: string; outcome: string; at: string }>;
        } | null;
        shortTitle: string | null;
        prState: string | null;
        codingSessions: import("../task-coding-sessions").TaskCodingSession[] | null;
        deletedAt: Date | null;
      }>,
    ) {
      const db = await getDb();
      const nextPatch = {
        ...patch,
        ...(patch.priority !== undefined
          ? { priority: normalizePriority(patch.priority) }
          : {}),
        ...(patch.status !== undefined ? { status: normalizeStatus(patch.status) } : {}),
        updatedAt: new Date(),
      } as typeof patch & { updatedAt: Date; status?: TaskStatus; priority?: TaskPriority };
      const rows = await db
        .update(tasks)
        .set(nextPatch)
        .where(and(eq(tasks.userId, uid), eq(tasks.id, taskId)))
        .returning();
      const row = rows[0] ? hydrateTask(rows[0]) : null;
      if (row) {
        const { syncTaskProgress } = await import("../task-progress");
        await syncTaskProgress(uid, row.id);
      }
      return row;
    },

    async listTaskSteps(taskId: string) {
      const db = await getDb();
      return db
        .select()
        .from(taskSteps)
        .where(and(eq(taskSteps.userId, uid), eq(taskSteps.taskId, taskId)))
        .orderBy(asc(taskSteps.sortOrder));
    },

    async listTaskProgressChecks(taskId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(taskChecks)
        .where(
          and(
            eq(taskChecks.userId, uid),
            eq(taskChecks.taskId, taskId),
            isNotNull(taskChecks.sortOrder),
          ),
        )
        .orderBy(asc(taskChecks.sortOrder));
      return rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        taskId: row.taskId,
        sortOrder: row.sortOrder ?? 0,
        criterion: row.text,
        status: storedStatusToProgress(row.status),
        checker: row.kind === "human" ? ("human" as const) : ("auto" as const),
        checkedAt: row.checkedAt,
        howChecked: row.howChecked,
        evidenceRefs: (row.evidence ?? [])
          .map((item) => item.text)
          .filter((item): item is string => Boolean(item)),
        updatedAt: row.updatedAt,
      }));
    },

    async claimTaskFailure(taskId: string, result: string) {
      const db = await getDb();
      const rows = await db
        .update(tasks)
        .set({
          status: "failed",
          result,
          loopError: result,
          recoveryActive: false,
          leasedBy: null,
          leaseExpiresAt: null,
          lastProgressAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.id, taskId),
            eq(tasks.status, "in_progress"),
          ),
        )
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async clearTaskLease(taskId: string) {
      const db = await getDb();
      const rows = await db
        .update(tasks)
        .set({
          leasedBy: null,
          leaseExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(and(eq(tasks.userId, uid), eq(tasks.id, taskId)))
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async claimTaskApproval(
      taskId: string,
      allowedStatuses: Array<"needs_you" | "todo" | "failed"> = ["needs_you", "todo"],
    ) {
      const db = await getDb();
      const now = new Date();
      const rows = await db
        .update(tasks)
        .set({
          status: "in_progress",
          editRequested: false,
          loopError: null,
          lastProgressAt: now,
          recoveryActive: false,
          recoveryAttempt: 0,
          recoveryStartedAt: null,
          recoveryStrategy: null,
          preferredRunner: null,
          recoveryWorkerModel: null,
          recoveryFreshSandbox: false,
          needsYouAction: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.id, taskId),
            inArray(tasks.status, allowedStatuses),
          ),
        )
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async touchTaskProgress(taskId: string) {
      const db = await getDb();
      const now = new Date();
      const rows = await db
        .update(tasks)
        .set({ lastProgressAt: now, updatedAt: now })
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.id, taskId),
            eq(tasks.status, "in_progress"),
          ),
        )
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async claimTaskRecovery(
      taskId: string,
      maxAttempts: number,
      expectedAttempt: number,
    ) {
      const db = await getDb();
      const now = new Date();
      const rows = await db
        .update(tasks)
        .set({
          status: "in_progress",
          recoveryActive: true,
          recoveryAttempt: sql`${tasks.recoveryAttempt} + 1`,
          recoveryStartedAt: sql`coalesce(${tasks.recoveryStartedAt}, ${now})`,
          workflowRunId: null,
          lastProgressAt: now,
          needsYouAction: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.id, taskId),
            eq(tasks.recoveryActive, false),
            eq(tasks.recoveryAttempt, expectedAttempt),
            inArray(tasks.status, ["in_progress", "failed"]),
            lt(tasks.recoveryAttempt, maxAttempts),
            or(
              isNull(tasks.leasedBy),
              isNull(tasks.leaseExpiresAt),
              lt(tasks.leaseExpiresAt, now),
            ),
          ),
        )
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async listFailedTasks() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.status, "failed"),
            isNull(tasks.deletedAt),
          ),
        )
        .orderBy(asc(tasks.createdAt));
      return sortTasks(rows.map(hydrateTask));
    },

    async listActiveTasks() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.status, "in_progress"),
            isNull(tasks.deletedAt),
          ),
        )
        .orderBy(asc(tasks.createdAt));
      return sortTasks(rows.map(hydrateTask));
    },

    async listAwaitingConfirmation() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.status, "needs_you"),
            eq(tasks.editRequested, false),
            isNull(tasks.deletedAt),
          ),
        )
        .orderBy(asc(tasks.createdAt));
      return rows.map(hydrateTask);
    },

    async listEditingTasks() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.status, "needs_you"),
            eq(tasks.editRequested, true),
            isNull(tasks.deletedAt),
          ),
        )
        .orderBy(asc(tasks.createdAt));
      return rows.map(hydrateTask);
    },

    async listHeldTasks() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(tasks)
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.status, "todo"),
            isNull(tasks.deletedAt),
          ),
        )
        .orderBy(asc(tasks.createdAt));
      const hydrated = rows.map(hydrateTask);
      const all = await this.listTasks();
      return hydrated.filter((task) => {
        if (!task.parentTaskId) return true;
        const parent = all.find((row) => row.id === task.parentTaskId);
        return !parent || parent.status === "done";
      });
    },

    async listTaskEvents(taskId: string) {
      const db = await getDb();
      return db
        .select()
        .from(taskEvents)
        .where(and(eq(taskEvents.userId, uid), eq(taskEvents.taskId, taskId)))
        .orderBy(asc(taskEvents.seq));
    },

    async insertMessage(input: {
      role: string;
      kind: MessageKind;
      content: string;
      taskId?: string | null;
      projectId?: string | null;
      thread?: MessageThread;
      payload?: Record<string, unknown> | null;
      tainted?: boolean;
      createdAt?: Date;
    }) {
      const db = await getDb();
      const thread = input.thread ?? (input.projectId ? "project" : "main");
      const sanitizedPayload =
        input.kind === "confirmation"
          ? sanitizeConfirmationPayload(input.payload ?? null)
          : (input.payload ?? null);
      const payload =
        input.kind === "confirmation"
          ? withCardOptions(sanitizedPayload)
          : sanitizedPayload;
      const needsYouCard = Boolean(
        sanitizedPayload?.needsYouAction || sanitizedPayload?.recoveryExhausted,
      );
      const content =
        input.kind === "confirmation" &&
        needsYouCard &&
        hasInternalJargon(input.content)
          ? PLAIN_NEEDS_YOU_REASON
          : input.content;
      const taskId = input.taskId ?? null;
      if (
        isOpenTaskActionCard({
          kind: input.kind,
          taskId,
          payload,
        })
      ) {
        await supersedeOpenTaskCards(db, uid, taskId!);
      }
      const row = {
        id: newId(),
        userId: uid,
        seq: await nextSeq(),
        role: input.role,
        kind: input.kind,
        content,
        taskId,
        projectId: input.projectId ?? null,
        thread,
        payload,
        tainted: input.tainted === true,
        createdAt: input.createdAt ?? new Date(),
      };
      try {
        await db.insert(messages).values(row);
      } catch (error) {
        if (
          !isOpenTaskActionCard({
            kind: input.kind,
            taskId,
            payload,
          }) ||
          !isUniqueOpenTaskCardError(error)
        ) {
          throw error;
        }
        await supersedeOpenTaskCards(db, uid, taskId!);
        await db.insert(messages).values(row);
      }
      return row;
    },

    async listMessages() {
      const db = await getDb();
      return db
        .select()
        .from(messages)
        .where(eq(messages.userId, uid))
        .orderBy(asc(messages.seq));
    },

    async listMainMessages() {
      const db = await getDb();
      return db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.userId, uid),
            or(eq(messages.thread, "main"), isNull(messages.thread)),
          ),
        )
        .orderBy(asc(messages.seq));
    },

    async listMainMessagesAfter(seq: number) {
      const db = await getDb();
      return db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.userId, uid),
            gt(messages.seq, seq),
            or(eq(messages.thread, "main"), isNull(messages.thread)),
          ),
        )
        .orderBy(asc(messages.seq));
    },

    async listMainMessagesPage(input: { limit: number; beforeSeq?: number }) {
      const db = await getDb();
      const limit = Math.max(1, Math.min(input.limit, 200));
      const filters = [
        eq(messages.userId, uid),
        or(eq(messages.thread, "main"), isNull(messages.thread)),
      ];
      if (typeof input.beforeSeq === "number" && input.beforeSeq > 0) {
        filters.push(lt(messages.seq, input.beforeSeq));
      }
      const rows = await db
        .select()
        .from(messages)
        .where(and(...filters))
        .orderBy(desc(messages.seq))
        .limit(limit + 1);
      const hasMore = rows.length > limit;
      return {
        rows: rows.slice(0, limit).reverse(),
        hasMore,
      };
    },

    async listMainConfirmationMessages() {
      const db = await getDb();
      return db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.userId, uid),
            eq(messages.kind, "confirmation"),
            or(eq(messages.thread, "main"), isNull(messages.thread)),
          ),
        )
        .orderBy(asc(messages.seq));
    },

    async maxUserStreamSeq() {
      const db = await getDb();
      const rows = await db
        .select({
          maxSeq: sql<number>`greatest(
            coalesce((select max(seq) from messages where user_id = ${uid}), 0),
            coalesce((select max(seq) from task_events where user_id = ${uid}), 0)
          )`.mapWith(Number),
        })
        .from(streamMeta)
        .limit(1);
      return asNumber(rows[0]?.maxSeq, 0);
    },

    async maxTaskEventSeq(taskId: string) {
      const db = await getDb();
      const rows = await db
        .select({
          maxSeq: sql<number>`coalesce(max(${taskEvents.seq}), 0)`.mapWith(Number),
        })
        .from(taskEvents)
        .where(and(eq(taskEvents.userId, uid), eq(taskEvents.taskId, taskId)));
      return asNumber(rows[0]?.maxSeq, 0);
    },

    async getMessage(id: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(messages)
        .where(and(eq(messages.userId, uid), eq(messages.id, id)))
        .limit(1);
      return rows[0] ?? null;
    },

    async listProjectMessages(projectId: string) {
      const db = await getDb();
      return db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.userId, uid),
            eq(messages.projectId, projectId),
            eq(messages.thread, "project"),
          ),
        )
        .orderBy(asc(messages.seq));
    },

    async insertAttachment(input: {
      id?: string;
      filename: string;
      contentType: string;
      sizeBytes: number;
      kind: string;
      storageKey: string;
      taskId?: string | null;
      messageId?: string | null;
      purpose?: string;
    }) {
      const db = await getDb();
      const row = {
        id: input.id ?? newId(),
        userId: uid,
        messageId: input.messageId ?? null,
        taskId: input.taskId ?? null,
        filename: input.filename,
        contentType: input.contentType,
        sizeBytes: input.sizeBytes,
        kind: input.kind,
        purpose: input.purpose === "screenshot" ? "screenshot" : "upload",
        storageKey: input.storageKey,
        createdAt: new Date(),
      };
      await db.insert(attachments).values(row);
      return row;
    },

    async getAttachment(attachmentId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(attachments)
        .where(and(eq(attachments.userId, uid), eq(attachments.id, attachmentId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async listAttachmentsByIds(ids: string[]) {
      if (ids.length === 0) return [];
      const db = await getDb();
      return db
        .select()
        .from(attachments)
        .where(and(eq(attachments.userId, uid), inArray(attachments.id, ids)));
    },

    async listMessageAttachments(messageId: string) {
      const db = await getDb();
      return db
        .select()
        .from(attachments)
        .where(and(eq(attachments.userId, uid), eq(attachments.messageId, messageId)))
        .orderBy(asc(attachments.createdAt));
    },

    async listAttachmentsForMessageIds(messageIds: string[]) {
      if (messageIds.length === 0) return [];
      const db = await getDb();
      return db
        .select()
        .from(attachments)
        .where(and(eq(attachments.userId, uid), inArray(attachments.messageId, messageIds)))
        .orderBy(asc(attachments.createdAt));
    },

    async listTaskAttachments(taskId: string, purpose?: "upload" | "screenshot") {
      const db = await getDb();
      const filters = [eq(attachments.userId, uid), eq(attachments.taskId, taskId)];
      if (purpose) filters.push(eq(attachments.purpose, purpose));
      return db
        .select()
        .from(attachments)
        .where(and(...filters))
        .orderBy(asc(attachments.createdAt));
    },

    async listAttachmentsForTaskIds(taskIds: string[]) {
      if (taskIds.length === 0) return [];
      const db = await getDb();
      return db
        .select()
        .from(attachments)
        .where(and(eq(attachments.userId, uid), inArray(attachments.taskId, taskIds)))
        .orderBy(asc(attachments.createdAt));
    },

    async bindAttachmentsToMessage(ids: string[], messageId: string) {
      if (ids.length === 0) return [];
      const db = await getDb();
      const rows = await db
        .update(attachments)
        .set({ messageId })
        .where(
          and(
            eq(attachments.userId, uid),
            inArray(attachments.id, ids),
            isNull(attachments.messageId),
          ),
        )
        .returning();
      return rows;
    },

    async bindAttachmentsToTask(ids: string[], taskId: string) {
      if (ids.length === 0) return [];
      const db = await getDb();
      const rows = await db
        .update(attachments)
        .set({ taskId })
        .where(and(eq(attachments.userId, uid), inArray(attachments.id, ids)))
        .returning();
      return rows;
    },

    async getLatestConfirmation(taskId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.userId, uid),
            eq(messages.taskId, taskId),
            eq(messages.kind, "confirmation"),
          ),
        )
        .orderBy(desc(messages.seq))
        .limit(1);
      return rows[0] ?? null;
    },

    async markMessageTainted(messageId: string) {
      const db = await getDb();
      const updated = await db
        .update(messages)
        .set({ tainted: true })
        .where(and(eq(messages.userId, uid), eq(messages.id, messageId)))
        .returning();
      return updated[0] ?? null;
    },

    async updateMessagePayload(
      messageId: string,
      payload: Record<string, unknown> | null,
    ) {
      const db = await getDb();
      const updated = await db
        .update(messages)
        .set({ payload })
        .where(and(eq(messages.userId, uid), eq(messages.id, messageId)))
        .returning();
      const row = updated[0] ?? null;
      if (row) {
        await this.insertTaskEvent({
          taskId: row.taskId ?? row.id,
          type: "message_updated",
          payload: {
            messageId: row.id,
            message: {
              id: row.id,
              seq: row.seq,
              role: row.role,
              kind: row.kind,
              content: row.content,
              taskId: row.taskId,
              payload: row.payload,
            },
          },
        });
      }
      return row;
    },

    async setLatestConfirmationDecisionById(
      messageId: string,
      decision: "approve" | "edit" | "hold" | null,
    ) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(messages)
        .where(and(eq(messages.userId, uid), eq(messages.id, messageId)))
        .limit(1);
      const current = rows[0];
      if (!current) return null;
      const payload = {
        ...(current.payload ?? {}),
        decision,
      };
      return this.updateMessagePayload(current.id, payload);
    },

    async setProjectPlanDecision(
      planId: string,
      decision: "approve" | "edit" | "hold" | null,
    ) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(messages)
        .where(and(eq(messages.userId, uid), eq(messages.kind, "confirmation")))
        .orderBy(desc(messages.seq));
      const current = rows.find((row) => row.payload?.projectPlanId === planId);
      if (!current) return null;
      const payload = { ...(current.payload ?? {}), decision };
      return this.updateMessagePayload(current.id, payload);
    },

    async setLatestConfirmationDecision(
      taskId: string,
      decision: "approve" | "edit" | "hold" | null,
    ) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(messages)
        .where(
          and(
            eq(messages.userId, uid),
            eq(messages.taskId, taskId),
            eq(messages.kind, "confirmation"),
          ),
        )
        .orderBy(desc(messages.seq))
        .limit(1);
      const current = rows[0];
      if (!current) return null;
      const payload = {
        ...(current.payload ?? {}),
        decision,
      };
      return this.updateMessagePayload(current.id, payload);
    },

    async insertTaskEvent(input: {
      taskId: string;
      type: string;
      payload?: Record<string, unknown> | null;
    }) {
      const db = await getDb();
      const row = {
        id: newId(),
        userId: uid,
        seq: await nextSeq(),
        taskId: input.taskId,
        type: input.type,
        payload: input.payload ?? null,
        createdAt: new Date(),
      };
      await db.insert(taskEvents).values(row);
      return row;
    },

    async listEventsAfter(seq: number) {
      const db = await getDb();
      const [messageRows, eventRows] = await Promise.all([
        db
          .select({
            id: messages.id,
            seq: messages.seq,
            role: messages.role,
            kind: messages.kind,
            content: messages.content,
            taskId: messages.taskId,
            payload: messages.payload,
            createdAt: messages.createdAt,
          })
          .from(messages)
          .where(
            and(
              eq(messages.userId, uid),
              gt(messages.seq, seq),
              or(eq(messages.thread, "main"), isNull(messages.thread)),
            ),
          )
          .orderBy(asc(messages.seq)),
        db
          .select({
            seq: taskEvents.seq,
            taskId: taskEvents.taskId,
            type: taskEvents.type,
            payload: taskEvents.payload,
          })
          .from(taskEvents)
          .where(and(eq(taskEvents.userId, uid), gt(taskEvents.seq, seq)))
          .orderBy(asc(taskEvents.seq)),
      ]);
      const combined = [
        ...messageRows.map((row) => ({
          seq: row.seq,
          type: "message" as const,
          data: row,
        })),
        ...eventRows.map((row) => ({
          seq: row.seq,
          type: "task_event" as const,
          data: row,
        })),
      ];
      combined.sort((a, b) => a.seq - b.seq);
      return combined;
    },

    async insertMemory(input: {
      scope: MemoryScope;
      projectId?: string | null;
      agentId?: string | null;
      taskId?: string | null;
      kind?: MemoryKind;
      writer?: MemoryWriter;
      content: string;
      expiresAt?: Date | null;
      createdAt?: Date;
    }) {
      const db = await getDb();
      const row = {
        id: newId(),
        userId: uid,
        scope: input.scope,
        projectId: input.projectId ?? null,
        agentId: input.agentId ?? null,
        taskId: input.taskId ?? null,
        kind: input.kind ?? "note",
        writer: input.writer ?? (input.scope === "global" ? "main" : input.scope === "temp" ? "worker" : "project"),
        content: input.content,
        expiresAt: input.expiresAt ?? null,
        createdAt: input.createdAt ?? new Date(),
      };
      await db.insert(memories).values(row);
      return row;
    },

    async insertRetro(input: {
      taskId: string;
      projectId?: string | null;
      prUrl?: string | null;
      prNumber?: number | null;
      repoFullName?: string | null;
      outcome: "merged" | "completed" | "closed" | "canceled" | "failed";
      wentWell: string;
      rememberNext: string;
    }) {
      if (
        input.outcome !== "merged" &&
        input.outcome !== "completed" &&
        input.outcome !== "closed" &&
        input.outcome !== "canceled" &&
        input.outcome !== "failed"
      ) {
        throw new Error("Unknown task retro outcome.");
      }
      const db = await getDb();
      const row = {
        id: newId(),
        userId: uid,
        taskId: input.taskId,
        projectId: input.projectId ?? null,
        prUrl: input.prUrl ?? null,
        prNumber: input.prNumber ?? null,
        repoFullName: input.repoFullName ?? null,
        outcome: input.outcome,
        wentWell: input.wentWell,
        rememberNext: input.rememberNext,
        createdAt: new Date(),
      };
      const inserted = await db
        .insert(taskRetros)
        .values(row)
        .onConflictDoNothing({ target: taskRetros.taskId })
        .returning();
      if (inserted[0]) return { row: inserted[0], created: true };
      const existing = await db
        .select()
        .from(taskRetros)
        .where(and(eq(taskRetros.userId, uid), eq(taskRetros.taskId, input.taskId)))
        .limit(1);
      if (!existing[0]) {
        throw new Error("Could not store the task retro.");
      }
      return { row: existing[0], created: false };
    },

    async claimTaskRetroGeneration(taskId: string, ttlMs: number) {
      const db = await getDb();
      const now = new Date();
      const expiresAt = new Date(now.getTime() + Math.max(1_000, ttlMs));
      const claimed = rowsFromExecute(
        await db.execute(sql`
          INSERT INTO task_retro_claims (task_id, user_id, claimed_at, expires_at)
          SELECT ${taskId}, ${uid}, ${now}, ${expiresAt}
          WHERE EXISTS (
            SELECT 1 FROM tasks WHERE id = ${taskId} AND user_id = ${uid}
          )
          ON CONFLICT (task_id) DO UPDATE
            SET user_id = excluded.user_id,
                claimed_at = excluded.claimed_at,
                expires_at = excluded.expires_at
            WHERE task_retro_claims.expires_at < ${now}
              AND task_retro_claims.user_id = ${uid}
          RETURNING task_id
        `),
      );
      return Boolean(claimed[0]?.task_id);
    },

    async releaseTaskRetroClaim(taskId: string) {
      const db = await getDb();
      await db
        .delete(taskRetroClaims)
        .where(and(eq(taskRetroClaims.userId, uid), eq(taskRetroClaims.taskId, taskId)));
    },

    async getRetroByTaskId(taskId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(taskRetros)
        .where(and(eq(taskRetros.userId, uid), eq(taskRetros.taskId, taskId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async getTaskCostFacts(taskId: string) {
      const db = await getDb();
      const [owned] = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(and(eq(tasks.userId, uid), eq(tasks.id, taskId)))
        .limit(1);
      if (!owned) return { taskCost: null, sessions: [], runs: [] };
      const [taskCost] = rowsFromExecute(
        await db.execute(sql`
          SELECT outcome, cost_usd, input_tokens, output_tokens, total_tokens, calls, models, roles, retry_count
          FROM busyboy_task_cost
          WHERE user_id = ${uid} AND task_id = ${taskId}
        `),
      );
      const sessions = rowsFromExecute(
        await db.execute(sql`
          SELECT session_kind, session_key, role, cost_usd, duration_seconds, calls, models
          FROM busyboy_session_cost
          WHERE user_id = ${uid} AND task_id = ${taskId}
          ORDER BY session_kind, session_key
        `),
      );
      const runs = rowsFromExecute(
        await db.execute(sql`
          SELECT role, status, stop_reason, duration_seconds, model
          FROM busyboy_agent_runs
          WHERE user_id = ${uid} AND task_id = ${taskId}
          ORDER BY started_at
        `),
      );
      return { taskCost: taskCost ?? null, sessions, runs };
    },

    async getMemory(memoryId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(memories)
        .where(and(eq(memories.userId, uid), eq(memories.id, memoryId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async listRetros(projectId?: string | null) {
      const db = await getDb();
      const filters = [eq(taskRetros.userId, uid)];
      if (projectId) filters.push(eq(taskRetros.projectId, projectId));
      return db
        .select()
        .from(taskRetros)
        .where(and(...filters))
        .orderBy(desc(taskRetros.createdAt));
    },

    async deleteMemory(memoryId: string) {
      const db = await getDb();
      const rows = await db
        .delete(memories)
        .where(and(eq(memories.userId, uid), eq(memories.id, memoryId)))
        .returning({ id: memories.id });
      return rows.length > 0;
    },

    async deleteTempMemoriesForTask(taskId: string) {
      const db = await getDb();
      const rows = await db
        .delete(memories)
        .where(
          and(
            eq(memories.userId, uid),
            eq(memories.scope, "temp"),
            eq(memories.taskId, taskId),
          ),
        )
        .returning({ id: memories.id });
      return rows.length;
    },

    async listMemories(scope?: MemoryScope, projectId?: string | null) {
      const db = await getDb();
      const filters = [eq(memories.userId, uid)];
      if (scope) filters.push(eq(memories.scope, scope));
      if (projectId) filters.push(eq(memories.projectId, projectId));
      return db
        .select()
        .from(memories)
        .where(and(...filters))
        .orderBy(asc(memories.createdAt), asc(memories.id));
    },

    async countProjectMemories() {
      const db = await getDb();
      return db
        .select({
          projectId: memories.projectId,
          count: sql<number>`count(*)::int`,
        })
        .from(memories)
        .where(and(eq(memories.userId, uid), eq(memories.scope, "project")))
        .groupBy(memories.projectId);
    },

    async listUsageLogs() {
      const db = await getDb();
      return db
        .select()
        .from(usageLogs)
        .where(eq(usageLogs.userId, uid))
        .orderBy(asc(usageLogs.createdAt));
    },

    async listGithubInstallations() {
      const db = await getDb();
      return db
        .select()
        .from(githubInstallations)
        .where(eq(githubInstallations.userId, uid))
        .orderBy(asc(githubInstallations.createdAt));
    },

    async getGithubInstallation(installationId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(githubInstallations)
        .where(
          and(
            eq(githubInstallations.userId, uid),
            eq(githubInstallations.installationId, installationId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async upsertGithubInstallation(input: {
      installationId: string;
      accountLogin: string;
      accountType: string;
      allowedRepos?: string[];
      writableRepos?: string[];
      githubUserId?: number | null;
      githubUserLogin?: string | null;
    }) {
      const db = await getDb();
      const existing = await this.getGithubInstallation(input.installationId);
      const now = new Date();
      const allowedRepos = input.allowedRepos ?? [];
      const writableRepos = input.writableRepos ?? [];
      const githubUserId = input.githubUserId ?? null;
      const githubUserLogin = input.githubUserLogin ?? null;
      if (existing) {
        const rows = await db
          .update(githubInstallations)
          .set({
            accountLogin: input.accountLogin,
            accountType: input.accountType,
            allowedRepos,
            writableRepos,
            githubUserId,
            githubUserLogin,
            updatedAt: now,
          })
          .where(
            and(
              eq(githubInstallations.userId, uid),
              eq(githubInstallations.installationId, input.installationId),
            ),
          )
          .returning();
        return rows[0] ?? existing;
      }
      const row = {
        id: newId(),
        userId: uid,
        installationId: input.installationId,
        accountLogin: input.accountLogin,
        accountType: input.accountType,
        allowedRepos,
        writableRepos,
        githubUserId,
        githubUserLogin,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(githubInstallations).values(row);
      return row;
    },

    async pruneGithubInstallationRepo(input: {
      installationId: string;
      fullName: string;
      removeAllowed: boolean;
    }) {
      const existing = await this.getGithubInstallation(input.installationId);
      if (!existing) return null;
      const target = input.fullName.trim().toLowerCase();
      const writableRepos = (existing.writableRepos ?? []).filter(
        (name) => name.trim().toLowerCase() !== target,
      );
      const allowedRepos = input.removeAllowed
        ? (existing.allowedRepos ?? []).filter(
            (name) => name.trim().toLowerCase() !== target,
          )
        : (existing.allowedRepos ?? []);
      const db = await getDb();
      const rows = await db
        .update(githubInstallations)
        .set({
          allowedRepos,
          writableRepos,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(githubInstallations.userId, uid),
            eq(githubInstallations.installationId, input.installationId),
          ),
        )
        .returning();
      return rows[0] ?? existing;
    },

    async deleteGithubInstallation(installationId: string) {
      const db = await getDb();
      const rows = await db
        .delete(githubInstallations)
        .where(
          and(
            eq(githubInstallations.userId, uid),
            eq(githubInstallations.installationId, installationId),
          ),
        )
        .returning({ id: githubInstallations.id });
      return rows.length > 0;
    },

    async listProjectMemoriesAfter(projectId: string, lastSeenAt: Date | null) {
      const db = await getDb();
      const filters = [
        eq(memories.userId, uid),
        eq(memories.scope, "project"),
        eq(memories.projectId, projectId),
      ];
      if (lastSeenAt) {
        filters.push(gt(memories.createdAt, lastSeenAt));
      }
      return db
        .select()
        .from(memories)
        .where(and(...filters))
        .orderBy(asc(memories.createdAt));
    },

    async getUserSettings() {
      const db = await getDb();
      const rows = await db
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, uid))
        .limit(1);
      return rows[0] ?? null;
    },

    async upsertUserSettings(input: {
      mainModel?: string | null;
      workerModel?: string | null;
      aiGatewayApiKeyEnc?: string | null;
      reminderMinutes?: number;
      timezone?: string | null;
      difficultyModels?: unknown;
    }) {
      const db = await getDb();
      await db
        .insert(user)
        .values({
          id: uid,
          name: uid,
          email: `${uid}@busyboy.invalid`,
          emailVerified: true,
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        .onConflictDoNothing();

      const existing = await db
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, uid))
        .limit(1);
      const current = existing[0];
      const nextMain =
        input.mainModel !== undefined ? input.mainModel : (current?.mainModel ?? null);
      const nextWorker =
        input.workerModel !== undefined
          ? input.workerModel
          : (current?.workerModel ?? null);
      const nextKeyEnc =
        input.aiGatewayApiKeyEnc !== undefined
          ? input.aiGatewayApiKeyEnc
          : (current?.aiGatewayApiKeyEnc ?? null);
      const nextReminder =
        input.reminderMinutes !== undefined
          ? input.reminderMinutes
          : (current?.reminderMinutes ?? 30);
      const nextTimezone =
        input.timezone !== undefined ? input.timezone : (current?.timezone ?? null);
      const nextDifficulty =
        input.difficultyModels !== undefined
          ? input.difficultyModels
          : (current?.difficultyModels ?? null);
      const updatedAt = new Date();

      await db
        .insert(userSettings)
        .values({
          userId: uid,
          mainModel: nextMain,
          workerModel: nextWorker,
          aiGatewayApiKeyEnc: nextKeyEnc,
          reminderMinutes: nextReminder,
          timezone: nextTimezone,
          difficultyModels: nextDifficulty,
          updatedAt,
        })
        .onConflictDoUpdate({
          target: userSettings.userId,
          set: {
            mainModel: nextMain,
            workerModel: nextWorker,
            aiGatewayApiKeyEnc: nextKeyEnc,
            reminderMinutes: nextReminder,
            timezone: nextTimezone,
            difficultyModels: nextDifficulty,
            updatedAt,
          },
        });

      return {
        userId: uid,
        mainModel: nextMain,
        workerModel: nextWorker,
        aiGatewayApiKeyEnc: nextKeyEnc,
        reminderMinutes: nextReminder,
        timezone: nextTimezone,
        difficultyModels: nextDifficulty,
        updatedAt,
      };
    },

    async listPushSubscriptions() {
      const db = await getDb();
      return db
        .select()
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, uid))
        .orderBy(asc(pushSubscriptions.createdAt));
    },

    async getPushSubscriptionByEndpoint(endpoint: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, uid),
            eq(pushSubscriptions.endpoint, endpoint),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async upsertPushSubscription(input: {
      endpoint: string;
      p256dh: string;
      auth: string;
      userAgent?: string | null;
      expirationTime?: Date | null;
    }) {
      const db = await getDb();
      // One browser endpoint belongs to one account. Claiming it moves the
      // binding off any previous account on a shared browser.
      await db
        .delete(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.endpoint, input.endpoint),
            ne(pushSubscriptions.userId, uid),
          ),
        );
      const existing = await db
        .select()
        .from(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, uid),
            eq(pushSubscriptions.endpoint, input.endpoint),
          ),
        )
        .limit(1);
      const now = new Date();
      if (existing[0]) {
        const rows = await db
          .update(pushSubscriptions)
          .set({
            p256dh: input.p256dh,
            auth: input.auth,
            userAgent: input.userAgent ?? existing[0].userAgent,
            expirationTime:
              input.expirationTime !== undefined
                ? input.expirationTime
                : existing[0].expirationTime,
            updatedAt: now,
          })
          .where(
            and(
              eq(pushSubscriptions.userId, uid),
              eq(pushSubscriptions.id, existing[0].id),
            ),
          )
          .returning();
        return rows[0] ?? existing[0];
      }
      const row = {
        id: newId(),
        userId: uid,
        endpoint: input.endpoint,
        p256dh: input.p256dh,
        auth: input.auth,
        userAgent: input.userAgent ?? null,
        expirationTime: input.expirationTime ?? null,
        lastSuccessAt: null,
        failureCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(pushSubscriptions).values(row);
      return row;
    },

    async markPushSubscriptionSuccess(id: string) {
      const db = await getDb();
      const now = new Date();
      await db
        .update(pushSubscriptions)
        .set({
          lastSuccessAt: now,
          failureCount: 0,
          updatedAt: now,
        })
        .where(and(eq(pushSubscriptions.userId, uid), eq(pushSubscriptions.id, id)));
    },

    async markPushSubscriptionFailure(id: string) {
      const db = await getDb();
      await db
        .update(pushSubscriptions)
        .set({
          failureCount: sql`${pushSubscriptions.failureCount} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(pushSubscriptions.userId, uid), eq(pushSubscriptions.id, id)));
    },

    async countNeedsYouItems() {
      const db = await getDb();
      const [taskRows, actionRows, planRows] = await Promise.all([
        db
          .select({ id: tasks.id, status: tasks.status })
          .from(tasks)
          .where(eq(tasks.userId, uid)),
        db
          .select({ id: connectorActions.id })
          .from(connectorActions)
          .where(
            and(eq(connectorActions.userId, uid), eq(connectorActions.status, "needs_you")),
          ),
        db
          .select({ id: projectPlans.id })
          .from(projectPlans)
          .where(and(eq(projectPlans.userId, uid), eq(projectPlans.status, "needs_you"))),
      ]);
      const taskCount = taskRows.filter(
        (row) => row.status === "needs_you" || row.status === "ready_for_review",
      ).length;
      return taskCount + actionRows.length + planRows.length;
    },

    async deletePushSubscription(endpoint: string) {
      const db = await getDb();
      const rows = await db
        .delete(pushSubscriptions)
        .where(
          and(
            eq(pushSubscriptions.userId, uid),
            eq(pushSubscriptions.endpoint, endpoint),
          ),
        )
        .returning({ id: pushSubscriptions.id });
      return rows.length > 0;
    },

    async deletePushSubscriptionById(id: string) {
      const db = await getDb();
      const rows = await db
        .delete(pushSubscriptions)
        .where(and(eq(pushSubscriptions.userId, uid), eq(pushSubscriptions.id, id)))
        .returning({ id: pushSubscriptions.id });
      return rows.length > 0;
    },

    async insertNotifyEvent(input: {
      type: string;
      title: string;
      body: string;
      url: string;
      taskId?: string | null;
      projectId?: string | null;
      projectPlanId?: string | null;
      connectorActionId?: string | null;
      messageId?: string | null;
      dedupeKey?: string | null;
      reminderDueAt?: Date | null;
    }) {
      const db = await getDb();
      if (input.dedupeKey) {
        const existing = await db
          .select()
          .from(notifyEvents)
          .where(
            and(
              eq(notifyEvents.userId, uid),
              eq(notifyEvents.dedupeKey, input.dedupeKey),
            ),
          )
          .limit(1);
        if (existing[0]) return { row: existing[0], inserted: false };
      }
      const row = {
        id: newId(),
        userId: uid,
        type: input.type,
        title: input.title,
        body: input.body,
        url: input.url,
        taskId: input.taskId ?? null,
        projectId: input.projectId ?? null,
        projectPlanId: input.projectPlanId ?? null,
        connectorActionId: input.connectorActionId ?? null,
        messageId: input.messageId ?? null,
        dedupeKey: input.dedupeKey ?? null,
        reminderDueAt: input.reminderDueAt ?? null,
        reminderSentAt: null,
        answeredAt: null,
        createdAt: new Date(),
      };
      await db.insert(notifyEvents).values(row);
      return { row, inserted: true };
    },

    async listUnansweredNotifyEvents() {
      const db = await getDb();
      return db
        .select()
        .from(notifyEvents)
        .where(and(eq(notifyEvents.userId, uid), isNull(notifyEvents.answeredAt)))
        .orderBy(asc(notifyEvents.createdAt));
    },

    async markNotifyEventsAnswered(input: {
      taskId?: string | null;
      connectorActionId?: string | null;
      projectPlanId?: string | null;
      messageId?: string | null;
    }) {
      const db = await getDb();
      const filters = [
        eq(notifyEvents.userId, uid),
        isNull(notifyEvents.answeredAt),
      ];
      if (input.taskId) filters.push(eq(notifyEvents.taskId, input.taskId));
      if (input.connectorActionId) {
        filters.push(eq(notifyEvents.connectorActionId, input.connectorActionId));
      }
      if (input.projectPlanId) {
        filters.push(eq(notifyEvents.projectPlanId, input.projectPlanId));
      }
      if (input.messageId) {
        filters.push(eq(notifyEvents.messageId, input.messageId));
      }
      if (
        !input.taskId &&
        !input.connectorActionId &&
        !input.projectPlanId &&
        !input.messageId
      ) {
        return 0;
      }
      const rows = await db
        .update(notifyEvents)
        .set({
          answeredAt: new Date(),
          dedupeKey: sql`CASE
            WHEN ${notifyEvents.dedupeKey} IS NULL THEN NULL
            ELSE ${notifyEvents.dedupeKey} || ':answered:' || ${notifyEvents.id}
          END`,
        })
        .where(and(...filters))
        .returning({ id: notifyEvents.id });
      return rows.length;
    },

    async markNotifyReminderSent(eventId: string) {
      const db = await getDb();
      const rows = await db
        .update(notifyEvents)
        .set({ reminderSentAt: new Date() })
        .where(
          and(
            eq(notifyEvents.userId, uid),
            eq(notifyEvents.id, eventId),
            isNull(notifyEvents.reminderSentAt),
            isNull(notifyEvents.answeredAt),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    async listConnectorConnections() {
      const db = await getDb();
      return db
        .select()
        .from(connectorConnections)
        .where(eq(connectorConnections.userId, uid))
        .orderBy(asc(connectorConnections.createdAt));
    },

    async getConnectorConnection(connectorId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(connectorConnections)
        .where(
          and(
            eq(connectorConnections.userId, uid),
            eq(connectorConnections.connectorId, connectorId),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async upsertConnectorConnection(input: {
      connectorId: string;
      accountName: string;
      accountId?: string | null;
      accessTokenEnc: string;
      refreshTokenEnc?: string | null;
      tokenExpiresAt?: Date | null;
      scopes?: string | null;
      status?: string;
      clientId?: string | null;
      rotateGeneration?: boolean;
    }) {
      const db = await getDb();
      const existing = await this.getConnectorConnection(input.connectorId);
      const now = new Date();
      if (existing && input.rotateGeneration) {
        await this.expirePendingConnectorActions(input.connectorId);
      }
      if (existing) {
        const rows = await db
          .update(connectorConnections)
          .set({
            accountName: input.accountName,
            accountId: input.rotateGeneration
              ? (input.accountId ?? null)
              : (input.accountId ?? existing.accountId),
            accessTokenEnc: input.accessTokenEnc,
            refreshTokenEnc:
              input.refreshTokenEnc !== undefined
                ? input.refreshTokenEnc
                : existing.refreshTokenEnc,
            tokenExpiresAt:
              input.tokenExpiresAt !== undefined
                ? input.tokenExpiresAt
                : existing.tokenExpiresAt,
            scopes: input.scopes !== undefined ? input.scopes : existing.scopes,
            status: input.status ?? "connected",
            clientId: input.clientId !== undefined ? input.clientId : existing.clientId,
            generation: input.rotateGeneration ? existing.generation + 1 : existing.generation,
            updatedAt: now,
          })
          .where(
            and(
              eq(connectorConnections.userId, uid),
              eq(connectorConnections.connectorId, input.connectorId),
            ),
          )
          .returning();
        return rows[0] ?? existing;
      }
      const row = {
        id: newId(),
        userId: uid,
        connectorId: input.connectorId,
        accountName: input.accountName,
        accountId: input.accountId ?? null,
        accessTokenEnc: input.accessTokenEnc,
        refreshTokenEnc: input.refreshTokenEnc ?? null,
        tokenExpiresAt: input.tokenExpiresAt ?? null,
        scopes: input.scopes ?? null,
        status: input.status ?? "connected",
        clientId: input.clientId ?? null,
        generation: 1,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(connectorConnections).values(row);
      return row;
    },

    async updateConnectorTokensIfGeneration(input: {
      connectorId: string;
      connectionId: string;
      generation: number;
      accessTokenEnc: string;
      refreshTokenEnc?: string | null;
      tokenExpiresAt?: Date | null;
      scopes?: string | null;
      clientId?: string | null;
    }) {
      const db = await getDb();
      const rows = await db
        .update(connectorConnections)
        .set({
          accessTokenEnc: input.accessTokenEnc,
          refreshTokenEnc:
            input.refreshTokenEnc !== undefined
              ? input.refreshTokenEnc
              : undefined,
          tokenExpiresAt:
            input.tokenExpiresAt !== undefined ? input.tokenExpiresAt : undefined,
          scopes: input.scopes !== undefined ? input.scopes : undefined,
          clientId: input.clientId !== undefined ? input.clientId : undefined,
          status: "connected",
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(connectorConnections.userId, uid),
            eq(connectorConnections.connectorId, input.connectorId),
            eq(connectorConnections.id, input.connectionId),
            eq(connectorConnections.generation, input.generation),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    async markConnectorNeedsReconnect(connectorId: string) {
      const db = await getDb();
      const rows = await db
        .update(connectorConnections)
        .set({ status: "needs_reconnect", updatedAt: new Date() })
        .where(
          and(
            eq(connectorConnections.userId, uid),
            eq(connectorConnections.connectorId, connectorId),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    async expirePendingConnectorActions(connectorId: string) {
      const db = await getDb();
      const rows = await db
        .update(connectorActions)
        .set({ status: "expired", updatedAt: new Date() })
        .where(
          and(
            eq(connectorActions.userId, uid),
            eq(connectorActions.connectorId, connectorId),
            inArray(connectorActions.status, ["needs_you", "held", "approved"]),
          ),
        )
        .returning({ id: connectorActions.id });
      return rows.length;
    },

    async deleteConnectorConnection(connectorId: string) {
      await this.expirePendingConnectorActions(connectorId);
      const db = await getDb();
      const rows = await db
        .delete(connectorConnections)
        .where(
          and(
            eq(connectorConnections.userId, uid),
            eq(connectorConnections.connectorId, connectorId),
          ),
        )
        .returning({ id: connectorConnections.id });
      return rows.length > 0;
    },

    async insertConnectorOauthPending(input: {
      connectorId: string;
      state: string;
      codeVerifierEnc: string;
      redirectUri: string;
      expiresAt: Date;
    }) {
      const db = await getDb();
      const row = {
        id: newId(),
        userId: uid,
        connectorId: input.connectorId,
        state: input.state,
        codeVerifierEnc: input.codeVerifierEnc,
        redirectUri: input.redirectUri,
        expiresAt: input.expiresAt,
        createdAt: new Date(),
      };
      await db.insert(connectorOauthPending).values(row);
      return row;
    },

    async getConnectorOauthPending(state: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(connectorOauthPending)
        .where(
          and(
            eq(connectorOauthPending.userId, uid),
            eq(connectorOauthPending.state, state),
          ),
        )
        .limit(1);
      return rows[0] ?? null;
    },

    async deleteConnectorOauthPending(state: string) {
      const db = await getDb();
      await db
        .delete(connectorOauthPending)
        .where(
          and(
            eq(connectorOauthPending.userId, uid),
            eq(connectorOauthPending.state, state),
          ),
        );
    },

    async insertConnectorAction(input: {
      connectorId: string;
      toolName: string;
      args: Record<string, unknown>;
      argsHash: string;
      connectionId: string;
      connectionGeneration: number;
      accountId?: string | null;
      summary: string;
      status?: string;
    }) {
      const db = await getDb();
      const now = new Date();
      const row = {
        id: newId(),
        userId: uid,
        connectorId: input.connectorId,
        toolName: input.toolName,
        args: input.args,
        argsHash: input.argsHash,
        connectionId: input.connectionId,
        connectionGeneration: input.connectionGeneration,
        accountId: input.accountId ?? null,
        summary: input.summary,
        status: input.status ?? "needs_you",
        result: null,
        createdAt: now,
        updatedAt: now,
      };
      await db.insert(connectorActions).values(row);
      return row;
    },

    async getConnectorAction(actionId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(connectorActions)
        .where(and(eq(connectorActions.userId, uid), eq(connectorActions.id, actionId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async listPendingConnectorActions() {
      const db = await getDb();
      return db
        .select()
        .from(connectorActions)
        .where(
          and(eq(connectorActions.userId, uid), eq(connectorActions.status, "needs_you")),
        )
        .orderBy(asc(connectorActions.createdAt));
    },

    async updateConnectorAction(
      actionId: string,
      patch: Partial<{ status: string; result: string | null }>,
    ) {
      const db = await getDb();
      const rows = await db
        .update(connectorActions)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(connectorActions.userId, uid), eq(connectorActions.id, actionId)))
        .returning();
      return rows[0] ?? null;
    },

    async claimConnectorAction(actionId: string) {
      const db = await getDb();
      const rows = await db
        .update(connectorActions)
        .set({ status: "approved", updatedAt: new Date() })
        .where(
          and(
            eq(connectorActions.userId, uid),
            eq(connectorActions.id, actionId),
            eq(connectorActions.status, "needs_you"),
          ),
        )
        .returning();
      return rows[0] ?? null;
    },

    async listRunners() {
      const db = await getDb();
      return db
        .select()
        .from(runner)
        .where(eq(runner.userId, uid))
        .orderBy(asc(runner.createdAt));
    },

    async getRunner(runnerId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(runner)
        .where(and(eq(runner.userId, uid), eq(runner.id, runnerId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async upsertRunner(input: {
      id: string;
      kind: RunnerKind;
      name: string;
      lastHeartbeatAt?: Date | null;
      capabilities?: RunnerCapabilities;
    }) {
      const db = await getDb();
      const now = new Date();
      const row = {
        id: input.id,
        userId: uid,
        kind: input.kind,
        name: input.name,
        lastHeartbeatAt: input.lastHeartbeatAt ?? now,
        capabilities: input.capabilities ?? {},
        createdAt: now,
        updatedAt: now,
      };
      const rows = await db
        .insert(runner)
        .values(row)
        .onConflictDoUpdate({
          target: runner.id,
          set: {
            kind: input.kind,
            name: input.name,
            lastHeartbeatAt: input.lastHeartbeatAt ?? now,
            ...(input.capabilities ? { capabilities: input.capabilities } : {}),
            updatedAt: now,
          },
        })
        .returning();
      const saved = rows[0];
      if (!saved || saved.userId !== uid) {
        throw new Error("Runner upsert failed");
      }
      return saved;
    },

    async heartbeatRunner(
      runnerId: string,
      patch: {
        lastHeartbeatAt?: Date;
        capabilities?: RunnerCapabilities;
      } = {},
    ) {
      const db = await getDb();
      const now = patch.lastHeartbeatAt ?? new Date();
      const rows = await db
        .update(runner)
        .set({
          lastHeartbeatAt: now,
          ...(patch.capabilities ? { capabilities: patch.capabilities } : {}),
          updatedAt: now,
        })
        .where(and(eq(runner.userId, uid), eq(runner.id, runnerId)))
        .returning();
      return rows[0] ?? null;
    },

    async acquireTaskLease(input: {
      taskId: string;
      runnerId: string;
      ttlMs: number;
      now?: Date;
    }) {
      const db = await getDb();
      const now = input.now ?? new Date();
      const expiresAt = new Date(now.getTime() + input.ttlMs);
      const rows = await db
        .update(tasks)
        .set({
          leasedBy: input.runnerId,
          leaseExpiresAt: expiresAt,
          attempt: sql`${tasks.attempt} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.id, input.taskId),
            or(
              isNull(tasks.leasedBy),
              isNull(tasks.leaseExpiresAt),
              lt(tasks.leaseExpiresAt, now),
            ),
          ),
        )
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async renewTaskLease(input: {
      taskId: string;
      runnerId: string;
      attempt: number;
      ttlMs: number;
      now?: Date;
    }) {
      const db = await getDb();
      const now = input.now ?? new Date();
      const expiresAt = new Date(now.getTime() + input.ttlMs);
      const rows = await db
        .update(tasks)
        .set({
          leaseExpiresAt: expiresAt,
          updatedAt: now,
        })
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.id, input.taskId),
            eq(tasks.leasedBy, input.runnerId),
            eq(tasks.attempt, input.attempt),
            gt(tasks.leaseExpiresAt, now),
          ),
        )
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async expireTaskLease(input: { taskId: string; now?: Date }) {
      const db = await getDb();
      const now = input.now ?? new Date();
      const rows = await db
        .update(tasks)
        .set({
          leasedBy: null,
          leaseExpiresAt: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.id, input.taskId),
            or(isNull(tasks.leaseExpiresAt), lt(tasks.leaseExpiresAt, now)),
          ),
        )
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async releaseTaskLease(input: {
      taskId: string;
      runnerId: string;
      attempt: number;
    }) {
      const db = await getDb();
      const rows = await db
        .update(tasks)
        .set({
          leasedBy: null,
          leaseExpiresAt: null,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(tasks.userId, uid),
            eq(tasks.id, input.taskId),
            eq(tasks.leasedBy, input.runnerId),
            eq(tasks.attempt, input.attempt),
          ),
        )
        .returning();
      return rows[0] ? hydrateTask(rows[0]) : null;
    },

    async insertTaskCheck(input: {
      id?: string;
      taskId: string;
      text: string;
      kind: TaskCheckKind;
      status: TaskCheckStatus;
      checkedAt?: Date | null;
      howChecked?: string | null;
      failure?: string | null;
      evidence?: TaskCheckEvidenceRef[];
      sessionId?: string | null;
      stepId?: string | null;
      editRequest?: string | null;
    }) {
      const db = await getDb();
      const rows = await db
        .insert(taskChecks)
        .values({
          id: input.id ?? newId(),
          userId: uid,
          taskId: input.taskId,
          text: input.text,
          kind: input.kind,
          status: input.status,
          checkedAt: input.checkedAt ?? null,
          howChecked: input.howChecked ?? null,
          failure: input.failure ?? null,
          evidence: input.evidence ?? [],
          sessionId: input.sessionId ?? null,
          stepId: input.stepId ?? null,
          editRequest: input.editRequest ?? null,
        })
        .returning();
      return rows[0] ?? null;
    },

    async listTaskChecks(taskId: string) {
      const db = await getDb();
      return db
        .select()
        .from(taskChecks)
        .where(and(eq(taskChecks.userId, uid), eq(taskChecks.taskId, taskId)))
        .orderBy(asc(taskChecks.createdAt));
    },

    async getTaskCheck(checkId: string) {
      const db = await getDb();
      const rows = await db
        .select()
        .from(taskChecks)
        .where(and(eq(taskChecks.userId, uid), eq(taskChecks.id, checkId)))
        .limit(1);
      return rows[0] ?? null;
    },

    async updateTaskCheck(
      checkId: string,
      patch: Partial<{
        text: string;
        kind: TaskCheckKind;
        status: TaskCheckStatus;
        checkedAt: Date | null;
        howChecked: string | null;
        failure: string | null;
        evidence: TaskCheckEvidenceRef[];
        sessionId: string | null;
        stepId: string | null;
        editRequest: string | null;
      }>,
    ) {
      const db = await getDb();
      const rows = await db
        .update(taskChecks)
        .set({ ...patch, updatedAt: new Date() })
        .where(and(eq(taskChecks.userId, uid), eq(taskChecks.id, checkId)))
        .returning();
      return rows[0] ?? null;
    },
  };
}

export async function cleanupExpiredTempMemories(): Promise<number> {
  const db = await getDb();
  const now = new Date();
  const deleted = await db
    .delete(memories)
    .where(
      and(
        eq(memories.scope, "temp"),
        or(lt(memories.expiresAt, now), isNull(memories.expiresAt)),
      ),
    )
    .returning({ id: memories.id });
  return deleted.length;
}

export type ScopedDb = ReturnType<typeof createScopedDb>;
