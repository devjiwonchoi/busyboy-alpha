export type MergeableChatMessage = {
  id: string;
  seq?: number;
  role: string;
  kind: string;
  content: string;
  pending?: boolean;
  attachments?: Array<{ id: string }>;
  payload?: Record<string, unknown> | null;
};

function attachmentKey(message: MergeableChatMessage): string {
  const fromField = message.attachments?.map((item) => item.id).join(",") ?? "";
  if (fromField) return fromField;
  const raw = message.payload?.attachments;
  if (!Array.isArray(raw)) return "";
  return raw
    .map((item) =>
      item && typeof item === "object" && "id" in item
        ? String((item as { id: unknown }).id)
        : "",
    )
    .filter(Boolean)
    .join(",");
}

function sameUserTurn(left: MergeableChatMessage, right: MergeableChatMessage) {
  return left.content === right.content && attachmentKey(left) === attachmentKey(right);
}

function isUserMessage(message: MergeableChatMessage) {
  return message.role === "user" || message.kind === "user";
}

export function mergeLoadedMessages<T extends MergeableChatMessage>(
  loaded: T[],
  current: T[],
): T[] {
  const loadedIds = new Set(loaded.map((row) => row.id));
  const persistedUsers = loaded.filter(isUserMessage);
  const extras = current.filter((row) => {
    if (loadedIds.has(row.id)) return false;
    if (
      row.pending &&
      isUserMessage(row) &&
      persistedUsers.some((loadedRow) => sameUserTurn(row, loadedRow))
    ) {
      return false;
    }
    return true;
  });
  return [...loaded, ...extras].sort((left, right) => {
    const leftSeq = left.seq ?? Number.MAX_SAFE_INTEGER;
    const rightSeq = right.seq ?? Number.MAX_SAFE_INTEGER;
    return leftSeq - rightSeq;
  });
}

export function maxMessageSeq(
  rows: Array<{ seq?: number }>,
  floor = 0,
): number {
  return rows.reduce((max, row) => Math.max(max, row.seq ?? 0), floor);
}
