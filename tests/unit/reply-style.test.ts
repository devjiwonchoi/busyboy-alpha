import { describe, expect, it } from "vitest";
import {
  CHAT_INSTRUCTIONS,
  CLASSIFY_INSTRUCTIONS,
  DECOMPOSE_INSTRUCTIONS,
  REPLY_STYLE_GUIDE,
  RUN_STEP_INSTRUCTIONS,
  compactPlanCopy,
} from "@/lib/agent/reply-style";
import { assembleMainSystemPrompt } from "@/lib/agent/harness-prompt";
import { WEB_CHAT_INSTRUCTIONS } from "@/lib/agent/web-tools";

const STYLE_RULES = [
  "Reply in the user's language",
  "Korean 존댓말",
  "Lead with the answer",
  "Usually one or two sentences",
  "Do not restate the question",
  "Here is the summary",
  "요약하면",
  "Here's...",
  "filler closing",
  "Do not add a recap",
  "plain words",
  "complete sentences",
  "label: value",
  "Prefer prose",
  "lists or headers only for genuinely parallel items",
  "Cite sources inline as markdown links",
  "short descriptive labels",
  "Only cite URLs that came back from web_search or read_web_page",
  "Do not add a separate Sources list",
  "Never invent causes or data",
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
  it("puts the concise assistant rules on Main chat and classify prompts", () => {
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

  it("introduces the assistant as BusyBoy and asks for inline citations", () => {
    const prompt = assembleMainSystemPrompt({
      globalMemories: [],
      projectMemories: [],
      agentNotes: [],
    });
    expect(prompt).toContain("You are BusyBoy.");
    expect(prompt).toContain(REPLY_STYLE_GUIDE);
    expect(prompt).not.toMatch(/lists sources below the reply/i);
    expect(WEB_CHAT_INSTRUCTIONS).toContain("Cite sources inline as markdown links");
    expect(WEB_CHAT_INSTRUCTIONS).not.toMatch(/structured sources below the reply/i);
    expect(CHAT_INSTRUCTIONS).toContain("You are BusyBoy");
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
