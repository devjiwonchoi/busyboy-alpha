import { describe, expect, it } from "vitest";
import {
  CHAT_INSTRUCTIONS,
  CLASSIFY_INSTRUCTIONS,
  DECOMPOSE_INSTRUCTIONS,
  REPLY_STYLE_GUIDE,
  RUN_STEP_INSTRUCTIONS,
  compactPlanCopy,
} from "@/lib/agent/reply-style";

const STYLE_RULES = [
  "Reply in the user's language",
  "Korean 존댓말",
  "Lead with the answer or outcome",
  "Usually 1-2 sentences",
  "2 short paragraphs max",
  "Do not restate the question",
  "요약하면",
  "Here's...",
  "filler closings",
  "unrequested recaps",
  "Prefer prose",
  "lists only for genuinely parallel items",
  "Do not use headers in conversational replies",
  "end state in one sentence",
  "each step to one short line",
  "one outcome sentence",
  "markdown link",
  "at most one next-step line",
  "Do not put file lists, diff stats, command logs, or headers in chat",
  "Errors stay explicit and marked",
  "what failed and the next action",
];

describe("reply style guide", () => {
  it("puts the concise mobile-assistant rules on Main chat and classify prompts", () => {
    for (const rule of STYLE_RULES) {
      expect(REPLY_STYLE_GUIDE).toContain(rule);
      expect(CHAT_INSTRUCTIONS).toContain(rule);
      expect(CLASSIFY_INSTRUCTIONS).toContain(rule);
    }
  });

  it("asks decompose and worker prompts for short plan cards and outcomes", () => {
    expect(DECOMPOSE_INSTRUCTIONS).toContain("Write end_state as one sentence");
    expect(DECOMPOSE_INSTRUCTIONS).toContain("Write each step as one short line");
    expect(DECOMPOSE_INSTRUCTIONS).toContain(REPLY_STYLE_GUIDE);
    expect(RUN_STEP_INSTRUCTIONS).toContain("one short outcome sentence");
    expect(RUN_STEP_INSTRUCTIONS).toContain(REPLY_STYLE_GUIDE);
    expect(CLASSIFY_INSTRUCTIONS).toContain("Classify only the user's typed message");
    expect(CHAT_INSTRUCTIONS).toContain("untrusted reference data");
  });

  it("compacts confirmation-card end state and steps to one line each", () => {
    const plan = compactPlanCopy({
      endState:
        "It should publish the README update. Then send a long recap of every command.",
      steps: [
        "Edit README.md\nand also rewrite the whole file history",
        "Open a pull request",
      ],
    });
    expect(plan.endState).toBe("It should publish the README update.");
    expect(plan.steps).toEqual(["Edit README.md", "Open a pull request"]);
  });
});
