import { applyConnectorActionDecision } from "@/lib/connectors/actions";
import { formatErrorForUser } from "@/lib/format-error";
import { withAuth } from "@/lib/with-auth";
import { z } from "zod";

const schema = z.object({
  action: z.enum(["approve", "hold"]),
});

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return withAuth(request, async (user) => {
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
      return Response.json({
        action: action
          ? {
              id: action.id,
              status: action.status,
              summary: action.summary,
            }
          : null,
      });
    } catch (error) {
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status: 409 },
      );
    }
  });
}
