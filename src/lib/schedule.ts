import "server-only";

import { after } from "next/server";

export function scheduleBackground(work: () => Promise<void>) {
  try {
    after(() => {
      void work();
    });
  } catch {
    void work();
  }
}
