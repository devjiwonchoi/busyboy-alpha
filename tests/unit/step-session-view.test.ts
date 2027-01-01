import { describe, expect, it } from "vitest";
import {
  commandSummary,
  commitHref,
  sessionLocationLabel,
  sessionRunnerMeta,
  sessionStatusWord,
  sessionSummary,
  sessionTimeline,
  shortSha,
} from "@/lib/step-session-view";

describe("step session view helpers", () => {
  it("labels local and cloud runs", () => {
    expect(
      sessionLocationLabel({ runnerKind: "local", cli: "claude", running: false }),
    ).toBe("Ran on MacBook · Claude Code");
    expect(
      sessionLocationLabel({ runnerKind: "cloud", cli: "codex", running: false }),
    ).toBe("Ran in cloud sandbox · Codex");
    expect(
      sessionLocationLabel({ runnerKind: "local", cli: "claude", running: true }),
    ).toBe("Running on MacBook · Claude Code");
    expect(sessionRunnerMeta({ runnerKind: "local", cli: "claude" })).toBe(
      "MacBook · Claude Code",
    );
    expect(sessionStatusWord(false)).toBe("Done");
    expect(sessionStatusWord(true)).toBe("Running");
    expect(
      sessionSummary(
        [{ type: "message", role: "assistant", content: "The app runs on a fresh clone." }],
        false,
      ),
    ).toBe("The app runs on a fresh clone.");
  });

  it("builds a timeline from stored thread arrays when events are missing", () => {
    const events = sessionTimeline(
      {
        messages: [{ role: "assistant", content: "Following the guide." }],
        toolCalls: [],
        commands: [{ command: "npm test", output: "12 passed", exitCode: 0 }],
        fileEdits: [{ path: "README.md", action: "update", additions: 4, deletions: 2 }],
        commitSha: "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
        commitMessage: "Clarify local setup instructions",
      },
      [],
    );
    expect(events.map((event) => event.type)).toEqual([
      "message",
      "command",
      "edit",
      "commit",
    ]);
    expect(commandSummary("Ready on http://localhost:3000\nmore", 0)).toBe(
      "Ready on http://localhost:3000 · exit 0",
    );
    expect(
      commandSummary(
        "✓ starts dev server\n✓ serves localhost:3000\n\nTests: 12 passed",
        0,
      ),
    ).toBe("Tests: 12 passed · exit 0");
    expect(shortSha("a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe("a81f3d2");
    expect(commitHref("example/busyboy", "a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe(
      "https://github.com/example/busyboy/commit/a81f3d2aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    );
  });
});
