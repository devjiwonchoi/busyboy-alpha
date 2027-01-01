import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, test, type Page } from "./fixtures";
import { waitForTaskAndApprove } from "./approve-pending";
import { openSettings } from "./nav";

const fixtureBin = path.join(__dirname, "fixtures", "bin");
const headers = { "Cache-Control": "no-cache" };

type ListedTask = {
  id: string;
  intention: string;
  status: string;
  loopError?: string | null;
  headCommit?: string | null;
};

async function listTasks(page: Page): Promise<ListedTask[]> {
  const listed = await page.request.get(`/api/tasks?ts=${Date.now()}`, { headers });
  if (!listed.ok()) return [];
  const payload = (await listed.json()) as { tasks?: ListedTask[] };
  return payload.tasks ?? [];
}

async function holdActiveTasks(page: Page) {
  for (const task of await listTasks(page)) {
    if (task.status !== "in_progress" && task.status !== "needs_you") continue;
    await page.request.post(`/api/tasks/${task.id}/confirm`, {
      headers,
      data: { action: "hold" },
    });
  }
}

async function pairingCode(page: Page) {
  await openSettings(page);
  await page.getByTestId("settings-local-runner-pair").click();
  const codeText = await page.getByTestId("settings-local-runner-code").innerText();
  const code = codeText.match(/Pairing code ([A-Z0-9]+)/)?.[1];
  expect(code).toBeTruthy();
  return code!;
}

async function startGoal(page: Page, goal: string) {
  await page.goto("/");
  await page.getByLabel("Message").fill(goal);
  await page.getByRole("button", { name: "Send" }).click();
  await waitForTaskAndApprove(page, goal.slice(0, 24));
}

test.describe("local runner", () => {
  let daemon: ChildProcess | null = null;
  let configFile = "";

  test.afterEach(async ({ page }) => {
    if (daemon && !daemon.killed) daemon.kill("SIGTERM");
    daemon = null;
    if (configFile) fs.rmSync(configFile, { force: true });
    configFile = "";
    await holdActiveTasks(page);
  });

  test("pairs a daemon, shows liveness, and runs a task on the MacBook", async ({
    page,
    baseURL,
  }) => {
    await openSettings(page);
    await expect(page.getByTestId("settings-local-runner-status")).toHaveText(
      "No MacBook is paired.",
    );
    const code = await pairingCode(page);

    configFile = path.join(os.tmpdir(), `busyboy-runner-${Date.now()}.json`);
    daemon = spawn(
      "pnpm",
      [
        "exec",
        "tsx",
        "scripts/busyboy-runner.ts",
        "--url",
        baseURL ?? "http://127.0.0.1:3000",
        "--code",
        code,
        "--name",
        "MacBook",
        "--config",
        configFile,
      ],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PATH: `${fixtureBin}${path.delimiter}${process.env.PATH ?? ""}`,
        },
        stdio: "pipe",
      },
    );

    await expect(page.getByTestId("settings-local-runner-status")).toHaveText(/Live/, {
      timeout: 20_000,
    });

    const goal = `Write a local runner note ${Date.now()}`;
    await startGoal(page, goal);
    await expect
      .poll(async () => {
        const task = (await listTasks(page)).find((row) => row.intention.includes(goal));
        return task?.status === "done" && Boolean(task.headCommit);
      }, { timeout: 45_000 })
      .toBe(true);

    const task = (await listTasks(page)).find((row) => row.intention.includes(goal));
    expect(task?.id).toBeTruthy();
    const sessions = await page.request.get(`/api/tasks/${task!.id}/sessions`);
    expect(sessions.ok()).toBeTruthy();
    const payload = (await sessions.json()) as {
      sessions: Array<{
        cli: string | null;
        cliSessionId: string | null;
        resumeCommand: string | null;
        commitSha: string | null;
        artifacts: Array<{ name: string; type: string; href: string }>;
      }>;
    };
    expect(payload.sessions[0]).toEqual(
      expect.objectContaining({
        cli: "claude",
        cliSessionId: "11111111-1111-4111-8111-111111111111",
        resumeCommand: "claude --resume 11111111-1111-4111-8111-111111111111",
      }),
    );
    expect(payload.sessions[0]?.commitSha).toBeTruthy();
    const screenshot = payload.sessions[0]?.artifacts.find(
      (artifact) => artifact.name === "screenshot-local.png",
    );
    expect(screenshot?.type).toBe("screenshot");
    const downloaded = await page.request.get(screenshot!.href);
    expect(downloaded.ok()).toBeTruthy();
    expect((await downloaded.body()).byteLength).toBeGreaterThan(0);
  });

  test("shows the subscription reset time, waits, then falls back to cloud when the heartbeat goes stale", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const code = await pairingCode(page);
    const paired = await page.request.post("/api/runners/pair/complete", {
      data: {
        code,
        name: "MacBook",
        capabilities: { clis: ["claude"] },
      },
    });
    expect(paired.ok()).toBeTruthy();
    const body = (await paired.json()) as { token: string };
    const resetAt = "2099-01-01T18:00:00.000Z";

    const beatLimit = async () => {
      const limited = await page.request.post("/api/runners/heartbeat", {
        headers: { Authorization: `Bearer ${body.token}` },
        data: {
          capabilities: {
            clis: ["claude"],
            limitHit: true,
            limitResetAt: resetAt,
          },
        },
      });
      expect(limited.ok()).toBeTruthy();
    };
    await beatLimit();
    await expect(page.getByTestId("settings-local-runner-status")).toHaveText(
      `Waiting for the subscription limit to reset at ${resetAt}`,
      { timeout: 15_000 },
    );

    const goal = `Write a note after the local runner limit ${Date.now()}`;
    await startGoal(page, goal);

    const keepLimit = setInterval(() => {
      void beatLimit();
    }, 10_000);
    try {
      await expect
        .poll(async () => {
          const task = (await listTasks(page)).find((row) => row.intention.includes(goal));
          return {
            status: task?.status ?? "",
            waiting: Boolean(task?.loopError?.includes(resetAt)),
          };
        }, { timeout: 20_000 })
        .toEqual({ status: "in_progress", waiting: true });
    } finally {
      clearInterval(keepLimit);
    }

    await expect
      .poll(async () => {
        const task = (await listTasks(page)).find((row) => row.intention.includes(goal));
        return task?.status;
      }, { timeout: 70_000 })
      .toBe("done");

    const task = (await listTasks(page)).find((row) => row.intention.includes(goal));
    const sessions = await page.request.get(`/api/tasks/${task!.id}/sessions`);
    expect(sessions.ok()).toBeTruthy();
    const payload = (await sessions.json()) as {
      sessions: Array<{ runnerKind: string; cliSessionId: string | null }>;
    };
    expect(payload.sessions[0]?.runnerKind).toBe("cloud");
    expect(payload.sessions[0]?.cliSessionId).toBeTruthy();
  });
});
