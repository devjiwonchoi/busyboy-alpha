"use client";

import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useEffect, useState } from "react";
import { FormError } from "@/components/form-error";
import {
  pushSupportError,
  releaseBrowserPushSubscription,
  rememberPushEndpoint,
  urlBase64ToUint8Array,
  writePushAccount,
} from "@/lib/notifications/client";

type NotificationsPayload = {
  configured: boolean;
  publicKey: string | null;
  subscribed: boolean;
  reminderMinutes: number;
  error: string | null;
};

export function NotificationsSettings({
  headers,
}: {
  headers: Record<string, string>;
}) {
  const [payload, setPayload] = useState<NotificationsPayload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reminderDraft, setReminderDraft] = useState("30");
  const [supportedError, setSupportedError] = useState<string | null>(null);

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
    setReminderDraft(String(body.reminderMinutes ?? 30));
    setSupportedError(pushSupportError());
    if (!body.configured) {
      setError("Notifications not configured");
    } else {
      setError("");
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
      setReminderDraft(String(body.reminderMinutes ?? 30));
      setSupportedError(pushSupportError());
      if (!body.configured) {
        setError("Notifications not configured");
      } else {
        setError("");
      }
    }
    void loadOnMount();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  async function enable() {
    setBusy(true);
    setError("");
    const support = pushSupportError();
    if (support) {
      setSupportedError(support);
      setError(support);
      setBusy(false);
      return;
    }
    if (!payload?.configured || !payload.publicKey) {
      setError("Notifications not configured");
      setBusy(false);
      return;
    }
    try {
      const permission = await Promise.race([
        Notification.requestPermission(),
        new Promise<NotificationPermission>((resolve) => {
          window.setTimeout(() => resolve(Notification.permission), 15_000);
        }),
      ]);
      if (permission !== "granted") {
        setError(
          permission === "denied"
            ? "Notification permission was denied."
            : "Notification permission was not granted.",
        );
        setBusy(false);
        return;
      }
      const registration = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<never>((_, reject) => {
          window.setTimeout(
            () => reject(new Error("The notification service worker did not become ready.")),
            10_000,
          );
        }),
      ]);
      const session = await fetch("/api/session", { headers, cache: "no-store" }).catch(
        () => null,
      );
      const sessionBody = (await session?.json().catch(() => null)) as
        | { user?: { id?: string } }
        | null;
      const userId = sessionBody?.user?.id?.trim() ?? "";
      if (!userId) {
        setError("Sign in to enable notifications.");
        setBusy(false);
        return;
      }
      await writePushAccount(userId);
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        await existing.unsubscribe().catch(() => undefined);
      }
      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(payload.publicKey),
      });
      const json = subscription.toJSON();
      const response = await fetch("/api/notifications/subscribe", {
        method: "POST",
        headers,
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          expirationTime: json.expirationTime ?? null,
        }),
      }).catch(() => null);
      if (!response) {
        setError("Could not save the push subscription.");
        setBusy(false);
        return;
      }
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setError(body?.error || `Could not save the push subscription. (${response.status})`);
        setBusy(false);
        return;
      }
      rememberPushEndpoint(json.endpoint ?? subscription.endpoint);
      await load();
    } catch (caught) {
      const message =
        caught instanceof Error && caught.message.trim()
          ? caught.message
          : "Could not enable notifications.";
      setError(message);
    }
    setBusy(false);
  }

  async function disable() {
    setBusy(true);
    setError("");
    try {
      const released = await releaseBrowserPushSubscription(headers);
      if (!released) {
        setError("Could not disable notifications.");
        setBusy(false);
        return;
      }
      await load();
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message.trim()
          ? caught.message
          : "Could not disable notifications.",
      );
    }
    setBusy(false);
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

  async function saveReminder() {
    setBusy(true);
    setError("");
    const reminderMinutes = Number.parseInt(reminderDraft, 10);
    const response = await fetch("/api/notifications/reminder", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ reminderMinutes }),
    }).catch(() => null);
    if (!response) {
      setError("Could not save the reminder delay.");
      setBusy(false);
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | { reminderMinutes?: number; error?: string }
      | null;
    if (!response.ok) {
      setError(body?.error || `Could not save the reminder delay. (${response.status})`);
      setBusy(false);
      return;
    }
    setReminderDraft(String(body?.reminderMinutes ?? reminderMinutes));
    await load();
    setBusy(false);
  }

  const loaded = payload !== null;
  const configured = Boolean(payload?.configured);
  const subscribed = Boolean(payload?.subscribed);

  return (
    <section
      data-testid="settings-notifications"
      className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
    >
      <h2 className="text-sm font-medium">Notifications</h2>
      <p className="mt-1 text-xs text-[var(--ui-muted-foreground)]">
        Get a push when a task needs you, a plan changes, a task fails, or a pull
        request is ready, merged, or closed.
      </p>
      {loaded && !configured ? (
        <FormError data-testid="settings-notifications-unconfigured">
          Notifications not configured
        </FormError>
      ) : null}
      {supportedError ? (
        <FormError data-testid="settings-notifications-unsupported">
          {supportedError}
        </FormError>
      ) : null}
      {error && error !== "Notifications not configured" && error !== supportedError ? (
        <FormError data-testid="settings-notifications-error">{error}</FormError>
      ) : null}
      <p
        data-testid="settings-notifications-status"
        className="mt-2 text-xs text-[var(--ui-muted-foreground)]"
      >
        {!loaded
          ? "Loading…"
          : !configured
            ? "Notifications not configured"
            : subscribed
              ? "On"
              : "Off"}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {subscribed ? (
          <button
            type="button"
            data-testid="settings-notifications-disable"
            className="min-h-11 rounded-xl px-3 text-sm"
            style={{ minHeight: 44 }}
            disabled={busy}
            onClick={() => void disable()}
          >
            {busy ? "Working…" : "Disable"}
          </button>
        ) : (
          <button
            type="button"
            data-testid="settings-notifications-enable"
            className="min-h-11 rounded-xl px-3 text-sm"
            style={{ minHeight: 44 }}
            disabled={busy || !loaded || !configured}
            onClick={() => void enable()}
          >
            {busy ? "Working…" : "Enable notifications"}
          </button>
        )}
        <button
          type="button"
          data-testid="settings-notifications-test"
          className="min-h-11 rounded-xl px-3 text-sm"
          style={{ minHeight: 44 }}
          disabled={busy || !configured || !subscribed}
          onClick={() => void sendTest()}
        >
          Send test notification
        </button>
      </div>
      <div className="mt-3">
        <Field name="reminder-minutes">
          <FieldLabel>Needs You reminder (minutes)</FieldLabel>
          <Input
            data-testid="settings-notifications-reminder"
            type="number"
            min={0}
            max={1440}
            aria-label="Needs You reminder minutes"
            value={reminderDraft}
            onValueChange={setReminderDraft}
          />
        </Field>
        <button
          type="button"
          data-testid="settings-notifications-reminder-save"
          className="mt-2 min-h-11 rounded-xl px-3 text-sm"
          style={{ minHeight: 44 }}
          disabled={busy}
          onClick={() => void saveReminder()}
        >
          Save reminder
        </button>
      </div>
    </section>
  );
}
