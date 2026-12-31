import {
  DESKTOP_VIEWPORT,
  MAX_SCREENSHOT_BYTES,
  MAX_SCREENSHOTS_PER_RUN,
  MOBILE_VIEWPORT,
  PREVIEW_INSTALL_TIMEOUT_MS,
  PREVIEW_PORT,
  PREVIEW_SCREENSHOT_TIMEOUT_MS,
  PREVIEW_START_TIMEOUT_MS,
  SANDBOX_PREVIEW_DIR,
  SandboxSecurityError,
  resolvePreviewRoute,
  truncateSandboxText,
} from "./sandbox-security";
import { sniffSandboxImage } from "./sandbox-images";
import type { SandboxSession } from "./sandbox";

export type PreviewViewport = "mobile" | "desktop";

export type ScreenshotCapture = {
  route: string;
  viewport: PreviewViewport;
  width: number;
  height: number;
  mediaType: "image/png";
  bytes: Buffer;
};

export type ScreenshotEvidence = ScreenshotCapture & {
  filename: string;
};

export const PREVIEW_SCREENSHOT_SCRIPT = `const { chromium } = require("playwright");
const fs = require("fs");

async function main() {
  const url = process.env.BUSYBOY_PREVIEW_URL;
  const out = process.env.BUSYBOY_SCREENSHOT_PATH;
  const width = Number(process.env.BUSYBOY_VIEWPORT_WIDTH || "390");
  const height = Number(process.env.BUSYBOY_VIEWPORT_HEIGHT || "844");
  if (!url || !out) {
    throw new Error("Preview URL and screenshot path are required");
  }
  const browser = await chromium.launch({
    headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    const response = await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    if (!response) {
      throw new Error("Preview navigation returned no response");
    }
    await page.screenshot({ path: out, fullPage: false, type: "png" });
    fs.writeFileSync(
      out + ".json",
      JSON.stringify({ status: response.status(), url: page.url(), width, height }),
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
});
`;

function viewportSize(viewport: PreviewViewport) {
  return viewport === "desktop" ? DESKTOP_VIEWPORT : MOBILE_VIEWPORT;
}

export function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

async function runOrThrow(
  session: SandboxSession,
  command: string,
  timeoutMs: number,
  label: string,
) {
  const result = await session.runShell(command, timeoutMs);
  if (result.exitCode !== 0) {
    throw new Error(
      truncateSandboxText(
        `${label} failed (exit ${result.exitCode}): ${result.stderr || result.stdout || "no output"}`,
      ),
    );
  }
  return result;
}

async function detectPackageManager(session: SandboxSession): Promise<"pnpm" | "yarn" | "npm" | null> {
  const listing = await session.runShell(
    "ls -1 package.json pnpm-lock.yaml yarn.lock package-lock.json 2>/dev/null || true",
  );
  const files = listing.stdout;
  if (!files.includes("package.json")) return null;
  if (files.includes("pnpm-lock.yaml")) return "pnpm";
  if (files.includes("yarn.lock")) return "yarn";
  return "npm";
}

async function readPackageJson(session: SandboxSession): Promise<{
  scripts?: Record<string, string>;
} | null> {
  const raw = await session.readFile("package.json");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as { scripts?: Record<string, string> };
  } catch (error) {
    throw new Error(
      `package.json could not be parsed: ${error instanceof Error ? error.message : "invalid JSON"}`,
    );
  }
}

export function previewAppInstallCommand(manager: "pnpm" | "yarn" | "npm"): string {
  if (manager === "pnpm") {
    return "corepack enable >/dev/null 2>&1 || true; pnpm install --ignore-scripts --frozen-lockfile || pnpm install --ignore-scripts";
  }
  if (manager === "yarn") {
    return "corepack enable >/dev/null 2>&1 || true; yarn install --ignore-scripts --frozen-lockfile || yarn install --ignore-scripts";
  }
  return "npm install --ignore-scripts --no-audit --no-fund";
}

export function previewMkdirCommand(dir = SANDBOX_PREVIEW_DIR): string {
  return `mkdir -p ${shellQuote(dir)}`;
}

export function previewReadyCheckCommand(dir = SANDBOX_PREVIEW_DIR): string {
  return `test -f ${shellQuote(`${dir}/.ready`)} && echo ready || true`;
}

export function previewPlaywrightInstallCommand(dir = SANDBOX_PREVIEW_DIR): string {
  return `cd ${shellQuote(dir)} && npm install --ignore-scripts --no-audit --no-fund playwright@1.49.1 && npx playwright install chromium && touch ${shellQuote(".ready")}`;
}

export function previewScreenshotCommand(input: {
  url: string;
  filename: string;
  width: number;
  height: number;
  previewDir?: string;
}): string {
  const dir = input.previewDir ?? SANDBOX_PREVIEW_DIR;
  return [
    `cd ${shellQuote(dir)}`,
    [
      `BUSYBOY_PREVIEW_URL=${shellQuote(input.url)}`,
      `BUSYBOY_SCREENSHOT_PATH=${shellQuote(`${dir}/${input.filename}`)}`,
      `BUSYBOY_VIEWPORT_WIDTH=${shellQuote(String(input.width))}`,
      `BUSYBOY_VIEWPORT_HEIGHT=${shellQuote(String(input.height))}`,
      "node screenshot.cjs",
    ].join(" "),
  ].join(" && ");
}

const UBUNTU_CHROMIUM_PACKAGES_T64 = [
  "ca-certificates",
  "fonts-liberation",
  "libasound2t64",
  "libatk-bridge2.0-0t64",
  "libatk1.0-0t64",
  "libatspi2.0-0t64",
  "libcairo2",
  "libcups2t64",
  "libdbus-1-3",
  "libdrm2",
  "libgbm1",
  "libglib2.0-0t64",
  "libnspr4",
  "libnss3",
  "libpango-1.0-0",
  "libx11-6",
  "libx11-xcb1",
  "libxcb1",
  "libxcomposite1",
  "libxdamage1",
  "libxext6",
  "libxfixes3",
  "libxkbcommon0",
  "libxrandr2",
].join(" ");

const UBUNTU_CHROMIUM_PACKAGES = [
  "ca-certificates",
  "fonts-liberation",
  "libasound2",
  "libatk-bridge2.0-0",
  "libatk1.0-0",
  "libatspi2.0-0",
  "libcairo2",
  "libcups2",
  "libdbus-1-3",
  "libdrm2",
  "libgbm1",
  "libglib2.0-0",
  "libnspr4",
  "libnss3",
  "libpango-1.0-0",
  "libx11-6",
  "libx11-xcb1",
  "libxcb1",
  "libxcomposite1",
  "libxdamage1",
  "libxext6",
  "libxfixes3",
  "libxkbcommon0",
  "libxrandr2",
].join(" ");

const AMAZON_LINUX_CHROMIUM_PACKAGES = [
  "ca-certificates",
  "nss",
  "nspr",
  "atk",
  "at-spi2-atk",
  "cups-libs",
  "libdrm",
  "libXcomposite",
  "libXdamage",
  "libXrandr",
  "mesa-libgbm",
  "libxkbcommon",
  "pango",
  "alsa-lib",
  "libX11",
  "libxcb",
  "libXext",
  "libXfixes",
].join(" ");

/**
 * Headless Chromium needs OS libraries, but the sandbox firewall matches
 * HTTPS by SNI and drops plain HTTP. Distro images ship HTTP apt/dnf mirrors,
 * so rewrite them to HTTPS before installing packages. xvfb is unnecessary
 * because screenshots launch Chromium headless.
 */
export function previewSystemDepsInstallCommand(): string {
  return [
    "set -euo pipefail",
    "if command -v apt-get >/dev/null 2>&1; then",
    "  sudo bash -c 'shopt -s nullglob; for f in /etc/apt/sources.list /etc/apt/sources.list.d/*.list /etc/apt/sources.list.d/*.sources; do [ -f \"$f\" ] && sed -i \"s|http://|https://|g\" \"$f\"; done'",
    "  sudo apt-get update",
    `  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${UBUNTU_CHROMIUM_PACKAGES_T64} || sudo DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${UBUNTU_CHROMIUM_PACKAGES}`,
    "elif command -v dnf >/dev/null 2>&1; then",
    "  sudo bash -c 'shopt -s nullglob; for f in /etc/yum.repos.d/*.repo; do [ -f \"$f\" ] && sed -i \"s|http://|https://|g\" \"$f\"; done'",
    `  sudo dnf install -y ${AMAZON_LINUX_CHROMIUM_PACKAGES}`,
    "else",
    "  echo 'No supported package manager for Chromium libraries' >&2",
    "  cat /etc/os-release >&2 || true",
    "  exit 1",
    "fi",
  ].join("\n");
}

function startCommand(
  manager: "pnpm" | "yarn" | "npm" | null,
  scripts: Record<string, string> | undefined,
): string {
  const port = PREVIEW_PORT;
  if (scripts?.dev) {
    if (manager === "pnpm") {
      return `HOSTNAME=0.0.0.0 PORT=${port} pnpm dev -- --hostname 0.0.0.0 --port ${port}`;
    }
    if (manager === "yarn") {
      return `HOSTNAME=0.0.0.0 PORT=${port} yarn dev --hostname 0.0.0.0 --port ${port}`;
    }
    return `HOSTNAME=0.0.0.0 PORT=${port} npm run dev -- --hostname 0.0.0.0 --port ${port}`;
  }
  if (scripts?.start) {
    if (manager === "pnpm") return `HOSTNAME=0.0.0.0 PORT=${port} pnpm start`;
    if (manager === "yarn") return `HOSTNAME=0.0.0.0 PORT=${port} yarn start`;
    return `HOSTNAME=0.0.0.0 PORT=${port} npm start`;
  }
  return `python3 -m http.server ${port} --bind 0.0.0.0`;
}

export async function ensurePreviewRuntime(session: SandboxSession): Promise<void> {
  if (!session.writePreviewFile || !session.startBackground || !session.readPreviewFile) {
    throw new Error("Sandbox session cannot run visual preview");
  }
  await runOrThrow(
    session,
    previewMkdirCommand(),
    15_000,
    "Creating preview directory",
  );
  const ready = await session.runShell(previewReadyCheckCommand());
  if (ready.stdout.includes("ready")) return;

  await runOrThrow(
    session,
    previewSystemDepsInstallCommand(),
    PREVIEW_INSTALL_TIMEOUT_MS,
    "Installing Chromium system libraries",
  );

  await session.writePreviewFile("package.json", Buffer.from('{"name":"busyboy-preview","private":true}\n'));
  await session.writePreviewFile("screenshot.cjs", Buffer.from(PREVIEW_SCREENSHOT_SCRIPT));
  await runOrThrow(
    session,
    previewPlaywrightInstallCommand(),
    PREVIEW_INSTALL_TIMEOUT_MS,
    "Installing Playwright Chromium",
  );
}

export async function ensureAppPreview(session: SandboxSession): Promise<void> {
  if (!session.startBackground) {
    throw new Error("Sandbox session cannot start a preview server");
  }
  const ping = await session.runShell(
    `curl -sf -o /dev/null http://127.0.0.1:${PREVIEW_PORT} && echo up || true`,
  );
  if (ping.stdout.includes("up")) return;

  const manager = await detectPackageManager(session);
  const pkg = manager ? await readPackageJson(session) : null;
  if (manager) {
    const installed = await session.runShell("test -d node_modules && echo yes || true");
    if (!installed.stdout.includes("yes")) {
      await runOrThrow(
        session,
        previewAppInstallCommand(manager),
        PREVIEW_INSTALL_TIMEOUT_MS,
        "Installing app dependencies",
      );
    }
  }

  await session.startBackground(startCommand(manager, pkg?.scripts));
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const up = await session.runShell(
      `curl -sf -o /dev/null http://127.0.0.1:${PREVIEW_PORT} && echo up || true`,
    );
    if (up.stdout.includes("up")) return;
    await session.runShell("sleep 1");
  }
  throw new Error(
    `Dev server did not become ready on port ${PREVIEW_PORT} within ${PREVIEW_START_TIMEOUT_MS / 1000}s`,
  );
}

export async function capturePreviewScreenshot(
  session: SandboxSession,
  input: { route?: string; viewport?: PreviewViewport },
  taken: number,
): Promise<ScreenshotCapture> {
  if (taken >= MAX_SCREENSHOTS_PER_RUN) {
    throw new SandboxSecurityError(
      `Screenshot cap reached (${MAX_SCREENSHOTS_PER_RUN} per task)`,
    );
  }
  if (session.captureScreenshot) {
    return session.captureScreenshot({
      route: resolvePreviewRoute(input.route),
      viewport: input.viewport === "desktop" ? "desktop" : "mobile",
    });
  }
  if (!session.readPreviewFile) {
    throw new Error("Sandbox session cannot read screenshots");
  }

  const route = resolvePreviewRoute(input.route);
  const viewport = input.viewport === "desktop" ? "desktop" : "mobile";
  const size = viewportSize(viewport);
  await ensurePreviewRuntime(session);
  await ensureAppPreview(session);

  const filename = `shot-${taken + 1}.png`;
  const url = `http://127.0.0.1:${PREVIEW_PORT}${route}`;
  await runOrThrow(
    session,
    previewScreenshotCommand({
      url,
      filename,
      width: size.width,
      height: size.height,
    }),
    PREVIEW_SCREENSHOT_TIMEOUT_MS,
    "Capturing screenshot",
  );

  const bytes = await session.readPreviewFile(filename, MAX_SCREENSHOT_BYTES);
  const image = sniffSandboxImage(bytes);
  if (!image || image.mediaType !== "image/png") {
    throw new Error("Screenshot file was missing or was not a PNG");
  }
  return {
    route,
    viewport,
    width: size.width,
    height: size.height,
    mediaType: "image/png",
    bytes: image.bytes,
  };
}

export async function stopPreviewServer(session: SandboxSession): Promise<void> {
  try {
    await session.stopPreview?.();
  } catch {
    // Preview cleanup must not hide the original task error.
  }
}

export function screenshotFilename(index: number, route: string, viewport: PreviewViewport): string {
  const slug = route.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "home";
  return `screenshot-${index}-${viewport}-${slug}.png`.slice(0, 80);
}
