export const REPLY_PROGRESS_FALLBACK = "Working on it";

export const REPLY_PROGRESS_PHASES = [
  "working",
  "thinking",
  "searching",
  "reading_repo",
  "planning",
  "connectors",
  "writing_code",
  "opening_pr",
] as const;

export type ReplyProgressPhase = (typeof REPLY_PROGRESS_PHASES)[number];

export const REPLY_PROGRESS_LABELS: Record<ReplyProgressPhase, string> = {
  working: REPLY_PROGRESS_FALLBACK,
  thinking: "Thinking",
  searching: "Searching the web…",
  reading_repo: "Reading the repository",
  planning: "Planning",
  connectors: "Checking connected tools",
  writing_code: "Writing code",
  opening_pr: "Opening PR",
};

export type ReplyProgressMessage = {
  id: string;
  role: string;
  kind: string;
  content: string;
  taskId?: string | null;
  payload?: Record<string, unknown> | null;
  pending?: boolean;
};

export type OpenReplyTurn = {
  userMessageId: string;
  label: string;
  searching: boolean;
};

export function isReplyProgressPhase(value: unknown): value is ReplyProgressPhase {
  return (
    typeof value === "string" &&
    (REPLY_PROGRESS_PHASES as readonly string[]).includes(value)
  );
}

export function replyProgressLabel(phase: unknown): string {
  return isReplyProgressPhase(phase)
    ? REPLY_PROGRESS_LABELS[phase]
    : REPLY_PROGRESS_FALLBACK;
}

export function isReplyProgressMessage(message: {
  kind: string;
  payload?: Record<string, unknown> | null;
}): boolean {
  return message.kind === "status" && message.payload?.replyProgress === true;
}

export function isUserChatMessage(message: { role: string; kind: string }): boolean {
  return message.role === "user" || message.kind === "user";
}

export function isTaskFollowupMessage(message: {
  kind: string;
  taskId?: string | null;
  payload?: Record<string, unknown> | null;
}): boolean {
  if (!message.taskId) return false;
  if (message.kind === "result" || message.kind === "error") return true;
  return message.kind === "status" && message.payload?.replyProgress !== true;
}

export function inReplyToId(
  payload: Record<string, unknown> | null | undefined,
): string | null {
  return typeof payload?.inReplyTo === "string" && payload.inReplyTo
    ? payload.inReplyTo
    : null;
}

export function withInReplyTo(
  messageId: string,
  payload?: Record<string, unknown> | null,
): Record<string, unknown> {
  return { ...(payload ?? {}), inReplyTo: messageId };
}

function findOpenTurn(
  turns: OpenReplyTurn[],
  inReplyTo: string | null,
): OpenReplyTurn | undefined {
  if (inReplyTo) {
    const matched = turns.find((turn) => turn.userMessageId === inReplyTo);
    if (matched) return matched;
  }
  return turns[0];
}

export function openReplyTurns(messages: ReplyProgressMessage[]): OpenReplyTurn[] {
  const turns: OpenReplyTurn[] = [];
  for (const message of messages) {
    if (isUserChatMessage(message)) {
      turns.push({
        userMessageId: message.id,
        label: REPLY_PROGRESS_FALLBACK,
        searching: false,
      });
      continue;
    }
    if (isReplyProgressMessage(message)) {
      const turn = findOpenTurn(turns, inReplyToId(message.payload));
      if (!turn) continue;
      const phase = message.payload?.phase;
      turn.label = message.content.trim() || replyProgressLabel(phase);
      turn.searching =
        phase === "searching" || message.payload?.webSearch === true;
      continue;
    }
    const targetId = inReplyToId(message.payload);
    if (targetId) {
      const index = turns.findIndex((turn) => turn.userMessageId === targetId);
      if (index >= 0) turns.splice(index, 1);
      continue;
    }
    if (isTaskFollowupMessage(message)) continue;
    // Only an unlabeled reply may close a turn when exactly one turn is open.
    // A later message must not close an older overlapping turn.
    if (turns.length === 1) turns.shift();
  }
  return turns;
}

export function isFinalReplyMessage(message: {
  role: string;
  kind: string;
  payload?: Record<string, unknown> | null;
}): boolean {
  if (isUserChatMessage(message) || isReplyProgressMessage(message)) return false;
  if (message.kind === "status" && message.payload?.continuedTurn === true) {
    return false;
  }
  return true;
}

export function messageHasFinalReply(
  messages: Array<{
    id: string;
    role: string;
    kind: string;
    payload?: Record<string, unknown> | null;
  }>,
  userMessageId: string,
): boolean {
  return messageHasMatchingReply(messages, userMessageId, isFinalReplyMessage);
}

export function messageHasChatReply(
  messages: Array<{
    id: string;
    role: string;
    kind: string;
    payload?: Record<string, unknown> | null;
  }>,
  userMessageId: string,
): boolean {
  return messages.some(
    (row) =>
      (row.kind === "assistant" || row.kind === "error") &&
      inReplyToId(row.payload) === userMessageId,
  );
}

function messageHasMatchingReply(
  messages: Array<{
    id: string;
    role: string;
    kind: string;
    payload?: Record<string, unknown> | null;
  }>,
  userMessageId: string,
  matches: (row: {
    id: string;
    role: string;
    kind: string;
    payload?: Record<string, unknown> | null;
  }) => boolean,
): boolean {
  const index = messages.findIndex((row) => row.id === userMessageId);
  if (index < 0) return false;
  const later = messages.slice(index + 1);
  if (
    later.some(
      (row) => matches(row) && inReplyToId(row.payload) === userMessageId,
    )
  ) {
    return true;
  }
  // Legacy sequential chats stored unlabeled replies. Count those only when
  // they land before the next user message, so a later overlapping turn
  // cannot close an older unanswered request.
  const nextUser = later.findIndex((row) => isUserChatMessage(row));
  const window = nextUser >= 0 ? later.slice(0, nextUser) : later;
  return window.some((row) => matches(row) && !inReplyToId(row.payload));
}

export function statusFromTaskActivity(input: {
  eventType?: string | null;
  loopPhase?: string | null;
}): string {
  const phase = input.loopPhase ?? "";
  if (phase === "push" || phase === "publish") return REPLY_PROGRESS_LABELS.opening_pr;
  if (phase === "execute" || phase === "iterate" || phase === "implement" || phase === "fix_ci") {
    return REPLY_PROGRESS_LABELS.writing_code;
  }
  if (phase === "review" || phase === "self_review") return "Reviewing the work";
  if (phase === "moniterate" || phase === "monitor") return "Checking CI";
  if (phase === "research") return REPLY_PROGRESS_LABELS.searching;
  if (phase === "intention" || phase === "plan" || phase === "align") {
    return REPLY_PROGRESS_LABELS.planning;
  }
  if (input.eventType === "pr_ready") return REPLY_PROGRESS_LABELS.opening_pr;
  if (
    input.eventType === "step_boundary" ||
    input.eventType === "step_completed" ||
    input.eventType === "started"
  ) {
    return REPLY_PROGRESS_LABELS.working;
  }
  return REPLY_PROGRESS_FALLBACK;
}
