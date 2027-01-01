import "server-only";

import { createScopedDb } from "../db/scoped";
import {
  connectorIdForTool,
  executeConnectorTool,
  hashConnectorArgs,
  isConnectorToolName,
  previewConnectorWrite,
  selectBoundConnectorCredential,
  type ConnectorToolName,
} from "./tools";
import {
  cancelNeedsYouReminders,
  emitConnectorNeedsYou,
} from "../notifications/emit";
import { withInReplyTo } from "../reply-progress";


function freezeArgs(args: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(args)) as Record<string, unknown>;
}

export async function queueConnectorWrite(input: {
  userId: string;
  toolName: ConnectorToolName;
  args: Record<string, unknown>;
}) {
  const db = createScopedDb(input.userId);
  const connectorId = connectorIdForTool(input.toolName);
  const args = freezeArgs(input.args);
  const connection = await db.getConnectorConnection(connectorId);
  if (!connection || connection.status !== "connected") {
    throw new Error("Connector is not connected");
  }
  const preview = previewConnectorWrite(input.toolName, args, connection.accountName);
  const argsHash = hashConnectorArgs(input.toolName, args);
  const action = await db.insertConnectorAction({
    connectorId,
    toolName: input.toolName,
    args,
    argsHash,
    connectionId: connection.id,
    connectionGeneration: connection.generation,
    accountId: connection.accountId,
    summary: preview.summary,
    status: "needs_you",
  });
  const card = await db.insertMessage({
    role: "assistant",
    kind: "confirmation",
    content: preview.summary,
    tainted: true,
    payload: {
      connectorActionId: action.id,
      connectorId: action.connectorId,
      connectionId: action.connectionId,
      connectionGeneration: action.connectionGeneration,
      accountId: action.accountId,
      toolName: action.toolName,
      summary: preview.summary,
      destination: preview.destination,
      body: preview.body,
      args: action.args,
      argsHash,
    },
  });
  await emitConnectorNeedsYou({
    userId: input.userId,
    connectorActionId: action.id,
    messageId: card.id,
    detail: preview.summary,
  });
  return action;
}

export async function applyConnectorActionDecision(input: {
  userId: string;
  actionId: string;
  decision: "approve" | "hold" | "edit";
  inReplyTo?: string;
}) {
  const db = createScopedDb(input.userId);
  const action = await db.getConnectorAction(input.actionId);
  if (!action) {
    throw new Error("Connector action not found");
  }
  if (action.status !== "needs_you") {
    return action;
  }
  await cancelNeedsYouReminders(input.userId, { connectorActionId: action.id });

  try {
    await assertDisplayedWrite(db, action);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connector write failed";
    if (/connected workspace/.test(message)) {
      await db.updateConnectorAction(action.id, { status: "expired", result: message });
    }
    throw error;
  }

  if (input.decision === "hold") {
    const held = await db.updateConnectorAction(action.id, { status: "held" });
    await db.insertMessage({
      role: "assistant",
      kind: "status",
      content: "Held. The connector write will wait until you approve it.",
      payload: input.inReplyTo
        ? withInReplyTo(input.inReplyTo, {
            connectorActionId: action.id,
            decision: "hold",
          })
        : { connectorActionId: action.id, decision: "hold" },
    });
    await markConfirmationDecision(db, action.id, "hold");
    return held;
  }

  if (input.decision === "edit") {
    await markConfirmationDecision(db, action.id, "edit");
    return action;
  }

  const claimed = await db.claimConnectorAction(action.id);
  if (!claimed) {
    return db.getConnectorAction(action.id);
  }
  if (!isConnectorToolName(claimed.toolName)) {
    throw new Error("Unknown connector tool");
  }
  try {
    await assertDisplayedWrite(db, claimed);
    const connectionSnapshot = {
      id: claimed.connectionId,
      generation: claimed.connectionGeneration,
      accountId: claimed.accountId,
    };
    const boundCredential = await selectBoundConnectorCredential({
      userId: input.userId,
      connectorId: connectorIdForTool(claimed.toolName),
      snapshot: connectionSnapshot,
    });
    const result = await executeConnectorTool({
      userId: input.userId,
      toolName: claimed.toolName,
      args: claimed.args,
      allowWrite: true,
      connectionSnapshot,
      boundCredential,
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
      tainted: true,
      payload: { connectorActionId: claimed.id, decision: "approve" },
    });
    return executed;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connector write failed";
    const connectionChanged = /connected workspace/.test(message);
    await db.updateConnectorAction(claimed.id, {
      status: connectionChanged ? "expired" : "needs_you",
      result: message,
    });
    throw error;
  }
}

async function assertDisplayedWrite(
  db: ReturnType<typeof createScopedDb>,
  action: {
    id: string;
    connectorId: string;
    toolName: string;
    args: Record<string, unknown>;
    argsHash: string;
    connectionId: string;
    connectionGeneration: number;
    accountId: string | null;
  },
) {
  const recomputed = hashConnectorArgs(action.toolName, action.args);
  const card = [...(await db.listMessages())]
    .reverse()
    .find(
      (row) =>
        row.kind === "confirmation" && row.payload?.connectorActionId === action.id,
    );
  const displayedHash = card?.payload?.argsHash;
  const connection = await db.getConnectorConnection(action.connectorId);
  const preview = isConnectorToolName(action.toolName)
    ? previewConnectorWrite(action.toolName, action.args, connection?.accountName)
    : null;
  if (
    !connection ||
    connection.status !== "connected" ||
    connection.id !== action.connectionId ||
    connection.generation !== action.connectionGeneration ||
    (action.accountId ?? null) !== (connection.accountId ?? null) ||
    card?.payload?.connectionId !== action.connectionId ||
    card?.payload?.connectionGeneration !== action.connectionGeneration
  ) {
    throw new Error("Connector approval no longer matches the connected workspace");
  }
  if (
    !action.argsHash ||
    action.argsHash !== recomputed ||
    typeof displayedHash !== "string" ||
    displayedHash !== recomputed ||
    !preview ||
    card?.payload?.destination !== preview.destination ||
    card?.payload?.body !== preview.body ||
    card?.payload?.summary !== preview.summary
  ) {
    throw new Error("Connector approval no longer matches the displayed write");
  }
}

async function markConfirmationDecision(
  db: ReturnType<typeof createScopedDb>,
  actionId: string,
  decision: "approve" | "hold" | "edit",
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
