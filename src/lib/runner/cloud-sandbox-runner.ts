import "server-only";

import {
  runTaskInSandbox,
  type SandboxRunInput,
  type SandboxRunResult,
} from "../agent/sandbox-runner";
import { createScopedDb } from "../db/scoped";
import { persistStepSession, startStepSession } from "./step-session";
import type { TaskRunner, TaskStepInput, TaskStepResult } from "./types";

export type CloudSandboxRunnerOptions = Omit<
  SandboxRunInput,
  | "taskId"
  | "userId"
  | "intention"
  | "endState"
  | "steps"
  | "typedRequest"
  | "retrieval"
  | "projectMemory"
  | "repoUrl"
  | "repoFullName"
  | "attachments"
  | "targetBranch"
  | "reuseExisting"
  | "prNumber"
  | "ciLogs"
  | "checkpointCommit"
> & {
  runTaskInSandbox?: typeof runTaskInSandbox;
};

function toStepResult(result: SandboxRunResult): TaskStepResult {
  return {
    output: result.output,
    detail: result.detail,
    memoryNote: result.memoryNote,
    changedFiles: result.changedFiles,
    commandsRun: result.commandsRun,
    diffStat: result.diffStat,
    prUrl: result.prUrl,
    prNote: result.prNote,
    branch: result.branch,
    commit: result.commit,
    structured: result.structured,
    screenshots: result.screenshots,
    screenshotAttachments: result.screenshotAttachments,
  };
}

export class CloudSandboxRunner implements TaskRunner {
  readonly kind = "cloud" as const;

  constructor(
    readonly id: string,
    private readonly options: CloudSandboxRunnerOptions = {},
  ) {}

  async runStep(input: TaskStepInput): Promise<TaskStepResult> {
    await input.onEvent?.({
      type: "runner_step_started",
      payload: {
        runnerId: this.id,
        kind: this.kind,
        branch: input.checkpoint.branch,
        commit: input.checkpoint.commit,
      },
    });
    const startedTask = await createScopedDb(input.userId).getTask(input.taskId);
    await startStepSession({
      userId: input.userId,
      taskId: input.taskId,
      attempt: startedTask?.attempt ?? 0,
      runnerId: this.id,
      runnerKind: "cloud",
      stepIndex: startedTask?.currentStep ?? 0,
      stepTitle: startedTask?.steps[startedTask.currentStep] ?? null,
    });
    const run = this.options.runTaskInSandbox ?? runTaskInSandbox;
    const reuseExisting = Boolean(
      input.context.reuseExisting || input.checkpoint.commit,
    );
    const result = await run({
      taskId: input.taskId,
      userId: input.userId,
      intention: input.intention,
      endState: input.endState,
      steps: input.steps,
      typedRequest: input.context.typedRequest,
      retrieval: input.context.retrieval,
      projectMemory: input.context.projectMemory,
      repoUrl: input.context.repoUrl,
      repoFullName: input.context.repoFullName,
      timeoutMs: this.options.timeoutMs,
      maxSteps: this.options.maxSteps,
      session: this.options.session,
      sandboxFactory: this.options.sandboxFactory,
      generateTextFn: this.options.generateTextFn,
      generateOutcomeFn: this.options.generateOutcomeFn,
      model: this.options.model,
      githubToken: this.options.githubToken,
      githubReadToken: this.options.githubReadToken,
      fetchFn: this.options.fetchFn,
      oidcToken: this.options.oidcToken,
      attachments: input.context.attachments,
      targetBranch: input.checkpoint.branch ?? undefined,
      reuseExisting,
      prNumber: input.context.prNumber,
      ciLogs: input.context.ciLogs,
      checkpointCommit: input.checkpoint.commit,
    });
    const task = await createScopedDb(input.userId).getTask(input.taskId);
    await persistStepSession({
      userId: input.userId,
      taskId: input.taskId,
      attempt: task?.attempt ?? 0,
      runnerId: this.id,
      runnerKind: "cloud",
      cli: null,
      cliSessionId: result.sessionId,
      thread: result.sessionThread,
      commitSha: result.commit,
      artifacts: result.sessionArtifacts,
      stepIndex: task?.currentStep ?? 0,
      stepTitle: task?.steps[task.currentStep] ?? null,
    });
    await input.onEvent?.({
      type: "runner_step_finished",
      payload: {
        runnerId: this.id,
        kind: this.kind,
        branch: result.branch,
        commit: result.commit,
        prUrl: result.prUrl,
        cliSessionId: result.sessionId,
      },
    });
    return toStepResult(result);
  }
}
