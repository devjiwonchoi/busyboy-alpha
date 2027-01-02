import type { StepSessionEvent, StepSessionThread } from "@/lib/db/schema";

export type PublicSessionArtifact = {
  id: string;
  type: string;
  name: string;
  size: number;
  contentType: string;
  threadRef: { kind: string; index: number };
  href: string;
};

export function sessionRunnerMeta(input: {
  runnerKind: string;
  cli: string | null;
}): string {
  const cliLabel =
    input.cli === "claude"
      ? "Claude Code"
      : input.cli === "codex"
        ? "Codex"
        : null;
  const place = input.runnerKind === "local" ? "MacBook" : "Cloud";
  if (cliLabel) return `${place} · ${cliLabel}`;
  return input.runnerKind === "local" ? place : `${place} · BusyBoy`;
}

export function sessionStatusWord(running: boolean, failed = false): string {
  if (running) return "Running";
  if (failed) return "Failed";
  return "Done";
}

export function sessionSummary(
  events: StepSessionEvent[],
  running: boolean,
): string | null {
  const messages = events.filter(
    (event): event is Extract<StepSessionEvent, { type: "message" }> =>
      event.type === "message" && Boolean(event.content.trim()),
  );
  if (messages.length === 0) return null;
  return (running ? messages.at(-1) : messages[0])?.content ?? null;
}

export function sessionLocationLabel(input: {
  runnerKind: string;
  cli: string | null;
  running: boolean;
}): string {
  const cliLabel =
    input.cli === "claude"
      ? "Claude Code"
      : input.cli === "codex"
        ? "Codex"
        : null;
  if (input.runnerKind === "local") {
    const place = input.running ? "Running on MacBook" : "Ran on MacBook";
    return cliLabel ? `${place} · ${cliLabel}` : place;
  }
  const place = input.running ? "Running in cloud sandbox" : "Ran in cloud sandbox";
  return cliLabel ? `${place} · ${cliLabel}` : place;
}

export function formatSessionClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatSessionDuration(startedAt: string, finishedAt: string | null, running: boolean): string {
  const start = new Date(startedAt).getTime();
  const end = finishedAt ? new Date(finishedAt).getTime() : Date.now();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "";
  const minutes = Math.max(1, Math.round((end - start) / 60_000));
  const unit = minutes === 1 ? "1 min" : `${minutes} min`;
  return running ? `${unit} so far` : unit;
}

export function formatCheckedTime(iso: string | null): string | null {
  if (!iso) return null;
  const clock = formatSessionClock(iso);
  return clock || null;
}

export function sessionTimeline(
  thread: StepSessionThread,
  artifacts: PublicSessionArtifact[],
): StepSessionEvent[] {
  if (thread.events && thread.events.length > 0) return thread.events;
  const events: StepSessionEvent[] = [];
  for (const message of thread.messages) {
    if (message.role === "user") continue;
    events.push({ type: "message", role: message.role, content: message.content });
  }
  thread.commands.forEach((command, index) => {
    events.push({
      type: "command",
      command: command.command,
      output: command.output,
      exitCode: command.exitCode,
    });
    const commandArtifacts = artifacts.filter(
      (artifact) => artifact.threadRef.kind === "command" && artifact.threadRef.index === index,
    );
    if (commandArtifacts.length > 0) {
      events.push({
        type: "artifact",
        artifactIds: commandArtifacts.map((artifact) => artifact.id),
      });
    }
  });
  if (thread.fileEdits.length > 0) {
    for (const edit of thread.fileEdits) {
      events.push({
        type: "edit",
        path: edit.path,
        additions: edit.additions,
        deletions: edit.deletions,
      });
    }
  }
  const leftover = artifacts.filter((artifact) => {
    if (thread.events?.length) return false;
    return artifact.threadRef.kind !== "command";
  });
  const images = leftover.filter(
    (artifact) =>
      artifact.type === "screenshot" ||
      artifact.type === "image" ||
      artifact.type === "video" ||
      artifact.contentType.startsWith("image/") ||
      artifact.contentType.startsWith("video/"),
  );
  const files = leftover.filter((artifact) => !images.includes(artifact));
  if (images.length > 0) {
    events.push({ type: "artifact", artifactIds: images.map((artifact) => artifact.id) });
  }
  for (const file of files) {
    events.push({ type: "file", artifactId: file.id });
  }
  if (thread.commitSha) {
    events.push({
      type: "commit",
      sha: thread.commitSha,
      message: thread.commitMessage ?? null,
    });
  }
  return events;
}

export function commandSummary(output: string, exitCode: number | null): string {
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const tests = lines.find((line) => /tests?:/i.test(line) || /\d+\s+passed/i.test(line));
  const ready = lines.find((line) => /^ready\b/i.test(line));
  const picked = tests || ready || lines.at(-1) || lines[0];
  if (picked) {
    const cleaned = picked.replace(/^✓\s*/, "");
    if (exitCode === 0 && !/exit 0/i.test(cleaned)) return `${cleaned} · exit 0`;
    if (typeof exitCode === "number" && exitCode !== 0 && !/exit \d+/i.test(cleaned)) {
      return `${cleaned} · exit ${exitCode}`;
    }
    return cleaned;
  }
  if (exitCode === 0) return "exit 0";
  if (typeof exitCode === "number") return `exit ${exitCode}`;
  return "No output";
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

export function commitHref(repoFullName: string | null | undefined, sha: string): string | null {
  const repo = repoFullName?.trim();
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^[0-9a-f]{7,40}$/i.test(sha)) {
    return null;
  }
  return `https://github.com/${repo}/commit/${sha}`;
}
