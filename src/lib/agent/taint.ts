export function historyHasTaint(
  messages: Array<{ tainted?: boolean | null }>,
): boolean {
  return messages.some((row) => row.tainted === true);
}

export function payloadHasExternalContent(
  payload: Record<string, unknown> | null | undefined,
): boolean {
  if (!payload) return false;
  if (typeof payload.prUrl === "string" && payload.prUrl.trim()) return true;
  if (Array.isArray(payload.changedFiles) && payload.changedFiles.length > 0) {
    return true;
  }
  if (Array.isArray(payload.commandsRun) && payload.commandsRun.length > 0) {
    return true;
  }
  if (Array.isArray(payload.sources) && payload.sources.length > 0) return true;
  if (Array.isArray(payload.attachments) && payload.attachments.length > 0) {
    return true;
  }
  if (Array.isArray(payload.screenshots) && payload.screenshots.length > 0) {
    return true;
  }
  return false;
}

export function repoContextIsUntrusted(
  code: {
    tree?: unknown[];
    files?: unknown[];
    searchHits?: unknown[];
  } | null,
): boolean {
  if (!code) return false;
  return Boolean(
    (code.files && code.files.length > 0) ||
      (code.searchHits && code.searchHits.length > 0) ||
      (code.tree && code.tree.length > 0),
  );
}
