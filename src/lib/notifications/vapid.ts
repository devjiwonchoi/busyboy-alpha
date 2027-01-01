import "server-only";

import { isProductionRuntime } from "../env";

export function vapidPublicKey(): string {
  return process.env.VAPID_PUBLIC_KEY?.trim() ?? "";
}

export function vapidPrivateKey(): string {
  return process.env.VAPID_PRIVATE_KEY?.trim() ?? "";
}

export function vapidSubject(): string {
  const configured = process.env.VAPID_SUBJECT?.trim();
  if (configured) return configured;
  if (isProductionRuntime()) return "";
  return "mailto:busyboy@localhost";
}

export function missingVapidEnv(): string[] {
  const missing: string[] = [];
  if (!vapidPublicKey()) missing.push("VAPID_PUBLIC_KEY");
  if (!vapidPrivateKey()) missing.push("VAPID_PRIVATE_KEY");
  if (!process.env.VAPID_SUBJECT?.trim()) missing.push("VAPID_SUBJECT");
  return missing;
}

export function isPushConfigured(): boolean {
  if (isProductionRuntime()) {
    return missingVapidEnv().length === 0;
  }
  return Boolean(vapidPublicKey() && vapidPrivateKey());
}

export function reportMissingVapid(): string {
  const missing = missingVapidEnv();
  const message =
    missing.length > 0
      ? `[busyboy] Web Push is not configured. Missing ${missing.join(", ")}.`
      : "[busyboy] Web Push is not configured.";
  console.error(message);
  return message;
}

export function pushNotConfiguredResponse(): Response {
  reportMissingVapid();
  return Response.json(
    {
      error: isProductionRuntime()
        ? "Web Push is not configured"
        : "Notifications not configured",
      configured: false,
    },
    { status: 503 },
  );
}
