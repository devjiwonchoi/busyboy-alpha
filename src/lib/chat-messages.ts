export type MergeableChatMessage = {
  id: string;
  seq?: number;
  role: string;
  kind: string;
  content: string;
  pending?: boolean;
};

function isUserMessage(message: MergeableChatMessage) {
  return message.role === "user" || message.kind === "user";
}

export function mergeLoadedMessages<T extends MergeableChatMessage>(
  loaded: T[],
  current: T[],
): T[] {
  const loadedIds = new Set(loaded.map((row) => row.id));
  const persistedUserContents = new Set(
    loaded.filter(isUserMessage).map((row) => row.content),
  );
  const extras = current.filter((row) => {
    if (loadedIds.has(row.id)) return false;
    if (row.pending && isUserMessage(row) && persistedUserContents.has(row.content)) {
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
