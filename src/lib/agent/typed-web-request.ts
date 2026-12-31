export function collectTypedWebRequests(
  events: Array<{ type: string; payload: Record<string, unknown> | null }>,
  fallback = "",
): string {
  const parts: string[] = [];
  for (const event of events) {
    const payload = event.payload ?? {};
    if (event.type === "created" && typeof payload.typedRequest === "string") {
      parts.push(payload.typedRequest);
    }
    if (event.type === "revised" && typeof payload.request === "string") {
      parts.push(payload.request);
    }
    if (event.type === "supplemented" && typeof payload.message === "string") {
      parts.push(payload.message);
    }
    if (typeof payload.typedRequest === "string" && event.type === "approved") {
      parts.push(payload.typedRequest);
    }
  }
  const joined = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join("\n");
  return joined || fallback.trim();
}
