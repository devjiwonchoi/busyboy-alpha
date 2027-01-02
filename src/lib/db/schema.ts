import {
  bigint,
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { TaskPriority, TaskStatus } from "../task-model";
import type { TaskResearchBrief } from "../research-brief";
import type { TaskCodingSession } from "../task-coding-sessions";

export type NeedsYouActionKind =
  | "reconnect_github"
  | "add_env_var"
  | "switch_runner"
  | "approve_scope"
  | "add_gateway_key"
  | "custom";

export type NeedsYouAttempt = {
  what: string;
  outcome: string;
  at: string;
};

export type NeedsYouAction = {
  label: string;
  kind: NeedsYouActionKind;
  payload: Record<string, unknown>;
  reason: string;
  attempts: NeedsYouAttempt[];
};

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const projects = pgTable(
  "projects",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("workspace"),
    status: text("status").notNull().default("active"),
    goal: text("goal"),
    completionCriterion: text("completion_criterion"),
    nextStep: text("next_step"),
    agentId: text("agent_id"),
    repoFullName: text("repo_full_name"),
    typedRequest: text("typed_request"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("projects_user_id_idx").on(table.userId),
    uniqueIndex("projects_user_name_idx").on(table.userId, table.name),
  ],
);

export const agents = pgTable(
  "agents",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    projectId: text("project_id"),
    status: text("status").notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (table) => [
    index("agents_user_id_idx").on(table.userId),
    index("agents_project_id_idx").on(table.projectId),
  ],
);

export const milestones = pgTable(
  "milestones",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    projectId: text("project_id").notNull(),
    title: text("title").notNull(),
    completionCriterion: text("completion_criterion").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("milestones_user_id_idx").on(table.userId),
    index("milestones_project_id_idx").on(table.projectId),
  ],
);

export const projectPlans = pgTable(
  "project_plans",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    projectId: text("project_id").notNull(),
    status: text("status").notNull().default("needs_you"),
    goal: text("goal").notNull(),
    completionCriterion: text("completion_criterion").notNull(),
    milestones: jsonb("milestones").$type<ProjectPlanMilestone[]>().notNull(),
    reviewHash: text("review_hash"),
    approvedHash: text("approved_hash"),
    approvedSnapshot: jsonb("approved_snapshot").$type<ProjectPlanMilestone[] | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("project_plans_user_id_idx").on(table.userId),
    index("project_plans_project_id_idx").on(table.projectId),
  ],
);

export const agentHandoffs = pgTable(
  "agent_handoffs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    fromAgentId: text("from_agent_id").notNull(),
    toAgentId: text("to_agent_id").notNull(),
    fromProjectId: text("from_project_id"),
    toProjectId: text("to_project_id"),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("agent_handoffs_user_id_idx").on(table.userId),
    index("agent_handoffs_to_agent_idx").on(table.toAgentId),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    projectId: text("project_id"),
    milestoneId: text("milestone_id"),
    parentTaskId: text("parent_task_id"),
    refNumber: integer("ref_number").notNull(),
    intention: text("intention").notNull(),
    endState: text("end_state").notNull(),
    steps: jsonb("steps").$type<string[]>().notNull(),
    priority: text("priority").$type<TaskPriority>().notNull().default("medium"),
    status: text("status").$type<TaskStatus>().notNull(),
    editRequested: boolean("edit_requested").notNull().default(false),
    result: text("result"),
    currentStep: integer("current_step").notNull().default(0),
    lastSeenMemoryAt: timestamp("last_seen_memory_at", { withTimezone: true }),
    tokensUsed: integer("tokens_used").notNull().default(0),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    repoFullName: text("repo_full_name"),
    loopPhase: text("loop_phase"),
    researchBrief: jsonb("research_brief").$type<TaskResearchBrief | null>(),
    prUrl: text("pr_url"),
    prNumber: integer("pr_number"),
    headBranch: text("head_branch"),
    ciState: text("ci_state"),
    prDraft: boolean("pr_draft").notNull().default(false),
    loopAttempt: integer("loop_attempt").notNull().default(0),
    loopError: text("loop_error"),
    typedRequest: text("typed_request"),
    approvedHash: text("approved_hash"),
    leasedBy: text("leased_by"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    attempt: integer("attempt").notNull().default(0),
    headCommit: text("head_commit"),
    lastProgressAt: timestamp("last_progress_at", { withTimezone: true }),
    workflowRunId: text("workflow_run_id"),
    recoveryAttempt: integer("recovery_attempt").notNull().default(0),
    recoveryActive: boolean("recovery_active").notNull().default(false),
    recoveryStartedAt: timestamp("recovery_started_at", { withTimezone: true }),
    recoveryStrategy: text("recovery_strategy"),
    preferredRunner: text("preferred_runner"),
    recoveryWorkerModel: text("recovery_worker_model"),
    recoveryFreshSandbox: boolean("recovery_fresh_sandbox").notNull().default(false),
    needsYouAction: jsonb("needs_you_action").$type<NeedsYouAction | null>(),
    shortTitle: text("short_title"),
    prState: text("pr_state"),
    codingSessions: jsonb("coding_sessions").$type<TaskCodingSession[] | null>(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("tasks_user_id_idx").on(table.userId),
    index("tasks_user_status_idx").on(table.userId, table.status),
    index("tasks_project_id_idx").on(table.projectId),
    index("tasks_milestone_id_idx").on(table.milestoneId),
    index("tasks_parent_task_id_idx").on(table.parentTaskId),
    index("tasks_pr_url_idx").on(table.prUrl),
    uniqueIndex("tasks_user_ref_idx").on(table.userId, table.refNumber),
  ],
);

export type TaskStepStatus = "pending" | "running" | "done" | "stalled" | "failed";
export type TaskProgressCheckStatus = "pending" | "pass" | "fail";
export type TaskProgressCheckChecker = "auto" | "human";

export const taskSteps = pgTable(
  "task_steps",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    taskId: text("task_id").notNull(),
    sortOrder: integer("sort_order").notNull(),
    title: text("title").notNull(),
    status: text("status").$type<TaskStepStatus>().notNull(),
    recoveryNote: text("recovery_note"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("task_steps_user_task_idx").on(table.userId, table.taskId),
    uniqueIndex("task_steps_task_order_idx").on(table.taskId, table.sortOrder),
  ],
);

export const runner = pgTable(
  "runner",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind").$type<RunnerKind>().notNull(),
    name: text("name").notNull(),
    lastHeartbeatAt: timestamp("last_heartbeat_at", { withTimezone: true }),
    capabilities: jsonb("capabilities").$type<RunnerCapabilities>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("runner_user_id_idx").on(table.userId),
    uniqueIndex("runner_user_kind_name_idx").on(table.userId, table.kind, table.name),
  ],
);

export const githubInstallations = pgTable(
  "github_installations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    installationId: text("installation_id").notNull(),
    accountLogin: text("account_login").notNull(),
    accountType: text("account_type").notNull(),
    allowedRepos: jsonb("allowed_repos").$type<string[]>().notNull().default([]),
    writableRepos: jsonb("writable_repos").$type<string[]>().notNull().default([]),
    githubUserId: bigint("github_user_id", { mode: "number" }),
    githubUserLogin: text("github_user_login"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("github_installations_user_id_idx").on(table.userId),
    uniqueIndex("github_installations_user_installation_idx").on(
      table.userId,
      table.installationId,
    ),
  ],
);

export const attachments = pgTable(
  "attachments",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    messageId: text("message_id"),
    taskId: text("task_id"),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    kind: text("kind").notNull(),
    purpose: text("purpose").notNull().default("upload"),
    storageKey: text("storage_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("attachments_user_id_idx").on(table.userId),
    index("attachments_message_id_idx").on(table.messageId),
    index("attachments_task_id_idx").on(table.taskId),
    uniqueIndex("attachments_storage_key_idx").on(table.storageKey),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    seq: bigint("seq", { mode: "number" }).notNull(),
    role: text("role").notNull(),
    kind: text("kind").notNull(),
    content: text("content").notNull(),
    taskId: text("task_id"),
    projectId: text("project_id"),
    thread: text("thread").notNull().default("main"),
    payload: jsonb("payload").$type<Record<string, unknown> | null>(),
    tainted: boolean("tainted").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("messages_user_id_idx").on(table.userId),
    index("messages_user_seq_idx").on(table.userId, table.seq),
    index("messages_project_id_idx").on(table.projectId),
  ],
);

export type TaskCheckKind = "human" | "auto";
export type TaskCheckStatus =
  | "pending"
  | "running"
  | "passed"
  | "failed"
  | "changes_requested";

export type TaskCheckEvidenceRef = {
  artifactId?: string;
  sessionId?: string;
  kind: "screenshot" | "output" | "log" | "file";
  text?: string;
  caption?: string;
};

export type StepSessionEvent =
  | { type: "message"; role: string; content: string }
  | { type: "command"; command: string; output: string; exitCode: number | null }
  | { type: "edit"; path: string; additions?: number; deletions?: number }
  | { type: "commit"; sha: string; message: string | null }
  | { type: "artifact"; artifactIds: string[] }
  | { type: "file"; artifactId: string };

export type StepSessionThread = {
  messages: Array<{ role: string; content: string }>;
  toolCalls: unknown[];
  commands: Array<{ command: string; output: string; exitCode: number | null }>;
  fileEdits: Array<{
    path: string;
    action?: string;
    additions?: number;
    deletions?: number;
  }>;
  commitSha: string | null;
  commitMessage: string | null;
  events?: StepSessionEvent[];
};

export const taskChecks = pgTable(
  "task_checks",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    taskId: text("task_id").notNull(),
    text: text("text").notNull(),
    kind: text("kind").$type<TaskCheckKind>().notNull(),
    status: text("status").$type<TaskCheckStatus>().notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    howChecked: text("how_checked"),
    failure: text("failure"),
    evidence: jsonb("evidence").$type<TaskCheckEvidenceRef[]>().notNull().default([]),
    sessionId: text("session_id"),
    stepId: text("step_id"),
    editRequest: text("edit_request"),
    sortOrder: integer("sort_order"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("task_checks_user_id_idx").on(table.userId),
    index("task_checks_task_id_idx").on(table.taskId),
    index("task_checks_session_id_idx").on(table.sessionId),
  ],
);

export const taskEvents = pgTable(
  "task_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    seq: bigint("seq", { mode: "number" }).notNull(),
    taskId: text("task_id").notNull(),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("task_events_user_id_idx").on(table.userId),
    index("task_events_user_seq_idx").on(table.userId, table.seq),
    index("task_events_task_id_idx").on(table.taskId),
  ],
);

export const taskRetros = pgTable(
  "task_retros",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    taskId: text("task_id").notNull(),
    projectId: text("project_id"),
    prUrl: text("pr_url"),
    prNumber: integer("pr_number"),
    repoFullName: text("repo_full_name"),
    outcome: text("outcome").notNull(),
    wentWell: text("went_well").notNull(),
    rememberNext: text("remember_next").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("task_retros_user_id_idx").on(table.userId),
    index("task_retros_task_id_idx").on(table.taskId),
    index("task_retros_project_id_idx").on(table.projectId),
    uniqueIndex("task_retros_task_id_uidx").on(table.taskId),
  ],
);

export const taskRetroClaims = pgTable(
  "task_retro_claims",
  {
    taskId: text("task_id").primaryKey(),
    userId: text("user_id").notNull(),
    claimedAt: timestamp("claimed_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("task_retro_claims_user_id_idx").on(table.userId),
    index("task_retro_claims_expires_at_idx").on(table.expiresAt),
  ],
);

export const memories = pgTable(
  "memories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    scope: text("scope").notNull(),
    projectId: text("project_id"),
    agentId: text("agent_id"),
    taskId: text("task_id"),
    kind: text("kind").notNull().default("note"),
    writer: text("writer").notNull().default("main"),
    content: text("content").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("memories_user_id_idx").on(table.userId),
    index("memories_user_scope_idx").on(table.userId, table.scope),
    index("memories_project_id_idx").on(table.projectId),
    index("memories_task_id_idx").on(table.taskId),
  ],
);

export const streamMeta = pgTable("stream_meta", {
  id: text("id").primaryKey(),
  nextSeq: bigint("next_seq", { mode: "number" }).notNull(),
});

export const agentRuns = pgTable(
  "agent_runs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    taskId: text("task_id"),
    role: text("role").notNull(),
    attempt: integer("attempt").notNull().default(0),
    model: text("model"),
    status: text("status").notNull(),
    stopReason: text("stop_reason"),
    error: text("error"),
    context: jsonb("context").$type<Record<string, unknown> | null>(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (table) => [
    index("agent_runs_user_id_idx").on(table.userId),
    index("agent_runs_task_id_idx").on(table.taskId),
    index("agent_runs_user_started_idx").on(table.userId, table.startedAt),
  ],
);

export const agentRunEvents = pgTable(
  "agent_run_events",
  {
    id: text("id").primaryKey(),
    runId: text("run_id").notNull(),
    userId: text("user_id").notNull(),
    seq: integer("seq").notNull(),
    kind: text("kind").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("agent_run_events_run_id_idx").on(table.runId),
    index("agent_run_events_user_id_idx").on(table.userId),
    uniqueIndex("agent_run_events_run_seq_idx").on(table.runId, table.seq),
  ],
);

export const usageLogs = pgTable(
  "usage_logs",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    taskId: text("task_id"),
    role: text("role").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    costUsd: doublePrecision("cost_usd").notNull().default(0),
    creditSource: text("credit_source").notNull().default("shared"),
    requestedModel: text("requested_model"),
    generationId: text("generation_id"),
    autoTier: text("auto_tier"),
    routing: jsonb("routing"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("usage_logs_user_id_idx").on(table.userId),
    index("usage_logs_user_created_idx").on(table.userId, table.createdAt),
    index("usage_logs_task_id_idx").on(table.taskId),
    uniqueIndex("usage_logs_generation_id_uidx")
      .on(table.generationId)
      .where(sql`${table.generationId} is not null`),
  ],
);

export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  mainModel: text("main_model"),
  workerModel: text("worker_model"),
  aiGatewayApiKeyEnc: text("ai_gateway_api_key_enc"),
  reminderMinutes: integer("reminder_minutes").notNull().default(30),
  timezone: text("timezone"),
  sharedCreditCapUsd: doublePrecision("shared_credit_cap_usd"),
  difficultyModels: jsonb("difficulty_models"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ownerGatewayBudget = pgTable("owner_gateway_budget", {
  id: text("id").primaryKey(),
  spentUsd: doublePrecision("spent_usd").notNull().default(0),
  reservedUsd: doublePrecision("reserved_usd").notNull().default(0),
  recordedUsd: doublePrecision("recorded_usd").notNull().default(0),
  gatewayDeltaUsd: doublePrecision("gateway_delta_usd").notNull().default(0),
  baselineTotalUsed: doublePrecision("baseline_total_used"),
  gatewayTotalUsed: doublePrecision("gateway_total_used"),
  capUsd: doublePrecision("cap_usd").notNull().default(300),
  alertThresholdUsd: doublePrecision("alert_threshold_usd").notNull().default(100),
  alertUsdClaimedAt: timestamp("alert_usd_claimed_at", { withTimezone: true }),
  alertUsdSentAt: timestamp("alert_usd_sent_at", { withTimezone: true }),
  alertCapClaimedAt: timestamp("alert_cap_claimed_at", { withTimezone: true }),
  alertCapSentAt: timestamp("alert_cap_sent_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const ownerGatewayReservations = pgTable(
  "owner_gateway_reservations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().default(""),
    reservedUsd: doublePrecision("reserved_usd").notNull(),
    appliesUserCap: boolean("applies_user_cap").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("owner_gateway_reservations_expires_at_idx").on(table.expiresAt)],
);

export const ownerGatewayUserBudget = pgTable("owner_gateway_user_budget", {
  userId: text("user_id").primaryKey(),
  spentUsd: doublePrecision("spent_usd").notNull().default(0),
  reservedUsd: doublePrecision("reserved_usd").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    expirationTime: timestamp("expiration_time", { withTimezone: true }),
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),
    failureCount: integer("failure_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("push_subscriptions_user_id_idx").on(table.userId),
    uniqueIndex("push_subscriptions_endpoint_idx").on(table.endpoint),
  ],
);

export const notifyEvents = pgTable(
  "notify_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    url: text("url").notNull(),
    taskId: text("task_id"),
    projectId: text("project_id"),
    projectPlanId: text("project_plan_id"),
    connectorActionId: text("connector_action_id"),
    messageId: text("message_id"),
    dedupeKey: text("dedupe_key"),
    reminderDueAt: timestamp("reminder_due_at", { withTimezone: true }),
    reminderSentAt: timestamp("reminder_sent_at", { withTimezone: true }),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("notify_events_user_id_idx").on(table.userId),
    index("notify_events_reminder_due_idx").on(table.reminderDueAt),
    uniqueIndex("notify_events_user_dedupe_idx").on(table.userId, table.dedupeKey),
  ],
);

export const connectorOauthClients = pgTable(
  "connector_oauth_clients",
  {
    id: text("id").primaryKey(),
    connectorId: text("connector_id").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    clientId: text("client_id").notNull(),
    clientSecretEnc: text("client_secret_enc"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("connector_oauth_clients_connector_redirect_idx").on(
      table.connectorId,
      table.redirectUri,
    ),
  ],
);

export const connectorConnections = pgTable(
  "connector_connections",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    connectorId: text("connector_id").notNull(),
    accountName: text("account_name").notNull(),
    accountId: text("account_id"),
    accessTokenEnc: text("access_token_enc").notNull(),
    refreshTokenEnc: text("refresh_token_enc"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    scopes: text("scopes"),
    status: text("status").notNull().default("connected"),
    clientId: text("client_id"),
    generation: integer("generation").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("connector_connections_user_id_idx").on(table.userId),
    uniqueIndex("connector_connections_user_connector_idx").on(
      table.userId,
      table.connectorId,
    ),
  ],
);

export const connectorOauthPending = pgTable(
  "connector_oauth_pending",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    connectorId: text("connector_id").notNull(),
    state: text("state").notNull().unique(),
    codeVerifierEnc: text("code_verifier_enc").notNull(),
    redirectUri: text("redirect_uri").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("connector_oauth_pending_user_id_idx").on(table.userId),
    index("connector_oauth_pending_expires_idx").on(table.expiresAt),
  ],
);

export const connectorActions = pgTable(
  "connector_actions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    connectorId: text("connector_id").notNull(),
    toolName: text("tool_name").notNull(),
    args: jsonb("args").$type<Record<string, unknown>>().notNull(),
    argsHash: text("args_hash").notNull(),
    connectionId: text("connection_id").notNull(),
    connectionGeneration: integer("connection_generation").notNull(),
    accountId: text("account_id"),
    summary: text("summary").notNull(),
    status: text("status").notNull(),
    result: text("result"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("connector_actions_user_id_idx").on(table.userId),
    index("connector_actions_user_status_idx").on(table.userId, table.status),
  ],
);

export type UsageRole = "main" | "worker" | "sandbox" | "retro";

export type { TaskPriority, TaskStatus } from "../task-model";

export type MessageKind =
  | "user"
  | "assistant"
  | "confirmation"
  | "result"
  | "status"
  | "error";

export type MemoryScope = "global" | "project" | "temp";
export type MemoryLayer = "global" | "agent" | "ephemeral";
export type MemoryKind =
  | "note"
  | "preference"
  | "roadmap"
  | "decision"
  | "retro"
  | "lesson"
  | "finding"
  | "handoff";
export type MemoryWriter = "main" | "project" | "worker";
export type ProjectKind = "workspace" | "project";
export type ProjectStatus = "planning" | "active" | "done" | "canceled";
export type AgentKind = "main" | "project";
export type MessageThread = "main" | "project";

export type ProjectPlanTask = {
  key: string;
  intention: string;
  endState: string;
  steps: string[];
  dependsOn?: string | null;
};

export type ProjectPlanMilestone = {
  title: string;
  completionCriterion: string;
  tasks: ProjectPlanTask[];
};

export type RunnerKind = "cloud" | "local";

export type RunnerCapabilities = {
  clis?: string[];
  limitResetAt?: string | null;
  limitHit?: boolean;
};
