import "server-only";

export function vapidPublicKey(): string {
  return process.env.VAPID_PUBLIC_KEY?.trim() ?? "";
}

export function vapidPrivateKey(): string {
  return process.env.VAPID_PRIVATE_KEY?.trim() ?? "";
}

export function vapidSubject(): string {
  const configured = process.env.VAPID_SUBJECT?.trim();
  if (configured) return configured;
  return "mailto:busyboy@localhost";
}

export function isPushConfigured(): boolean {
  return Boolean(vapidPublicKey() && vapidPrivateKey());
}
