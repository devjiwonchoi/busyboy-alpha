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
import { publishSandboxChanges } from "../github-publish";
import { getCapturedGatewayOidcToken } from "./gateway-auth";
import { getGatewayModel } from "./gateway-provider";
import { getActiveGatewayModelId } from "./model-context";
import {
  createVercelSandboxSession,
  type CreateSandboxSession,
  type SandboxSession,
} from "./sandbox";
import { exportSandboxChangeSet } from "./sandbox-export";
import {
  composeChatTaskResult,
  composeTaskDetailResult,
  stripMemoryNote,
} from "../task-result";
import { SANDBOX_WORKER_STYLE } from "./reply-style";
import { queueConnectorWrite } from "../connectors/actions";
import {
  connectorToolKind,
  connectorToolSchemas,
  executeConnectorTool,
  type ConnectorToolName,
} from "../connectors/tools";
import {
  MAX_FILE_BYTES,
  MAX_FILE_PATH_CHARS,
  MAX_SHELL_COMMAND_CHARS,
  SandboxSecurityError,
  assertSafeBranchName,
  githubRepoFullName,
  githubWriteAccessUnavailable,
  extractGithubRepoFullName,
  parseGithubHttpsRepo,
  parseGithubRepoFullName,
  redactSandboxText,
  resolveSandboxPath,
  sandboxBranchName,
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
      [key: string]: unknown;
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
  detail: string;
  memoryNote: string;
  changedFiles: string[];
  commandsRun: string[];
  diffStat: string;
  prUrl: string | null;
  prNote: string | null;
};

function workspaceRootOf(session: SandboxSession): string {
  return session.workspaceRoot?.trim() || SANDBOX_WORKSPACE_ROOT;
}

function extractMemoryNote(text: string, fallback: string): string {
  const match = text.match(MEMORY_NOTE_PATTERN);
  const note = match?.[1]?.trim();
  return truncateSandboxText(note || fallback, 280);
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
    return "GitHub CLI is not used in this sandbox. Edit files with write_file; the harness exports the change set and publishes it from the app server.";
  }
  if (/\bgit\s+(commit|push|checkout|switch)\b/.test(command)) {
    return "Do not commit, push, or switch branches. Edit files with write_file; the harness publishes the change set and opens the pull request.";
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

async function maybePublishPullRequest(input: {
  session: SandboxSession;
  intention: string;
  endState: string;
  repoUrl: string;
  githubToken: string | null;
  commandsRun: string[];
  fetchFn: typeof fetch;
  branch: string;
  baseBranch: string;
  workspaceRoot: string;
}): Promise<{ prUrl: string | null; note: string | null; changedFiles: string[] }> {
  let exported;
  try {
    exported = await exportSandboxChangeSet({
      session: input.session,
      workspaceRoot: input.workspaceRoot,
      baseBranch: input.baseBranch,
      commandsRun: input.commandsRun,
    });
  } catch (error) {
    return {
      prUrl: null,
      note: truncateSandboxText(
        error instanceof Error ? error.message : "Could not export sandbox changes",
      ),
      changedFiles: [],
    };
  }

  if (exported.changes.length === 0) {
    return { prUrl: null, note: null, changedFiles: [] };
  }

  let repo;
  try {
    repo = parseGithubHttpsRepo(input.repoUrl);
  } catch {
    return {
      prUrl: null,
      note: "Skipped PR creation because the repo URL is not a GitHub repository.",
      changedFiles: exported.changedFiles,
    };
  }

  const githubToken = input.githubToken?.trim() ?? "";
  if (!githubToken) {
    return {
      prUrl: null,
      note: githubWriteAccessUnavailable(
        githubRepoFullName(repo),
        "no write token was minted for this run",
      ),
      changedFiles: exported.changedFiles,
    };
  }

  try {
    const published = await publishSandboxChanges({
      owner: repo.owner,
      repo: repo.repo,
      branch: assertSafeBranchName(input.branch),
      baseBranch: input.baseBranch,
      token: githubToken,
      intention: input.intention,
      endState: input.endState,
      changes: exported.changes,
      fetchFn: input.fetchFn,
    });
    return {
      prUrl: published.prUrl,
      note: published.note,
      changedFiles: exported.changedFiles,
    };
  } catch (error) {
    return {
      prUrl: null,
      note: truncateSandboxText(
        error instanceof Error ? error.message : "GitHub publish failed",
      ),
      changedFiles: exported.changedFiles,
    };
  }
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
      ...connectorSandboxTools(input.userId),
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
        "Connected Notion and Slack tools run on the trusted server. Read tools execute immediately. Write tools only queue a Needs You approval card. Connector tokens are never available in the sandbox.",
        "Do not run gh, git commit, git push, or git checkout. GitHub CLI is not authenticated.",
        "The harness exports your file changes and publishes them from the trusted app server.",
        "If the end state requires a pull request or a code/docs change, you must actually edit the files before finishing.",
        "When you modify code, run verification commands such as pnpm typecheck or pnpm test when relevant.",
        "Stay within the given end state. Do not print secrets.",
        SANDBOX_WORKER_STYLE,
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

    const diff = await runGit(session, ["diff", "--stat"], commandsRun);
    const modelText = truncateSandboxText(result.text?.trim() || "Sandbox run finished.");

    const pr = await maybePublishPullRequest({
      session,
      intention: input.intention,
      endState: input.endState,
      repoUrl,
      githubToken,
      commandsRun,
      fetchFn: input.fetchFn ?? fetch,
      branch,
      baseBranch,
      workspaceRoot,
    });
    const changedFiles = pr.changedFiles;
    const memoryNote = extractMemoryNote(
      modelText,
      changedFiles.length > 0
        ? `Changed ${changedFiles.join(", ")}`
        : modelText.slice(0, 280),
    );

    const narrative = stripMemoryNote(modelText);
    const redactedCommands = commandsRun.map((command) => redactSandboxText(command));
    const diffStat = diff.stdout.trim();
    const fallbackOutcome =
      changedFiles.length > 0
        ? `Updated ${changedFiles.join(", ")}.`
        : "Sandbox run finished.";
    const output = composeChatTaskResult({
      narrative,
      fallbackOutcome,
      prUrl: pr.prUrl,
      changedFiles,
      note: pr.prUrl ? null : pr.note,
    });

    return {
      output,
      detail: truncateSandboxText(
        composeTaskDetailResult({
          chatResult: output,
          narrative,
          diffStat,
          commandsRun: redactedCommands,
        }),
        8_000,
      ),
      memoryNote,
      changedFiles,
      commandsRun: redactedCommands,
      diffStat,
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

function connectorSandboxTools(userId?: string) {
  if (!userId) return {};
  const make = (toolName: ConnectorToolName) =>
    tool({
      description:
        connectorToolKind(toolName) === "write"
          ? `${toolName} queues a connector write for user approval on the trusted server.`
          : `${toolName} reads connected data through the trusted server.`,
      inputSchema: connectorToolSchemas[toolName] as never,
      execute: async (args: Record<string, unknown>) => {
        if (connectorToolKind(toolName) === "write") {
          const action = await queueConnectorWrite({
            userId,
            toolName,
            args,
          });
          return { pendingApproval: true, summary: action.summary };
        }
        return executeConnectorTool({
          userId,
          toolName,
          args,
        });
      },
    });
  return {
    notion_search: make("notion_search"),
    notion_read_page: make("notion_read_page"),
    notion_create_page: make("notion_create_page"),
    notion_update_page: make("notion_update_page"),
    slack_search: make("slack_search"),
    slack_read_channel: make("slack_read_channel"),
    slack_read_thread: make("slack_read_thread"),
    slack_send_message: make("slack_send_message"),
  };
}

export { SandboxSecurityError };
