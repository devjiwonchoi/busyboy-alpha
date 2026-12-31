import { describe, expect, it } from "vitest";
import {
  previewAppInstallCommand,
  previewPlaywrightInstallCommand,
  previewSystemDepsInstallCommand,
} from "@/lib/agent/sandbox-preview";
import { MAX_SHELL_COMMAND_CHARS } from "@/lib/agent/sandbox-security";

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
    expect(previewAppInstallCommand("npm")).toBe(
      "npm install --ignore-scripts --no-audit --no-fund",
    );
    expect(previewAppInstallCommand("pnpm")).toContain("--ignore-scripts");
    expect(previewAppInstallCommand("yarn")).toContain("--ignore-scripts");
  });
});
