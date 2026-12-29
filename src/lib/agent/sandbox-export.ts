import path from "node:path";
import {
  MAX_FILE_BYTES,
  MAX_FILE_PATH_CHARS,
  SandboxSecurityError,
  resolveSandboxPath,
} from "./sandbox-security";
import {
  MAX_EXPORT_FILES,
  MAX_EXPORT_TOTAL_BYTES,
} from "./sandbox-io";
import type { SandboxCommandResult, SandboxSession } from "./sandbox";

export type PublishFileChange = {
  path: string;
  action: "upsert" | "delete";
  mode?: "100644" | "100755" | "120000";
  content?: Buffer;
};

const GIT_SAFE_ARGS = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "core.quotepath=false",
];

export type ExportedChangeSet = {
  changes: PublishFileChange[];
  changedFiles: string[];
};

export function assertPublishableRepoPath(input: string): string {
  if (typeof input !== "string" || !input.trim()) {
    throw new SandboxSecurityError("Publish path is required");
  }
  if (input.includes("\0")) {
    throw new SandboxSecurityError("Publish path contains a null byte");
  }
  if (input.length > MAX_FILE_PATH_CHARS) {
    throw new SandboxSecurityError("Publish path is too long");
  }
  const trimmed = input.trim().replace(/\\/g, "/");
  if (trimmed.startsWith("/") || /^[A-Za-z]:\//.test(trimmed)) {
    throw new SandboxSecurityError("Publish path must be relative");
  }
  const parts = trimmed.split("/").filter(Boolean);
  if (parts.length === 0) {
    throw new SandboxSecurityError("Publish path is required");
  }
  if (parts.some((part) => part === "." || part === "..")) {
    throw new SandboxSecurityError("Publish path cannot contain '.' or '..'");
  }
  if (parts.some((part) => part === ".git" || part.toLowerCase() === ".git")) {
    throw new SandboxSecurityError("Publish path cannot include .git");
  }
  return parts.join("/");
}

function relativeFromWorkspace(filePath: string, workspaceRoot: string): string | null {
  try {
    const resolved = resolveSandboxPath(filePath, workspaceRoot);
    const root = workspaceRoot.replace(/\/+$/, "");
    const relative = resolved === root ? "" : resolved.startsWith(`${root}/`)
      ? resolved.slice(root.length + 1)
      : resolved;
    if (!relative) return null;
    return assertPublishableRepoPath(relative);
  } catch {
    return null;
  }
}

export function parsePorcelainZ(output: string, workspaceRoot: string): Array<{
  path: string;
  action: "upsert" | "delete";
}> {
  const entries: Array<{ path: string; action: "upsert" | "delete" }> = [];
  const records = output.split("\0").filter((record) => record.length > 0);
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index] ?? "";
    if (record.length < 4) continue;
    const code = record.slice(0, 2);
    const firstPath = record.slice(3);
    const renamed = code.includes("R") || code.includes("C");
    const nextPath = renamed ? (records[index + 1] ?? "") : firstPath;
    if (renamed) index += 1;

    if (renamed) {
      const oldPath = relativeFromWorkspace(firstPath, workspaceRoot);
      const newPath = relativeFromWorkspace(nextPath, workspaceRoot);
      if (oldPath) entries.push({ path: oldPath, action: "delete" });
      if (newPath) entries.push({ path: newPath, action: "upsert" });
      continue;
    }

    const relative = relativeFromWorkspace(firstPath, workspaceRoot);
    if (!relative) continue;
    const deleted = code.includes("D");
    entries.push({ path: relative, action: deleted ? "delete" : "upsert" });
  }
  return entries;
}

export function parseNameStatusZ(output: string, workspaceRoot: string): Array<{
  path: string;
  action: "upsert" | "delete";
}> {
  const entries: Array<{ path: string; action: "upsert" | "delete" }> = [];
  const records = output.split("\0").filter((record) => record.length > 0);
  for (let index = 0; index < records.length; index += 1) {
    const status = records[index] ?? "";
    const firstPath = records[index + 1] ?? "";
    if (!status || !firstPath) break;
    index += 1;
    if (status.startsWith("R") || status.startsWith("C")) {
      const nextPath = records[index + 1] ?? "";
      index += 1;
      const oldPath = relativeFromWorkspace(firstPath, workspaceRoot);
      const newPath = relativeFromWorkspace(nextPath, workspaceRoot);
      if (oldPath) entries.push({ path: oldPath, action: "delete" });
      if (newPath) entries.push({ path: newPath, action: "upsert" });
      continue;
    }
    const relative = relativeFromWorkspace(firstPath, workspaceRoot);
    if (!relative) continue;
    entries.push({
      path: relative,
      action: status.startsWith("D") ? "delete" : "upsert",
    });
  }
  return entries;
}

async function runSafeGit(
  session: SandboxSession,
  args: string[],
  commandsRun: string[],
): Promise<SandboxCommandResult> {
  const fullArgs = [...GIT_SAFE_ARGS, ...args];
  commandsRun.push(["git", ...fullArgs].join(" "));
  return session.runArgv("git", fullArgs);
}

function mergeEntries(
  entries: Array<{ path: string; action: "upsert" | "delete" }>,
): Array<{ path: string; action: "upsert" | "delete" }> {
  const merged = new Map<string, "upsert" | "delete">();
  for (const entry of entries) {
    merged.set(entry.path, entry.action);
  }
  return [...merged.entries()].map(([pathName, action]) => ({
    path: pathName,
    action,
  }));
}

async function readExportBytes(
  session: SandboxSession,
  absolutePath: string,
): Promise<Buffer | null> {
  if (session.readFileBytes) {
    return session.readFileBytes(absolutePath, MAX_FILE_BYTES);
  }
  const text = await session.readFile(absolutePath);
  if (text == null) return null;
  const buffer = Buffer.from(text, "utf8");
  if (buffer.byteLength > MAX_FILE_BYTES) {
    throw new SandboxSecurityError("Exported file exceeds the sandbox read cap");
  }
  return buffer;
}

async function detectMode(
  session: SandboxSession,
  absolutePath: string,
  commandsRun: string[],
): Promise<"100644" | "100755" | "120000"> {
  commandsRun.push(`stat -c %F:%a ${absolutePath}`);
  const stat = await session.runArgv("stat", ["-c", "%F:%a", absolutePath]);
  const value = stat.stdout.trim().toLowerCase();
  if (value.includes("symbolic link")) return "120000";
  const mode = value.split(":")[1] ?? "";
  if (mode.endsWith("111") || mode === "755" || mode === "775" || mode === "775") {
    return "100755";
  }
  if (/[1357]/.test(mode.slice(-1))) return "100755";
  return "100644";
}

async function readSymlinkTarget(
  session: SandboxSession,
  absolutePath: string,
  commandsRun: string[],
): Promise<Buffer> {
  commandsRun.push(`readlink ${absolutePath}`);
  const linked = await session.runArgv("readlink", [absolutePath]);
  if (linked.exitCode !== 0) {
    throw new SandboxSecurityError(`Could not read symlink ${absolutePath}`);
  }
  return Buffer.from(linked.stdout.replace(/\n$/, ""), "utf8");
}

export async function exportSandboxChangeSet(input: {
  session: SandboxSession;
  workspaceRoot: string;
  baseBranch: string;
  commandsRun: string[];
}): Promise<ExportedChangeSet> {
  const status = await runSafeGit(
    input.session,
    ["status", "--porcelain=v1", "-z", "-uall"],
    input.commandsRun,
  );
  const unstaged = await runSafeGit(
    input.session,
    ["diff", "--name-status", "-z"],
    input.commandsRun,
  );
  const staged = await runSafeGit(
    input.session,
    ["diff", "--cached", "--name-status", "-z"],
    input.commandsRun,
  );
  const committed = await runSafeGit(
    input.session,
    ["diff", "--name-status", "-z", `origin/${input.baseBranch}...HEAD`],
    input.commandsRun,
  );

  const entries = mergeEntries([
    ...parsePorcelainZ(status.stdout, input.workspaceRoot),
    ...parseNameStatusZ(unstaged.stdout, input.workspaceRoot),
    ...parseNameStatusZ(staged.stdout, input.workspaceRoot),
    ...(committed.exitCode === 0
      ? parseNameStatusZ(committed.stdout, input.workspaceRoot)
      : []),
  ]);

  if (entries.length > MAX_EXPORT_FILES) {
    throw new SandboxSecurityError("Exported change set exceeds the file cap");
  }

  const changes: PublishFileChange[] = [];
  let totalBytes = 0;
  for (const entry of entries) {
    const relative = assertPublishableRepoPath(entry.path);
    if (entry.action === "delete") {
      changes.push({ path: relative, action: "delete", mode: "100644" });
      continue;
    }

    const absolute = resolveSandboxPath(relative, input.workspaceRoot);
    const mode = await detectMode(input.session, absolute, input.commandsRun);
    let content: Buffer | null;
    if (mode === "120000") {
      content = await readSymlinkTarget(input.session, absolute, input.commandsRun);
    } else {
      content = await readExportBytes(input.session, absolute);
    }
    if (content == null) {
      changes.push({ path: relative, action: "delete", mode: "100644" });
      continue;
    }
    if (content.byteLength > MAX_FILE_BYTES) {
      throw new SandboxSecurityError(`Exported file ${relative} exceeds the size cap`);
    }
    totalBytes += content.byteLength;
    if (totalBytes > MAX_EXPORT_TOTAL_BYTES) {
      throw new SandboxSecurityError("Exported change set exceeds the byte cap");
    }
    changes.push({ path: relative, action: "upsert", mode, content });
  }

  return {
    changes,
    changedFiles: changes.map((change) => change.path),
  };
}

export function workspaceRelativePath(
  filePath: string,
  workspaceRoot: string,
): string {
  return path.posix.relative(workspaceRoot, filePath);
}
