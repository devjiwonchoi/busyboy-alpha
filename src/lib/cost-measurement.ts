export const TASK_COST_OUTCOMES = [
  "merged",
  "completed",
  "failed",
  "cancelled",
  "waiting",
  "open",
] as const;

export type TaskCostOutcome = (typeof TASK_COST_OUTCOMES)[number];

export type TaskCostInput = {
  status: string;
  prUrl?: string | null;
  prState?: string | null;
  deletedAt?: Date | string | null;
  retroOutcome?: string | null;
};

export function classifyTaskCostOutcome(task: TaskCostInput): TaskCostOutcome {
  const prUrl = task.prUrl?.trim() || "";
  const prState = task.prState?.trim().toLowerCase() || "";
  const retro = task.retroOutcome?.trim().toLowerCase() || "";
  if (prUrl && (prState === "merged" || retro === "merged" || task.status === "done")) {
    return "merged";
  }
  if (prUrl && (prState === "closed" || retro === "closed")) {
    return "failed";
  }
  if (task.status === "done") return "completed";
  if (task.status === "failed") return "failed";
  if (task.status === "canceled") return "cancelled";
  if (task.deletedAt) return "cancelled";
  if (task.status === "needs_you") return "waiting";
  return "open";
}

export function taskCostSucceeded(outcome: TaskCostOutcome): boolean {
  return outcome === "merged" || outcome === "completed";
}

export const COST_INSPECTION_QUERIES = {
  taskCost: `SELECT * FROM busyboy_task_cost WHERE user_id = $1 ORDER BY created_at`,
  sessionCost: `SELECT * FROM busyboy_session_cost WHERE user_id = $1 ORDER BY task_id, session_kind, session_key`,
  unattributedSpend: `SELECT * FROM busyboy_unattributed_spend WHERE user_id = $1 ORDER BY cost_usd DESC`,
  costByModel: `SELECT * FROM busyboy_cost_by_model WHERE user_id = $1 ORDER BY cost_usd DESC`,
  costByRole: `SELECT * FROM busyboy_cost_by_role WHERE user_id = $1 ORDER BY cost_usd DESC`,
  costSummary: `SELECT * FROM busyboy_cost_summary WHERE user_id = $1`,
  usageCalls: `SELECT * FROM busyboy_usage_calls WHERE user_id = $1 ORDER BY created_at`,
  agentRuns: `SELECT * FROM busyboy_agent_runs WHERE user_id = $1 ORDER BY started_at`,
  agentRunEvents: `SELECT e.* FROM busyboy_agent_run_events e JOIN busyboy_agent_runs r ON r.id = e.run_id WHERE r.user_id = $1 ORDER BY e.run_id, e.seq`,
} as const;
