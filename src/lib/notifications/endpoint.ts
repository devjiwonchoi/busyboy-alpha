import { isProductionRuntime } from "../env";

const PUSH_HOST_SUFFIXES = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "updates-autopush.stage.mozaws.net",
  "updates-autopush.prod.mozaws.net",
  "notify.windows.com",
  "push.apple.com",
  "web.push.apple.com",
];

function hostnameAllowed(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  return PUSH_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}

function isLoopbackHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host === "::1";
}

export function validatePushEndpoint(endpoint: string): string | null {
  const value = endpoint.trim();
  if (!value || value.length > 2048) return "Invalid push endpoint";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Invalid push endpoint";
  }
  if (url.username || url.password) return "Invalid push endpoint";
  if (url.protocol === "https:" && hostnameAllowed(url.hostname)) {
    return null;
  }
  if (
    !isProductionRuntime() &&
    url.protocol === "https:" &&
    isLoopbackHost(url.hostname)
  ) {
    return null;
  }
  return "Push endpoint is not allowed";
}

export function validatePushKeys(keys: { p256dh?: unknown; auth?: unknown }): string | null {
  const p256dh = typeof keys.p256dh === "string" ? keys.p256dh.trim() : "";
  const auth = typeof keys.auth === "string" ? keys.auth.trim() : "";
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(p256dh)) return "Invalid push subscription keys";
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(auth)) return "Invalid push subscription keys";
  return null;
}
