import "server-only";

import {
  BROWSER_ACTION_TIMEOUT_MS,
  BROWSER_PORT,
  BROWSER_SESSION_TIMEOUT_MS,
  MAX_BROWSER_READ_CHARS,
  MAX_SCREENSHOT_BYTES,
  SANDBOX_PREVIEW_DIR,
  truncateSandboxText,
} from "./sandbox-security";
import { sniffSandboxImage } from "./sandbox-images";
import {
  BROWSER_CLIENT_SCRIPT,
  BROWSER_SERVER_SCRIPT,
} from "./browser-script";
import {
  assertBrowserUrl,
  BROWSER_PROTECTED_PREVIEW_ERROR,
  looksLikeProtectedPreview,
  type BrowserUrlOptions,
} from "./browser-url";
import {
  ensurePreviewRuntime,
  previewMkdirCommand,
  shellQuote,
} from "./sandbox-preview";
import type { SandboxSession } from "./sandbox";

export type BrowserViewport = "mobile" | "desktop";

export type BrowserActionResult = {
  ok: boolean;
  url?: string;
  title?: string;
  text?: string;
  status?: number | null;
  viewport?: BrowserViewport;
  width?: number;
  height?: number;
  mediaType?: "image/png";
  bytes?: Buffer;
  error?: string;
};

export type BrowserSession = {
  open(input: { url: string; viewport?: BrowserViewport }): Promise<BrowserActionResult>;
  click(input: { selector: string }): Promise<BrowserActionResult>;
  type(input: { selector: string; text: string }): Promise<BrowserActionResult>;
  read(): Promise<BrowserActionResult>;
  screenshot(): Promise<BrowserActionResult>;
  close(): Promise<void>;
};

type BrowserAction =
  | { action: "open"; url: string; viewport?: BrowserViewport }
  | { action: "click"; selector: string }
  | { action: "type"; selector: string; text: string }
  | { action: "read" }
  | { action: "screenshot" };

function clipResult(result: BrowserActionResult): BrowserActionResult {
  return {
    ...result,
    text: result.text ? truncateSandboxText(result.text, MAX_BROWSER_READ_CHARS) : result.text,
    title: result.title ? truncateSandboxText(result.title, 200) : result.title,
    error: result.error ? truncateSandboxText(result.error, 500) : result.error,
  };
}

function decodeActionResult(raw: unknown): BrowserActionResult {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Browser returned an empty result" };
  }
  const row = raw as Record<string, unknown>;
  const data = typeof row.data === "string" ? Buffer.from(row.data, "base64") : null;
  const image = data ? sniffSandboxImage(data) : null;
  const result: BrowserActionResult = {
    ok: row.ok === true,
    url: typeof row.url === "string" ? row.url : undefined,
    title: typeof row.title === "string" ? row.title : undefined,
    text: typeof row.text === "string" ? row.text : undefined,
    status: typeof row.status === "number" ? row.status : null,
    viewport: row.viewport === "desktop" ? "desktop" : "mobile",
    width: typeof row.width === "number" ? row.width : undefined,
    height: typeof row.height === "number" ? row.height : undefined,
    error: typeof row.error === "string" ? row.error : undefined,
  };
  if (image && image.mediaType === "image/png" && image.bytes.byteLength <= MAX_SCREENSHOT_BYTES) {
    result.mediaType = "image/png";
    result.bytes = image.bytes;
  }
  if (looksLikeProtectedPreview(result)) {
    return {
      ok: false,
      url: result.url,
      title: result.title,
      text: result.text,
      error: BROWSER_PROTECTED_PREVIEW_ERROR,
    };
  }
  if (!result.ok && !result.error) {
    result.error = "Browser action failed";
  }
  return clipResult(result);
}

export function createLocalBrowserSession(): BrowserSession {
  throw new Error("Browser verification requires the isolated sandbox");
}

async function runSandboxAction(
  session: SandboxSession,
  action: BrowserAction,
  urlOptions: BrowserUrlOptions,
): Promise<BrowserActionResult> {
  if (!session.writePreviewFile || !session.readPreviewFile) {
    throw new Error("Sandbox session cannot run the browser");
  }
  if (action.action === "open") {
    await assertBrowserUrl(action.url, urlOptions);
  }
  await session.writePreviewFile(
    "browser-req.json",
    Buffer.from(JSON.stringify(action), "utf8"),
  );
  const ran = await session.runShell(
    `cd ${shellQuote(SANDBOX_PREVIEW_DIR)} && node browser-client.cjs`,
    BROWSER_ACTION_TIMEOUT_MS,
  );
  if (ran.exitCode !== 0) {
    return {
      ok: false,
      error: truncateSandboxText(
        ran.stderr || ran.stdout || "Browser action failed",
      ),
    };
  }
  const raw = await session.readPreviewFile("browser-res.json", 3_000_000);
  if (!raw) return { ok: false, error: "Browser action returned no result" };
  return decodeActionResult(JSON.parse(raw.toString("utf8")));
}

export async function ensureSandboxBrowser(
  session: SandboxSession,
  options: BrowserUrlOptions = {},
): Promise<void> {
  if (session.runBrowserAction) return;
  if (!session.writePreviewFile || !session.startBrowserServer) {
    throw new Error("Sandbox session cannot start a browser");
  }
  await ensurePreviewRuntime(session);
  await session.runShell(previewMkdirCommand(), 15_000);
  await session.writePreviewFile("browser-server.cjs", Buffer.from(BROWSER_SERVER_SCRIPT));
  await session.writePreviewFile("browser-client.cjs", Buffer.from(BROWSER_CLIENT_SCRIPT));
  const health = await session.runShell(
    `curl -sf -o /dev/null http://127.0.0.1:${BROWSER_PORT}/health && echo up || true`,
  );
  if (!health.stdout.includes("up")) {
    const allowPreview = options.allowLocalPreview ? "1" : "0";
    const allowLocal = options.allowTestLocal ? "1" : "0";
    const previewUrl = options.allowedPreviewUrl
      ? ` BUSYBOY_BROWSER_PREVIEW_URL=${shellQuote(options.allowedPreviewUrl)}`
      : "";
    await session.startBrowserServer(
      `cd ${shellQuote(SANDBOX_PREVIEW_DIR)} && BUSYBOY_BROWSER_ALLOW_PREVIEW=${allowPreview} BUSYBOY_BROWSER_ALLOW_LOCAL=${allowLocal}${previewUrl} node browser-server.cjs`,
    );
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const up = await session.runShell(
        `curl -sf -o /dev/null http://127.0.0.1:${BROWSER_PORT}/health && echo up || true`,
      );
      if (up.stdout.includes("up")) return;
      await session.runShell("sleep 0.25");
    }
    throw new Error("Browser server did not become ready");
  }
}

export function createSandboxBrowserSession(
  session: SandboxSession,
  options: BrowserUrlOptions = {},
): BrowserSession {
  if (!options.allowedPreviewUrl?.trim()) {
    throw new Error("Browser verification requires the pull request preview URL");
  }
  let ready: Promise<void> | null = null;
  const startedAt = Date.now();

  async function ensure() {
    if (Date.now() - startedAt > BROWSER_SESSION_TIMEOUT_MS) {
      throw new Error("Browser session timed out");
    }
    if (session.runBrowserAction) return;
    ready ??= ensureSandboxBrowser(session, options);
    await ready;
  }

  async function run(action: BrowserAction): Promise<BrowserActionResult> {
    await ensure();
    if (session.runBrowserAction) {
      if (action.action === "open") {
        await assertBrowserUrl(action.url, options);
      }
      return clipResult(await session.runBrowserAction(action));
    }
    return runSandboxAction(session, action, options);
  }

  return {
    open: (input) =>
      run({
        action: "open",
        url: input.url,
        viewport: input.viewport === "desktop" ? "desktop" : "mobile",
      }),
    click: (input) => run({ action: "click", selector: input.selector }),
    type: (input) => run({ action: "type", selector: input.selector, text: input.text }),
    read: () => run({ action: "read" }),
    screenshot: () => run({ action: "screenshot" }),
    async close() {
      try {
        await session.stopBrowser?.();
      } catch {
        // Browser cleanup must not hide the original error.
      }
    },
  };
}
