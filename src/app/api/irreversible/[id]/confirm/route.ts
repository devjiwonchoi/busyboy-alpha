import { applyIrreversibleDecision } from "@/lib/agent/irreversible";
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
      const updated = await applyIrreversibleDecision({
        userId: user.id,
        messageId: id,
        decision: parsed.data.action,
      });
      return Response.json({ message: updated });
    } catch (error) {
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status: 409 },
      );
    }
  });
}
