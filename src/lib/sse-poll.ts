export const SSE_ACTIVE_POLL_MS = 2_000;
export const SSE_IDLE_POLL_MS = 10_000;
export const SSE_IDLE_AFTER_MS = 30_000;
export const SSE_STALE_CHECK_MS = 60_000;
export const SSE_HEARTBEAT_MS = 15_000;
export const SSE_MAX_DURATION_S = 300;
export const SSE_CLOSE_BEFORE_MS = 270_000;
export const SSE_PADDING_BYTES = 2_048;
export const CLIENT_FALLBACK_POLL_MS = 15_000;
export const CLIENT_OPEN_TURN_POLL_MS = 5_000;
export const CLIENT_SSE_STALE_MS = 40_000;
export const DETAIL_WATCH_POLL_MS = 2_000;
export const EVENT_SOURCE_OPEN = 1;
export const SSE_HEARTBEAT_EVENT = "heartbeat";

/** SSE comment padding so proxies and Safari flush the first bytes. */
export function ssePaddingComment(bytes = SSE_PADDING_BYTES): string {
  return `: ${" ".repeat(Math.max(0, bytes))}\n\n`;
}

/** True when the browser stream is missing or not OPEN. */
export function clientSseNeedsFallback(
  readyState: number | null | undefined,
): boolean {
  return readyState !== EVENT_SOURCE_OPEN;
}

/** Catch up over HTTP during an open turn, including while SSE stays OPEN. */
export function clientOpenTurnNeedsCatchUp(
  _readyState: number | null | undefined,
  hasOpenTurn: boolean,
): boolean {
  return hasOpenTurn;
}

/** True when an OPEN stream has delivered nothing for the stale window. */
export function clientSseIsStale(
  lastEventAt: number,
  now: number,
  staleMs = CLIENT_SSE_STALE_MS,
): boolean {
  return now - lastEventAt >= staleMs;
}

export function ssePollDelayMs(idleForMs: number): number {
  return idleForMs >= SSE_IDLE_AFTER_MS ? SSE_IDLE_POLL_MS : SSE_ACTIVE_POLL_MS;
}

export function sseStartSeq(input: {
  latestSeq?: number | null;
  messages?: Array<{ seq?: number }>;
}): number {
  const fromMessages = (input.messages ?? []).reduce(
    (max, row) => Math.max(max, row.seq ?? 0),
    0,
  );
  const latest = Number(input.latestSeq ?? 0);
  return Math.max(fromMessages, Number.isFinite(latest) ? latest : 0);
}

/** Keep only rows that belong to a previously snapshotted stream cursor. */
export function messagesThroughSeq<T extends { seq?: number }>(
  rows: T[],
  latestSeq: number,
): T[] {
  if (!Number.isFinite(latestSeq) || latestSeq <= 0) return rows;
  return rows.filter((row) => (row.seq ?? 0) <= latestSeq);
}
