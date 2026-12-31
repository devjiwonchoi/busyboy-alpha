import "server-only";

import { after } from "next/server";

const pendingBackground = new Set<Promise<unknown>>();

function trackBackground(work: () => Promise<void>) {
  const promise = work().finally(() => {
    pendingBackground.delete(promise);
  });
  pendingBackground.add(promise);
  return promise;
}

export function scheduleBackground(work: () => Promise<void>) {
  try {
    // Return the work Promise so Next.js/Vercel waitUntil keeps the isolate
    // alive until Main/worker background work finishes.
    after(() => trackBackground(work));
  } catch {
    void trackBackground(work);
  }
}

export async function flushBackgroundWorkForTests() {
  while (pendingBackground.size > 0) {
    await Promise.allSettled([...pendingBackground]);
  }
}
