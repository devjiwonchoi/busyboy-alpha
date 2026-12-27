import "server-only";

import { Sandbox } from "@vercel/sandbox";
import {
  DEFAULT_COMMAND_TIMEOUT_MS,
  SANDBOX_WORKSPACE_ROOT,
  assertSafeArgv,
  assertSafeFileContent,
  assertSafeShellCommand,
  githubCloneUrl,
  parseGithubHttpsRepo,
  resolveSandboxPath,
  truncateSandboxText,
} from "./sandbox-security";

export type SandboxCommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

export type SandboxSession = {
  runShell(command: string): Promise<SandboxCommandResult>;
  runArgv(cmd: string, args: string[]): Promise<SandboxCommandResult>;
  readFile(path: string): Promise<string | null>;
  writeFile(path: string, content: string): Promise<void>;
  stop(): Promise<void>;
};

export type CreateSandboxSession = (opts: {
  repoUrl?: string;
  timeoutMs: number;
  vcpus?: number;
  githubToken?: string | null;
}) => Promise<SandboxSession>;

export type VercelSandboxSession = SandboxSession & {
  runGitPush(input: {
    owner: string;
    repo: string;
    branch: string;
    token: string;
  }): Promise<SandboxCommandResult>;
};

async function collectResult(
  res: Awaited<ReturnType<Sandbox["runCommand"]>>,
): Promise<SandboxCommandResult> {
  return {
    exitCode: res.exitCode,
    stdout: truncateSandboxText(await res.stdout()),
    stderr: truncateSandboxText(await res.stderr()),
  };
}

async function runBash(
  sandbox: Sandbox,
  command: string,
  env?: Record<string, string>,
): Promise<SandboxCommandResult> {
  const safeCommand = assertSafeShellCommand(command);
  const res = await sandbox.runCommand({
    cmd: "bash",
    args: ["-c", safeCommand],
    cwd: SANDBOX_WORKSPACE_ROOT,
    timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS,
    ...(env ? { env } : {}),
  });
  return collectResult(res);
}

async function runArgvCommand(
  sandbox: Sandbox,
  cmd: string,
  args: string[],
  env?: Record<string, string>,
): Promise<SandboxCommandResult> {
  assertSafeArgv(cmd, args);
  const res = await sandbox.runCommand({
    cmd,
    args,
    cwd: SANDBOX_WORKSPACE_ROOT,
    timeoutMs: DEFAULT_COMMAND_TIMEOUT_MS,
    ...(env ? { env } : {}),
  });
  return collectResult(res);
}

export async function createVercelSandboxSession(opts: {
  repoUrl?: string;
  timeoutMs: number;
  vcpus?: number;
  githubToken?: string | null;
}): Promise<VercelSandboxSession> {
  const repo = opts.repoUrl ? parseGithubHttpsRepo(opts.repoUrl) : null;
  const githubToken = opts.githubToken?.trim() || "";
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
            ...(githubToken
              ? { username: "x-access-token", password: githubToken }
              : {}),
          },
        }
      : {}),
  });

  let stopped = false;

  return {
    async runShell(command: string) {
      return runBash(sandbox, command);
    },
    async runArgv(cmd: string, args: string[]) {
      return runArgvCommand(sandbox, cmd, args);
    },
    async runGitPush(input) {
      const remote = githubCloneUrl({ owner: input.owner, repo: input.repo });
      const askPassPath = `/tmp/busyboy-askpass-${Date.now()}`;
      await sandbox.writeFiles([
        {
          path: askPassPath,
          content: Buffer.from(
            [
              "#!/bin/sh",
              'case "$1" in',
              '  *[Uu]sername*) printf "%s\\n" "x-access-token" ;;',
              '  *) printf "%s\\n" "$GITHUB_TOKEN" ;;',
              "esac",
              "",
            ].join("\n"),
            "utf8",
          ),
          mode: 0o700,
        },
      ]);
      try {
        return await runArgvCommand(
          sandbox,
          "git",
          ["push", remote, `HEAD:refs/heads/${input.branch}`],
          {
            GIT_ASKPASS: askPassPath,
            GIT_TERMINAL_PROMPT: "0",
            GITHUB_TOKEN: input.token,
          },
        );
      } finally {
        await sandbox
          .runCommand({
            cmd: "rm",
            args: ["-f", askPassPath],
            timeoutMs: 5_000,
          })
          .catch(() => undefined);
      }
    },
    async readFile(filePath: string) {
      const resolved = resolveSandboxPath(filePath);
      const buf = await sandbox.readFileToBuffer({ path: resolved });
      return buf ? truncateSandboxText(buf.toString("utf8")) : null;
    },
    async writeFile(filePath: string, content: string) {
      const resolved = resolveSandboxPath(filePath);
      const safeContent = assertSafeFileContent(content);
      await sandbox.writeFiles([
        { path: resolved, content: Buffer.from(safeContent, "utf8") },
      ]);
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
