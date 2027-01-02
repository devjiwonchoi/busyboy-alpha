import { expect, test } from "./fixtures";
import { waitForTaskAndApprove } from "./approve-pending";

const headers = { "Cache-Control": "no-cache" };

test.describe("non-repo tasks without GitHub", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.describe("unconnected repo task", () => {
    test.use({ githubConnected: false });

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

      const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
      const payload = (await listed.json()) as {
        tasks: Array<{ id: string; refNumber: number; intention: string }>;
      };
      const parked = payload.tasks.find((row) => row.intention.includes("acme/web-app"));
      expect(parked).toBeTruthy();
      await page.goto(`/tasks/${parked!.refNumber}`);
      await expect(page.getByTestId("task-detail")).toBeVisible();
      await expect(page.getByTestId("task-primary-action")).toHaveText("Connect GitHub");
      await expect(page.locator(".status-failed")).toHaveCount(0);
      await expect(page.getByText(/Tried \d+ recovery option/)).toHaveCount(0);
      await expect(page.getByTestId("task-loop-error")).toHaveAttribute("role", "status");
      await expect(
        page.getByTestId("task-detail").getByTestId("task-contract-end-state"),
      ).toContainText("draft a pull request");
      await expect(
        page.getByTestId("task-detail").locator("[data-end-state='fail']"),
      ).toHaveCount(0);
      const parkedDetail = await page.request.get(`/api/tasks/${parked!.id}`, { headers });
      expect(parkedDetail.ok()).toBe(true);
      const parkedBody = (await parkedDetail.json()) as {
        task: { checks?: Array<{ status: string }> };
      };
      expect(parkedBody.task.checks?.length).toBeGreaterThan(0);
      expect(parkedBody.task.checks?.every((check) => check.status === "pending")).toBe(true);

      const note = await page.request.post("/api/tasks/test-recovery-fixture", {
        headers: { "content-type": "application/json" },
        data: { researchNote: true },
      });
      expect(note.ok()).toBe(true);
      const research = (await note.json()) as { refNumber: number };
      await page.goto(`/tasks/${research.refNumber}`);
      await expect(page.getByTestId("task-detail")).toBeVisible();
      await expect(page.getByTestId("task-detail").getByText("Reconnect GitHub")).toHaveCount(0);
      await expect(page.getByTestId("task-detail").getByText("Connect GitHub")).toHaveCount(0);
    });
  });

  test("marks Retro done on a finished task", async ({ page }) => {
    await page.goto("/");
    const goal = `Draft a retro packing list retro${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await waitForTaskAndApprove(page, goal);
    let refNumber = 0;
    await expect
      .poll(async () => {
        const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
        if (!listed.ok()) return "";
        const body = (await listed.json()) as {
          tasks: Array<{ intention: string; status: string; refNumber: number }>;
        };
        const task = body.tasks.find((row) => row.intention.includes(goal));
        if (task?.status === "done") refNumber = task.refNumber;
        return task?.status ?? "";
      })
      .toBe("done");
    await page.goto(`/tasks/${refNumber}`);
    const retro = page.getByTestId("task-loop-stepper").locator("li").filter({ hasText: "Retro" });
    await expect(retro.locator(".status-done")).toBeVisible();
    await expect(retro.locator(".status-spin")).toHaveCount(0);
  });
});
