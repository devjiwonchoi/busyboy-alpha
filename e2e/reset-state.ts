import type { APIRequestContext } from "@playwright/test";

const testApiHeaders = {
  "x-test-user-id": "tester",
  "Cache-Control": "no-cache",
};

export async function resetE2eUserState(request: APIRequestContext) {
  const listed = await request.get(`/api/tasks?ts=${Date.now()}`, {
    headers: testApiHeaders,
  });
  if (listed.ok()) {
    const payload = (await listed.json()) as {
      tasks: Array<{ id: string; status: string }>;
    };
    for (const task of payload.tasks) {
      if (
        task.status !== "needs_you" &&
        task.status !== "in_progress" &&
        task.status !== "ready_for_review"
      ) {
        continue;
      }
      await request.post(`/api/tasks/${task.id}/confirm`, {
        headers: testApiHeaders,
        data: { action: "hold" },
      });
    }
  }

  await request.patch("/api/settings", {
    headers: {
      ...testApiHeaders,
      "content-type": "application/json",
    },
    data: { mainModel: null, workerModel: null },
  });
}
