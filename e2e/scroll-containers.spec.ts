import { expect, test, type Page } from "./fixtures";

const headers = { "Cache-Control": "no-cache" };

const viewports = [
  { name: "mobile", width: 390, height: 844 },
  { name: "desktop", width: 1280, height: 800 },
] as const;

async function postMessage(page: Page, content: string) {
  const response = await page.request.post("/api/messages", {
    headers: { ...headers, "content-type": "application/json" },
    data: { content },
  });
  expect(response.ok()).toBe(true);
}

async function waitForMessages(page: Page, count: number) {
  await expect
    .poll(async () => {
      const listed = await page.request.get(`/api/messages?ts=${Date.now()}`, { headers });
      if (!listed.ok()) return 0;
      const payload = (await listed.json()) as { messages?: unknown[] };
      return payload.messages?.length ?? 0;
    }, { timeout: 45_000 })
    .toBeGreaterThanOrEqual(count);
}

async function seedLongContent(page: Page) {
  await page.goto("/");
  await expect(page.getByLabel("Message")).toBeVisible();

  for (let index = 0; index < 18; index += 1) {
    await postMessage(page, `Scroll seed chat line ${index} ${"lorem ".repeat(12)}`);
  }
  await waitForMessages(page, 18);

  for (let index = 0; index < 8; index += 1) {
    await postMessage(
      page,
      `Draft a checklist scrolltask${index} __BUSYBOY_SLOW_TASK__`,
    );
  }
  await expect
    .poll(async () => {
      const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
      if (!listed.ok()) return 0;
      const payload = (await listed.json()) as { tasks?: unknown[] };
      return payload.tasks?.length ?? 0;
    }, { timeout: 60_000 })
    .toBeGreaterThanOrEqual(8);

  const project = `ScrollProject${Date.now()}`;
  await postMessage(page, `Start a project: ${project}`);
  await expect
    .poll(async () => {
      const listed = await page.request.get(`/api/projects?ts=${Date.now()}`, { headers });
      if (!listed.ok()) return "";
      const payload = (await listed.json()) as { projects?: Array<{ id: string; name: string }> };
      return payload.projects?.find((row) => row.name === project)?.id ?? "";
    }, { timeout: 45_000 })
    .not.toBe("");
  const projects = await page.request.get(`/api/projects?ts=${Date.now()}`, { headers });
  const projectPayload = (await projects.json()) as {
    projects: Array<{ id: string; name: string }>;
  };
  const projectId = projectPayload.projects.find((row) => row.name === project)!.id;
  await page.goto("/");
  const plan = page.getByTestId("project-plan-card").filter({ hasText: project });
  await expect(plan).toBeVisible({ timeout: 45_000 });
  const approve = plan.getByTestId("project-plan-approve");
  if (await approve.isVisible()) {
    await approve.click();
  }
  for (let index = 0; index < 16; index += 1) {
    const posted = await page.request.post(`/api/projects/${projectId}/messages`, {
      headers: { ...headers, "content-type": "application/json" },
      data: { content: `Scroll project note ${index} ${"detail ".repeat(20)}` },
    });
    expect(posted.ok()).toBe(true);
  }
  await expect
    .poll(async () => {
      const listed = await page.request.get(`/api/projects/${projectId}/messages?ts=${Date.now()}`, {
        headers,
      });
      if (!listed.ok()) return 0;
      const payload = (await listed.json()) as { messages?: unknown[] };
      return payload.messages?.length ?? 0;
    }, { timeout: 45_000 })
    .toBeGreaterThanOrEqual(16);

  for (let index = 0; index < 10; index += 1) {
    await postMessage(page, `Remember that I should have asked before scroll lesson ${index}.`);
  }
  await expect
    .poll(async () => {
      const listed = await page.request.get(`/api/memories?ts=${Date.now()}`, { headers });
      if (!listed.ok()) return 0;
      const payload = (await listed.json()) as { memories?: unknown[] };
      return payload.memories?.length ?? 0;
    }, { timeout: 45_000 })
    .toBeGreaterThanOrEqual(8);

  const fixture = await page.request.post("/api/tasks/test-detail-fixture");
  expect(fixture.ok()).toBe(true);
  const detail = (await fixture.json()) as { task: { refNumber: number } };

  return { projectId, taskRef: detail.task.refNumber };
}

async function overflowingScrollers(page: Page) {
  return page.evaluate(() => {
    const scrollingElement = document.scrollingElement ?? document.documentElement;
    const nodes = [...document.querySelectorAll("body *")].filter((node) => {
      const style = getComputedStyle(node);
      const overflowY = style.overflowY;
      if (overflowY !== "auto" && overflowY !== "scroll") return false;
      const element = node as HTMLElement;
      if (element.clientHeight <= 0) return false;
      return element.scrollHeight > element.clientHeight + 1;
    });
    return {
      documentScrolls: scrollingElement.scrollHeight > scrollingElement.clientHeight + 1,
      documentOverflowY: getComputedStyle(document.documentElement).overflowY,
      bodyOverflowY: getComputedStyle(document.body).overflowY,
      scrollers: nodes.map((node) => {
        const element = node as HTMLElement;
        return {
          testId: element.getAttribute("data-testid"),
          className: element.className,
          scrollHeight: element.scrollHeight,
          clientHeight: element.clientHeight,
        };
      }),
    };
  });
}

async function expectSingleScroller(page: Page, screen: string) {
  const result = await overflowingScrollers(page);
  expect(result.documentOverflowY, `${screen} html overflow`).toBe("hidden");
  expect(result.bodyOverflowY, `${screen} body overflow`).toBe("hidden");
  expect(result.documentScrolls, `${screen} document scrolled`).toBe(false);
  expect(result.scrollers, `${screen} scrollers: ${JSON.stringify(result.scrollers)}`).toHaveLength(1);
}

test.describe("single scroll container", () => {
  test("each main screen has exactly one overflowing vertical scroller", async ({ page }) => {
    test.setTimeout(180_000);
    const seeded = await seedLongContent(page);

    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });

      await page.goto("/");
      await expect(page.getByTestId("chat-stream")).toBeVisible();
      await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
      await expectSingleScroller(page, `chat ${viewport.name}`);
      if (viewport.name === "desktop") {
        const nav = await page.getByTestId("bottom-nav").boundingBox();
        expect(nav, "desktop nav box").toBeTruthy();
        expect(nav!.width, "desktop nav is horizontal").toBeGreaterThan(nav!.height);
        expect(nav!.y + nav!.height, "desktop nav sits on the bottom edge").toBeGreaterThan(
          viewport.height - 4,
        );
        expect(nav!.x, "desktop nav is not a left rail").toBeLessThan(8);
      }

      await page.goto("/tasks");
      await expect(page.getByTestId("tasks-screen")).toBeVisible();
      await expect(page.getByTestId("tasks-loading")).toHaveCount(0);
      if ((await page.getByTestId("queued-toggle").count()) > 0) {
        await page.getByTestId("queued-toggle").click();
      }
      if ((await page.getByTestId("closed-toggle").count()) > 0) {
        await page.getByTestId("closed-toggle").click();
      }
      await expectSingleScroller(page, `tasks ${viewport.name}`);

      await page.goto(`/tasks/${seeded.taskRef}`);
      await expect(page.getByTestId("task-detail")).toBeVisible();
      await expectSingleScroller(page, `task detail ${viewport.name}`);

      await page.goto(`/projects/${seeded.projectId}`);
      await expect(page.getByTestId("project-screen")).toBeVisible();
      await expect(page.getByTestId("project-loading")).toHaveCount(0);
      if ((await page.getByTestId("project-more-toggle").count()) > 0) {
        await page.getByTestId("project-more-toggle").click();
      }
      await expectSingleScroller(page, `project ${viewport.name}`);

      await page.goto("/memory");
      await expect(page.getByTestId("memory-screen")).toBeVisible();
      await expect(page.getByTestId("memory-loading")).toHaveCount(0);
      await expect(page.getByTestId("memory-row").first()).toBeVisible();
      await expectSingleScroller(page, `memory ${viewport.name}`);

      await page.goto("/settings");
      await expect(page.getByTestId("settings-screen")).toBeVisible();
      await expect(page.getByTestId("settings-loading")).toHaveCount(0);
      await expectSingleScroller(page, `settings ${viewport.name}`);
    }
  });

  test("chat lands on the last user message and releases a long reply", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeVisible();

    for (let index = 0; index < 7; index += 1) {
      await postMessage(page, `Chat scroll seed ${index} ${"history ".repeat(10)}`);
    }
    await postMessage(
      page,
      `Chat scroll seed 7 ${"history ".repeat(10)} __BUSYBOY_LONG_CHAT__`,
    );
    await waitForMessages(page, 16);
    await expect
      .poll(async () => {
        const listed = await page.request.get(`/api/messages?ts=${Date.now()}`, { headers });
        if (!listed.ok()) return "";
        const payload = (await listed.json()) as {
          messages?: Array<{ role?: string; content?: string }>;
        };
        const last = payload.messages?.at(-1);
        return last?.content ?? "";
      }, { timeout: 45_000 })
      .toContain("Long reply paragraph 1.");

    await page.goto("/");
    await expect(page.getByTestId("chat-stream")).toBeVisible();
    await expect(page.getByTestId("chat-history-skeleton")).toHaveCount(0);
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const stream = document.querySelector('[data-testid="chat-stream"]');
          const users = [...document.querySelectorAll('[data-testid="chat-bubble-user"]')];
          const lastUser = users.at(-1);
          if (!stream || !lastUser) return false;
          const streamBox = stream.getBoundingClientRect();
          const userBox = lastUser.getBoundingClientRect();
          const visible = userBox.bottom > streamBox.top && userBox.top < streamBox.bottom;
          const nearTop = userBox.top - streamBox.top < 48;
          return visible && nearTop;
        }),
      )
      .toBe(true);
    await expect(page.getByTestId("chat-jump-latest")).toBeVisible();

    await page.getByTestId("chat-stream").evaluate((node) => {
      node.scrollTop = node.scrollHeight;
    });
    await expect(page.getByTestId("chat-jump-latest")).toHaveCount(0);

    await page.getByLabel("Message").fill("Please reply with a long note __BUSYBOY_LONG_CHAT__");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByTestId("chat-bubble-agent").filter({ hasText: "Long reply paragraph 1." }).last(),
    ).toBeVisible({
      timeout: 45_000,
    });
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const stream = document.querySelector('[data-testid="chat-stream"]');
          const reply = [...document.querySelectorAll('[data-testid="chat-bubble-agent"]')].at(-1);
          if (!stream || !reply) return false;
          const streamBox = stream.getBoundingClientRect();
          const replyBox = reply.getBoundingClientRect();
          const atEnd = stream.scrollHeight - stream.scrollTop - stream.clientHeight < 8;
          return replyBox.height > stream.clientHeight && replyBox.top - streamBox.top < 48 && !atEnd;
        }),
      )
      .toBe(true);
    await expect(page.getByTestId("chat-jump-latest")).toBeVisible();

    await page.getByTestId("chat-jump-latest").click();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const stream = document.querySelector('[data-testid="chat-stream"]');
          if (!stream) return false;
          return stream.scrollHeight - stream.scrollTop - stream.clientHeight < 8;
        }),
      )
      .toBe(true);
    await expect(page.getByTestId("chat-jump-latest")).toHaveCount(0);
  });
});
