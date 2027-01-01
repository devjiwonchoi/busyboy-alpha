const PUSH_ACCOUNT_DB = "busyboy-push";
const PUSH_ACCOUNT_STORE = "meta";
const PUSH_ACCOUNT_KEY = "userId";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

function openPushAccountDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(PUSH_ACCOUNT_DB, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(PUSH_ACCOUNT_STORE)) {
        request.result.createObjectStore(PUSH_ACCOUNT_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readPushAccount() {
  try {
    const db = await openPushAccountDb();
    const value = await new Promise((resolve, reject) => {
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

async function writePushAccount(userId) {
  try {
    const db = await openPushAccountDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(PUSH_ACCOUNT_STORE, "readwrite");
      const store = tx.objectStore(PUSH_ACCOUNT_STORE);
      if (userId) store.put(userId, PUSH_ACCOUNT_KEY);
      else store.delete(PUSH_ACCOUNT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Account checks fall back to hiding private notification content.
  }
}

async function setBadgeCount(count) {
  if (!self.navigator || typeof self.navigator.setAppBadge !== "function") return;
  try {
    if (typeof count === "number" && Number.isFinite(count) && count > 0) {
      await self.navigator.setAppBadge(Math.floor(count));
      return;
    }
    if (typeof self.navigator.clearAppBadge === "function") {
      await self.navigator.clearAppBadge();
    } else {
      await self.navigator.setAppBadge(0);
    }
  } catch {
    // Badging is optional and must never hide the notification.
  }
}

self.addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "busyboy-account") return;
  const userId =
    typeof event.data.userId === "string" && event.data.userId.trim()
      ? event.data.userId.trim()
      : null;
  event.waitUntil(writePushAccount(userId));
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      let data = {};
      try {
        data = event.data ? event.data.json() : {};
      } catch {
        data = {};
      }
      const accountId = await readPushAccount();
      const payloadUserId =
        typeof data.userId === "string" && data.userId.trim() ? data.userId.trim() : null;
      const sameAccount = Boolean(accountId && payloadUserId && accountId === payloadUserId);
      const title = sameAccount
        ? typeof data.title === "string" && data.title.trim()
          ? data.title
          : "BusyBoy"
        : "BusyBoy";
      const body = sameAccount && typeof data.body === "string" ? data.body : "";
      const url =
        sameAccount && typeof data.url === "string" && data.url.startsWith("/")
          ? data.url
          : "/";
      const tag =
        sameAccount && typeof data.tag === "string" && data.tag.trim()
          ? data.tag.trim()
          : undefined;
      await self.registration.showNotification(title, {
        body,
        icon: "/icon-192x192.png",
        badge: "/badge-72x72.png",
        tag,
        renotify: Boolean(tag),
        data: { url },
      });
      if (sameAccount) {
        await setBadgeCount(data.badge);
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path =
    event.notification.data && typeof event.notification.data.url === "string"
      ? event.notification.data.url
      : "/";
  const url = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          const focused = client.focus();
          if ("navigate" in client) {
            return Promise.resolve(focused).then(() => client.navigate(url));
          }
          return focused;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(url);
      }
      return undefined;
    }),
  );
});
