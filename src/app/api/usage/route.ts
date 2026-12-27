import { summarizeUserUsage } from "@/lib/usage";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const summary = await summarizeUserUsage(user.id);
    return Response.json(summary);
  });
}
