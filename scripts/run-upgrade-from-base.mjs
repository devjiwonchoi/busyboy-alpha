import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ZERO_SHA = "0000000000000000000000000000000000000000";
const port = 3004;
const baseURL = `http://127.0.0.1:${port}`;

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    encoding: "utf8",
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with ${result.status ?? "null"}`);
  }
  return result;
}

function git(args, cwd = process.cwd()) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `git ${args.join(" ")} failed`);
  }
  return (result.stdout || "").trim();
}

function resolveBaseSha() {
  const fromEnv = process.env.BASE_SHA?.trim() ?? "";
  if (fromEnv && fromEnv !== ZERO_SHA) return fromEnv;

  const before = process.env.GITHUB_EVENT_BEFORE?.trim() ?? "";
  if (before && before !== ZERO_SHA) return before;

  try {
    return git(["rev-parse", "HEAD~1"]);
  } catch {
    throw new Error("Could not resolve the upgrade BASE commit");
  }
}

function checkoutSupportsLocalPostgres(checkoutRoot) {
  const clientPath = path.join(checkoutRoot, "src/lib/db/client.ts");
  if (!fs.existsSync(clientPath)) return false;
  const source = fs.readFileSync(clientPath, "utf8");
  return source.includes("drizzle-orm/node-postgres") || source.includes('from "pg"');
}

async function waitForUrl(url, timeoutMs) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok || response.status === 401 || response.status === 500) return response;
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function startApp(cwd, env) {
  const child = spawn(
    "pnpm",
    ["dev", "--port", String(port), "--hostname", "127.0.0.1"],
    {
      cwd,
      env,
      stdio: "inherit",
      detached: true,
    },
  );
  return child;
}

function childPids(pid) {
  const result = spawnSync("pgrep", ["-P", String(pid)], { encoding: "utf8" });
  return (result.stdout || "")
    .split("\n")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
}

function killTree(pid, signal) {
  for (const child of childPids(pid)) {
    killTree(child, signal);
  }
  try {
    process.kill(pid, signal);
  } catch {
    // Process already exited.
  }
}

function pidsOnPort(listenPort) {
  const result = spawnSync("lsof", ["-t", `-iTCP:${listenPort}`, "-sTCP:LISTEN"], {
    encoding: "utf8",
  });
  return (result.stdout || "")
    .split("\n")
    .map((value) => Number(value.trim()))
    .filter((value) => Number.isInteger(value) && value > 0);
}

async function stopApp(child) {
  if (child?.pid) {
    killTree(child.pid, "SIGTERM");
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      // Process group already exited.
    }
  }
  for (const pid of pidsOnPort(port)) {
    killTree(pid, "SIGTERM");
  }

  const start = Date.now();
  while (Date.now() - start < 5_000) {
    if (pidsOnPort(port).length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }

  if (child?.pid) killTree(child.pid, "SIGKILL");
  for (const pid of pidsOnPort(port)) {
    killTree(pid, "SIGKILL");
  }
}

function appEnv(extra = {}) {
  return {
    ...process.env,
    ...extra,
    BUSYBOY_TEST_AUTH: "0",
    BUSYBOY_AGENT_PROVIDER: "mock",
    BUSYBOY_PGLITE_MEMORY: "",
    BUSYBOY_ATTACHMENT_STORE: "local",
    BUSYBOY_ATTACHMENT_DIR: ".attachments-e2e-upgrade-base",
    ALLOWED_EMAILS: "tester@example.com,other@example.com",
    CRON_SECRET: "test-cron-secret",
    BETTER_AUTH_SECRET: "test-better-auth-secret-test-better-auth-secret",
    BUSYBOY_SKIP_GATEWAY_KEY_VERIFY: "1",
    BETTER_AUTH_URL: baseURL,
    NODE_ENV: "development",
    GITHUB_TOKEN: "",
    GITHUB_APP_ID: "",
    GITHUB_APP_PRIVATE_KEY: "",
    GITHUB_APP_SLUG: "",
    BUSYBOY_CONNECTOR_MOCK: "1",
    BUSYBOY_GITHUB_MOCK: "1",
    GITHUB_APP_WEBHOOK_SECRET: "test-github-webhook-secret",
    SLACK_CLIENT_ID: "",
    SLACK_CLIENT_SECRET: "",
    DATABASE_URL: process.env.DATABASE_URL,
  };
}

async function probeBaseApp() {
  const signIn = await fetch(`${baseURL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "nobody@example.com",
      password: "wrong-password-value",
    }),
  });
  if (signIn.status >= 500) {
    throw new Error(`BASE app init failed: sign-in returned ${signIn.status}`);
  }

  const healthPath = path.join(process.cwd(), "src/app/api/health/route.ts");
  if (fs.existsSync(healthPath)) {
    const health = await fetch(`${baseURL}/api/health`);
    if (health.status === 404) return;
    if (!health.ok) {
      throw new Error(`BASE app health returned ${health.status}`);
    }
  }
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required for the upgrade-from-base job");
  }

  const headRoot = process.cwd();
  const baseSha = resolveBaseSha();
  const headSha = git(["rev-parse", "HEAD"]);
  console.log(`Upgrade-from-base BASE=${baseSha} HEAD=${headSha}`);

  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), "busyboy-upgrade-base-"));
  const baseRoot = path.join(workRoot, "base");
  git(["worktree", "add", "--detach", baseRoot, baseSha]);

  let server = null;
  try {
    console.log("Bootstrapping BASE schema twice against the fresh database");
    for (const pass of [1, 2]) {
      console.log(`BASE DB init pass ${pass}`);
      run("pnpm", ["exec", "tsx", "scripts/bootstrap-checkout-db.ts"], {
        cwd: headRoot,
        env: {
          ...process.env,
          CHECKOUT_ROOT: baseRoot,
          DATABASE_URL: databaseUrl,
        },
      });
    }

    if (checkoutSupportsLocalPostgres(baseRoot)) {
      console.log("BASE checkout can open local Postgres; booting the BASE app");
      run("pnpm", ["install", "--frozen-lockfile"], { cwd: baseRoot });
      server = startApp(baseRoot, appEnv());
      await waitForUrl(`${baseURL}/sign-in`, 120_000);
      await probeBaseApp();
      await stopApp(server);
      server = null;
    } else {
      console.log(
        "BASE checkout cannot open local Postgres; BASE DB init already ran SCHEMA_SQL and migrations and failed the job if that threw",
      );
    }

    console.log("Seeding a user and rows onto the BASE database");
    run("pnpm", ["exec", "tsx", "scripts/seed-upgrade-from-base.ts"], {
      cwd: headRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });

    console.log("Booting HEAD against the same database");
    server = startApp(headRoot, appEnv());
    await waitForUrl(`${baseURL}/sign-in`, 120_000);

    const health = await fetch(`${baseURL}/api/health`);
    if (!health.ok) {
      const body = await health.text();
      throw new Error(`HEAD DB init failed: /api/health returned ${health.status} ${body}`);
    }

    run("pnpm", ["exec", "playwright", "test"], {
      cwd: headRoot,
      env: {
        ...process.env,
        CI: process.env.CI ?? "true",
        PLAYWRIGHT_SUITE: "upgrade-base",
        UPGRADE_BASE_URL: baseURL,
        DATABASE_URL: databaseUrl,
      },
    });
  } finally {
    await stopApp(server);
    spawnSync("git", ["worktree", "remove", "--force", baseRoot], { stdio: "inherit" });
    fs.rmSync(workRoot, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
