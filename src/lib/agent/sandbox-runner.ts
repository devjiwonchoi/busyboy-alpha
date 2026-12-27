import "server-only";

import { generateText, stepCountIs, tool } from "ai";
import { z } from "zod";
import {
  getDefaultRepoUrl,
  getGithubToken,
  getSandboxMaxSteps,
  getSandboxTimeoutMs,
} from "../env";
import { getCapturedGatewayOidcToken } from "./gateway-auth";
import { getGatewayModel } from "./gateway-provider";
import {
  createVercelSandboxSession,
  type CreateSandboxSession,
  type SandboxSession,
  type VercelSandboxSession,
} from "./sandbox";

const MEMORY_NOTE_PATTERN = /MEMORY_NOTE:\s*([\s\S]+)$/i;

export type SandboxRunInput = {
  taskId: string;
  intention: string;
  endState: string;
  steps: string[];
  projectMemory: string[];
  repoUrl?: string;
  timeoutMs?: number;
  maxSteps?: number;
  session?: SandboxSession;
  sandboxFactory?: CreateSandboxSession;
  generateTextFn?: (options: {
    tools: {
      run_shell: { execute: (input: { command: string }) => Promise<unknown> };
      read_file: { execute: (input: { path: string }) => Promise<unknown> };
      write_file: {
        execute: (input: { path: string; content: string }) => Promise<unknown>;
      };
    };
    [key: string]: unknown;
  }) => Promise<{ text: string }>;
  model?: Parameters<typeof generateText>[0]["model"];
  githubToken?: string | null;
  fetchFn?: typeof fetch;
  oidcToken?: string;
};

export type SandboxRunResult = {
  output: string;
  memoryNote: string;
  changedFiles: string[];
  commandsRun: string[];
  prUrl: string | null;
};

function parseChangedFiles(status: string): string[] {
  return status
    .split("\n")
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => line.slice(3).trim())
    .filter(Boolean);
}

function extractMemoryNote(text: string, fallback: string): string {
  const match = text.match(MEMORY_NOTE_PATTERN);
  const note = match?.[1]?.trim();
  return note || fallback;
}

function parseGithubRepo(url: string): { owner: string; repo: string } | null {
  const match = url.match(/github\.com[:/]([^/]+)\/([^/.]+)(?:\.git)?$/i);
  if (!match?.[1] || !match[2]) return null;
  return { owner: match[1], repo: match[2] };
}

function shortTaskId(taskId: string): string {
  return taskId.replace(/-/g, "").slice(0, 8) || "task";
}

function hasEnvShell(
  session: SandboxSession,
): session is VercelSandboxSession {
  return typeof (session as VercelSandboxSession).runShellWithEnv === "function";
}

async function runGit(
  session: SandboxSession,
  command: string,
  commandsRun: string[],
) {
  commandsRun.push(command);
  return session.runShell(command);
}

async function maybeCreatePullRequest(input: {
  session: SandboxSession;
  taskId: string;
  intention: string;
  endState: string;
  repoUrl: string;
  githubToken: string | null;
  changedFiles: string[];
  commandsRun: string[];
  fetchFn: typeof fetch;
}): Promise<{ prUrl: string | null; note: string | null }> {
  if (input.changedFiles.length === 0) {
    return { prUrl: null, note: null };
  }
  if (!input.githubToken) {
    return {
      prUrl: null,
      note: "Set GITHUB_TOKEN to enable automatic PR creation.",
    };
  }

  const parsed = parseGithubRepo(input.repoUrl);
  if (!parsed) {
    return {
      prUrl: null,
      note: "Skipped PR creation because the repo URL is not a GitHub repository.",
    };
  }

  const branch = `busyboy/task-${shortTaskId(input.taskId)}`;
  const commit = await runGit(
    input.session,
    [
      "git config user.email 'busyboy@users.noreply.github.com'",
      "git config user.name 'BusyBoy'",
      `git checkout -b ${branch}`,
      "git add -A",
      `git commit -m ${JSON.stringify(`BusyBoy: ${input.intention}`.slice(0, 72))}`,
    ].join(" && "),
    input.commandsRun,
  );
  if (commit.exitCode !== 0) {
    return {
      prUrl: null,
      note: `Git commit failed: ${commit.stderr || commit.stdout}`.trim(),
    };
  }

  const pushCommand =
    'git push "https://x-access-token:${GITHUB_TOKEN}@github.com/' +
    `${parsed.owner}/${parsed.repo}.git" HEAD:${branch}`;
  input.commandsRun.push("git push origin HEAD");
  const push = hasEnvShell(input.session)
    ? await input.session.runShellWithEnv(pushCommand, {
        GITHUB_TOKEN: input.githubToken,
      })
    : await input.session.runShell(pushCommand);
  if (push.exitCode !== 0) {
    return {
      prUrl: null,
      note: `Git push failed: ${(push.stderr || push.stdout).replaceAll(input.githubToken, "[redacted]")}`.trim(),
    };
  }

  const response = await input.fetchFn(
    `https://api.github.com/repos/${parsed.owner}/${parsed.repo}/pulls`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${input.githubToken}`,
        "Content-Type": "application/json",
        "User-Agent": "busyboy-alpha",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        title: `BusyBoy: ${input.intention}`.slice(0, 72),
        head: branch,
        base: "main",
        body: [
          input.endState,
          "",
          "Changed files:",
          ...input.changedFiles.map((file) => `- ${file}`),
        ].join("\n"),
      }),
    },
  );
  const payload = (await response.json().catch(() => null)) as
    | { html_url?: string; message?: string }
    | null;
  if (!response.ok || !payload?.html_url) {
    return {
      prUrl: null,
      note: `GitHub PR creation failed (${response.status}): ${payload?.message ?? "unknown error"}`,
    };
  }
  return { prUrl: payload.html_url, note: null };
}

export async function runTaskInSandbox(
  input: SandboxRunInput,
): Promise<SandboxRunResult> {
  const timeoutMs = input.timeoutMs ?? getSandboxTimeoutMs();
  const maxSteps = input.maxSteps ?? getSandboxMaxSteps();
  const repoUrl = input.repoUrl ?? getDefaultRepoUrl();
  const githubToken =
    input.githubToken === undefined ? getGithubToken() : input.githubToken;
  const factory = input.sandboxFactory ?? createVercelSandboxSession;
  const session =
    input.session ??
    (await factory({
      repoUrl,
      timeoutMs,
    }));
  const commandsRun: string[] = [];
  const generate = (input.generateTextFn ?? generateText) as (options: {
    model: unknown;
    tools: unknown;
    stopWhen: unknown;
    instructions: string;
    prompt: string;
  }) => Promise<{ text: string }>;

  try {
    const tools = {
      run_shell: tool({
        description:
          "Run a bash command in /vercel/sandbox. Non-zero exit codes are returned, not thrown.",
        inputSchema: z.object({
          command: z.string().min(1),
        }),
        execute: async ({ command }) => {
          commandsRun.push(command);
          return session.runShell(command);
        },
      }),
      read_file: tool({
        description: "Read a UTF-8 file from the sandbox workspace.",
        inputSchema: z.object({
          path: z.string().min(1),
        }),
        execute: async ({ path }) => {
          const content = await session.readFile(path);
          return { path, content };
        },
      }),
      write_file: tool({
        description: "Write a UTF-8 file in the sandbox workspace.",
        inputSchema: z.object({
          path: z.string().min(1),
          content: z.string(),
        }),
        execute: async ({ path, content }) => {
          await session.writeFile(path, content);
          return { path, bytes: Buffer.byteLength(content, "utf8") };
        },
      }),
    };

    const result = await generate({
      model:
        input.model ??
        getGatewayModel(input.oidcToken ?? getCapturedGatewayOidcToken()),
      tools,
      stopWhen: stepCountIs(maxSteps),
      instructions: [
        "You are a BusyBoy SubAgent executing an approved task inside an isolated Linux sandbox.",
        "The repository is checked out at /vercel/sandbox.",
        "Inspect the repo and files, then execute the listed steps concretely.",
        "When you modify code, run verification commands such as pnpm typecheck or pnpm test when relevant.",
        "Stay within the given end state. Do not print secrets.",
        "When finished, summarize what you verified and which files changed.",
        "End your final message with a single line: MEMORY_NOTE: <concise finding for sibling agents>.",
      ].join(" "),
      prompt: [
        `Intention: ${input.intention}`,
        `End state: ${input.endState}`,
        `Steps:\n${input.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")}`,
        `Project memory delta:\n${input.projectMemory.join("\n") || "(none)"}`,
      ].join("\n\n"),
    });

    const status = await runGit(session, "git status --short", commandsRun);
    const diff = await runGit(session, "git diff --stat", commandsRun);
    const changedFiles = parseChangedFiles(status.stdout);
    const modelText = result.text?.trim() || "Sandbox run finished.";
    const memoryNote = extractMemoryNote(
      modelText,
      changedFiles.length > 0
        ? `Changed ${changedFiles.join(", ")}`
        : modelText.slice(0, 280),
    );

    const pr = await maybeCreatePullRequest({
      session,
      taskId: input.taskId,
      intention: input.intention,
      endState: input.endState,
      repoUrl,
      githubToken,
      changedFiles,
      commandsRun,
      fetchFn: input.fetchFn ?? fetch,
    });

    const outputParts = [
      modelText.replace(MEMORY_NOTE_PATTERN, "").trim(),
      changedFiles.length > 0
        ? `Changed files:\n${changedFiles.map((file) => `- ${file}`).join("\n")}`
        : "Changed files: (none)",
      diff.stdout.trim() ? `Diff stat:\n${diff.stdout.trim()}` : null,
      commandsRun.length > 0
        ? `Commands run:\n${commandsRun.map((command) => `- ${command}`).join("\n")}`
        : null,
      pr.prUrl ? `Pull request: ${pr.prUrl}` : pr.note,
    ].filter(Boolean);

    return {
      output: outputParts.join("\n\n"),
      memoryNote,
      changedFiles,
      commandsRun,
      prUrl: pr.prUrl,
    };
  } finally {
    try {
      await session.stop();
    } catch {
      // Cleanup must still run, and a double-stop must not hide the original error.
    }
  }
}
