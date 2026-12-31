import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { handleSandboxNpmProxy } from "@/lib/agent/sandbox-npm-proxy";

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("proxy did not bind a TCP port"));
        return;
      }
      resolve(address.port);
    });
    server.on("error", reject);
  });
}

function run(
  command: string,
  args: string[],
  cwd: string,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, npm_config_update_notifier: "false" },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function readBody(req: http.IncomingMessage): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

describe("sandbox npm proxy against the live registry", () => {
  it(
    "installs playwright and a scoped package through the proxy and rejects PUT",
    async () => {
      const server = http.createServer(async (req, res) => {
        try {
          const incomingPath = req.url || "/";
          const registryUrl =
            incomingPath === "/"
              ? "https://registry.npmjs.org:443"
              : `https://registry.npmjs.org:443${incomingPath}`;
          const headers = new Headers();
          for (const [name, value] of Object.entries(req.headers)) {
            if (typeof value === "string") headers.set(name, value);
          }
          const method = req.method || "GET";
          const body =
            method === "GET" || method === "HEAD" ? undefined : await readBody(req);
          const proxied = await handleSandboxNpmProxy(
            new Request(registryUrl, {
              method,
              headers,
              body: body ? new Uint8Array(body) : undefined,
            }),
          );
          const payload = Buffer.from(await proxied.arrayBuffer());
          const contentType = proxied.headers.get("content-type") || "";
          const address = server.address();
          const port =
            address && typeof address !== "string" ? address.port : 0;
          const rewritten =
            contentType.includes("json") && payload.length > 0
              ? Buffer.from(
                  payload
                    .toString("utf8")
                    .replaceAll(
                      "https://registry.npmjs.org",
                      `http://127.0.0.1:${port}`,
                    ),
                )
              : payload;
          res.writeHead(proxied.status, {
            "content-type": contentType || "application/octet-stream",
          });
          res.end(method === "HEAD" ? undefined : rewritten);
        } catch (error) {
          res.writeHead(500, { "content-type": "text/plain" });
          res.end(error instanceof Error ? error.message : "proxy failed");
        }
      });

      const port = await listen(server);
      const registry = `http://127.0.0.1:${port}`;
      const dir = await mkdtemp(path.join(tmpdir(), "busyboy-npm-proxy-"));
      try {
        const initialized = await run("npm", ["init", "-y"], dir);
        expect(initialized.code).toBe(0);

        const installed = await run(
          "npm",
          [
            "install",
            "--ignore-scripts",
            "--no-audit",
            "--no-fund",
            `--registry=${registry}`,
            "playwright@1.49.1",
            "@lukeed/ms@2.0.2",
          ],
          dir,
        );
        expect(installed.code, installed.stderr || installed.stdout).toBe(0);
        expect(installed.stdout + installed.stderr).not.toMatch(/E404|404 Not Found/);

        const put = await fetch(`${registry}/playwright`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "playwright", privateAttachment: true }),
        });
        expect(put.status).toBe(403);

        const post = await fetch(`${registry}/playwright`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ name: "playwright" }),
        });
        expect(post.status).toBe(403);
      } finally {
        server.close();
        await rm(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
