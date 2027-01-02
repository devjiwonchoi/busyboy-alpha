import "server-only";

import { generateText, Output } from "ai";
import { z } from "zod";
import { recordGenerateTextUsage } from "../usage";
import { logGenerateTextResult } from "../work-log";
import {
  fallbackOutcome,
  isSafeOutcomeSentence,
  type CiState,
  type PrState,
  type TaskChatKind,
} from "../task-result";
import { prefersKorean } from "./language";
import { getCapturedGatewayOidcToken } from "./gateway-auth";
import { getGatewayModel } from "./gateway-provider";
import { getActiveGatewayModelId } from "./model-context";

export const outcomeSchema = z.object({
  outcome: z.string(),
});

export type GenerateOutcomeInput = {
  intention: string;
  endState: string;
  kind?: TaskChatKind;
  prUrl?: string | null;
  prState?: PrState;
  ciState?: CiState;
  prTitle?: string | null;
  prSummary?: string | null;
  diffSummary?: string | null;
  narrative?: string | null;
  generateOutcomeFn?: (input: {
    prompt: string;
    instructions: string;
  }) => Promise<{ outcome?: string; text?: string }>;
  allowModel?: boolean;
  model?: Parameters<typeof generateText>[0]["model"];
  oidcToken?: string;
  taskId?: string;
};

function outcomeInstructions(korean: boolean): string {
  return [
    "Write exactly one sentence describing the user-facing behavior change or current task state.",
    korean
      ? "Write in warm, plain Korean 존댓말."
      : "Write in the same language as the intention and end state.",
    "Describe what is now true for the user, not files, commands, diffs, or implementation steps.",
    "Do not mention filenames, paths, line counts, insertions, deletions, or command output.",
    "Do not include a URL, markdown, headers, or a list.",
    "If CI is failing or the result is partial, do not say the work is done.",
    "Return only the outcome field.",
  ].join(" ");
}

function outcomePrompt(input: GenerateOutcomeInput): string {
  return [
    `Kind: ${input.kind ?? "done"}`,
    `Intention: ${input.intention}`,
    `End state: ${input.endState}`,
    `PR URL: ${input.prUrl ?? "(none)"}`,
    `PR state: ${input.prState ?? "none"}`,
    `CI state: ${input.ciState ?? "none"}`,
    `PR title: ${input.prTitle ?? "(none)"}`,
    `PR summary: ${input.prSummary ?? "(none)"}`,
    `Diff summary: ${input.diffSummary ?? "(none)"}`,
    `Worker notes: ${input.narrative ?? "(none)"}`,
  ].join("\n");
}

function readOutcome(value: { outcome?: string; text?: string } | null | undefined): string {
  const fromField = value?.outcome?.trim() ?? "";
  if (fromField) return fromField;
  return value?.text?.trim() ?? "";
}

export async function generateTaskOutcome(
  input: GenerateOutcomeInput,
): Promise<string> {
  const korean = prefersKorean(input.intention, input.endState);
  const fallback = fallbackOutcome({
    kind: input.kind,
    prUrl: input.prUrl,
    ciState: input.ciState,
  });
  const instructions = outcomeInstructions(korean);
  const prompt = outcomePrompt(input);

  try {
    let generated = "";
    if (input.generateOutcomeFn) {
      generated = readOutcome(await input.generateOutcomeFn({ prompt, instructions }));
    } else if (input.allowModel !== false) {
      const result = await generateText({
        model:
          input.model ??
          getGatewayModel(
            input.oidcToken ?? getCapturedGatewayOidcToken(),
            getActiveGatewayModelId(),
          ),
        instructions,
        output: Output.object({ schema: outcomeSchema }),
        prompt,
      });
      await recordGenerateTextUsage(result, {
        role: "sandbox",
        model: getActiveGatewayModelId(),
        taskId: input.taskId,
      });
      await logGenerateTextResult(result, {
        model: getActiveGatewayModelId(),
        phase: "outcome",
      });
      generated = outcomeSchema.parse(result.output).outcome;
    }
    const sentence = generated.trim().replace(/\s+/g, " ");
    if (isSafeOutcomeSentence(sentence)) return sentence;
  } catch {
    // Fall through to the neutral one-liner.
  }
  return fallback;
}
