import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  previewAppInstallCommand,
  previewMkdirCommand,
  previewPlaywrightInstallCommand,
  previewReadyCheckCommand,
  previewScreenshotCommand,
  previewSystemDepsInstallCommand,
  shellQuote,
} from "@/lib/agent/sandbox-preview";
import { MAX_SHELL_COMMAND_CHARS, SANDBOX_PREVIEW_DIR } from "@/lib/agent/sandbox-security";

describe("sandbox preview runtime install", () => {
  it("installs headless Chromium libraries over HTTPS for the sandbox OS", () => {
    const command = previewSystemDepsInstallCommand();
    expect(command.length).toBeLessThanOrEqual(MAX_SHELL_COMMAND_CHARS);
    expect(command).toContain("s|http://|https://|g");
    expect(command).toContain("apt-get update");
    expect(command).toContain("dnf install -y");
    expect(command).toContain("libnss3");
    expect(command).toContain("/etc/os-release");
    expect(command).not.toContain("xvfb");
    expect(command).not.toContain("storage.googleapis.com");
  });

  it("installs preview packages without lifecycle scripts", () => {
    expect(previewPlaywrightInstallCommand()).toContain(
      "npm install --ignore-scripts --no-audit --no-fund playwright@1.49.1",
    );
    expect(previewPlaywrightInstallCommand()).toContain(
      `cd ${shellQuote(SANDBOX_PREVIEW_DIR)} && `,
    );
    expect(previewAppInstallCommand("npm")).toBe(
      "npm install --ignore-scripts --no-audit --no-fund",
    );
    expect(previewAppInstallCommand("pnpm")).toContain("--ignore-scripts");
    expect(previewAppInstallCommand("yarn")).toContain("--ignore-scripts");
  });

  it("quotes preview paths that contain spaces and shell metacharacters", () => {
    const marker = `/tmp/busyboy-preview-inject-${Date.now()}`;
    const dir = `/tmp/busyboy preview; touch ${marker}; echo pwned $(whoami) \`id\` 'quote`;
    const command = previewScreenshotCommand({
      url: "http://127.0.0.1:4173/search?q=a b&x=$(whoami)",
      filename: "shot-1.png",
      width: 390,
      height: 844,
      previewDir: dir,
    });

    expect(command.length).toBeLessThanOrEqual(MAX_SHELL_COMMAND_CHARS);
    expect(command.startsWith(`cd ${shellQuote(dir)} && `)).toBe(true);
    expect(command).toContain(`BUSYBOY_SCREENSHOT_PATH=${shellQuote(`${dir}/shot-1.png`)}`);
    expect(command).toContain("node screenshot.cjs");
    expect(previewMkdirCommand(dir)).toBe(`mkdir -p ${shellQuote(dir)}`);
    expect(previewReadyCheckCommand(dir)).toContain(shellQuote(`${dir}/.ready`));
    expect(previewPlaywrightInstallCommand(dir)).toContain(`cd ${shellQuote(dir)} && `);

    rmSync(marker, { force: true });
    mkdirSync(dir, { recursive: true });
    try {
      const result = spawnSync(
        "bash",
        ["-c", command.replace(/node screenshot\.cjs$/, "pwd")],
        { encoding: "utf8" },
      );
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.trim()).toBe(dir);
      expect(spawnSync("bash", ["-c", `test ! -e ${shellQuote(marker)}`]).status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(marker, { force: true });
    }
  });
});
