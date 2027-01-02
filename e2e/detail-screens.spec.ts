import { expect, test, type Page } from "./fixtures";

type Fixture = {
  task: { id: string; refNumber: number };
  checks: { passed: string; failed: string; human: string };
  steps: { passed: string; failed: string; running: string };
};

async function seed(page: Page): Promise<Fixture> {
  const response = await page.request.post("/api/tasks/test-detail-fixture");
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as Fixture;
}

test.describe("end state evidence and step session", () => {
  test("opens passed evidence, expands output, and follows the session link", async ({
    page,
  }) => {
    const fixture = await seed(page);
    await page.goto(`/tasks/${fixture.task.refNumber}/checks/${fixture.checks.passed}`);
    await expect(page.getByTestId("check-evidence")).toBeVisible();
    await expect(page.getByRole("heading", { name: "It should run the app locally." })).toBeVisible();
    await expect(page.getByRole("status").getByText("Passed", { exact: true })).toBeVisible();
    await expect(page.getByText("How it was checked")).toBeVisible();
    await expect(page.getByTestId("bottom-nav")).toBeVisible();
    await page.getByTestId("check-output").click();
    await expect(page.getByTestId("check-output")).toHaveAttribute("aria-expanded", "true");
    await page.getByTestId("check-screenshot").click();
    await expect(page.getByTestId("check-fullscreen")).toBeVisible();
    await expect(
      page.getByTestId("check-fullscreen").getByRole("img", {
        name: "The app running on localhost:3000",
      }),
    ).toBeVisible();
    await page.getByTestId("check-fullscreen-close").click();
    await expect(page.getByTestId("check-fullscreen")).toHaveCount(0);
    const sessionLink = page.getByTestId("check-session-link");
    await expect(sessionLink).toHaveAttribute(
      "href",
      `/tasks/${fixture.task.refNumber}/steps/${fixture.steps.passed}`,
    );
    await sessionLink.click();
    await expect(page.getByTestId("step-session")).toBeVisible();
    await expect(page.getByRole("status").getByText("Done", { exact: true })).toBeVisible();
    await expect(page.getByText("Cloud")).toBeVisible();
    await expect(page.getByTestId("session-resume")).toHaveCount(0);
  });

  test("shows a failed check with retry and a human check with verify", async ({
    page,
  }) => {
    const fixture = await seed(page);
    await page.goto(`/tasks/${fixture.task.refNumber}/checks/${fixture.checks.failed}`);
    await expect(page.getByText("Failed")).toBeVisible();
    await expect(page.getByTestId("check-failure")).toHaveText("The home page didn't load.");
    const retried = await page.request.post(
      `/api/tasks/${fixture.task.refNumber}/checks/${fixture.checks.failed}/retry`,
    );
    expect(retried.ok(), await retried.text()).toBeTruthy();
    await page.reload();
    await expect(page.getByText("Checking")).toBeVisible();

    await page.goto(`/tasks/${fixture.task.refNumber}/checks/${fixture.checks.human}`);
    await expect(page.getByText("Needs you")).toBeVisible();
    await expect(page.getByText("How it was checked")).toBeVisible();
    await page.getByTestId("check-approve").click();
    await expect(page.getByRole("status").getByText("Passed", { exact: true })).toBeVisible();
  });

  test("shows cloud, running, and artifact gallery session states", async ({ page }) => {
    const fixture = await seed(page);
    await page.goto(`/tasks/${fixture.task.refNumber}/steps/${fixture.steps.failed}`);
    await expect(page.getByTestId("step-session")).toBeVisible();
    await expect(page.getByText("Cloud")).toBeVisible();
    await expect(page.getByTestId("session-resume")).toHaveCount(0);
    await page.getByTestId("session-command").first().click();
    await expect(page.getByTestId("session-command").first()).toHaveAttribute(
      "aria-expanded",
      "true",
    );

    await page.goto(`/tasks/${fixture.task.refNumber}/steps/${fixture.steps.running}`);
    await expect(page.getByRole("status").getByText("Running", { exact: true })).toBeVisible();
    await expect(page.getByText("Cloud")).toBeVisible();
    await expect(page.getByTestId("session-working")).toHaveCount(1);
    await expect(page.getByTestId("session-resume")).toHaveCount(0);

    await page.goto(`/tasks/${fixture.task.refNumber}/steps/${fixture.steps.passed}`);
    await expect(page.getByTestId("session-artifacts")).toBeVisible();
    await page.getByRole("button", { name: "Open local-app.png" }).click();
    await expect(page.getByTestId("session-fullscreen")).toBeVisible();
    await page.getByTestId("session-fullscreen-close").click();
  });

  test("opens evidence from the check id listed on the task", async ({ page }) => {
    const seeded = await page.request.post("/api/tasks/test-recovery-fixture", {
      headers: { "content-type": "application/json" },
      data: { researchNote: true },
    });
    expect(seeded.ok()).toBe(true);
    const created = (await seeded.json()) as { taskId: string; refNumber: number };
    const detail = await page.request.get(`/api/tasks/${created.taskId}`);
    expect(detail.ok()).toBe(true);
    const body = (await detail.json()) as {
      task: { checks?: Array<{ id: string; criterion: string }> };
    };
    const check = body.task.checks?.[0];
    expect(check?.id).toBeTruthy();
    await page.goto(`/tasks/${created.refNumber}/checks/${check!.id}`);
    await expect(page.getByTestId("check-evidence")).toBeVisible();
    await expect(page.getByRole("heading", { name: check!.criterion })).toBeVisible();
    await expect(page.getByTestId("check-load-error")).toHaveCount(0);
  });

  test("hides another user's check and session", async ({ page, playwright, baseURL }) => {
    const fixture = await seed(page);
    const other = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: {
        "x-test-user-id": "e2eotherdetailuser0001",
        "x-test-user-email": "e2eotherdetailuser0001@example.com",
      },
    });
    const check = await other.get(
      `/api/tasks/${fixture.task.id}/checks/${fixture.checks.passed}`,
    );
    expect(check.status()).toBe(404);
    const step = await other.get(`/api/tasks/${fixture.task.id}/steps/0`);
    expect(step.status()).toBe(404);
    await other.dispose();
  });
});
