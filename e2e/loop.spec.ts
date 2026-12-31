import { expect, test } from "@playwright/test";
import { createHmac } from "node:crypto";
import { resetE2eUserState } from "./reset-state";

const headers = {
  "x-test-user-id": "tester",
  "Cache-Control": "no-cache",
};

function renderedHasText(value: string) {
  return value.replaceAll("__", "");
}

async function holdTasksMatching(page: import("@playwright/test").Page, needle: string) {
  const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
  if (!listed.ok()) return;
  const payload = (await listed.json()) as {
    tasks: Array<{ id: string; intention: string; status: string }>;
  };
  for (const task of payload.tasks) {
    if (!task.intention.includes(needle)) continue;
    if (
      task.status !== "needs_you" &&
      task.status !== "in_progress" &&
      task.status !== "ready_for_review"
    ) {
      continue;
    }
    await page.request.post(`/api/tasks/${task.id}/confirm`, {
      headers,
      data: { action: "hold" },
    });
  }
}

async function sendAndApprove(page: import("@playwright/test").Page, goal: string) {
  await page.goto("/");
  await page.getByLabel("Message").fill(goal);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByTestId("chat-bubble-user").filter({ hasText: renderedHasText(goal).slice(0, 40) }),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
      if (!listed.ok()) return "";
      const payload = (await listed.json()) as {
        tasks: Array<{ intention: string; status: string }>;
      };
      return (
        payload.tasks.find((task) =>
          task.intention.includes(renderedHasText(goal).slice(0, 24)),
        )?.status ?? ""
      );
    }, { timeout: 45_000 })
    .not.toBe("");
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

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("red CI is fixed on the same branch, then the PR is ready for review and not Done", async ({
    page,
  }) => {
    const goal = `Write a PR that covers loop recovery ${Date.now()} __BUSYBOY_CI_FAIL_THEN_PASS__`;
    try {
    await sendAndApprove(page, goal);
    await expect
      .poll(async () => {
        const current = await taskByIntention(page, "loop recovery");
        return current?.status === "ready_for_review" && Boolean(current.prUrl);
      }, { timeout: 45_000 })
      .toBe(true);
    const task = await taskByIntention(page, "loop recovery");
    expect(task?.status).not.toBe("done");
    expect(task?.ciState).toBe("passing");
    await expect(page.getByTestId("result-card").last()).toContainText("ready for review");
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-loop")).toBeVisible();
    await expect(page.getByTestId("task-loop-phase")).toContainText("Ready for review");
    await expect(page.getByTestId("task-status")).toHaveText("Ready for Review");
    } finally {
      await holdTasksMatching(page, "loop recovery");
    }
  });

  test("Done is never reached while CI stays red", async ({ page }) => {
    const goal = `Write a PR that covers stuck CI ${Date.now()} __BUSYBOY_CI_ALWAYS_FAIL__`;
    try {
    await sendAndApprove(page, goal);
    await expect
      .poll(async () => {
        const current = await taskByIntention(page, "stuck CI");
        return current?.status === "needs_you" && Boolean(current.loopError);
      }, { timeout: 45_000 })
      .toBe(true);
    const task = await taskByIntention(page, "stuck CI");
    expect(task?.status).not.toBe("done");
    expect(task?.loopError).toBeTruthy();
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-loop-error")).toBeVisible();
    await expect(page.getByTestId("task-status")).toHaveText("Needs You");
    } finally {
      await holdTasksMatching(page, "stuck CI");
    }
  });

  test("an existing-branch instruction pushes to the same pull request", async ({
    page,
  }) => {
    const goal = `Implement a fix for PR #29 and push to the existing branch ${Date.now()}`;
    try {
    await sendAndApprove(page, goal);
    await expect
      .poll(async () => {
        const current = await taskByIntention(page, "existing branch");
        return (
          current?.prUrl === "https://github.com/devjiwonchoi/busyboy-alpha/pull/29" &&
          /ready_for_review|needs_you/.test(current.status)
        );
      }, { timeout: 45_000 })
      .toBe(true);
    const task = await taskByIntention(page, "existing branch");
    expect(task?.loopError ?? "").toBe("");
    expect(task?.prUrl).toBe("https://github.com/devjiwonchoi/busyboy-alpha/pull/29");
    expect(task?.headBranch).toBeTruthy();
    expect(task?.status).not.toBe("done");
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-loop-pr")).toHaveAttribute(
      "href",
      "https://github.com/devjiwonchoi/busyboy-alpha/pull/29",
    );
    } finally {
      await holdTasksMatching(page, "existing branch");
    }
  });

  test("a merge webhook records a retro and marks the task Done", async ({ page }) => {
    const goal = `Write a PR that covers webhook retro ${Date.now()}`;
    try {
    await sendAndApprove(page, goal);
    await expect
      .poll(async () => {
        const current = await taskByIntention(page, "webhook retro");
        return current?.status === "ready_for_review" && Boolean(current.prUrl);
      }, { timeout: 45_000 })
      .toBe(true);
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
    } finally {
      await holdTasksMatching(page, "webhook retro");
    }
  });
});
