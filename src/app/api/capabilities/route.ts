import { getCapabilitiesPayload } from "@/lib/capabilities";
import { withAuth } from "@/lib/with-auth";

export async function GET(request: Request) {
  return withAuth(request, async (user) => {
    const capabilities = await getCapabilitiesPayload(user.id);
    return Response.json(capabilities);
  });
}
