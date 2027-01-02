import "server-only";

import { generateText, Output } from "ai";
import { z } from "zod";
import { taskRequestsPullRequest } from "../github-target";
import { recordGenerateTextUsage } from "../usage";
import { logGenerateTextResult } from "../work-log";
import { getCapturedGatewayOidcToken } from "./gateway-auth";
import { getGatewayModel } from "./gateway-provider";
import { getActiveGatewayModelId } from "./model-context";

export type SandboxTaskText = {
  intention: string;
  endState: string;
  steps: string[];
};

export type EndStateEvidence = SandboxTaskText & {
  changedFiles: string[];
  prUrl: string | null;
  prNote?: string | null;
  commandsRun?: string[];
  diffStat?: string | null;
  workerSummary?: string | null;
  ciState?: string | null;
};

export type EndStateJudgment = {
  met: boolean;
  evidence: string;
};

export const endStateJudgmentSchema = z.object({
  met: z.boolean(),
  evidence: z.string(),
});

type EndStateJudge = (input: EndStateEvidence) => Promise<EndStateJudgment>;

let testJudge: EndStateJudge | null = null;

export function setEndStateJudgeForTests(judge: EndStateJudge | null) {
  testJudge = judge;
}

export function unmetPublishEndState(input: {
  intention?: string;
  endState: string;
  steps?: string[];
  changedFiles: string[];
  prUrl: string | null;
  prNote?: string | null;
}): string | null {
  if (input.prUrl) return null;
  if (
    !taskRequestsPullRequest({
      intention: input.intention ?? "",
      endState: input.endState,
      steps: input.steps,
    })
  ) {
    return null;
  }
  const note = input.prNote?.trim();
  return [
    "The pull request could not be opened.",
    `Expected: ${input.endState}.`,
    note || null,
  ]
    .filter(Boolean)
    .join(" ");
}

export async function judgeTaskEndState(
  input: EndStateEvidence & {
    generateJudgmentFn?: (input: {
      prompt: string;
      instructions: string;
    }) => Promise<EndStateJudgment>;
    allowModel?: boolean;
    model?: Parameters<typeof generateText>[0]["model"];
    oidcToken?: string;
    taskId?: string;
  },
): Promise<EndStateJudgment> {
  if (testJudge) return testJudge(input);
  if (input.generateJudgmentFn) {
    return input.generateJudgmentFn({
      prompt: endStatePrompt(input),
      instructions: END_STATE_JUDGE_INSTRUCTIONS,
    });
  }
  if (input.allowModel === false || process.env.VITEST === "true") {
    return {
      met: true,
      evidence: input.workerSummary?.trim() || "The worker reported the end state.",
    };
  }

  try {
    const result = await generateText({
      model:
        input.model ??
        getGatewayModel(
          input.oidcToken ?? getCapturedGatewayOidcToken(),
          getActiveGatewayModelId(),
        ),
      instructions: END_STATE_JUDGE_INSTRUCTIONS,
      output: Output.object({ schema: endStateJudgmentSchema }),
      prompt: endStatePrompt(input),
    });
    await recordGenerateTextUsage(result, {
      role: "sandbox",
      model: getActiveGatewayModelId(),
      taskId: input.taskId,
    });
    await logGenerateTextResult(result, {
      model: getActiveGatewayModelId(),
      phase: "end_state",
    });
    const parsed = endStateJudgmentSchema.parse(result.output);
    return {
      met: parsed.met,
      evidence: parsed.evidence.trim() || "The model judged the end state.",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "End-state judgment failed.";
    return { met: false, evidence: message };
  }
}

const END_STATE_JUDGE_INSTRUCTIONS = [
  "You judge whether a BusyBoy task end state is met.",
  "Use only the provided evidence: worker summary, changed files, pull request, CI, commands, and diff.",
  "A task can meet its end state with no file changes and no pull request when the end state is research, a summary, or another read-only outcome.",
  "If the end state asks for a code or docs change, require evidence of that change.",
  "If the end state asks for a pull request, require a pull request URL.",
  "Do not invent missing evidence. Return met and a short evidence sentence.",
].join(" ");

function endStatePrompt(input: EndStateEvidence): string {
  return [
    `Intention: ${input.intention}`,
    `End state: ${input.endState}`,
    `Steps: ${input.steps.join(" | ") || "(none)"}`,
    `Changed files: ${input.changedFiles.join(", ") || "(none)"}`,
    `Pull request: ${input.prUrl ?? "(none)"}`,
    `PR note: ${input.prNote ?? "(none)"}`,
    `CI: ${input.ciState ?? "(none)"}`,
    `Diff: ${input.diffStat ?? "(none)"}`,
    `Commands: ${(input.commandsRun ?? []).join(" | ") || "(none)"}`,
    `Worker summary: ${input.workerSummary ?? "(none)"}`,
  ].join("\n");
}
