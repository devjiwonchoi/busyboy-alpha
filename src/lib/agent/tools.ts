import "server-only";

import { assertToolAllowed } from "./caps";
import type { ScopedDb } from "../db/scoped";
import { writeProjectFinding } from "../memory";

export async function runAllowedTool(
  db: ScopedDb,
  name: string,
  args: { projectId?: string | null; content?: string },
) {
  assertToolAllowed(name);
  if (name === "read_memory") {
    return db.listMemories(args.projectId ? "project" : "global", args.projectId);
  }
  if (name === "write_memory" || name === "record_finding") {
    if (!args.content) throw new Error("content required");
    if (args.projectId) {
      await writeProjectFinding(db, args.projectId, args.content);
    } else {
      await db.insertMemory({ scope: "global", content: args.content });
    }
    return { ok: true };
  }
  throw new Error(`Tool not allowed: ${name}`);
}
