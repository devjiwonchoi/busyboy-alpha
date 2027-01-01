import { describe, expect, it } from "vitest";
import {
  checkStatusLabel,
  evidenceCheckRows,
  howCheckedRows,
  howCheckedTitle,
} from "@/lib/task-check-view";

describe("task check view helpers", () => {
  it("labels check status for the shared status line", () => {
    expect(checkStatusLabel("passed", "auto")).toBe("Passed");
    expect(checkStatusLabel("failed", "auto")).toBe("Failed");
    expect(checkStatusLabel("pending", "human")).toBe("Needs you");
    expect(checkStatusLabel("running", "auto")).toBe("Checking");
    expect(howCheckedTitle()).toBe("How it was checked");
  });

  it("splits how-checked notes and evidence result lines", () => {
    expect(howCheckedRows("Read the guide.\nSee if a contributor can follow it.")).toEqual([
      "Read the guide.",
      "See if a contributor can follow it.",
    ]);
    expect(
      evidenceCheckRows("✓ starts dev server\nError: port 3000 is in use\nplain"),
    ).toEqual([
      { text: "starts dev server", tone: "done" },
      { text: "Error: port 3000 is in use", tone: "failed" },
    ]);
  });
});
