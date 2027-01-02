import { processDueReminders } from "@/lib/notifications/reminders";
import { deliverOwnerGatewaySpendAlerts } from "@/lib/owner-gateway-budget";
import { withCronSecret } from "@/lib/with-cron-secret";

export async function GET(request: Request) {
  return withCronSecret(request, async () => {
    const result = await processDueReminders();
    await deliverOwnerGatewaySpendAlerts();
    return Response.json(result);
  });
}

export async function POST(request: Request) {
  return GET(request);
}
