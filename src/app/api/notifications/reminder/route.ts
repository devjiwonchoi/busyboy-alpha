import { createScopedDb } from "@/lib/db/scoped";
import { clampReminderMinutes } from "@/lib/notifications/types";
import { withAuth } from "@/lib/with-auth";
import { z } from "zod";

const schema = z.object({
  reminderMinutes: z.number().int().min(0).max(24 * 60),
});

export async function PATCH(request: Request) {
  return withAuth(request, async (user) => {
    const json = await request.json().catch(() => null);
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      return Response.json({ error: "Invalid reminder delay" }, { status: 400 });
    }
    const reminderMinutes = clampReminderMinutes(parsed.data.reminderMinutes);
    await createScopedDb(user.id).upsertUserSettings({ reminderMinutes });
    return Response.json({ reminderMinutes });
  });
}
