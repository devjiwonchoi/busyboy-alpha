export function isClientDisconnectError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; name?: unknown; message?: unknown };
  const code = typeof record.code === "string" ? record.code : "";
  const name = typeof record.name === "string" ? record.name : "";
  const message = typeof record.message === "string" ? record.message : "";
  return (
    code === "ECONNRESET" ||
    code === "ECONNABORTED" ||
    code === "ABORT_ERR" ||
    name === "AbortError" ||
    message === "aborted"
  );
}
