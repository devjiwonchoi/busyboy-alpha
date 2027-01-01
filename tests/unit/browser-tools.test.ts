import { describe, expect, it } from "vitest";
import "../helpers";
import {
  assertBrowserUrlSync,
  previewUrlForPath,
} from "@/lib/agent/browser-url";
import { BROWSER_SERVER_SCRIPT } from "@/lib/agent/browser-script";
import { createBrowserTools } from "@/lib/agent/browser-tools";
import { MAIN_TOOL_NAMES, createMainTools, createPrivateMainTools } from "@/lib/agent/main-tools";
import { listRegisteredWorkerToolNames } from "@/lib/capabilities";
import {
  sandboxPreviewNetworkPolicy,
  SANDBOX_WORKER_NETWORK_HOSTS,
} from "@/lib/agent/sandbox-security";
import { createLocalBrowserSession } from "@/lib/agent/browser-session";
import { assembleMainSystemPrompt } from "@/lib/agent/harness-prompt";

const preview = "https://busyboy-preview.vercel.app/";

function listingContext() {
  return {
    userId: "tester",
    messageId: "browser-tools",
    typedRequest: "",
    recentMessages: [],
    attachments: [],
    sources: [],
    toolErrors: [],
    untrustedContent: false,
  };
}

describe("preview browser isolation", () => {
  it("keeps browser tools off Main, private Main, and the worker", () => {
    const main = Object.keys(createMainTools(listingContext()));
    const privateMain = Object.keys(createPrivateMainTools(listingContext()));
    for (const name of [
      "browser_open",
      "browser_click",
      "browser_type",
      "browser_read",
      "browser_screenshot",
    ]) {
      expect(MAIN_TOOL_NAMES).not.toContain(name);
      expect(main).not.toContain(name);
      expect(privateMain).not.toContain(name);
      expect(listRegisteredWorkerToolNames()).not.toContain(name);
    }
  });

  it("limits preview egress to the preview host and blocks off-origin navigation", () => {
    const policy = sandboxPreviewNetworkPolicy(preview);
    expect(Object.keys(policy.allow)).toEqual(["busyboy-preview.vercel.app"]);
    expect(policy.allow["*"]).toBeUndefined();
    expect(SANDBOX_WORKER_NETWORK_HOSTS).not.toContain("*");
    expect(policy.subnets.deny).toContain("169.254.0.0/16");
    const options = { allowedPreviewUrl: preview, allowTestLocal: false, allowLocalPreview: false };
    expect(() => assertBrowserUrlSync("https://busyboy-preview.vercel.app/flow", options)).not.toThrow();
    expect(() => assertBrowserUrlSync("https://evil.example/steal", options)).toThrow(/preview origin/);
    expect(() => assertBrowserUrlSync("http://169.254.169.254/", options)).toThrow(/preview origin|not allowed/);
    expect(() => previewUrlForPath(preview, "https://evil.example/")).toThrow(/preview origin/);
    expect(previewUrlForPath(preview, "/checkout")).toBe(
      "https://busyboy-preview.vercel.app/checkout",
    );
    expect(BROWSER_SERVER_SCRIPT).toContain("samePreviewOrigin");
    expect(BROWSER_SERVER_SCRIPT).toContain("dns.lookup");
    expect(BROWSER_SERVER_SCRIPT).toContain("route.abort");
    expect(BROWSER_SERVER_SCRIPT).toContain("URL host is not allowed");
  });

  it("blocks off-origin navigation on the preview browser session", async () => {
    const { createSandboxBrowserSession } = await import("@/lib/agent/browser-session");
    const { createFakeSandboxSession } = await import("../fake-sandbox");
    const session = createFakeSandboxSession({ files: {} });
    const browser = createSandboxBrowserSession(session, {
      allowedPreviewUrl: preview,
      allowTestLocal: false,
      allowLocalPreview: false,
    });
    await expect(
      browser.open({ url: "https://evil.example/steal" }),
    ).rejects.toThrow(/preview origin/);
    expect(session.browserUrl).toBe("");
  });

  it("does not browse from the app host when the sandbox is disabled", () => {
    expect(() => createLocalBrowserSession()).toThrow(/isolated sandbox/);
  });

  it("tells the harness, not Main, to verify the preview", () => {
    const prompt = assembleMainSystemPrompt({
      globalMemories: [],
      projectMemories: [],
      agentNotes: [],
    });
    expect(prompt).toContain("separate sandbox");
    expect(prompt).toContain("BusyBoy");
    expect(prompt).not.toContain("Jarvis");
  });
});

describe("preview verify tools", () => {
  it("opens only a preview path and marks the result untrusted", async () => {
    const opened: string[] = [];
    const tools = createBrowserTools({
      previewUrl: preview,
      session: {
        open: async ({ url }) => {
          opened.push(url);
          return { ok: true, url, title: "Preview", text: "ready" };
        },
        click: async () => ({ ok: true, text: "clicked" }),
        type: async () => ({ ok: true, text: "typed" }),
        read: async () => ({ ok: true, text: "ready" }),
        screenshot: async () => ({ ok: false, error: "no shot" }),
        close: async () => undefined,
      },
    });
    const result = (await tools.browser_open.execute?.(
      { path: "/flow" },
      { toolCallId: "1", messages: [], context: {} },
    )) as { ok?: boolean; untrusted?: boolean; url?: string };
    expect(result.ok).toBe(true);
    expect(result.untrusted).toBe(true);
    expect(opened).toEqual(["https://busyboy-preview.vercel.app/flow"]);
  });
});
