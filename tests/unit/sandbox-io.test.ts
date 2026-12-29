import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import {
  appendBoundedText,
  collectLogsBounded,
  readStreamBounded,
} from "@/lib/agent/sandbox-io";
import {
  assertPublishableRepoPath,
  parseNameStatusZ,
  parsePorcelainZ,
} from "@/lib/agent/sandbox-export";

describe("bounded sandbox IO", () => {
  it("stops a file stream at the byte cap without consuming the rest", async () => {
    let pulled = 0;
    const stream = Readable.from(
      (async function* () {
        for (let i = 0; i < 50; i += 1) {
          pulled += 1;
          yield Buffer.alloc(100, 97);
        }
      })(),
    );

    const result = await readStreamBounded(stream, 250);
    expect(result.bytesRead).toBe(250);
    expect(result.buffer.byteLength).toBe(250);
    expect(result.truncated).toBe(true);
    expect(pulled).toBeLessThan(50);
    expect(pulled).toBeLessThanOrEqual(4);
  });

  it("caps command stdout and stderr while iterating logs", async () => {
    async function* logs() {
      yield { stream: "stdout", data: "a".repeat(20) };
      yield { stream: "stderr", data: "b".repeat(20) };
      yield { stream: "stdout", data: "c".repeat(20) };
    }
    const collected = await collectLogsBounded(logs(), 16);
    expect(Buffer.byteLength(collected.stdout, "utf8")).toBeLessThanOrEqual(16);
    expect(Buffer.byteLength(collected.stderr, "utf8")).toBeLessThanOrEqual(16);
    expect(collected.truncated).toBe(true);
  });

  it("does not append command output past the cap", () => {
    const next = appendBoundedText("abcd", 4, "efghijkl", 6);
    expect(next.bytes).toBe(6);
    expect(next.truncated).toBe(true);
    expect(next.text.length).toBe(6);
  });
});

describe("publish path validation", () => {
  it("rejects git metadata, absolute paths, and traversal", () => {
    expect(() => assertPublishableRepoPath(".git/hooks/pre-push")).toThrow(/\.git/);
    expect(() => assertPublishableRepoPath("/etc/passwd")).toThrow(/relative/);
    expect(() => assertPublishableRepoPath("../secret")).toThrow(/\.\./);
    expect(assertPublishableRepoPath("src/lib/agent/sandbox.ts")).toBe(
      "src/lib/agent/sandbox.ts",
    );
  });

  it("parses porcelain and name-status export listings", () => {
    expect(parsePorcelainZ(" M README.md\0?? notes.txt\0", "/vercel")).toEqual([
      { path: "README.md", action: "upsert" },
      { path: "notes.txt", action: "upsert" },
    ]);
    expect(parseNameStatusZ("M\0README.md\0D\0old.txt\0", "/vercel")).toEqual([
      { path: "README.md", action: "upsert" },
      { path: "old.txt", action: "delete" },
    ]);
  });
});
