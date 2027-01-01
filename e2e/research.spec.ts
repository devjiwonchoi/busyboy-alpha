import { expect, test } from "./fixtures";

const headers = { "Cache-Control": "no-cache" };

test.describe("task research 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("researches sources, then writes the plan before align", async ({ page }) => {
    test.setTimeout(90_000);
    const stamp = Date.now();
    const goal = `Write a launch checklist research${stamp}`;

    await page.goto("/");
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();

    await expect
      .poll(async () => {
        const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
        if (!listed.ok()) return "";
        const payload = (await listed.json()) as {
          tasks: Array<{
            id: string;
            intention: string;
            endState: string;
            steps: string[];
            loopPhase?: string | null;
            researchBrief?: {
              sources?: Array<{ url: string }>;
              practices?: string[];
            } | null;
          }>;
        };
        const task = payload.tasks.find((row) => row.intention.includes(`research${stamp}`));
        if (!task?.researchBrief?.sources?.length) return "";
        if (task.steps.includes("Research related context")) return "";
        return task.id;
      }, { timeout: 60_000 })
      .not.toBe("");

    const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
    const payload = (await listed.json()) as {
      tasks: Array<{
        id: string;
        intention: string;
        researchBrief?: { sources?: Array<{ url: string }>; practices?: string[] } | null;
      }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes(`research${stamp}`));
    expect(task?.researchBrief?.sources?.some((source) => source.url.includes("https://"))).toBe(
      true,
    );
    expect(task?.researchBrief?.practices?.length).toBeGreaterThan(0);

    const detail = await page.request.get(`/api/tasks/${task!.id}?ts=${Date.now()}`, { headers });
    expect(detail.ok()).toBe(true);
    const body = (await detail.json()) as {
      task: {
        researchBrief?: { sources?: Array<{ url: string }> } | null;
        endState: string;
        steps: string[];
      };
      events: Array<{ type: string }>;
    };
    expect(body.task.researchBrief?.sources?.length).toBeGreaterThan(0);
    expect(body.task.endState.length).toBeGreaterThan(0);
    expect(body.task.steps.length).toBeGreaterThan(0);
    expect(body.events.some((event) => event.type === "loop_phase")).toBe(true);

    const listedTask = payload.tasks.find((row) => row.intention.includes(`research${stamp}`));
    const ref = await page.request.get(`/api/tasks/${listedTask!.id}?ts=${Date.now()}`, { headers });
    const detailBody = (await ref.json()) as { task: { refNumber: number } };
    await page.goto(`/tasks/${detailBody.task.refNumber}`);
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Intention");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Research");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Plan");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Align");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Execute");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Review");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Iterate");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Push");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Moniterate");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Ready for review");
    await expect(page.getByTestId("task-loop-stepper")).toContainText("Retro");
    await expect(page.getByTestId("task-research-brief")).toBeVisible();
    await expect(page.getByTestId("task-research-brief").getByRole("link").first()).toBeVisible();
  });
});
