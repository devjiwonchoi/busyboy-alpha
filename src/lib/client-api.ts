export const CLIENT_GET_TIMEOUT_MS = 12_000;
/** List loads wait through a cold start instead of failing at the short GET budget. */
export const CLIENT_LIST_TIMEOUT_MS = 30_000;

export function isRetryableClientError(error: unknown): boolean {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message.trim() : "";
  return (
    name === "TimeoutError" ||
    name === "AbortError" ||
    /signal timed out|timed out|aborted/i.test(message) ||
    /failed to fetch|networkerror|load failed|network request failed/i.test(message)
  );
}

export function friendlyClientError(error: unknown, fallback: string): string {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message.trim() : "";
  if (
    name === "TimeoutError" ||
    name === "AbortError" ||
    /signal timed out|timed out|aborted/i.test(message)
  ) {
    return `${fallback} The request timed out. Try again.`;
  }
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(message)) {
    return `${fallback} Try again.`;
  }
  return message || fallback;
}

export async function clientFetch(
  input: RequestInfo | URL,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs, signal, ...rest } = init;
  const timeout =
    typeof timeoutMs === "number" ? AbortSignal.timeout(timeoutMs) : undefined;
  const combined =
    signal && timeout && typeof AbortSignal.any === "function"
      ? AbortSignal.any([signal, timeout])
      : (timeout ?? signal);
  return fetch(input, {
    ...rest,
    cache: "no-store",
    credentials: "same-origin",
    signal: combined,
  });
}
