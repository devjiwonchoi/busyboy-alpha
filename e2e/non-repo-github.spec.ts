import { expect, test } from "./fixtures";
import { waitForTaskAndApprove } from "./approve-pending";

const headers = { "Cache-Control": "no-cache" };

test.describe("non-repo tasks without GitHub", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("runs a web task without GitHub and parks a repo task on Connect GitHub", async ({
    page,
  }) => {
    const disconnected = await page.request.post("/api/github/test-disconnect", {
      headers,
    });
    expect(disconnected.ok()).toBe(true);

    await page.goto("/");
    const webGoal = `Draft a note after you open example.com screenshot h1 ${Date.now()}`;
    await page.getByLabel("Message").fill(webGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, "example.com");

    await expect
      .poll(async () => {
        const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
        if (!listed.ok()) return "";
        const payload = (await listed.json()) as {
          tasks: Array<{ intention: string; status: string }>;
        };
        return (
          payload.tasks.find((task) => task.intention.includes("example.com"))?.status ?? ""
        );
      })
      .toMatch(/in_progress|done|ready_for_review/);

    const callsAfterWeb = await page.request.get("/api/github/test-calls", { headers });
    expect(callsAfterWeb.ok()).toBe(true);
    await expect(callsAfterWeb.json()).resolves.toEqual({ calls: 0 });

    const repoGoal = `Draft a pull request on https://github.com/acme/web-app for the login page ${Date.now()}`;
    await page.getByLabel("Message").fill(repoGoal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, "acme/web-app");

    await expect
      .poll(async () => {
        const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
        if (!listed.ok()) return "";
        const payload = (await listed.json()) as {
          tasks: Array<{
            id: string;
            intention: string;
            status: string;
            needsYouKind?: string | null;
          }>;
        };
        const task = payload.tasks.find((row) => row.intention.includes("acme/web-app"));
        if (!task || task.status !== "needs_you") return task?.status ?? "";
        const detail = await page.request.get(`/api/tasks/${task.id}`, { headers });
        if (!detail.ok()) return "";
        const body = (await detail.json()) as {
          task: {
            status: string;
            recoveryAttempt?: number;
            needsYouAction?: { label?: string; kind?: string } | null;
          };
        };
        if (body.task.status !== "needs_you") return body.task.status;
        if ((body.task.recoveryAttempt ?? 0) !== 0) return `retries:${body.task.recoveryAttempt}`;
        return body.task.needsYouAction?.label ?? "";
      })
      .toBe("Connect GitHub");
  });
});
