"use client";

import { useEffect } from "react";
import {
  readPushAccount,
  releaseBrowserPushSubscription,
  writePushAccount,
} from "@/lib/notifications/client";

export function SessionPushGuard() {
  useEffect(() => {
    let cancelled = false;

    async function sync() {
      const response = await fetch("/api/session", { cache: "no-store" }).catch(() => null);
      if (cancelled) return;
      if (!response || response.status === 401) {
        await releaseBrowserPushSubscription();
        return;
      }
      const body = (await response.json().catch(() => null)) as
        | { user?: { id?: string } }
        | null;
      const userId = body?.user?.id?.trim() ?? "";
      if (!userId) {
        await releaseBrowserPushSubscription();
        return;
      }
      const previous = await readPushAccount();
      if (previous && previous !== userId) {
        await releaseBrowserPushSubscription();
      }
      if (cancelled) return;
      await writePushAccount(userId);
    }

    void sync();
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  return null;
}
