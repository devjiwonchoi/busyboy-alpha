"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { useEffect, useState } from "react";
import { FormError } from "@/components/form-error";
import {
  needsIosHomeScreenInstall,
  notificationDeniedHint,
  pushDeviceLabel,
  pushSupportError,
  subscribeToPush,
  unsubscribeFromPush,
} from "@/lib/notifications/client";

type NotificationsPayload = {
  configured: boolean;
  publicKey: string | null;
  subscribed: boolean;
  reminderMinutes: number;
  needsYouCount?: number;
  error: string | null;
};

const HELPER = "Get notified when BusyBoy needs you or a PR is ready.";

async function thisDeviceSubscribed(): Promise<boolean> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return false;
  }
  const registration = await navigator.serviceWorker.ready.catch(() => null);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  return Boolean(subscription);
}

function BellIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-7 w-7 text-[var(--ui-primary)]"
      fill="currentColor"
    >
      <path d="M12 3a6 6 0 0 0-6 6v2.2c0 .7-.2 1.4-.6 2L4 15.5c-.5.7 0 1.5.8 1.5h14.4c.8 0 1.3-.8.8-1.5l-1.4-2.3c-.4-.6-.6-1.3-.6-2V9a6 6 0 0 0-6-6Zm0 18a2.5 2.5 0 0 0 2.4-2h-4.8A2.5 2.5 0 0 0 12 21Z" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M11 18h2" />
    </svg>
  );
}

function ShareGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6 text-[var(--ui-primary)]" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M12 4v10" />
      <path d="m8 8 4-4 4 4" />
      <path d="M6 12v6a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-6" />
    </svg>
  );
}

function PlusGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6 text-[var(--ui-primary)]" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="4" y="4" width="16" height="16" rx="4" />
      <path d="M12 8v8M8 12h8" />
    </svg>
  );
}

export function NotificationsSettings({
  headers,
}: {
  headers: Record<string, string>;
}) {
  const [payload, setPayload] = useState<NotificationsPayload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [on, setOn] = useState(false);
  const [denied, setDenied] = useState(false);
  const [installOpen, setInstallOpen] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState("This device");

  async function load() {
    const response = await fetch("/api/notifications", { headers }).catch(() => null);
    if (!response) {
      setPayload(null);
      setError("Could not load notification settings.");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | (NotificationsPayload & { error?: string })
      | null;
    if (!response.ok || !body) {
      setPayload(null);
      setError(body?.error || `Could not load notification settings. (${response.status})`);
      return;
    }
    setPayload(body);
    const permission =
      typeof Notification === "undefined" ? "default" : Notification.permission;
    setDenied(permission === "denied");
    const subscribedHere = await thisDeviceSubscribed();
    setOn(subscribedHere && permission === "granted");
    setDeviceLabel(pushDeviceLabel());
    if (!body.configured) {
      setError(body.error || "Notifications not configured");
    } else {
      const support = needsIosHomeScreenInstall() ? null : pushSupportError();
      setError(support ?? "");
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function loadOnMount() {
      const response = await fetch("/api/notifications", { headers }).catch(() => null);
      if (cancelled) return;
      if (!response) {
        setPayload(null);
        setError("Could not load notification settings.");
        return;
      }
      const body = (await response.json().catch(() => null)) as
        | (NotificationsPayload & { error?: string })
        | null;
      if (cancelled) return;
      if (!response.ok || !body) {
        setPayload(null);
        setError(
          body?.error || `Could not load notification settings. (${response.status})`,
        );
        return;
      }
      setPayload(body);
      const permission =
        typeof Notification === "undefined" ? "default" : Notification.permission;
      setDenied(permission === "denied");
      const subscribedHere = await thisDeviceSubscribed();
      if (cancelled) return;
      setOn(subscribedHere && permission === "granted");
      setDeviceLabel(pushDeviceLabel());
      if (!body.configured) {
        setError(body.error || "Notifications not configured");
      } else {
        const support = needsIosHomeScreenInstall() ? null : pushSupportError();
        setError(support ?? "");
      }
    }
    void loadOnMount();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  async function enableFromTap() {
    setBusy(true);
    setError("");
    try {
      const result = await subscribeToPush(headers);
      if (!result.ok) {
        const permission =
          typeof Notification === "undefined" ? "default" : Notification.permission;
        setDenied(permission === "denied");
        setOn(false);
        setError(result.error || "Could not enable notifications.");
        return;
      }
      setDenied(false);
      setOn(true);
      setDeviceLabel(pushDeviceLabel());
      await load();
    } catch (caught) {
      setOn(false);
      setError(
        caught instanceof Error && caught.message.trim()
          ? caught.message
          : "Could not enable notifications.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function disableFromTap() {
    setBusy(true);
    setError("");
    try {
      const result = await unsubscribeFromPush(headers);
      if (!result.ok) {
        setError(result.error || "Could not disable notifications.");
        return;
      }
      setOn(false);
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message.trim()
          ? caught.message
          : "Could not disable notifications.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function sendTest() {
    setBusy(true);
    setError("");
    const response = await fetch("/api/notifications/test", {
      method: "POST",
      headers,
    }).catch(() => null);
    if (!response) {
      setError("Could not send a test notification.");
      setBusy(false);
      return;
    }
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) {
      setError(body?.error || `Could not send a test notification. (${response.status})`);
      setBusy(false);
      return;
    }
    setBusy(false);
  }

  const note = denied ? notificationDeniedHint() : HELPER;

  return (
    <section data-testid="settings-notifications" className="mb-8">
      <div className="flex min-h-14 items-center gap-3" style={{ minHeight: 56 }}>
        <BellIcon />
        <span className="flex-1 text-[17px] font-semibold">Notifications</span>
        <Switch
          data-testid="settings-notifications-toggle"
          checked={on}
          disabled={busy}
          aria-label="Notifications"
          className="relative inline-flex h-[29px] w-12 shrink-0 cursor-pointer items-center rounded-full bg-[var(--ui-muted)] p-[3px] data-[checked]:bg-[var(--ui-primary)] data-[disabled]:opacity-50"
          onCheckedChange={(next, details) => {
            if (next && needsIosHomeScreenInstall()) {
              details.cancel();
              setInstallOpen(true);
              return;
            }
            setOn(next);
            if (next) {
              void enableFromTap();
              return;
            }
            void disableFromTap();
          }}
        >
          <SwitchThumb className="block h-[23px] w-[23px] rounded-full bg-[var(--ui-primary-foreground)] shadow-sm transition-transform data-[checked]:translate-x-[19px]" />
        </Switch>
      </div>
      <p
        data-testid={
          denied ? "settings-notifications-denied" : "settings-notifications-helper"
        }
        className={`mt-0.5 text-sm leading-5 ${
          denied
            ? "text-[var(--ui-foreground)]"
            : "text-[var(--ui-muted-foreground)]"
        }`}
      >
        {note}
      </p>
      {error ? (
        <FormError data-testid="settings-notifications-error">{error}</FormError>
      ) : null}
      {on ? (
        <>
          <p
            data-testid="settings-notifications-device"
            className="mt-4 flex items-center gap-2 text-sm text-[var(--ui-muted-foreground)]"
          >
            <PhoneIcon />
            <span>This device</span>
            <span className="ml-auto">{deviceLabel}</span>
          </p>
          <button
            type="button"
            data-testid="settings-notifications-test"
            className="mt-2 cursor-pointer bg-transparent p-0 text-sm font-medium text-[var(--ui-muted-foreground)] underline decoration-[var(--ui-border)] underline-offset-4 hover:text-[var(--ui-foreground)]"
            disabled={busy}
            onClick={() => void sendTest()}
          >
            Send test notification
          </button>
        </>
      ) : null}

      <Dialog open={installOpen} onOpenChange={setInstallOpen}>
        <DialogBackdrop className="fixed inset-0 bg-[color-mix(in_srgb,var(--ui-foreground)_28%,transparent)]" />
        <DialogContent
          data-testid="settings-notifications-install"
          className="fixed inset-x-0 bottom-0 z-40 rounded-t-3xl bg-[var(--ui-background)] px-6 pb-6 pt-2.5 text-[var(--ui-foreground)]"
        >
          <div
            aria-hidden
            className="mx-auto mb-5 h-1 w-9 rounded-full bg-[var(--ui-border)]"
          />
          <DialogTitle className="text-[22px] font-bold leading-7 tracking-[-0.025em]">
            Install BusyBoy on iPhone
          </DialogTitle>
          <DialogDescription className="mt-2 text-sm leading-5 text-[var(--ui-muted-foreground)]">
            On iPhone, notifications work in the installed app.
          </DialogDescription>
          <ol className="mt-5 flex list-none flex-col gap-3 p-0">
            <li className="flex items-center gap-4 text-[15px] font-medium leading-5">
              <span className="flex h-[68px] w-[100px] shrink-0 items-center justify-center rounded-[14px] bg-[var(--ui-muted)]">
                <ShareGlyph />
              </span>
              <span>
                <span className="mr-1 font-medium text-[var(--ui-muted-foreground)]">1.</span>
                Tap <strong>Share</strong> in Safari
              </span>
            </li>
            <li className="flex items-center gap-4 text-[15px] font-medium leading-5">
              <span className="flex h-[68px] w-[100px] shrink-0 items-center justify-center rounded-[14px] bg-[var(--ui-muted)]">
                <PlusGlyph />
              </span>
              <span>
                <span className="mr-1 font-medium text-[var(--ui-muted-foreground)]">2.</span>
                Choose <strong>Add to Home Screen</strong>
              </span>
            </li>
            <li className="flex items-center gap-4 text-[15px] font-medium leading-5">
              <span className="flex h-[68px] w-[100px] shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-[var(--ui-muted)]">
                {/* Public PWA icon; next/image is unnecessary for a 34px static asset. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/apple-touch-icon.png"
                  alt=""
                  className="h-[34px] w-[34px] rounded-[9px]"
                />
              </span>
              <span>
                <span className="mr-1 font-medium text-[var(--ui-muted-foreground)]">3.</span>
                Open BusyBoy from your Home Screen
              </span>
            </li>
            <li className="flex items-center gap-4 text-[15px] font-medium leading-5">
              <span className="flex h-[68px] w-[100px] shrink-0 items-center justify-center rounded-[14px] bg-[var(--ui-muted)]">
                <span className="flex h-[31px] w-[54px] items-center justify-end rounded-full bg-[var(--ui-primary)] p-[3px]">
                  <span className="block h-[25px] w-[25px] rounded-full bg-[var(--ui-primary-foreground)]" />
                </span>
              </span>
              <span>
                <span className="mr-1 font-medium text-[var(--ui-muted-foreground)]">4.</span>
                Turn on <strong>Notifications</strong>
              </span>
            </li>
          </ol>
          <DialogClose
            data-testid="settings-notifications-install-got-it"
            className="mt-6 flex h-12 w-full cursor-pointer items-center justify-center rounded-2xl bg-[var(--ui-primary)] text-base font-semibold text-[var(--ui-primary-foreground)]"
          >
            Got it
          </DialogClose>
        </DialogContent>
      </Dialog>
      <span className="sr-only" data-testid="settings-notifications-status">
        {payload === null ? "Loading" : on ? "On" : "Off"}
      </span>
    </section>
  );
}
