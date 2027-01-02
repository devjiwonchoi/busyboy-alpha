import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";

const AUTH_ROUTES = [
  "/",
  "/tasks",
  "/settings",
  "/settings/capabilities",
  "/settings/key",
  "/settings/password",
  "/memory",
  "/usage",
  "/projects",
];

const BUILD_ENV = {
  ...process.env,
  NODE_ENV: "production",
  BUSYBOY_TEST_AUTH: "0",
  BETTER_AUTH_SECRET:
    process.env.BETTER_AUTH_SECRET ?? "ci-better-auth-secret-ci-better-auth-secret",
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "http://localhost:3000",
  ALLOWED_EMAILS: process.env.ALLOWED_EMAILS ?? "ci@example.com",
  CRON_SECRET: process.env.CRON_SECRET ?? "ci-cron-secret",
  // Force the Postgres session path used on Vercel. An unreachable URL makes
  // getAuth() fail during prerender, which is the production failure mode:
  // a swallowed lookup must not turn authenticated pages into static redirects.
  DATABASE_URL:
    process.env.AUTH_DYNAMIC_DATABASE_URL ??
    "postgres://busyboy:busyboy@127.0.0.1:1/busyboy",
};

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
      process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
      process.stderr.write(chunk);
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve({ stdout, stderr });
      else {
        reject(
          new Error(
            `${command} ${args.join(" ")} exited ${code}\n${stdout}\n${stderr}`,
          ),
        );
      }
    });
  });
}

function readPrerenderedRoutes() {
  const manifestPath = path.resolve(".next/prerender-manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  return new Set(Object.keys(manifest.routes ?? {}));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a TCP port"));
        return;
      }
      const { port } = address;
      server.close((error) => {
        if (error) reject(error);
        else resolve(port);
      });
    });
    server.on("error", reject);
  });
}

async function waitForServer(origin, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(`${origin}/sign-in`, { redirect: "manual" });
      if (response.status > 0) return;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Production server did not start at ${origin}`);
}

function isPublicCache(cacheControl) {
  return /\bpublic\b/i.test(cacheControl ?? "");
}

async function assertDynamicAuthRoutes(label, env) {
  await run("pnpm", ["exec", "next", "build"], env);

  const prerendered = readPrerenderedRoutes();
  const prerenderedAuthRoutes = AUTH_ROUTES.filter((route) => prerendered.has(route));
  if (prerenderedAuthRoutes.length > 0) {
    throw new Error(
      `${label}: authenticated routes were prerendered as static: ${prerenderedAuthRoutes.join(", ")}`,
    );
  }

  const port = await getFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const server = spawn("pnpm", ["exec", "next", "start", "-p", String(port)], {
    env: {
      ...env,
      BETTER_AUTH_URL: origin,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverOutput = "";
  server.stdout.on("data", (chunk) => {
    serverOutput += String(chunk);
  });
  server.stderr.on("data", (chunk) => {
    serverOutput += String(chunk);
  });

  try {
    await waitForServer(origin, 30_000);
    const failures = [];
    for (const route of AUTH_ROUTES) {
      const response = await fetch(`${origin}${route}`, { redirect: "manual" });
      const cacheControl = response.headers.get("cache-control") ?? "";
      const prerender = response.headers.get("x-nextjs-prerender");
      const location = response.headers.get("location") ?? "";
      if (prerender === "1") {
        failures.push(`${route} served a prerendered response`);
      }
      if (isPublicCache(cacheControl)) {
        failures.push(
          `${route} served publicly cacheable headers (${cacheControl || "missing cache-control"})`,
        );
      }
      if (
        response.status === 307 &&
        location.includes("/sign-in") &&
        isPublicCache(cacheControl)
      ) {
        failures.push(`${route} served a publicly cacheable redirect to /sign-in`);
      }
      if (!/no-store|private|no-cache/i.test(cacheControl)) {
        failures.push(
          `${route} cache-control must be private or no-store, got '${cacheControl || "missing"}'`,
        );
      }
    }
    if (failures.length > 0) {
      throw new Error(`${label}: ${failures.join("\n")}`);
    }
    console.log(
      `${label}: authenticated routes stayed dynamic under the real session path: ${AUTH_ROUTES.join(", ")}`,
    );
  } catch (error) {
    if (serverOutput.trim()) {
      console.error(serverOutput);
    }
    throw error;
  } finally {
    server.kill("SIGTERM");
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

async function main() {
  if (process.env.BUSYBOY_TEST_AUTH === "1") {
    throw new Error("Auth dynamic-route check must run with test auth disabled");
  }

  await assertDynamicAuthRoutes("getAuth init failure", BUILD_ENV);
  await assertDynamicAuthRoutes("getAuth returns null", {
    ...BUILD_ENV,
    AUTH_DYNAMIC_FORCE_NULL: "1",
  });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
