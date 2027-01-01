import "server-only";

import { createScopedDb } from "../db/scoped";
import type { RunnerJobInput, RunnerJobResult } from "../db/schema";
import { resolveSandboxGithubToken } from "../github-app";
import { parseGithubHttpsRepo, parseGithubRepoFullName } from "../agent/sandbox-security";
import { isAllowedGithubPullUrl } from "../agent/sandbox-security";
import { newId } from "../ids";
import { chooseLocalCli } from "./choose-cli";
import { isHeartbeatFresh } from "./route";
import {
  RUNNER_WAIT_POLL_MS,
  RUNNER_WAIT_POLL_TEST_MS,
  type TaskRunner,
  type TaskStepInput,
  type TaskStepResult,
} from "./types";
import type { StructuredTaskResult } from "../task-result";
import { persistStepSession, startStepSession } from "./step-session";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pollMs() {
  return process.env.VITEST === "true" ? RUNNER_WAIT_POLL_TEST_MS : 1_000;
}

function structuredFrom(output: string): StructuredTaskResult {
  return {
    outcome: output.slice(0, 220) || "Local runner finished.",
    prUrl: null,
    prState: "none",
    ciState: "none",
    next: null,
    kind: "done",
  };
}

async function mintToken(input: TaskStepInput): Promise<string | null> {
  const fullName = input.context.repoFullName?.trim();
  if (!fullName) return null;
  try {
    const repo = parseGithubRepoFullName(fullName);
    return await resolveSandboxGithubToken({
      userId: input.userId,
      owner: repo.owner,
      repo: repo.repo,
    });
  } catch {
    return null;
  }
}

async function openPullRequest(input: {
  repoFullName: string;
  branch: string;
  token: string;
  intention: string;
}): Promise<string | null> {
  const repo = parseGithubRepoFullName(input.repoFullName);
  const response = await fetch(
    `https://api.github.com/repos/${repo.owner}/${repo.repo}/pulls`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${input.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        title: input.intention.slice(0, 72) || "BusyBoy local runner change",
        head: input.branch,
        base: "main",
        body: input.intention,
        draft: true,
      }),
    },
  );
  const body = (await response.json().catch(() => null)) as
    | { html_url?: string }
    | null;
  const url = body?.html_url ?? "";
  if ((response.status === 201 || response.status === 200) && isAllowedGithubPullUrl(url, repo)) {
    return url;
  }
  const existing = await fetch(
    `https://api.github.com/repos/${repo.owner}/${repo.repo}/pulls?head=${encodeURIComponent(`${repo.owner}:${input.branch}`)}&state=open`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${input.token}`,
      },
    },
  );
  const rows = (await existing.json().catch(() => null)) as Array<{ html_url?: string }> | null;
  const reused = rows?.[0]?.html_url ?? "";
  return isAllowedGithubPullUrl(reused, repo) ? reused : null;
}

export class LocalDaemonRunner implements TaskRunner {
  readonly kind = "local" as const;

  constructor(
    readonly id: string,
    private readonly userId: string,
  ) {}

  async runStep(input: TaskStepInput): Promise<TaskStepResult> {
    const db = createScopedDb(this.userId);
    const runner = await db.getRunner(this.id);
    if (!runner || !isHeartbeatFresh(runner, new Date())) {
      throw new Error("The local runner went offline before the step started.");
    }
    const clis = runner.capabilities?.clis ?? [];
    const cli = await chooseLocalCli({
      userId: this.userId,
      clis,
      intention: input.intention,
      typedRequest: input.context.typedRequest,
    });
    const githubToken = await mintToken(input);
    const task = await db.getTask(input.taskId);
    const payload: RunnerJobInput = {
      intention: input.intention,
      endState: input.endState,
      steps: input.steps,
      cli,
      checkpoint: input.checkpoint,
      repoUrl: input.context.repoUrl,
      repoFullName: input.context.repoFullName,
      typedRequest: input.context.typedRequest,
      projectMemory: input.context.projectMemory,
      ciLogs: input.context.ciLogs,
    };
    const job = await db.insertRunnerJob({
      id: newId(),
      taskId: input.taskId,
      runnerId: this.id,
      attempt: task?.attempt ?? 0,
      payload,
    });
    if (!job) throw new Error("Could not queue the local runner job.");
    await startStepSession({
      userId: this.userId,
      taskId: input.taskId,
      attempt: task?.attempt ?? 0,
      runnerId: this.id,
      runnerKind: "local",
      cli,
      stepIndex: task?.currentStep ?? 0,
      stepTitle: task?.steps[task.currentStep] ?? null,
      jobId: job.id,
    });

    await input.onEvent?.({
      type: "runner_step_started",
      payload: {
        runnerId: this.id,
        kind: this.kind,
        cli,
        branch: input.checkpoint.branch,
        commit: input.checkpoint.commit,
        jobId: job.id,
      },
    });

    for (;;) {
      const current = await db.getTask(input.taskId);
      if (!current || current.status !== "in_progress") {
        throw new Error(`Task ${input.taskId} stopped while the local runner was working.`);
      }
      const live = await db.getRunner(this.id);
      if (!live || !isHeartbeatFresh(live, new Date())) {
        throw new Error("The local runner went offline during the step.");
      }
      const latest = await db.getRunnerJob(job.id);
      if (!latest) throw new Error("The local runner job disappeared.");
      if (latest.status === "limit") {
        throw new Error(latest.error || "The local runner hit a subscription limit.");
      }
      if (latest.status === "failed") {
        throw new Error(latest.error || "The local runner failed.");
      }
      if (latest.status === "done" && latest.result) {
        const result = latest.result as RunnerJobResult;
        let prUrl: string | null = null;
        if (
          result.changedFiles.length > 0 &&
          result.branch &&
          input.context.repoFullName &&
          githubToken &&
          githubToken !== "ghs_mock_token"
        ) {
          try {
            parseGithubHttpsRepo(
              input.context.repoUrl ||
                `https://github.com/${input.context.repoFullName}.git`,
            );
            prUrl = await openPullRequest({
              repoFullName: input.context.repoFullName,
              branch: result.branch,
              token: githubToken,
              intention: input.intention,
            });
          } catch {
            prUrl = null;
          }
        }
        const structured = structuredFrom(result.output);
        structured.prUrl = prUrl;
        structured.prState = prUrl ? "open" : "none";
        await persistStepSession({
          userId: this.userId,
          taskId: input.taskId,
          attempt: current?.attempt ?? latest.attempt,
          runnerId: this.id,
          runnerKind: "local",
          cli: result.session?.cli ?? cli,
          cliSessionId: result.session?.cliSessionId ?? null,
          thread: result.session?.thread ?? {
            messages: [{ role: "assistant", content: result.output }],
            toolCalls: [],
            commands: result.commandsRun.map((command) => ({
              command,
              output: "",
              exitCode: null,
            })),
            fileEdits: result.changedFiles.map((file) => ({
              path: file,
              action: "update",
            })),
            commitSha: result.commit,
          },
          commitSha: result.commit,
          jobId: job.id,
          stepIndex: current?.currentStep ?? 0,
          stepTitle: current?.steps[current.currentStep] ?? null,
        });
        await input.onEvent?.({
          type: "runner_step_finished",
          payload: {
            runnerId: this.id,
            kind: this.kind,
            cli,
            branch: result.branch,
            commit: result.commit,
            prUrl,
            cliSessionId: result.session?.cliSessionId ?? null,
          },
        });
        return {
          output: result.output,
          detail: result.detail || result.output,
          memoryNote: result.memoryNote,
          changedFiles: result.changedFiles,
          commandsRun: result.commandsRun,
          diffStat: result.diffStat,
          prUrl,
          prNote: prUrl ? "Opened from the local runner branch." : null,
          branch: result.branch,
          commit: result.commit,
          structured,
          screenshots: [],
          screenshotAttachments: [],
        };
      }
      await sleep(pollMs());
    }
  }
}

export { RUNNER_WAIT_POLL_MS, RUNNER_WAIT_POLL_TEST_MS };
