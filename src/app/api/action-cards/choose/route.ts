import { createScopedDb } from "@/lib/db/scoped";
import { isOpenConfirmationDecision } from "@/lib/confirmation-card";
import { cardOptionAction, resolveCardOptions } from "@/lib/card-options";
import { isTrustedMutationOrigin } from "@/lib/request-origin";
import { withAuth } from "@/lib/with-auth";
import { z } from "zod";

const schema = z.object({
  messageId: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(200),
  value: z.string().trim().min(1).max(200).optional(),
});

export async function POST(request: Request) {
  return withAuth(request, async (user) => {
    if (!isTrustedMutationOrigin(request)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    const json = await request.json().catch(() => null);
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid choice" }, { status: 400 });
    }
    const db = createScopedDb(user.id);
    const message = await db.getMessage(parsed.data.messageId);
    if (!message || message.kind !== "confirmation") {
      return Response.json({ error: "Action card not found" }, { status: 404 });
    }
    const task = message.taskId ? await db.getTask(message.taskId) : null;
    if (
      !isOpenConfirmationDecision({
        kind: message.kind,
        payload: message.payload,
        taskId: message.taskId,
        task: task
          ? { status: task.deletedAt ? "canceled" : task.status, editRequested: task.editRequested }
          : message.taskId
            ? null
            : undefined,
      })
    ) {
      return Response.json({ error: "That card is already closed" }, { status: 409 });
    }
    const options = resolveCardOptions(message.payload);
    const match = options.find(
      (option) =>
        option.label === parsed.data.label &&
        (parsed.data.value ? option.value === parsed.data.value : true),
    );
    if (!match) {
      return Response.json({ error: "That option is not on this card" }, { status: 400 });
    }
    if (message.payload?.question !== true && cardOptionAction(match) !== "answer") {
      return Response.json({ error: "Use the card action for that option" }, { status: 400 });
    }
    const payload = {
      ...(message.payload ?? {}),
      decision: "approve",
      answer: { label: match.label, value: match.value ?? match.label },
    };
    await db.updateMessagePayload(message.id, payload);
    return Response.json({
      answer: payload.answer,
      messageId: message.id,
    });
  });
}
