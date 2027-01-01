import { reconcileAllWatchableTasks } from "@/lib/task-watchdog";
import { withCronSecret } from "@/lib/with-cron-secret";

export async function GET(request: Request) {
  return withCronSecret(request, async () => {
    const result = await reconcileAllWatchableTasks();
    return Response.json(result);
  });
}

export async function POST(request: Request) {
  return GET(request);
}
