import "server-only";

import { Sandbox } from "@vercel/sandbox";

const SANDBOX_CWD = "/vercel/sandbox";
const MAX_OUTPUT_CHARS = 8_000;

export type SandboxCommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

export type SandboxSession = {
  runShell(command: string): Promise<SandboxCommandResult>;
  readFile(path: string): Promise<string | null>;
  writeFile(path: string, content: string): Promise<void>;
  stop(): Promise<void>;
};

export type CreateSandboxSession = (opts: {
  repoUrl?: string;
  timeoutMs: number;
  vcpus?: number;
}) => Promise<SandboxSession>;

export type VercelSandboxSession = SandboxSession & {
  runShellWithEnv(
    command: string,
    env: Record<string, string>,
  ): Promise<SandboxCommandResult>;
};

function truncateOutput(value: string): string {
  if (value.length <= MAX_OUTPUT_CHARS) return value;
  return `${value.slice(0, MAX_OUTPUT_CHARS)}\n…[truncated ${value.length - MAX_OUTPUT_CHARS} chars]`;
}

async function runBash(
  sandbox: Sandbox,
  command: string,
  env?: Record<string, string>,
): Promise<SandboxCommandResult> {
  const res = await sandbox.runCommand({
    cmd: "bash",
    args: ["-c", command],
    cwd: SANDBOX_CWD,
    ...(env ? { env } : {}),
  });
  const stdout = truncateOutput(await res.stdout());
  const stderr = truncateOutput(await res.stderr());
  return { exitCode: res.exitCode, stdout, stderr };
}

export async function createVercelSandboxSession(opts: {
  repoUrl?: string;
  timeoutMs: number;
  vcpus?: number;
}): Promise<VercelSandboxSession> {
  const sandbox = await Sandbox.create({
    persistent: false,
    resources: { vcpus: opts.vcpus ?? 2 },
    timeout: opts.timeoutMs,
    ...(opts.repoUrl
      ? { source: { type: "git" as const, url: opts.repoUrl, depth: 1 } }
      : {}),
  });

  let stopped = false;

  return {
    async runShell(command: string) {
      return runBash(sandbox, command);
    },
    async runShellWithEnv(command: string, env: Record<string, string>) {
      return runBash(sandbox, command, env);
    },
    async readFile(path: string) {
      const buf = await sandbox.readFileToBuffer({ path });
      return buf ? buf.toString("utf8") : null;
    },
    async writeFile(path: string, content: string) {
      await sandbox.writeFiles([{ path, content: Buffer.from(content, "utf8") }]);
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
