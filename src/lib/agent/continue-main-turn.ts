import "server-only";

import { agentProviderName } from "../env";
import { createScopedDb } from "../db/scoped";

export async function continueMainTurnInBackground(userId: string, messageId: string) {
  const db = createScopedDb(userId);
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: "Still working. I'll post the reply here when it's ready.",
    payload: {
      replyProgress: true,
      inReplyTo: messageId,
      phase: "working",
      continuedTurn: true,
    },
  });
  if (agentProviderName() === "mock" || process.env.VITEST === "true") {
    const { runMainRouter } = await import("./main");
    await runMainRouter(userId, messageId, { continued: true });
    return;
  }
  try {
    const { start } = await import("workflow/api");
    const { runMainTurnWorkflow } = await import("@/workflows/run-main-turn");
    await start(runMainTurnWorkflow, [userId, messageId]);
  } catch {
    const { runMainRouter } = await import("./main");
    await runMainRouter(userId, messageId, { continued: true });
  }
}
