export const CLIENT_GET_TIMEOUT_MS = 12_000;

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
