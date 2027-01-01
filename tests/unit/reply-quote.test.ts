import { describe, expect, it } from "vitest";
import {
  formatQuotedUserMessage,
  parseReplyQuote,
  quoteFromMessage,
  replyChipLabel,
  snippetFromText,
} from "@/lib/reply-quote";
import { safeChatHref } from "@/lib/public-http-url";
import {
  chatCardText,
  notificationTitle,
  statusLineLinkLabel,
  statusLineText,
  statusLineTitle,
} from "@/lib/notifications/copy";
import { planCardTitle } from "@/lib/plan-card-summary";
import {
  contractEndStateLines,
  endStateMark,
  stepMark,
} from "@/lib/task-contract";
import { parseNeedsYouAction } from "@/lib/needs-you-action";
import { recoveryAttempts, recoveryTitle } from "@/lib/recovery-chat";
import { pendingDecisionItem } from "@/lib/pending-decision-items";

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

  it("treats stored quote fields as plain text", () => {
    const quote = parseReplyQuote({
      messageId: "m1",
      author: "<img src=x onerror=alert(1)>",
      snippet: "Hello\u0000world",
      content: "<script>alert(1)</script> keep this",
    });
    expect(quote?.author).toBe("BusyBoy");
    expect(quote?.snippet).toBe("Helloworld");
    expect(quote?.content).toBe("<script>alert(1)</script> keep this");
  });
});

describe("chat hrefs", () => {
  it("allows in-app paths and http(s) links only", () => {
    expect(safeChatHref("/tasks/12")).toBe("/tasks/12");
    expect(safeChatHref("https://github.com/devjiwonchoi/busyboy-alpha/pull/22")).toBe(
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/22",
    );
    expect(safeChatHref("javascript:alert(1)")).toBeUndefined();
    expect(safeChatHref("data:text/html,hi")).toBeUndefined();
    expect(safeChatHref("//evil.example")).toBeUndefined();
  });
});

describe("status copy", () => {
  it("does not repeat the event title in the chat status line", () => {
    const text = chatCardText({ type: "needs_you", refNumber: 4 });
    expect(text.startsWith(notificationTitle("needs_you"))).toBe(false);
    expect(statusLineText(`${notificationTitle("needs_you")}. ${text}`, "needs_you")).toBe(
      text,
    );
    expect(statusLineTitle("Approve or edit #12.", "pr_ready")).toBe(
      "PR ready for review",
    );
    expect(
      statusLineLinkLabel({
        href: "https://github.com/devjiwonchoi/busyboy-alpha/pull/59",
        eventType: "pr_ready",
      }),
    ).toBe("PR #59");
  });
});

describe("plan and recovery cards", () => {
  it("titles the plan card and marks live contract progress", () => {
    expect(planCardTitle("Write local setup guide")).toBe(
      "Start: Write local setup guide",
    );
    expect(contractEndStateLines("One.\nTwo.")).toEqual(["One.", "Two."]);
    expect(endStateMark("needs_you")).toBe("pending");
    expect(endStateMark("done")).toBe("complete");
    expect(stepMark(0, 0, "in_progress", 3)).toBe("running");
    expect(stepMark(0, 1, "in_progress", 3)).toBe("complete");
    expect(stepMark(1, 1, "in_progress", 3)).toBe("running");
  });

  it("reads the structured needs-you action", () => {
    const action = parseNeedsYouAction({
      label: "Reconnect GitHub",
      kind: "reconnect_github",
      reason: "GitHub rejected the current credentials.",
      payload: { href: "/settings" },
      attempts: [
        { what: "retry", outcome: "failed", at: "2027-01-01T00:00:00.000Z" },
        { what: "fresh_sandbox", outcome: "failed", at: "2027-01-01T00:01:00.000Z" },
        { what: "switch_runner", outcome: "failed", at: "2027-01-01T00:02:00.000Z" },
      ],
    });
    expect(action?.kind).toBe("reconnect_github");
    expect(
      recoveryAttempts({
        needsYouAction: action,
      }),
    ).toBe(3);
    expect(
      recoveryTitle(
        {
          needsYouAction: {
            label: "Reconnect GitHub",
            kind: "reconnect_github",
            reason: "GitHub rejected the current credentials.",
            payload: { href: "/settings" },
            attempts: [],
          },
        },
        "fallback",
      ),
    ).toBe("Reconnect GitHub?");
    expect(
      pendingDecisionItem(
        {
          id: "m1",
          kind: "confirmation",
          content: "expired",
          taskId: "t1",
          payload: {
            recoveryExhausted: true,
            taskTitle: "Daily task summary",
            needsYouAction: {
              label: "Reconnect GitHub",
              kind: "reconnect_github",
              reason: "GitHub rejected the current credentials.",
              payload: { href: "/settings" },
              attempts: [],
            },
          },
        },
        [{ id: "t1", intention: "Daily task summary" }],
      ).label,
    ).toBe("Reconnect GitHub");
  });
});
