import { expect, test } from "@playwright/test";
import { createHmac } from "node:crypto";

const headers = {
  "x-test-user-id": "tester",
  "Cache-Control": "no-cache",
};

async function sendAndApprove(page: import("@playwright/test").Page, goal: string) {
  await page.goto("/");
  await page.getByLabel("Message").fill(goal);
  await page.getByRole("button", { name: "Send" }).click();
  const card = page.getByTestId("confirmation-card").filter({ hasText: goal.slice(0, 40) });
  await expect(card.getByTestId("confirm-approve")).toBeVisible({ timeout: 45_000 });
  await card.getByTestId("confirm-approve").click();
}

async function taskByIntention(page: import("@playwright/test").Page, needle: string) {
  const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
  expect(listed.ok()).toBe(true);
  const payload = (await listed.json()) as {
    tasks: Array<{
      id: string;
      intention: string;
      status: string;
      refNumber: number;
      prUrl?: string | null;
      headBranch?: string | null;
      ciState?: string | null;
      loopError?: string | null;
    }>;
  };
  return payload.tasks.find((task) => task.intention.includes(needle)) ?? null;
}

test.describe("post-approval loop 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("red CI is fixed on the same branch, then the PR is ready for review and not Done", async ({
    page,
  }) => {
    const goal = `Document a PR that covers loop recovery ${Date.now()} __BUSYBOY_CI_FAIL_THEN_PASS__`;
    await sendAndApprove(page, goal);
    await expect
      .poll(async () => (await taskByIntention(page, "loop recovery"))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("ready_for_review");
    const task = await taskByIntention(page, "loop recovery");
    expect(task?.status).not.toBe("done");
    expect(task?.ciState).toBe("passing");
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-loop")).toBeVisible();
    await expect(page.getByTestId("task-loop-phase")).toContainText("Ready for review");
    await expect(page.getByTestId("task-status")).toHaveText("Ready for Review");
    await expect(page.getByTestId("result-card").last()).toContainText("ready for review");
  });

  test("Done is never reached while CI stays red", async ({ page }) => {
    const goal = `Document a PR that covers stuck CI ${Date.now()} __BUSYBOY_CI_ALWAYS_FAIL__`;
    await sendAndApprove(page, goal);
    await expect
      .poll(async () => (await taskByIntention(page, "stuck CI"))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("needs_you");
    const task = await taskByIntention(page, "stuck CI");
    expect(task?.status).not.toBe("done");
    expect(task?.loopError).toBeTruthy();
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-loop-error")).toBeVisible();
    await expect(page.getByTestId("task-status")).toHaveText("Needs You");
  });

  test("an existing-branch instruction pushes to the same pull request", async ({
    page,
  }) => {
    const goal = `Implement a fix for PR #29 and push to the existing branch ${Date.now()}`;
    await sendAndApprove(page, goal);
    await expect
      .poll(async () => (await taskByIntention(page, "existing branch"))?.status ?? "", {
        timeout: 45_000,
      })
      .toMatch(/ready_for_review|needs_you/);
    const task = await taskByIntention(page, "existing branch");
    expect(task?.prUrl).toBe("https://github.com/devjiwonchoi/busyboy-alpha/pull/29");
    expect(task?.headBranch).toBeTruthy();
    expect(task?.status).not.toBe("done");
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-loop-pr")).toHaveAttribute(
      "href",
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/29",
    );
  });

  test("a merge webhook records a retro and marks the task Done", async ({ page }) => {
    const goal = `Document a PR that covers webhook retro ${Date.now()}`;
    await sendAndApprove(page, goal);
    await expect
      .poll(async () => (await taskByIntention(page, "webhook retro"))?.status ?? "", {
        timeout: 45_000,
      })
      .toBe("ready_for_review");
    const task = await taskByIntention(page, "webhook retro");
    expect(task?.prUrl).toBeTruthy();

    const body = JSON.stringify({
      action: "closed",
      repository: { full_name: "devjiwonchoi/busyboy-alpha" },
      pull_request: {
        html_url: task!.prUrl,
        number: Number(task!.prUrl!.split("/").pop()),
        merged: true,
        state: "closed",
      },
    });
    const signature = `sha256=${createHmac("sha256", "test-github-webhook-secret")
      .update(body)
      .digest("hex")}`;
    const webhook = await page.request.post("/api/github/webhook", {
      headers: {
        "content-type": "application/json",
        "x-github-event": "pull_request",
        "x-hub-signature-256": signature,
      },
      data: body,
    });
    expect(webhook.ok()).toBe(true);

    await expect
      .poll(async () => (await taskByIntention(page, "webhook retro"))?.status ?? "", {
        timeout: 20_000,
      })
      .toBe("done");

    await page.goto("/memories");
    await expect(page.getByTestId("memories-screen")).toBeVisible();
    await expect(page.getByTestId("retro-row").first()).toBeVisible();
  });
});
