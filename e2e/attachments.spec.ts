import { expect, test } from "./fixtures";
import fs from "node:fs";
import path from "node:path";

const artifacts = "/opt/cursor/artifacts";
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d4948445200000190000000c80802000000497720b5000002054944415478daedd4310d00000804b1778244b4e208150c244daae0864bf500bc100900c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0b302c1500c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c00c302302cc0b0000c0bc0b000c302302c00c3020c0bc0b0000c0b302c803b0b54bb90955ffcbe6d0000000049454e44ae426082",
  "hex",
);

async function shot(page: import("@playwright/test").Page, name: string) {
  try {
    fs.mkdirSync(artifacts, { recursive: true });
    await page.screenshot({
      path: path.join(artifacts, name),
      fullPage: false,
    });
  } catch {
    fs.mkdirSync("test-results", { recursive: true });
    await page.screenshot({
      path: path.join("test-results", name),
      fullPage: false,
    });
  }
}

test.describe("chat attachments 390x844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("attaches an image, sends it, renders it, and the model sees it", async ({
    page,
  }) => {
    await page.goto("/");
    await page.reload();
    await expect(page.getByLabel("Message")).toBeEnabled();
    await expect(page.getByTestId("attach-button")).toBeVisible();
    await expect(page.getByTestId("composer-ready")).toHaveAttribute(
      "data-ready",
      "true",
    );
    const send = page.getByRole("button", { name: "Send" });
    const sendBox = await send.boundingBox();
    expect(sendBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(sendBox?.height ?? 0).toBeGreaterThanOrEqual(44);
    const attachBox = await page.getByTestId("attach-button").boundingBox();
    expect(attachBox?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect((attachBox?.x ?? 0) < (sendBox?.x ?? 0)).toBe(true);
    const pillBox = await page.getByTestId("composer-pill").boundingBox();
    const fieldBox = await page.getByLabel("Message").boundingBox();
    expect(pillBox?.height ?? 0).toBeGreaterThanOrEqual(46);
    expect(pillBox?.height ?? 99).toBeLessThanOrEqual(56);
    const centers = [attachBox, fieldBox, sendBox].map(
      (box) => (box?.y ?? 0) + (box?.height ?? 0) / 2,
    );
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThan(4);
    const composerBox = page.locator("form").filter({ has: page.getByLabel("Message") });
    const dropzone = composerBox.locator("[data-slot='file-input-dropzone']");
    const dropBorder = await dropzone.evaluate(
      (node) => getComputedStyle(node).borderTopStyle,
    );
    expect(dropBorder).not.toBe("dashed");
    const fileInputWidth = await composerBox
      .locator("[data-slot='file-input']")
      .evaluate((node) => node.getBoundingClientRect().width);
    const formWidth = await composerBox.evaluate(
      (node) => node.getBoundingClientRect().width,
    );
    expect(fileInputWidth).toBeGreaterThan(0);
    expect(fileInputWidth).toBeLessThanOrEqual(formWidth);

    const filename = `shot-${Date.now()}.png`;
    await page.locator('input[type="file"]').setInputFiles({
      name: filename,
      mimeType: "image/png",
      buffer: PNG,
    });
    await expect(page.getByTestId("composer-attachments")).toBeVisible();
    await expect(page.getByTestId("composer-attachment")).toHaveAttribute(
      "data-status",
      "ready",
    );
    const remove = page.getByTestId("composer-attachment").locator("[data-slot='file-input-item-remove']");
    await expect(remove).toHaveCount(1);
    await expect(remove).toHaveText("");
    await expect(page.getByLabel("Message")).toBeEnabled();

    const text = `look at this ${Date.now()}`;
    await page.getByLabel("Message").fill(text);
    await page.getByRole("button", { name: "Send" }).click();

    const bubble = page.getByTestId("chat-bubble-user").filter({ hasText: text });
    await expect(bubble).toBeVisible();
    const thumb = bubble.getByTestId("attachment-image").locator("img");
    await expect(thumb).toBeVisible();
    await expect
      .poll(async () => thumb.evaluate((node: HTMLImageElement) => node.naturalWidth))
      .toBe(400);
    await expect
      .poll(async () =>
        thumb.evaluate((node: HTMLImageElement) => node.getBoundingClientRect().height),
      )
      .toBeGreaterThan(0);
    const thumbBox = await thumb.evaluate((node: HTMLImageElement) => {
      const rect = node.getBoundingClientRect();
      return {
        width: rect.width,
        height: rect.height,
        naturalWidth: node.naturalWidth,
        naturalHeight: node.naturalHeight,
      };
    });
    expect(thumbBox.naturalHeight).toBe(200);
    expect(thumbBox.width / thumbBox.height).toBeGreaterThan(1.8);
    expect(thumbBox.width / thumbBox.height).toBeLessThan(2.2);
    expect(Math.abs(thumbBox.width - thumbBox.height)).toBeGreaterThan(20);
    await expect(page.getByTestId("chat-bubble-agent").last()).toContainText(
      `I can see ${filename}.`,
    );
    await expect(page.getByLabel("Message")).toBeEnabled();

    await bubble.getByTestId("attachment-image").click();
    await expect(page.getByTestId("attachment-lightbox")).toBeVisible();
    await shot(page, "mobile_attachment_sent.png");
  });

  test("shows a short red error for an oversized file and keeps the composer open", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeEnabled();
    await expect(page.getByTestId("attach-button")).toBeVisible();
    await expect(page.getByTestId("composer-ready")).toHaveAttribute(
      "data-ready",
      "true",
    );
    const huge = Buffer.alloc(10 * 1024 * 1024 + 32, 1);
    await page.locator('input[type="file"]').setInputFiles({
      name: "huge.txt",
      mimeType: "text/plain",
      buffer: huge,
    });
    const error = page.getByTestId("attachment-error");
    await expect(error).toBeVisible();
    await expect(error).toHaveAttribute("role", "alert");
    await expect(error).toContainText(/too large/i);
    const color = await error.evaluate((node) => getComputedStyle(node).color);
    expect(color).not.toBe("rgba(0, 0, 0, 0)");
    await expect(page.getByLabel("Message")).toBeEnabled();
    await page.getByLabel("Message").fill("still typing");
    await expect(page.getByLabel("Message")).toHaveValue("still typing");
    await shot(page, "mobile_attachment_too_large.png");
  });

  test("links a sent attachment to the created task", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByLabel("Message")).toBeEnabled();
    await expect(page.getByTestId("attach-button")).toBeVisible();
    await expect(page.getByTestId("composer-ready")).toHaveAttribute(
      "data-ready",
      "true",
    );
    const filename = `brief-${Date.now()}.png`;
    await page.locator('input[type="file"]').setInputFiles({
      name: filename,
      mimeType: "image/png",
      buffer: PNG,
    });
    await expect(page.getByTestId("composer-attachments")).toBeVisible();
    await expect(page.getByTestId("composer-attachment")).toHaveAttribute(
      "data-status",
      "ready",
    );
    const goal = `Draft a weekend packing list attach${Date.now()}`;
    await page.getByLabel("Message").fill(goal);
    await page.getByRole("button", { name: "Send" }).click();
    await expect(
      page.getByTestId("chat-bubble-user").filter({ hasText: goal }),
    ).toBeVisible();
    await expect
      .poll(async () => {
        const listed = await page.request.get("/api/tasks");
        if (!listed.ok()) return 0;
        const payload = (await listed.json()) as {
          tasks: Array<{ intention: string }>;
        };
        return payload.tasks.filter((row) => row.intention.includes(goal)).length;
      })
      .toBeGreaterThan(0);

    const listed = await page.request.get("/api/tasks");
    const payload = (await listed.json()) as {
      tasks: Array<{
        intention: string;
        refNumber: number;
        attachments?: Array<{ filename: string }>;
      }>;
    };
    const task = payload.tasks.find((row) => row.intention.includes(goal));
    expect(task?.attachments?.some((item) => item.filename === filename)).toBe(true);
    await page.goto(`/tasks/${task!.refNumber}`);
    await expect(page.getByTestId("task-attachments")).toBeVisible();
    const taskThumb = page
      .getByTestId("task-attachments")
      .getByTestId("attachment-image")
      .locator("img");
    await expect(taskThumb).toBeVisible();
    await expect
      .poll(async () =>
        taskThumb.evaluate((node: HTMLImageElement) => node.naturalWidth),
      )
      .toBeGreaterThan(0);
    await expect(page.getByTestId("task-detail")).not.toContainText("[attachments:");
    await shot(page, "mobile_task_attachment.png");

    const headers = { "Cache-Control": "no-cache" };
    const listedAfter = await page.request.get("/api/tasks", { headers });
    const after = (await listedAfter.json()) as {
      tasks: Array<{ id: string; intention: string; status: string }>;
    };
    for (const row of after.tasks) {
      if (!row.intention.includes(goal)) continue;
      if (row.status !== "needs_you" && row.status !== "in_progress") continue;
      await page.request.post(`/api/tasks/${row.id}/confirm`, {
        headers,
        data: { action: "hold" },
      });
    }
  });
});
