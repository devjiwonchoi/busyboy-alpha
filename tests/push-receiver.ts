import { createECDH, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { IncomingMessage } from "node:http";
import { createServer, type Server } from "node:https";
import { decrypt } from "http_ece";

export type TestPushSubscription = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  privateKey: ReturnType<typeof createECDH>;
  auth: string;
};

export type ReceivedPush = {
  headers: IncomingMessage["headers"];
  payload: Record<string, unknown>;
  raw: Buffer;
};

export function createTestPushSubscription(endpoint: string): TestPushSubscription {
  const privateKey = createECDH("prime256v1");
  privateKey.generateKeys();
  const auth = randomBytes(16).toString("base64url");
  return {
    endpoint,
    keys: {
      p256dh: privateKey.getPublicKey().toString("base64url"),
      auth,
    },
    privateKey,
    auth,
  };
}

export function decryptPushPayload(
  raw: Buffer,
  subscription: TestPushSubscription,
): Record<string, unknown> {
  const decrypted = decrypt(raw, {
    version: "aes128gcm",
    privateKey: subscription.privateKey,
    authSecret: subscription.auth,
  });
  return JSON.parse(decrypted.toString("utf8")) as Record<string, unknown>;
}

function createLocalCert() {
  const dir = mkdtempSync(path.join(tmpdir(), "busyboy-push-"));
  const keyPath = path.join(dir, "key.pem");
  const certPath = path.join(dir, "cert.pem");
  execFileSync("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-keyout",
    keyPath,
    "-out",
    certPath,
    "-days",
    "1",
    "-nodes",
    "-subj",
    "/CN=127.0.0.1",
  ]);
  return {
    key: readFileSync(keyPath),
    cert: readFileSync(certPath),
  };
}

export async function startPushReceiver(
  subscriptionFactory?: (endpoint: string) => TestPushSubscription,
  options?: { statusCode?: number },
) {
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";
  const received: ReceivedPush[] = [];
  let subscription: TestPushSubscription | null = null;
  const tls = createLocalCert();
  const server: Server = createServer(tls, (request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    request.on("end", () => {
      const raw = Buffer.concat(chunks);
      try {
        if (!subscription) throw new Error("subscription missing");
        received.push({
          headers: request.headers,
          payload: decryptPushPayload(raw, subscription),
          raw,
        });
        response.writeHead(options?.statusCode ?? 201);
        response.end();
      } catch (error) {
        response.writeHead(400);
        response.end(error instanceof Error ? error.message : "decrypt failed");
      }
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("push receiver failed to bind");
  }
  const endpoint = `https://127.0.0.1:${address.port}/push`;
  subscription = subscriptionFactory
    ? subscriptionFactory(endpoint)
    : createTestPushSubscription(endpoint);

  return {
    endpoint,
    subscription,
    received,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}
