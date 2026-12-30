import { listConnectorStatuses } from "@/lib/connectors/status";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const connectors = await listConnectorStatuses(user.id);
    return Response.json({ connectors });
  });
}
