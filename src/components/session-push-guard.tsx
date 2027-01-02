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
    const idle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(start)
        : window.setTimeout(start, 1);
    const onVisible = () => {
      if (document.visibilityState === "visible") void sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      if (typeof window.cancelIdleCallback === "function" && typeof idle === "number") {
        window.cancelIdleCallback(idle);
      } else {
        window.clearTimeout(idle as number);
      }
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  return null;
}
