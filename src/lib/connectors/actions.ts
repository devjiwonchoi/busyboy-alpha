import "server-only";

import { createScopedDb } from "../db/scoped";
import {
  connectorIdForTool,
  executeConnectorTool,
  isConnectorToolName,
  summarizeWrite,
  type ConnectorToolName,
} from "./tools";

export async function queueConnectorWrite(input: {
  userId: string;
  toolName: ConnectorToolName;
  args: Record<string, unknown>;
}) {
  const db = createScopedDb(input.userId);
  const action = await db.insertConnectorAction({
    connectorId: connectorIdForTool(input.toolName),
    toolName: input.toolName,
    args: input.args,
    summary: summarizeWrite(input.toolName, input.args),
    status: "needs_you",
  });
  await db.insertMessage({
    role: "assistant",
    kind: "confirmation",
    content: action.summary,
    payload: {
      connectorActionId: action.id,
      connectorId: action.connectorId,
      toolName: action.toolName,
      summary: action.summary,
      args: action.args,
    },
  });
  return action;
}

export async function applyConnectorActionDecision(input: {
  userId: string;
  actionId: string;
  decision: "approve" | "hold";
}) {
  const db = createScopedDb(input.userId);
  const action = await db.getConnectorAction(input.actionId);
  if (!action) {
    throw new Error("Connector action not found");
  }
  if (action.status !== "needs_you") {
    return action;
  }

  if (input.decision === "hold") {
    const held = await db.updateConnectorAction(action.id, { status: "held" });
    await db.insertMessage({
      role: "assistant",
      kind: "status",
      content: "Held. The connector write will wait until you approve it.",
      payload: { connectorActionId: action.id, decision: "hold" },
    });
    await markConfirmationDecision(db, action.id, "hold");
    return held;
  }

  const claimed = await db.claimConnectorAction(action.id);
  if (!claimed) {
    return db.getConnectorAction(action.id);
  }
  if (!isConnectorToolName(claimed.toolName)) {
    throw new Error("Unknown connector tool");
  }
  try {
    const result = await executeConnectorTool({
      userId: input.userId,
      toolName: claimed.toolName,
      args: claimed.args,
      allowWrite: true,
    });
    const executed = await db.updateConnectorAction(claimed.id, {
      status: "executed",
      result,
    });
    await markConfirmationDecision(db, claimed.id, "approve");
    await db.insertMessage({
      role: "assistant",
      kind: "result",
      content: result,
      payload: { connectorActionId: claimed.id, decision: "approve" },
    });
    return executed;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connector write failed";
    await db.updateConnectorAction(claimed.id, { status: "needs_you", result: message });
    throw error;
  }
}

async function markConfirmationDecision(
  db: ReturnType<typeof createScopedDb>,
  actionId: string,
  decision: "approve" | "hold",
) {
  const messages = await db.listMessages();
  const card = [...messages]
    .reverse()
    .find(
      (row) =>
        row.kind === "confirmation" && row.payload?.connectorActionId === actionId,
    );
  if (!card) return;
  await db.setLatestConfirmationDecisionById(card.id, decision);
}
