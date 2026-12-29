import "server-only";

import { generateText, stepCountIs, tool } from "ai";
import { z } from "zod";
import {
  getDefaultRepoUrl,
  getSandboxMaxSteps,
  getSandboxTimeoutMs,
} from "../env";
import { recordGenerateTextUsage } from "../usage";
import { resolveSandboxGithubToken } from "../github-app";
import { getCapturedGatewayOidcToken } from "./gateway-auth";
import { getGatewayModel } from "./gateway-provider";
import { getActiveGatewayModelId } from "./model-context";
import {
  createVercelSandboxSession,
  type CreateSandboxSession,
  type SandboxSession,
  type VercelSandboxSession,
} from "./sandbox";
import {
  MAX_FILE_BYTES,
  MAX_FILE_PATH_CHARS,
  MAX_SHELL_COMMAND_CHARS,
  SandboxSecurityError,
  assertSafeBranchName,
  githubPullsApiUrl,
  githubRepoFullName,
  githubWriteAccessUnavailable,
  isAllowedGithubPullUrl,
  extractGithubRepoFullName,
  parseGithubHttpsRepo,
  parseGithubRepoFullName,
  redactSandboxText,
  resolveSandboxPath,
  sandboxBranchName,
  sanitizeGitText,
  sanitizePrBody,
  truncateSandboxText,
  SANDBOX_WORKSPACE_ROOT,
} from "./sandbox-security";

const MEMORY_NOTE_PATTERN = /MEMORY_NOTE:\s*([\s\S]+)$/i;

export type SandboxRunInput = {
  taskId: string;
  userId?: string;
  intention: string;
  endState: string;
  steps: string[];
  projectMemory: string[];
  repoUrl?: string;
  repoFullName?: string | null;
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
  }) => Promise<{
    text: string;
    usage?: unknown;
    totalUsage?: unknown;
    providerMetadata?: unknown;
    steps?: unknown;
  }>;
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
  prNote: string | null;
};

function workspaceRootOf(session: SandboxSession): string {
  return session.workspaceRoot?.trim() || SANDBOX_WORKSPACE_ROOT;
}

function parseChangedFiles(status: string, workspaceRoot: string): string[] {
  const prefix = `${workspaceRoot.replace(/\/+$/, "")}/`;
  return status
    .split("\n")
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => line.slice(3).trim())
    .filter(Boolean)
    .map((file) => {
      try {
        return resolveSandboxPath(file, workspaceRoot);
      } catch {
        return null;
      }
    })
    .filter((file): file is string => Boolean(file))
    .map((file) => (file.startsWith(prefix) ? file.slice(prefix.length) : file));
}

function parseNameOnlyFiles(output: string, workspaceRoot: string): string[] {
  const prefix = `${workspaceRoot.replace(/\/+$/, "")}/`;
  return output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => Boolean(line) && !line.includes(" ") && !line.includes(":"))
    .map((file) => {
      try {
        return resolveSandboxPath(file, workspaceRoot);
      } catch {
        return null;
      }
    })
    .filter((file): file is string => Boolean(file))
    .map((file) => (file.startsWith(prefix) ? file.slice(prefix.length) : file));
}

function uniqueFiles(files: string[]): string[] {
  return [...new Set(files)];
}

function isNothingToCommit(result: { stdout: string; stderr: string }): boolean {
  return /nothing to commit|no changes added to commit/i.test(
    `${result.stdout}\n${result.stderr}`,
  );
}

async function listCommittedFiles(
  session: SandboxSession,
  baseBranch: string,
  workspaceRoot: string,
  commandsRun: string[],
): Promise<string[]> {
  const ranged = await runGit(
    session,
    ["diff", "--name-only", `origin/${baseBranch}...HEAD`],
    commandsRun,
  );
  if (ranged.exitCode === 0) {
    return parseNameOnlyFiles(ranged.stdout, workspaceRoot);
  }
  const fallback = await runGit(
    session,
    ["diff", "--name-only", `${baseBranch}...HEAD`],
    commandsRun,
  );
  if (fallback.exitCode !== 0) return [];
  return parseNameOnlyFiles(fallback.stdout, workspaceRoot);
}

function extractMemoryNote(text: string, fallback: string): string {
  const match = text.match(MEMORY_NOTE_PATTERN);
  const note = match?.[1]?.trim();
  return truncateSandboxText(note || fallback, 280);
}

function hasGitPush(
  session: SandboxSession,
): session is VercelSandboxSession {
  return typeof (session as VercelSandboxSession).runGitPush === "function";
}

async function runGit(
  session: SandboxSession,
  args: string[],
  commandsRun: string[],
) {
  commandsRun.push(["git", ...args].join(" "));
  return session.runArgv("git", args);
}

function blockedWorkerCommand(command: string): string | null {
  if (/(^|[^\w./-])gh(\s|$)/.test(command)) {
    return "GitHub CLI is not used in this sandbox. Edit files with write_file; the harness commits, pushes with the GitHub App token, and opens the pull request.";
  }
  if (/\bgit\s+(commit|push|checkout|switch)\b/.test(command)) {
    return "Do not commit, push, or switch branches. Edit files with write_file; the harness commits, pushes, and opens the pull request.";
  }
  return null;
}

async function assertGitWorkspace(
  session: SandboxSession,
  commandsRun: string[],
) {
  const inside = await runGit(
    session,
    ["rev-parse", "--is-inside-work-tree"],
    commandsRun,
  );
  if (inside.exitCode !== 0) {
    throw new SandboxSecurityError(
      truncateSandboxText(
        `Sandbox workspace is not a git checkout: ${inside.stderr || inside.stdout || "git rev-parse failed"}`,
      ),
    );
  }
}

async function ensureWorkingBranch(
  session: SandboxSession,
  branch: string,
  commandsRun: string[],
) {
  const created = await runGit(session, ["checkout", "-b", branch], commandsRun);
  if (created.exitCode === 0) return;
  const switched = await runGit(session, ["checkout", branch], commandsRun);
  if (switched.exitCode !== 0) {
    throw new SandboxSecurityError(
      truncateSandboxText(
        `Could not create working branch ${branch}: ${created.stderr || switched.stderr || created.stdout}`,
      ),
    );
  }
}

async function detectBaseBranch(
  session: SandboxSession,
  commandsRun: string[],
): Promise<string> {
  const symbolic = await runGit(
    session,
    ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
    commandsRun,
  );
  const value = symbolic.stdout.trim().replace(/^origin\//, "");
  if (
    symbolic.exitCode === 0 &&
    /^[A-Za-z0-9._/-]+$/.test(value) &&
    !value.includes("..")
  ) {
    return value;
  }
  return "main";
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
  branch: string;
  baseBranch: string;
}): Promise<{ prUrl: string | null; note: string | null }> {
  if (input.changedFiles.length === 0) {
    return { prUrl: null, note: null };
  }
  let repo;
  try {
    repo = parseGithubHttpsRepo(input.repoUrl);
  } catch {
    return {
      prUrl: null,
      note: "Skipped PR creation because the repo URL is not a GitHub repository.",
    };
  }

  const fullName = githubRepoFullName(repo);
  const githubToken = input.githubToken?.trim() ?? "";
  if (!githubToken) {
    return {
      prUrl: null,
      note: githubWriteAccessUnavailable(
        fullName,
        "no write token was minted for this run",
      ),
    };
  }
  const session = input.session;
  if (!hasGitPush(session)) {
    return {
      prUrl: null,
      note: githubWriteAccessUnavailable(
        fullName,
        "sandbox session cannot authenticate git push",
      ),
    };
  }

  const branch = assertSafeBranchName(input.branch);
  const commitMessage = sanitizeGitText(`BusyBoy: ${input.intention}`);
  const title = sanitizeGitText(`BusyBoy: ${input.intention}`);
  const body = sanitizePrBody(
    [
      input.endState,
      "",
      "Changed files:",
      ...input.changedFiles.map((file) => `- ${file}`),
    ].join("\n"),
  );

  await runGit(input.session, ["config", "user.email", "busyboy@users.noreply.github.com"], input.commandsRun);
  await runGit(input.session, ["config", "user.name", "BusyBoy"], input.commandsRun);
  const checkout = await runGit(
    input.session,
    ["checkout", branch],
    input.commandsRun,
  );
  if (checkout.exitCode !== 0) {
    return {
      prUrl: null,
      note: truncateSandboxText(`Git checkout failed: ${checkout.stderr || checkout.stdout}`),
    };
  }
  await runGit(input.session, ["add", "-A"], input.commandsRun);
  const commit = await runGit(
    input.session,
    ["commit", "-m", commitMessage],
    input.commandsRun,
  );
  if (commit.exitCode !== 0 && !isNothingToCommit(commit)) {
    return {
      prUrl: null,
      note: truncateSandboxText(`Git commit failed: ${commit.stderr || commit.stdout}`),
    };
  }

  input.commandsRun.push(`git push origin ${branch}`);
  const push = await session.runGitPush({
    owner: repo.owner,
    repo: repo.repo,
    branch,
    token: githubToken,
  });
  if (push.exitCode !== 0) {
    return {
      prUrl: null,
      note: truncateSandboxText(`Git push failed: ${push.stderr || push.stdout}`),
    };
  }

  const apiUrl = githubPullsApiUrl(repo);
  const response = await input.fetchFn(apiUrl, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${githubToken}`,
      "Content-Type": "application/json",
      "User-Agent": "busyboy-alpha",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({
      title,
      head: branch,
      base: input.baseBranch,
      body,
    }),
  });
  const payload = (await response.json().catch(() => null)) as
    | { html_url?: string; message?: string }
    | null;
  if (
    !response.ok ||
    !payload?.html_url ||
    !isAllowedGithubPullUrl(payload.html_url, repo)
  ) {
    return {
      prUrl: null,
      note: truncateSandboxText(
        `GitHub PR creation failed (${response.status}): ${payload?.message ?? "unknown error"}`,
      ),
    };
  }
  return { prUrl: payload.html_url, note: null };
}

export async function runTaskInSandbox(
  input: SandboxRunInput,
): Promise<SandboxRunResult> {
  const timeoutMs = input.timeoutMs ?? getSandboxTimeoutMs();
  const maxSteps = input.maxSteps ?? getSandboxMaxSteps();
  const extractedRepo =
    input.repoFullName?.trim() ||
    extractGithubRepoFullName(
      [input.intention, input.endState, ...input.steps].join("\n"),
    );
  const repoFromName = extractedRepo
    ? parseGithubRepoFullName(extractedRepo)
    : null;
  const repoUrl =
    input.repoUrl ??
    (repoFromName
      ? `https://github.com/${repoFromName.owner}/${repoFromName.repo}.git`
      : getDefaultRepoUrl());
  const repo = parseGithubHttpsRepo(repoUrl);
  parseGithubRepoFullName(githubRepoFullName(repo));
  let githubToken: string | null;
  try {
    githubToken =
      input.githubToken === undefined
        ? await resolveSandboxGithubToken({
            userId: input.userId,
            owner: repo.owner,
            repo: repo.repo,
            fetchFn: input.fetchFn,
          })
        : input.githubToken;
  } catch (error) {
    const reason =
      error instanceof Error && error.message.trim()
        ? error.message
        : "write token could not be minted";
    throw new Error(
      reason.startsWith("GitHub write access for ")
        ? reason
        : githubWriteAccessUnavailable(githubRepoFullName(repo), reason),
    );
  }
  const factory = input.sandboxFactory ?? createVercelSandboxSession;
  const session =
    input.session ??
    (await factory({
      repoUrl,
      timeoutMs,
      githubToken,
    }));
  const commandsRun: string[] = [];
  const generate = (input.generateTextFn ?? generateText) as (options: {
    model: unknown;
    tools: unknown;
    stopWhen: unknown;
    instructions: string;
    prompt: string;
  }) => Promise<{
    text: string;
    usage?: unknown;
    totalUsage?: unknown;
    providerMetadata?: unknown;
    steps?: unknown;
  }>;

  try {
    const workspaceRoot = workspaceRootOf(session);
    await assertGitWorkspace(session, commandsRun);
    const branch = assertSafeBranchName(sandboxBranchName(input.taskId));
    await ensureWorkingBranch(session, branch, commandsRun);
    const baseBranch = await detectBaseBranch(session, commandsRun);

    const tools = {
      run_shell: tool({
        description:
          `Run a bash command in ${workspaceRoot}. Non-zero exit codes are returned, not thrown. Do not use gh, git commit, git push, or git checkout.`,
        inputSchema: z.object({
          command: z.string().min(1).max(MAX_SHELL_COMMAND_CHARS),
        }),
        execute: async ({ command }) => {
          commandsRun.push(redactSandboxText(command));
          const blocked = blockedWorkerCommand(command);
          if (blocked) {
            return { exitCode: 1, stdout: "", stderr: blocked };
          }
          const result = await session.runShell(command);
          return {
            exitCode: result.exitCode,
            stdout: truncateSandboxText(result.stdout),
            stderr: truncateSandboxText(result.stderr),
          };
        },
      }),
      read_file: tool({
        description: "Read a UTF-8 file from the sandbox workspace.",
        inputSchema: z.object({
          path: z.string().min(1).max(MAX_FILE_PATH_CHARS),
        }),
        execute: async ({ path }) => {
          const resolved = resolveSandboxPath(path, workspaceRoot);
          const content = await session.readFile(resolved);
          return {
            path: resolved,
            content: content == null ? null : truncateSandboxText(content),
          };
        },
      }),
      write_file: tool({
        description: "Write a UTF-8 file in the sandbox workspace.",
        inputSchema: z.object({
          path: z.string().min(1).max(MAX_FILE_PATH_CHARS),
          content: z.string().max(MAX_FILE_BYTES),
        }),
        execute: async ({ path, content }) => {
          const resolved = resolveSandboxPath(path, workspaceRoot);
          await session.writeFile(resolved, content);
          return { path: resolved, bytes: Buffer.byteLength(content, "utf8") };
        },
      }),
    };

    const result = await generate({
      model:
        input.model ??
        getGatewayModel(
          input.oidcToken ?? getCapturedGatewayOidcToken(),
          getActiveGatewayModelId(),
        ),
      tools,
      stopWhen: stepCountIs(maxSteps),
      instructions: [
        "You are a BusyBoy SubAgent executing an approved task inside an isolated Linux sandbox.",
        `The repository is already cloned at ${workspaceRoot} on branch ${branch}.`,
        "Use read_file, write_file, and run_shell to inspect the repo and make the requested file changes.",
        "Do not run gh, git commit, git push, or git checkout. GitHub CLI is not authenticated.",
        "The harness commits your file changes, pushes with the GitHub App installation token, and opens the pull request.",
        "If the end state requires a pull request or a code/docs change, you must actually edit the files before finishing.",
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

    await recordGenerateTextUsage(result, {
      role: "sandbox",
      model: getActiveGatewayModelId(),
      taskId: input.taskId,
    });

    const status = await runGit(session, ["status", "--short"], commandsRun);
    const diff = await runGit(session, ["diff", "--stat"], commandsRun);
    const committedFiles = await listCommittedFiles(
      session,
      baseBranch,
      workspaceRoot,
      commandsRun,
    );
    const changedFiles = uniqueFiles([
      ...parseChangedFiles(status.stdout, workspaceRoot),
      ...committedFiles,
    ]);
    const committedDiff =
      committedFiles.length > 0
        ? await runGit(
            session,
            ["diff", "--stat", `origin/${baseBranch}...HEAD`],
            commandsRun,
          )
        : null;
    const modelText = truncateSandboxText(result.text?.trim() || "Sandbox run finished.");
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
      branch,
      baseBranch,
    });

    const outputParts = [
      modelText.replace(MEMORY_NOTE_PATTERN, "").trim(),
      changedFiles.length > 0
        ? `Changed files:\n${changedFiles.map((file) => `- ${file}`).join("\n")}`
        : "Changed files: (none)",
      diff.stdout.trim()
        ? `Diff stat:\n${diff.stdout.trim()}`
        : committedDiff?.stdout.trim()
          ? `Diff stat:\n${committedDiff.stdout.trim()}`
          : null,
      commandsRun.length > 0
        ? `Commands run:\n${commandsRun.map((command) => `- ${redactSandboxText(command)}`).join("\n")}`
        : null,
      pr.prUrl ? `Pull request: ${pr.prUrl}` : pr.note,
    ].filter(Boolean);

    return {
      output: truncateSandboxText(outputParts.join("\n\n"), 8_000),
      memoryNote,
      changedFiles,
      commandsRun: commandsRun.map((command) => redactSandboxText(command)),
      prUrl: pr.prUrl,
      prNote: pr.note,
    };
  } finally {
    try {
      await session.stop();
    } catch {
      // Cleanup must still run, and a double-stop must not hide the original error.
    }
  }
}

export { SandboxSecurityError };
