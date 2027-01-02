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
  BellIcon,
  DeviceMobileIcon,
  PlusIcon,
  ShareIcon,
} from "@/ui/icons";
import { Button, Text } from "@/ui/layout";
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
    <section data-testid="settings-notifications" className="mb-ui-8">
      <div className="flex min-h-tap items-center gap-ui-3">
        <BellIcon size={24} className="text-muted-foreground" />
        <span className="flex-1 text-ui-body">Notifications</span>
        <Switch
          data-testid="settings-notifications-toggle"
          checked={on}
          disabled={busy}
          aria-label="Notifications"
          className="relative inline-flex min-h-tap w-header shrink-0 cursor-pointer items-center bg-muted p-ui-1 data-[checked]:bg-primary data-[disabled]:opacity-50"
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
          <SwitchThumb className="block h-icon-lg w-icon-lg bg-primary-foreground transition-transform data-[checked]:translate-x-6" />
        </Switch>
      </div>
      <p
        data-testid={
          denied ? "settings-notifications-denied" : "settings-notifications-helper"
        }
        className={`mt-ui-1 text-ui-meta ${
          denied
            ? "text-foreground"
            : "text-muted-foreground"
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
            className="mt-ui-4 flex items-center gap-ui-2 text-ui-meta text-muted-foreground"
          >
            <DeviceMobileIcon size={16} />
            <span>This device</span>
            <span className="ml-auto">{deviceLabel}</span>
          </p>
          <button
            type="button"
            data-testid="settings-notifications-test"
            className="mt-ui-2 min-h-tap cursor-pointer bg-transparent text-ui-meta text-muted-foreground underline hover:text-foreground"
            disabled={busy}
            onClick={() => void sendTest()}
          >
            Send test notification
          </button>
        </>
      ) : null}

      <Dialog open={installOpen} onOpenChange={setInstallOpen}>
        <DialogBackdrop className="fixed inset-0 bg-foreground/30" />
        <DialogContent
          data-testid="settings-notifications-install"
          className="fixed inset-x-0 bottom-0 z-40 bg-background px-ui-6 pb-ui-6 pt-ui-3 text-foreground"
        >
          <div
            aria-hidden
            className="mx-auto mb-ui-4 h-1 w-8 bg-muted"
          />
          <DialogTitle>
            <Text variant="section" as="span">
              Install BusyBoy on iPhone
            </Text>
          </DialogTitle>
          <DialogDescription className="mt-ui-2 text-ui-meta text-muted-foreground">
            On iPhone, notifications work in the installed app.
          </DialogDescription>
          <ol className="mt-ui-4 flex list-none flex-col gap-ui-3">
            <li className="flex items-center gap-ui-4 text-ui-body">
              <span className="flex h-header min-w-header shrink-0 items-center justify-center bg-muted">
                <ShareIcon size={24} className="text-primary" />
              </span>
              <span>
                <span className="mr-ui-1 text-muted-foreground">1.</span>
                Tap <strong>Share</strong> in Safari
              </span>
            </li>
            <li className="flex items-center gap-ui-4 text-ui-body">
              <span className="flex h-header min-w-header shrink-0 items-center justify-center bg-muted">
                <PlusIcon size={24} className="text-primary" />
              </span>
              <span>
                <span className="mr-ui-1 text-muted-foreground">2.</span>
                Choose <strong>Add to Home Screen</strong>
              </span>
            </li>
            <li className="flex items-center gap-ui-4 text-ui-body">
              <span className="flex h-header min-w-header shrink-0 items-center justify-center overflow-hidden bg-muted">
                {/* Public PWA icon; next/image is unnecessary for a 32px static asset. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/apple-touch-icon.png"
                  alt=""
                  className="h-8 w-8"
                />
              </span>
              <span>
                <span className="mr-ui-1 text-muted-foreground">3.</span>
                Open BusyBoy from your Home Screen
              </span>
            </li>
            <li className="flex items-center gap-ui-4 text-ui-body">
              <span className="flex h-header min-w-header shrink-0 items-center justify-center bg-muted">
                <span className="flex h-8 w-header items-center justify-end bg-primary p-ui-1">
                  <span className="block h-icon-lg w-icon-lg bg-primary-foreground" />
                </span>
              </span>
              <span>
                <span className="mr-ui-1 text-muted-foreground">4.</span>
                Turn on <strong>Notifications</strong>
              </span>
            </li>
          </ol>
          <DialogClose
            data-testid="settings-notifications-install-got-it"
            render={<Button className="mt-ui-6">Got it</Button>}
          />
        </DialogContent>
      </Dialog>
      <span className="sr-only" data-testid="settings-notifications-status">
        {payload === null ? "Loading" : on ? "On" : "Off"}
      </span>
    </section>
  );
}
