import { expect, test, type Locator, type Page } from "@playwright/test";
import { resetE2eUserState } from "./reset-state";
import { openMemory, openOverview } from "./nav";

async function approveRoadmap(page: Page, card: Locator, name: string) {
  const approve = card.getByTestId("project-plan-approve");
  const decided = card.getByTestId("project-plan-decided");
  await expect(approve.or(decided)).toBeVisible({ timeout: 45_000 });
  if (await approve.isVisible()) {
    await approve.click();
  }
  await expect(decided).toContainText("Approved", {
    timeout: 45_000,
  });
  await expect(page.getByText(`Approved the ${name} roadmap`)).toBeVisible();
}

test.describe("projects and memory", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.afterEach(async ({ request }) => {
    await resetE2eUserState(request);
  });

  test("creates a project from chat, approves the roadmap, and shows milestone status", async ({
    page,
  }) => {
    const name = `PluginAlpha${Date.now()}`;
    await page.goto("/");
    await page.getByLabel("Message").fill(`Start a project: ${name}`);
    await page.getByRole("button", { name: "Send" }).click();

    const card = page.getByTestId("project-plan-card").last();
    await expect(card).toBeVisible({ timeout: 45_000 });
    await expect(card).toContainText(name);
    await expect(card).toContainText(`Deliver ${name}`);
    await expect(card).not.toContainText("Ship the first slice");
    await expect(card).not.toContainText("Read README");
    await approveRoadmap(page, card, name);

    await openOverview(page);
    await expect(page.getByTestId("tasks-screen")).toBeVisible();
    await expect(page.getByTestId("app-header-title")).toHaveText("Overview");
    const row = page.getByTestId("project-row").filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row.getByTestId("project-row-milestones")).toBeVisible();
    await expect(row.getByTestId("project-row-milestone")).toContainText(`Deliver ${name}`);
    await expect(row.getByTestId("project-row-summary")).toContainText(/done|Deliver|Waiting/i);
    await row.click();

    await expect(page.getByTestId("project-screen")).toBeVisible();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(page.getByTestId("project-goal")).toBeVisible();
    await expect(page.getByTestId("project-milestone")).toHaveCount(1);
    await expect(page.getByTestId("project-task-row")).toHaveCount(1);
    await page.getByTestId("project-more-toggle").click();
    await expect(page.getByTestId("project-criterion")).toBeVisible();
    await expect(page.getByTestId("project-summary")).toContainText("1/1 done");
    await expect(page.getByTestId("project-decisions")).toContainText(/decision|retro|roadmap|Approved|Created/i);

    await page.getByTestId("message-agent").click();
    await page.getByLabel("Project message").fill("What is left?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("project-bubble-agent")).toContainText(name);

    const projectUrl = page.url();
    await page.goto("/memory");
    await expect(page.getByTestId("memory-screen")).toBeVisible();
    await page.goto(projectUrl);
    await expect(page.getByTestId("project-screen")).toBeVisible();
    await expect(page.getByText("Project not found.")).toHaveCount(0);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(page.getByTestId("project-milestone")).toHaveCount(1);
  });

  test("runs two projects concurrently, shows memory layers, and hands off context", async ({
    page,
  }) => {
    const stamp = Date.now();
    const first = `North${stamp}`;
    const second = `South${stamp}`;
    await page.goto("/");

    for (const name of [first, second]) {
      await page.getByLabel("Message").fill(`Start a project: ${name}`);
      await page.getByRole("button", { name: "Send" }).click();
      const card = page.getByTestId("project-plan-card").filter({ hasText: name });
      await expect(card).toBeVisible({ timeout: 45_000 });
      await approveRoadmap(page, card, name);
    }

    await openOverview(page);
    await expect(page.getByTestId("project-row").filter({ hasText: first })).toBeVisible();
    await expect(page.getByTestId("project-row").filter({ hasText: second })).toBeVisible();
    await expect(
      page.getByTestId("project-row").filter({ hasText: first }).getByTestId("project-row-summary"),
    ).toContainText(/done|Connect|Ship|Waiting/i);

    await page.goto("/");
    await page.getByLabel("Message").fill(`Hand off context from ${first} to ${second}`);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByTestId("chat-bubble-agent").last()).toContainText("Handed context");

    await openMemory(page);
    await expect(page.getByTestId("memory-screen")).toBeVisible();
    await expect(page.getByTestId("memory-layer-global")).toBeVisible();
    await expect(page.getByTestId("memory-layer-projects")).toBeVisible();
    await expect(page.getByTestId("memory-layer-ephemeral")).toBeVisible();
    await page.getByTestId("memory-layer-global").click();
    await expect(page.getByTestId("memory-loading")).toHaveCount(0);
    await expect(page.getByTestId("memory-row").first()).toBeVisible();
    await page.getByTestId("memory-row").first().getByRole("button").click();
    await expect(page.getByTestId("memory-meta")).toContainText("Owner:");
    await page.getByTestId("memory-layer-projects").click();
    await expect(page.getByTestId("memory-loading")).toHaveCount(0);
    const handoff = page.getByTestId("memory-row").filter({ hasText: /handoff/i });
    await expect(handoff).toBeVisible();
    await handoff.getByRole("button").first().click();
    await expect(page.getByTestId("memory-meta")).toContainText("Owner:");
    await page.getByTestId("memory-layer-ephemeral").click();
    await expect(page.getByTestId("memory-loading")).toHaveCount(0);
    await expect(page.getByTestId("memory-screen")).toBeVisible();
  });
});
