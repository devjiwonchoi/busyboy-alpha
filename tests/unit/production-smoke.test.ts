import { spawn } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = path.resolve(__dirname, "../../scripts/production-smoke.mjs");

type CapturedRequest = {
  method: string;
  url: string;
  origin: string | undefined;
};

function listen(
  handler: (req: http.IncomingMessage, res: http.ServerResponse) => void,
): Promise<{ server: http.Server; origin: string }> {
  const server = http.createServer(handler);
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Smoke test server did not bind a TCP port"));
        return;
      }
      resolve({ server, origin: `http://127.0.0.1:${address.port}` });
    });
    server.on("error", reject);
  });
}

function runSmoke(deployUrl: string): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, DEPLOY_URL: deployUrl },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (status) => {
      resolve({ status, stdout, stderr });
    });
  });
}

describe("production smoke script", () => {
  const servers: http.Server[] = [];

  afterEach(async () => {
    await Promise.all(
      servers.splice(0).map(
        (server) =>
          new Promise<void>((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          }),
      ),
    );
  });

  it("sends the deploy URL origin on the sign-in probe", async () => {
    const captured: CapturedRequest[] = [];
    const { server, origin } = await listen((req, res) => {
      captured.push({
        method: req.method ?? "",
        url: req.url ?? "",
        origin: typeof req.headers.origin === "string" ? req.headers.origin : undefined,
      });
      if (req.method === "POST" && req.url === "/api/auth/sign-in/email") {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ code: "INVALID_EMAIL_OR_PASSWORD" }));
        return;
      }
      if (req.method === "GET" && req.url === "/api/health") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    servers.push(server);

    const result = await runSmoke(`${origin}/`);
    expect(result.status).toBe(0);
    const signIn = captured.find(
      (entry) => entry.method === "POST" && entry.url === "/api/auth/sign-in/email",
    );
    expect(signIn?.origin).toBe(origin);
  });

  it("fails when sign-in returns 5xx", async () => {
    const { server, origin } = await listen((req, res) => {
      if (req.method === "POST" && req.url === "/api/auth/sign-in/email") {
        res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "boom" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    servers.push(server);

    const result = await runSmoke(origin);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("500");
  });
});
