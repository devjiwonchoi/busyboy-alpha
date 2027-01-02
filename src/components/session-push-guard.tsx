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
      const notifications = await fetch("/api/notifications", {
        cache: "no-store",
      }).catch(() => null);
      const payload = (await notifications?.json().catch(() => null)) as
        | { needsYouCount?: number }
        | null;
      const count = payload?.needsYouCount;
      if (typeof count === "number" && navigator.setAppBadge) {
        try {
          if (count > 0) await navigator.setAppBadge(count);
          else if (navigator.clearAppBadge) await navigator.clearAppBadge();
          else await navigator.setAppBadge(0);
        } catch {
          // Badging is optional.
        }
      }
    }

    const start = () => {
      if (!cancelled) void sync();
    };
    // Keep session/notifications compile off the first chat send and SSE window.
    let ready = false;
    const idle = window.setTimeout(() => {
      ready = true;
      start();
    }, 10_000);
    const onVisible = () => {
      if (!ready) return;
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(idle);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  return null;
}
