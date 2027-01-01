import { describe, expect, it } from "vitest";
import {
  formatQuotedUserMessage,
  quoteFromMessage,
  replyChipLabel,
  snippetFromText,
} from "@/lib/reply-quote";
import {
  chatCardText,
  notificationTitle,
  statusLineText,
} from "@/lib/notifications/copy";

describe("reply quotes", () => {
  it("builds a chip label and model context from a quoted message", () => {
    const quote = quoteFromMessage({
      id: "m1",
      role: "assistant",
      kind: "assistant",
      content: "Please confirm the launch checklist.",
    });
    expect(quote.author).toBe("BusyBoy");
    expect(replyChipLabel(quote)).toBe(
      "Replying to BusyBoy · Please confirm the launch checklist.",
    );
    expect(formatQuotedUserMessage("Make it shorter", quote)).toContain(
      "Replying to BusyBoy: Please confirm the launch checklist.",
    );
    expect(snippetFromText("a".repeat(120)).endsWith("…")).toBe(true);
  });
});

describe("status copy", () => {
  it("does not repeat the event title in the chat status line", () => {
    const text = chatCardText({ type: "needs_you", refNumber: 4 });
    expect(text.startsWith(notificationTitle("needs_you"))).toBe(false);
    expect(statusLineText(`Needs You. ${text}`, "needs_you")).toBe(text);
  });
});
