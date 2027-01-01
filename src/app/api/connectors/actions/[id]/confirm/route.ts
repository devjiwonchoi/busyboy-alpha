import { applyConnectorActionDecision } from "@/lib/connectors/actions";
import { formatErrorForUser } from "@/lib/format-error";
import { isTrustedMutationOrigin } from "@/lib/request-origin";
import { withAuth } from "@/lib/with-auth";
import { z } from "zod";

const schema = z.object({
  action: z.enum(["approve", "hold", "edit"]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
    if (!isTrustedMutationOrigin(request)) {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    const { id } = await context.params;
    const json = await request.json().catch(() => null);
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid confirmation" }, { status: 400 });
    }
    try {
      const action = await applyConnectorActionDecision({
        userId: user.id,
        actionId: id,
        decision: parsed.data.action,
      });
      const expected =
        parsed.data.action === "approve"
          ? "executed"
          : parsed.data.action === "edit"
            ? "needs_you"
            : "held";
      if (!action || action.status !== expected) {
        return Response.json(
          {
            error:
              "This connector write expired because the connection changed. Ask again after reconnecting.",
          },
          { status: 409 },
        );
      }
      return Response.json({
        action: {
          id: action.id,
          status: action.status,
          summary: action.summary,
        },
      });
    } catch (error) {
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status: 409 },
      );
    }
  });
}
