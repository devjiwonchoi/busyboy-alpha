import "server-only";

import { Sandbox } from "@vercel/sandbox";
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  MAX_FILE_BYTES,
  SANDBOX_DEFAULT_CWD,
  assertSafeArgv,
  assertSafeFileContent,
  assertSafeShellCommand,
  githubCloneUrl,
  normalizeSandboxCwd,
  parseGithubHttpsRepo,
  resolveSandboxPath,
  resolveScratchAttachmentPath,
  sandboxCloneWorkspaceRoot,
  truncateSandboxText,
  MAX_ATTACHMENT_WRITE_BYTES,
} from "./sandbox-security";
import {
  collectLogsBounded,
  decodeUtf8Bounded,
  readStreamBounded,
} from "./sandbox-io";

export type SandboxCommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

export type SandboxSession = {
  workspaceRoot?: string;
  runShell(command: string): Promise<SandboxCommandResult>;
  runArgv(cmd: string, args: string[]): Promise<SandboxCommandResult>;
  readFile(path: string): Promise<string | null>;
  readFileBytes?(path: string, maxBytes: number): Promise<Buffer | null>;
  writeFile(path: string, content: string): Promise<void>;
  writeScratchFile?(filename: string, bytes: Buffer): Promise<string>;
  stop(): Promise<void>;
};

export type CreateSandboxSession = (opts: {
  repoUrl?: string;
  timeoutMs: number;
  vcpus?: number;
  githubToken?: string | null;
}) => Promise<SandboxSession>;

type CommandWithLogs = {
  exitCode: number;
  logs?: () => AsyncIterable<{ stream: string; data: string }> & {
    close?: () => void;
  };
  stdout?: () => Promise<string>;
  stderr?: () => Promise<string>;
};

async function collectResult(res: CommandWithLogs): Promise<SandboxCommandResult> {
  if (typeof res.logs === "function") {
    const collected = await collectLogsBounded(res.logs());
    return {
      exitCode: res.exitCode,
      stdout: truncateSandboxText(collected.stdout),
      stderr: truncateSandboxText(collected.stderr),
    };
  }
  return {
    exitCode: res.exitCode,
    stdout: truncateSandboxText((await res.stdout?.()) ?? ""),
    stderr: truncateSandboxText((await res.stderr?.()) ?? ""),
  };
}

async function runBash(
  sandbox: Sandbox,
  command: string,
  cwd: string,
): Promise<SandboxCommandResult> {
  const safeCommand = assertSafeShellCommand(command);
  const res = await sandbox.runCommand({
    cmd: "bash",
    args: ["-c", safeCommand],
    cwd,
    timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS,
  });
  return collectResult(res);
}

async function runArgvCommand(
  sandbox: Sandbox,
  cmd: string,
  args: string[],
  cwd: string,
): Promise<SandboxCommandResult> {
  assertSafeArgv(cmd, args);
  const res = await sandbox.runCommand({
    cmd,
    args,
    cwd,
    timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS,
  });
  return collectResult(res);
}

async function directoryIsGitWorkTree(
  sandbox: Pick<Sandbox, "runCommand">,
  directory: string,
): Promise<boolean> {
  const res = await sandbox.runCommand({
    cmd: "git",
    args: ["-C", directory, "rev-parse", "--is-inside-work-tree"],
    timeoutMs: 15_000,
  });
  if (res.exitCode !== 0) return false;
  const collected = await collectResult(res);
  return collected.stdout.trim() === "true";
}

export async function resolveSandboxWorkspaceRoot(
  sandbox: Pick<Sandbox, "cwd" | "runCommand">,
  repoName?: string | null,
): Promise<string> {
  const cwd = normalizeSandboxCwd(sandbox.cwd || SANDBOX_DEFAULT_CWD);
  if (!repoName) return cwd;

  const nested = sandboxCloneWorkspaceRoot(cwd, repoName);
  if (await directoryIsGitWorkTree(sandbox, nested)) return nested;
  if (await directoryIsGitWorkTree(sandbox, cwd)) return cwd;

  throw new Error(
    `Cloned repository was not found at ${nested} or ${cwd}. Refusing to run commands in a missing working directory.`,
  );
}

async function readSandboxBytes(
  sandbox: Sandbox,
  resolved: string,
  maxBytes: number,
  overflow: "truncate" | "throw",
): Promise<Buffer | null> {
  const stream = await sandbox.readFile({ path: resolved });
  if (!stream) return null;
  const bounded = await readStreamBounded(stream, maxBytes + 1);
  if (bounded.bytesRead > maxBytes) {
    if (overflow === "throw") {
      throw new Error("Sandbox file exceeds the read cap");
    }
    return bounded.buffer.subarray(0, maxBytes);
  }
  return bounded.buffer;
}

export async function createVercelSandboxSession(opts: {
  repoUrl?: string;
  timeoutMs: number;
  vcpus?: number;
  githubToken?: string | null;
}): Promise<SandboxSession> {
  const repo = opts.repoUrl ? parseGithubHttpsRepo(opts.repoUrl) : null;
  const sandbox = await Sandbox.create({
    persistent: false,
    resources: { vcpus: opts.vcpus ?? 2 },
    timeout: opts.timeoutMs,
    ...(repo
      ? {
          source: {
            type: "git" as const,
            url: githubCloneUrl(repo),
            depth: 1,
          },
        }
      : {}),
  });

  const workspaceRoot = await resolveSandboxWorkspaceRoot(sandbox, repo?.repo);
  let stopped = false;

  return {
    workspaceRoot,
    async runShell(command: string) {
      return runBash(sandbox, command, workspaceRoot);
    },
    async runArgv(cmd: string, args: string[]) {
      return runArgvCommand(sandbox, cmd, args, workspaceRoot);
    },
    async readFile(filePath: string) {
      const resolved = resolveSandboxPath(filePath, workspaceRoot);
      const buf = await readSandboxBytes(
        sandbox,
        resolved,
        MAX_FILE_BYTES,
        "truncate",
      );
      return buf ? decodeUtf8Bounded(buf) : null;
    },
    async readFileBytes(filePath: string, maxBytes: number) {
      const resolved = resolveSandboxPath(filePath, workspaceRoot);
      return readSandboxBytes(
        sandbox,
        resolved,
        Math.min(maxBytes, MAX_FILE_BYTES),
        "throw",
      );
    },
    async writeFile(filePath: string, content: string) {
      const resolved = resolveSandboxPath(filePath, workspaceRoot);
      const safeContent = assertSafeFileContent(content);
      await sandbox.writeFiles([
        { path: resolved, content: Buffer.from(safeContent, "utf8") },
      ]);
    },
    async writeScratchFile(filename: string, bytes: Buffer) {
      const resolved = resolveScratchAttachmentPath(filename);
      if (bytes.byteLength > MAX_ATTACHMENT_WRITE_BYTES) {
        throw new Error("Attachment exceeds the sandbox write cap");
      }
      await sandbox.runCommand({
        cmd: "mkdir",
        args: ["-p", "/tmp/busyboy-attachments"],
        timeoutMs: 15_000,
      });
      await sandbox.writeFiles([{ path: resolved, content: bytes }]);
      return resolved;
    },
    async stop() {
      if (stopped) return;
      stopped = true;
      try {
        await sandbox.stop();
      } catch {
        // Double-stop and already-terminated sessions are safe to ignore.
      }
    },
  };
}
