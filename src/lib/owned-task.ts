import { createScopedDb } from "@/lib/db/scoped";

export async function resolveOwnedTask(
  db: ReturnType<typeof createScopedDb>,
  id: string,
) {
  const byId = await db.getTask(id);
  if (byId) return byId;
  if (/^\d+$/.test(id.trim())) {
    return db.getTaskByRef(Number(id.trim()));
  }
  return null;
}
