import "server-only";

import { after } from "next/server";

export function scheduleBackground(work: () => Promise<void>) {
  try {
    // Return the work Promise so Next.js/Vercel waitUntil keeps the isolate
    // alive until Main/worker background work finishes.
    after(() => work());
  } catch {
    void work();
  }
}
