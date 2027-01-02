import { sendOwnerGatewaySpendTestAlert } from "@/lib/owner-gateway-budget";
import { withCronSecret } from "@/lib/with-cron-secret";

export async function GET(request: Request) {
  return withCronSecret(request, async () => {
    const result = await sendOwnerGatewaySpendTestAlert();
    return Response.json(result);
  });
}

export async function POST(request: Request) {
  return GET(request);
}
