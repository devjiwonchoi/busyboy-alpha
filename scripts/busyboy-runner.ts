import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  artifactKindFor,
  contentTypeFor,
  isStepArtifactName,
  parseCliSession,
  safeWorkspaceRelativePath,
} from "../src/lib/runner/cli-session";
import { parseCliLimitSignal } from "../src/lib/runner/limit";
import {
  collectRunnerSecrets,
  parseDotEnvSecrets,
  redactArtifactBytes,
  redactSessionText,
  redactSessionThread,
} from "../src/lib/runner/redact-session";

type RunnerConfig = {
  url: string;
  token: string;
  runnerId: string;
  name: string;
};

type JobInput = {
  intention: string;
  endState: string;
  steps: string[];
  cli: string;
  checkpoint: { branch: string | null; commit: string | null };
  repoUrl?: string;
  repoFullName?: string | null;
  githubToken?: string | null;
  typedRequest?: string;
  projectMemory: string[];
  ciLogs?: string;
};

type Job = {
  id: string;
  taskId: string;
  attempt: number;
  input: JobInput;
};

const HEARTBEAT_MS = 15_000;
const POLL_MS = 1_000;

function argValue(flag: string): string | null {
  const index = process.argv.indexOf(flag);
  if (index < 0) return null;
  return process.argv[index + 1] ?? null;
}

function configPath(): string {
  return (
    argValue("--config") ||
    path.join(os.homedir(), ".busyboy", "runner.json")
  );
}

function readConfig(): RunnerConfig | null {
  try {
    return JSON.parse(fs.readFileSync(configPath(), "utf8")) as RunnerConfig;
  } catch {
    return null;
  }
}

function writeConfig(config: RunnerConfig) {
  const file = configPath();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
}

function which(command: string): boolean {
  const result = spawnSync("bash", ["-c", 'command -v "$1"', "bash", command], {
    encoding: "utf8",
    env: process.env,
  });
  return result.status === 0 && Boolean(result.stdout.trim());
}

function availableClis(): string[] {
  return ["claude", "codex"].filter((cli) => which(cli));
}

async function api(
  base: string,
  token: string | null,
  pathname: string,
  init: RequestInit = {},
) {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${base.replace(/\/$/, "")}${pathname}`, {
    ...init,
    headers,
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : `HTTP ${response.status}`;
    throw new Error(error);
  }
  return body;
}

function gitAuthEnv(token: string | null | undefined): Record<string, string> | undefined {
  if (!token || token === "ghs_mock_token") return undefined;
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: "http.extraHeader",
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: bearer ${token}`,
  };
}

function runGit(cwd: string, args: string[], env?: Record<string, string>) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

function workspaceRoot(taskId: string) {
  const safe = taskId.replace(/[^A-Za-z0-9._-]/g, "").slice(0, 80) || "task";
  return path.join(os.homedir(), ".busyboy", "workspaces", safe);
}

function prepareWorkspace(job: Job): { cwd: string; branch: string; commands: string[] } {
  const cwd = workspaceRoot(job.taskId);
  const commands: string[] = [];
  const branch =
    job.input.checkpoint.branch?.trim() ||
    `busyboy/task-${job.taskId.replace(/[^A-Za-z0-9]/g, "").slice(0, 12) || "task"}`;
  fs.mkdirSync(path.dirname(cwd), { recursive: true });

  const repoUrl = job.input.repoUrl?.trim();
  const token = job.input.githubToken ?? null;
  if (token === "ghs_mock_token" && !fs.existsSync(path.join(cwd, ".git"))) {
    fs.mkdirSync(cwd, { recursive: true });
    runGit(cwd, ["init"]);
    runGit(cwd, ["checkout", "-b", "main"]);
    fs.writeFileSync(path.join(cwd, "README.md"), "BusyBoy local runner workspace\n");
    runGit(cwd, ["add", "README.md"]);
    runGit(cwd, [
      "-c",
      "user.name=BusyBoy Runner",
      "-c",
      "user.email=runner@busyboy.local",
      "commit",
      "-m",
      "Initial workspace",
    ]);
    commands.push("git init");
  } else if (repoUrl && !fs.existsSync(path.join(cwd, ".git"))) {
    fs.rmSync(cwd, { recursive: true, force: true });
    const clone = spawnSync("git", ["clone", repoUrl, cwd], {
      encoding: "utf8",
      env: { ...process.env, ...gitAuthEnv(token) },
    });
    commands.push(`git clone ${repoUrl}`);
    if (clone.status !== 0) {
      throw new Error(clone.stderr || clone.stdout || "Could not clone the repository.");
    }
  } else if (!fs.existsSync(path.join(cwd, ".git"))) {
    fs.mkdirSync(cwd, { recursive: true });
    runGit(cwd, ["init"]);
    commands.push("git init");
  }

  if (job.input.checkpoint.commit) {
    const reset = runGit(cwd, ["reset", "--hard", job.input.checkpoint.commit]);
    commands.push(`git reset --hard ${job.input.checkpoint.commit}`);
    if (reset.status !== 0 && token && token !== "ghs_mock_token") {
      runGit(cwd, ["fetch", "origin", job.input.checkpoint.commit], gitAuthEnv(token));
      const retried = runGit(cwd, ["reset", "--hard", job.input.checkpoint.commit]);
      if (retried.status !== 0) {
        throw new Error(retried.stderr || "Could not resume from the checkpoint commit.");
      }
    }
  }

  const checkout = runGit(cwd, ["checkout", "-B", branch]);
  commands.push(`git checkout -B ${branch}`);
  if (checkout.status !== 0) {
    throw new Error(checkout.stderr || `Could not check out ${branch}`);
  }
  return { cwd, branch, commands };
}

function runCli(cli: string, cwd: string, prompt: string): Promise<{
  code: number;
  output: string;
  stdout: string;
}> {
  return new Promise((resolve, reject) => {
    const args =
      cli === "codex"
        ? ["exec", "--full-auto", "--json", prompt]
        : ["-p", "--output-format", "stream-json", "--verbose", prompt];
    const child = spawn(cli, args, {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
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
    child.on("close", (code) => {
      resolve({
        code: code ?? 1,
        stdout,
        output: `${stdout}${stderr ? `\n${stderr}` : ""}`,
      });
    });
  });
}

function runnerSecrets(cwd: string, extra: Array<string | null | undefined> = []) {
  const files = [".env", ".env.local", ".env.production"].flatMap((name) => {
    const file = path.join(cwd, name);
    if (!fs.existsSync(file)) return [];
    return parseDotEnvSecrets(fs.readFileSync(file, "utf8"));
  });
  return collectRunnerSecrets(process.env, [
    ...files,
    ...extra.filter((value): value is string => Boolean(value)),
  ]);
}

function collectArtifacts(
  cwd: string,
  thread: { fileEdits: Array<{ path: string }> },
  secrets: string[],
) {
  const status = runGit(cwd, ["status", "--porcelain"]);
  const names = new Set(
    status.stdout
      .split("\n")
      .map((line) => line.slice(3).trim())
      .filter(Boolean),
  );
  for (const edit of thread.fileEdits) names.add(edit.path);
  const artifacts: Array<{
    name: string;
    contentType: string;
    kind: "screenshot" | "image" | "video" | "file";
    threadRef: { kind: "file"; index: number };
    bytesBase64: string;
  }> = [];
  let index = 0;
  for (const rawName of names) {
    const name = safeWorkspaceRelativePath(rawName);
    if (!name || !isStepArtifactName(name)) continue;
    const file = path.resolve(cwd, name);
    const root = path.resolve(cwd);
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) continue;
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) continue;
    const raw = fs.readFileSync(file);
    if (raw.byteLength === 0 || raw.byteLength > 10 * 1024 * 1024) continue;
    const contentType = contentTypeFor(name);
    const bytes = redactArtifactBytes(raw, contentType, secrets);
    artifacts.push({
      name,
      contentType,
      kind: artifactKindFor(name),
      threadRef: { kind: "file", index },
      bytesBase64: bytes.toString("base64"),
    });
    index += 1;
  }
  return artifacts;
}

function commitAndPush(input: {
  cwd: string;
  branch: string;
  token: string | null | undefined;
  repoUrl?: string;
}): { commit: string | null; changedFiles: string[]; diffStat: string; commands: string[] } {
  const commands: string[] = [];
  runGit(input.cwd, ["add", "-A"]);
  commands.push("git add -A");
  const status = runGit(input.cwd, ["status", "--porcelain"]);
  const changedFiles = status.stdout
    .split("\n")
    .map((line) => line.slice(3).trim())
    .filter(Boolean);
  if (changedFiles.length > 0) {
    const commit = runGit(input.cwd, [
      "-c",
      "user.name=BusyBoy Runner",
      "-c",
      "user.email=runner@busyboy.local",
      "commit",
      "-m",
      "BusyBoy local runner step",
    ]);
    commands.push("git commit");
    if (commit.status !== 0) {
      throw new Error(commit.stderr || "Could not commit local runner changes.");
    }
  }
  const sha = runGit(input.cwd, ["rev-parse", "HEAD"]).stdout.trim() || null;
  const diffStat = runGit(input.cwd, ["diff", "--stat", "HEAD~1"]).stdout.trim();
  if (changedFiles.length > 0 && input.token && input.token !== "ghs_mock_token" && input.repoUrl) {
    const push = runGit(
      input.cwd,
      ["push", input.repoUrl, `HEAD:refs/heads/${input.branch}`],
      gitAuthEnv(input.token),
    );
    commands.push(`git push origin ${input.branch}`);
    if (push.status !== 0) {
      throw new Error(push.stderr || "Could not push the local runner branch.");
    }
  }
  return { commit: sha, changedFiles, diffStat, commands };
}

async function pairIfNeeded(): Promise<RunnerConfig> {
  const url = argValue("--url") || process.env.BUSYBOY_URL || readConfig()?.url;
  if (!url) {
    throw new Error("Pass --url https://your-busyboy-host");
  }
  const code = argValue("--code");
  const name = argValue("--name") || os.hostname() || "MacBook";
  if (code) {
    const paired = (await api(url, null, "/api/runners/pair/complete", {
      method: "POST",
      body: JSON.stringify({
        code,
        name,
        capabilities: { clis: availableClis() },
      }),
    })) as { runnerId: string; token: string };
    const config = { url, token: paired.token, runnerId: paired.runnerId, name };
    writeConfig(config);
    return config;
  }
  const existing = readConfig();
  if (!existing?.token) {
    throw new Error("Pair first with --code from Settings.");
  }
  return { ...existing, url };
}

let activeLimit: { limitHit: boolean; limitResetAt: string | null } = {
  limitHit: false,
  limitResetAt: null,
};

function currentLimit() {
  if (!activeLimit.limitHit) return activeLimit;
  if (
    activeLimit.limitResetAt &&
    new Date(activeLimit.limitResetAt).getTime() <= Date.now()
  ) {
    activeLimit = { limitHit: false, limitResetAt: null };
  }
  return activeLimit;
}

async function heartbeat(
  config: RunnerConfig,
  extra?: { limitHit?: boolean; limitResetAt?: string | null },
) {
  if (extra) {
    activeLimit = {
      limitHit: Boolean(extra.limitHit),
      limitResetAt: extra.limitResetAt ?? null,
    };
  }
  const limit = currentLimit();
  await api(config.url, config.token, "/api/runners/heartbeat", {
    method: "POST",
    body: JSON.stringify({
      capabilities: {
        clis: availableClis(),
        limitHit: limit.limitHit,
        limitResetAt: limit.limitResetAt,
      },
    }),
  });
}

async function runJob(config: RunnerConfig, job: Job) {
  const renew = setInterval(() => {
    void api(config.url, config.token, `/api/runners/jobs/${job.id}`, {
      method: "POST",
      body: JSON.stringify({ action: "renew" }),
    }).catch(() => undefined);
  }, 20_000);
  try {
    const prepared = prepareWorkspace(job);
    const prompt = [
      `Intention: ${job.input.intention}`,
      `End state: ${job.input.endState}`,
      `Steps:\n${job.input.steps.map((step, index) => `${index + 1}. ${step}`).join("\n")}`,
      job.input.typedRequest ? `Typed request:\n${job.input.typedRequest}` : "",
      job.input.projectMemory.length
        ? `Project memory:\n${job.input.projectMemory.join("\n")}`
        : "",
      job.input.ciLogs ? `CI logs:\n${job.input.ciLogs}` : "",
      "Make the requested changes in this repository. Do not print secrets.",
    ]
      .filter(Boolean)
      .join("\n\n");
    const cli = await runCli(job.input.cli, prepared.cwd, prompt);
    const parsed = parseCliSession(job.input.cli, cli.stdout || cli.output);
    const limit = parseCliLimitSignal(cli.output);
    if (limit.limitHit) {
      await heartbeat(config, {
        limitHit: true,
        limitResetAt: limit.limitResetAt,
      });
      await api(config.url, config.token, `/api/runners/jobs/${job.id}`, {
        method: "POST",
        body: JSON.stringify({
          action: "limit",
          limitResetAt: limit.limitResetAt,
        }),
      });
      return;
    }
    if (cli.code !== 0) {
      throw new Error(cli.output.trim() || `${job.input.cli} exited ${cli.code}`);
    }
    const secrets = runnerSecrets(prepared.cwd, [job.input.githubToken, config.token]);
    parsed.thread = redactSessionThread(parsed.thread, secrets);
    parsed.output = redactSessionText(parsed.output, secrets);
    const artifacts = collectArtifacts(prepared.cwd, parsed.thread, secrets);
    const published = commitAndPush({
      cwd: prepared.cwd,
      branch: prepared.branch,
      token: job.input.githubToken,
      repoUrl: job.input.repoUrl,
    });
    parsed.thread.commitSha = published.commit;
    parsed.thread.commands.push(
      ...prepared.commands.map((command) => ({
        command,
        output: "",
        exitCode: 0,
      })),
      ...published.commands.map((command) => ({
        command,
        output: redactSessionText(published.diffStat, secrets),
        exitCode: 0,
      })),
    );
    for (const file of published.changedFiles) {
      if (!parsed.thread.fileEdits.some((edit) => edit.path === file)) {
        parsed.thread.fileEdits.push({ path: file, action: "update" });
      }
    }
    parsed.thread = redactSessionThread(parsed.thread, secrets);
    for (const artifact of artifacts) {
      await api(config.url, config.token, `/api/runners/jobs/${job.id}/artifacts`, {
        method: "POST",
        body: JSON.stringify(artifact),
      });
    }
    const output = redactSessionText(
      parsed.output.trim() || "Local runner finished.",
      secrets,
    );
    await api(config.url, config.token, `/api/runners/jobs/${job.id}`, {
      method: "POST",
      body: JSON.stringify({
        action: "complete",
        result: {
          output,
          detail: output,
          memoryNote: "",
          changedFiles: published.changedFiles,
          commandsRun: [...prepared.commands, job.input.cli, ...published.commands].map(
            (command) => redactSessionText(command, secrets),
          ),
          diffStat: redactSessionText(published.diffStat, secrets),
          branch: prepared.branch,
          commit: published.commit,
          session: {
            cli: job.input.cli,
            cliSessionId: parsed.cliSessionId,
            thread: parsed.thread,
          },
        },
      }),
    });
  } catch (error) {
    await api(config.url, config.token, `/api/runners/jobs/${job.id}`, {
      method: "POST",
      body: JSON.stringify({
        action: "fail",
        error: redactSessionText(
          error instanceof Error ? error.message : "The local runner failed.",
          runnerSecrets(process.cwd(), [config.token, job.input.githubToken]),
        ),
      }),
    }).catch(() => undefined);
  } finally {
    clearInterval(renew);
  }
}

async function main() {
  const config = await pairIfNeeded();
  console.log(`Paired ${config.name} as ${config.runnerId}`);
  await heartbeat(config);
  setInterval(() => {
    void heartbeat(config).catch((error) => {
      console.error(error instanceof Error ? error.message : error);
    });
  }, HEARTBEAT_MS);

  for (;;) {
    try {
      const payload = (await api(config.url, config.token, "/api/runners/jobs")) as {
        job: Job | null;
      };
      if (payload.job) {
        console.log(`Running job ${payload.job.id} with ${payload.job.input.cli}`);
        await runJob(config, payload.job);
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : error);
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
