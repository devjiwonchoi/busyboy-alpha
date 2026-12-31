import { describe, expect, it } from "vitest";
import { applyFilePatch, applyUnifiedDiff } from "@/lib/agent/sandbox-patch";
import {
  resolvePreviewRoute,
  resolveReadableSandboxPath,
  resolveSandboxPath,
} from "@/lib/agent/sandbox-security";

describe("sandbox patch tool", () => {
  it("replaces a unique exact string", () => {
    const result = applyFilePatch("hello world", {
      path: "README.md",
      oldString: "world",
      newString: "BusyBoy",
    });
    expect(result.content).toBe("hello BusyBoy");
    expect(result.replacements).toBe(1);
  });

  it("errors clearly when the old string is missing", () => {
    expect(() =>
      applyFilePatch("hello world", {
        path: "README.md",
        oldString: "missing",
        newString: "x",
      }),
    ).toThrow(/No match for old_string/);
  });

  it("errors clearly when the old string is ambiguous", () => {
    expect(() =>
      applyFilePatch("foo foo", {
        path: "README.md",
        oldString: "foo",
        newString: "bar",
      }),
    ).toThrow(/Ambiguous match: old_string occurs 2 times/);
  });

  it("replaces every occurrence when replace_all is set", () => {
    const result = applyFilePatch("foo foo", {
      path: "README.md",
      oldString: "foo",
      newString: "bar",
      replaceAll: true,
    });
    expect(result.content).toBe("bar bar");
    expect(result.replacements).toBe(2);
  });

  it("applies a unified diff hunk", () => {
    const original = ["alpha", "beta", "gamma", ""].join("\n");
    const diff = [
      "--- a/file.txt",
      "+++ b/file.txt",
      "@@ -1,3 +1,3 @@",
      " alpha",
      "-beta",
      "+BETA",
      " gamma",
      "",
    ].join("\n");
    expect(applyUnifiedDiff(original, diff)).toBe(["alpha", "BETA", "gamma", ""].join("\n"));
  });

  it("errors when a unified diff hunk does not match", () => {
    expect(() =>
      applyUnifiedDiff("alpha\n", "@@ -1,1 +1,1 @@\n-missing\n+next\n"),
    ).toThrow(/did not match/);
  });
});

describe("readable sandbox paths and preview routes", () => {
  it("lets the worker read attachment files without leaving the attachment dir", () => {
    expect(
      resolveReadableSandboxPath("/tmp/busyboy-attachments/shot.png", "/vercel/busyboy-alpha"),
    ).toBe("/tmp/busyboy-attachments/shot.png");
    expect(() =>
      resolveReadableSandboxPath("/tmp/busyboy-attachments/../etc/passwd", "/vercel/busyboy-alpha"),
    ).toThrow(/cannot contain/);
    expect(() => resolveSandboxPath("/tmp/busyboy-attachments/shot.png", "/vercel/busyboy-alpha")).toThrow(
      /inside/,
    );
  });

  it("accepts local preview routes and rejects absolute URLs", () => {
    expect(resolvePreviewRoute("/settings")).toBe("/settings");
    expect(() => resolvePreviewRoute("https://evil.example/")).toThrow(/path/);
    expect(() => resolvePreviewRoute("//evil.example")).toThrow(/must start with \//);
  });
});
