import { describe, expect, it } from "vitest";
import "../helpers";
import { createPrivateMainTools, createMainTools } from "@/lib/agent/main-tools";

describe("private Main has no browser tools", () => {
  it("does not expose browser tools on the private Main toolset", () => {
    const ctx = {
      userId: "tester",
      messageId: "private-main",
      typedRequest: "verify the preview",
      recentMessages: [],
      attachments: [],
      sources: [],
      toolErrors: [],
      untrustedContent: true,
    };
    const privateTools = createPrivateMainTools(ctx);
    const mainTools = createMainTools(ctx);
    for (const name of [
      "browser_open",
      "browser_click",
      "browser_type",
      "browser_read",
      "browser_screenshot",
    ]) {
      expect(privateTools).not.toHaveProperty(name);
      expect(mainTools).not.toHaveProperty(name);
    }
  });
});
