export function urlBase64ToUint8Array(base64String: string): BufferSource {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray.buffer;
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

export function needsIosHomeScreenInstall(): boolean {
  return isIosDevice() && !isStandaloneDisplay();
}

export function pushDeviceLabel(): string {
  if (typeof navigator === "undefined") return "This device";
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows";
  if (/Linux/.test(ua)) return "Linux";
  return "Browser";
}

export function notificationDeniedHint(): string {
  if (isIosDevice()) {
    return "Re-enable in iOS Settings → Notifications → BusyBoy.";
  }
  return "Re-enable notifications in your browser settings.";
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === "undefined") return false;
  const media = window.matchMedia("(display-mode: standalone)").matches;
  const iosStandalone = Boolean(
    (window.navigator as Navigator & { standalone?: boolean }).standalone,
  );
  return media || iosStandalone;
}

const PUSH_ACCOUNT_DB = "busyboy-push";
const PUSH_ACCOUNT_STORE = "meta";
const PUSH_ACCOUNT_KEY = "userId";
const PUSH_ACCOUNT_STORAGE_KEY = "busyboy.push.userId";
const PUSH_ENDPOINT_STORAGE_KEY = "busyboy.push.endpoint";

export function rememberPushEndpoint(endpoint: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (endpoint) window.localStorage.setItem(PUSH_ENDPOINT_STORAGE_KEY, endpoint);
    else window.localStorage.removeItem(PUSH_ENDPOINT_STORAGE_KEY);
  } catch {
    // Sign-out still unsubscribes the browser PushManager subscription.
  }
}

function readRememberedPushEndpoint(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(PUSH_ENDPOINT_STORAGE_KEY)?.trim() ?? "";
  } catch {
    return "";
  }
}

function openPushAccountDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PUSH_ACCOUNT_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PUSH_ACCOUNT_STORE)) {
        request.result.createObjectStore(PUSH_ACCOUNT_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open push account store."));
  });
}

export async function readPushAccount(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.localStorage.getItem(PUSH_ACCOUNT_STORAGE_KEY);
    if (stored?.trim()) return stored.trim();
  } catch {
    // Ignore storage access failures and fall through to IndexedDB.
  }
  if (!("indexedDB" in window)) return null;
  try {
    const db = await openPushAccountDb();
    const value = await new Promise<unknown>((resolve, reject) => {
      const tx = db.transaction(PUSH_ACCOUNT_STORE, "readonly");
      const request = tx.objectStore(PUSH_ACCOUNT_STORE).get(PUSH_ACCOUNT_KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return typeof value === "string" && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
}

export async function writePushAccount(userId: string | null): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if (userId) window.localStorage.setItem(PUSH_ACCOUNT_STORAGE_KEY, userId);
    else window.localStorage.removeItem(PUSH_ACCOUNT_STORAGE_KEY);
  } catch {
    // Best-effort local cache for the service worker account check.
  }
  if ("indexedDB" in window) {
    try {
      const db = await openPushAccountDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(PUSH_ACCOUNT_STORE, "readwrite");
        const store = tx.objectStore(PUSH_ACCOUNT_STORE);
        if (userId) store.put(userId, PUSH_ACCOUNT_KEY);
        else store.delete(PUSH_ACCOUNT_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      db.close();
    } catch {
      // The service worker also receives the account through postMessage.
    }
  }
  const registration = await navigator.serviceWorker?.ready.catch(() => null);
  registration?.active?.postMessage({
    type: "busyboy-account",
    userId,
  });
}

export async function releaseBrowserPushSubscription(
  headers: Record<string, string> = {},
): Promise<boolean> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    await writePushAccount(null);
    return false;
  }
  const registration = await navigator.serviceWorker.ready.catch(() => null);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);
  const endpoint = subscription?.endpoint?.trim() || readRememberedPushEndpoint();
  let deleted = !endpoint;
  if (endpoint) {
    const response = await fetch("/api/notifications/subscribe", {
      method: "DELETE",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    }).catch(() => null);
    deleted = Boolean(response?.ok);
  }
  await subscription?.unsubscribe().catch(() => undefined);
  rememberPushEndpoint(null);
  await writePushAccount(null);
  return deleted;
}

export type PushSubscribeResult = {
  ok: boolean;
  error?: string;
};

export async function subscribeToPush(
  headers: Record<string, string> = {},
): Promise<PushSubscribeResult> {
  const support = pushSupportError();
  if (support) return { ok: false, error: support };

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    return {
      ok: false,
      error:
        permission === "denied"
          ? "Notification permission was denied."
          : "Notification permission was not granted.",
    };
  }

  const configResponse = await fetch("/api/notifications", {
    headers,
    cache: "no-store",
  }).catch(() => null);
  const config = (await configResponse?.json().catch(() => null)) as
    | { configured?: boolean; publicKey?: string | null; error?: string | null }
    | null;
  if (!configResponse?.ok || !config?.configured || !config.publicKey) {
    return {
      ok: false,
      error: config?.error || "Notifications not configured",
    };
  }

  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    await existing.unsubscribe().catch(() => undefined);
  }
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(config.publicKey),
  });
  const json = subscription.toJSON();
  const response = await fetch("/api/notifications/subscribe", {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: json.keys,
      expirationTime: json.expirationTime ?? null,
    }),
  }).catch(() => null);
  if (!response?.ok) {
    const body = (await response?.json().catch(() => null)) as { error?: string } | null;
    return {
      ok: false,
      error: body?.error || "Could not save the push subscription.",
    };
  }
  rememberPushEndpoint(json.endpoint ?? subscription.endpoint);
  const session = await fetch("/api/session", { headers, cache: "no-store" }).catch(
    () => null,
  );
  const sessionBody = (await session?.json().catch(() => null)) as
    | { user?: { id?: string } }
    | null;
  const userId = sessionBody?.user?.id?.trim() ?? "";
  if (userId) await writePushAccount(userId);
  return { ok: true };
}

export async function unsubscribeFromPush(
  headers: Record<string, string> = {},
): Promise<PushSubscribeResult> {
  const released = await releaseBrowserPushSubscription(headers);
  return released
    ? { ok: true }
    : { ok: false, error: "Could not disable notifications." };
}

export function pushSupportError(): string | null {
  if (typeof window === "undefined") return "Push notifications are not supported.";
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return "Push notifications are not supported in this browser.";
  }
  return null;
}
