export const maxDuration = 300;

import { captureGatewayOidcToken, runWithCapturedGatewayAuth } from "@/lib/agent/gateway-auth";
import { wakeProjectAgent } from "@/lib/agent/project-agent";
import { createScopedDb } from "@/lib/db/scoped";
import { agentProviderName, isTestAuthEnabled } from "@/lib/env";
import { formatErrorForUser } from "@/lib/format-error";
import { rateLimit } from "@/lib/rate-limit";
import { scheduleBackground } from "@/lib/schedule";
import { postMessageSchema } from "@/lib/validation";
import { withAuth } from "@/lib/with-auth";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const { id } = await context.params;
    const db = createScopedDb(user.id);
    const project = await db.getProject(id);
    if (!project || project.kind !== "project") {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const messages = await db.listProjectMessages(id);
    return Response.json(
      { messages },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    const limited = rateLimit(
      `project-messages:${user.id}`,
      isTestAuthEnabled() ? 300 : 30,
    );
    if (!limited.ok) {
      return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
    }
    const { id } = await context.params;
    const json = await request.json().catch(() => null);
    const parsed = postMessageSchema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid message" }, { status: 400 });
    }
    const db = createScopedDb(user.id);
    const project = await db.getProject(id);
    if (!project || project.kind !== "project") {
      return Response.json({ error: "Not found" }, { status: 404 });
    }
    const message = await db.insertMessage({
      role: "user",
      kind: "user",
      content: parsed.data.content,
      projectId: id,
      thread: "project",
    });
    const oidcToken = await captureGatewayOidcToken(request);
    const wake = () =>
      runWithCapturedGatewayAuth(oidcToken, async () => {
        try {
          await wakeProjectAgent(user.id, id, {
            type: "user_message",
            message: parsed.data.content,
            thread: "project",
          });
        } catch (error) {
          const { isGatewayInsufficientFundsError } = await import(
            "@/lib/format-error"
          );
          const thread = await db.listProjectMessages(id);
          const tainted =
            Boolean(project.repoFullName) ||
            thread.some((row) => row.tainted === true);
          if (isGatewayInsufficientFundsError(error)) {
            const { insertGatewayCreditChatMessage } = await import(
              "@/lib/gateway-credit"
            );
            await insertGatewayCreditChatMessage({
              userId: user.id,
              error,
              tainted,
              projectId: id,
              thread: "project",
            });
            return;
          }
          const formatted = formatErrorForUser(error);
          await db.insertMessage({
            role: "assistant",
            kind: "error",
            content: formatted.content,
            projectId: id,
            thread: "project",
            tainted,
            payload: {
              errorName: formatted.errorName,
              statusCode: formatted.statusCode ?? null,
              message: formatted.message,
            },
          });
        }
      });
    if (agentProviderName() === "mock" || process.env.VITEST === "true") {
      await wake();
    } else {
      scheduleBackground(wake);
    }
    return Response.json({ id: message.id, accepted: true }, { status: 202 });
  });
}
