import { expect, test } from "./fixtures";

const headers = { "Cache-Control": "no-cache" };

test.describe("overlapping chat plans 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("creates exactly one correctly matched plan for each overlapping message", async ({
    page,
  }) => {
    await page.goto("/");
    const stamp = Date.now();
    const research = `Research Tailwind CSS v4 notes ${stamp} __BUSYBOY_SLOW_PLAN__`;
    const contributing = `Write a CONTRIBUTING.md file ${stamp}`;

    await page.getByLabel("Message").fill(research);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: `Tailwind CSS v4 notes ${stamp}` }),
    ).toBeVisible();

    await page.getByLabel("Message").fill(contributing);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: contributing }),
    ).toBeVisible();

    await expect
      .poll(async () => {
        const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
        if (!listed.ok()) return [];
        const payload = (await listed.json()) as {
          tasks: Array<{ intention: string; endState: string }>;
        };
        return payload.tasks.filter(
          (task) =>
            task.intention.includes(String(stamp)) ||
            task.endState.includes(String(stamp)),
        );
      })
      .toHaveLength(2);

    const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
    const payload = (await listed.json()) as {
      tasks: Array<{
        intention: string;
        endState: string;
      }>;
    };
    const matched = payload.tasks.filter(
      (task) =>
        task.intention.includes(String(stamp)) ||
        task.endState.includes(String(stamp)),
    );
    expect(matched).toHaveLength(2);
    const researchTask = matched.find((task) =>
      /tailwind/i.test(`${task.intention} ${task.endState}`),
    );
    const contributingTask = matched.find((task) =>
      /contributing/i.test(`${task.intention} ${task.endState}`),
    );
    expect(researchTask).toBeTruthy();
    expect(contributingTask).toBeTruthy();
    expect(researchTask?.intention).toMatch(/Tailwind/i);
    expect(contributingTask?.intention).toMatch(/CONTRIBUTING\.md/i);
    expect(researchTask?.intention).not.toMatch(/CONTRIBUTING\.md/i);
    expect(contributingTask?.intention).not.toMatch(/Tailwind/i);
  });
});
