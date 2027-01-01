import { executeNeedsYouDecision, NeedsYouActionError } from "@/lib/execute-needs-you-action";
import { formatErrorForUser } from "@/lib/format-error";
import { withAuth } from "@/lib/with-auth";
import { z } from "zod";

const schema = z.object({
  action: z.enum(["approve", "edit"]),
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
      const result = await executeNeedsYouDecision({
        userId: user.id,
        messageId: id,
        decision: parsed.data.action,
      });
      return Response.json(result);
    } catch (error) {
      const status = error instanceof NeedsYouActionError ? error.status : 409;
      return Response.json(
        { error: formatErrorForUser(error).content },
        { status },
      );
    }
  });
}
