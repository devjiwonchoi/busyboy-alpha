import type { SandboxSession } from "@/lib/agent/sandbox";

const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

export type FakeSandboxSession = SandboxSession & {
  commands: string[];
  files: Map<string, string>;
  binaries: Map<string, Buffer>;
  original: Map<string, string>;
  modes: Map<string, string>;
  stopCount: number;
  previewStops: number;
  browserStops: number;
  screenshots: number;
  browserUrl: string;
  browserText: string;
  networkPolicies: string[];
};

function stripGitSafeArgs(args: string[]): string[] {
  const next = [...args];
  while (next[0] === "-c") {
    next.shift();
    next.shift();
  }
  return next;
}

function changedEntries(session: FakeSandboxSession): Array<{
  path: string;
  code: string;
}> {
  const paths = new Set([...session.original.keys(), ...session.files.keys()]);
  const entries: Array<{ path: string; code: string }> = [];
  for (const path of [...paths].sort()) {
    const before = session.original.get(path);
    const after = session.files.get(path);
    if (before === after) continue;
    if (before == null) entries.push({ path, code: "??" });
    else if (after == null) entries.push({ path, code: " D" });
    else entries.push({ path, code: " M" });
  }
  return entries;
}

function porcelainZ(session: FakeSandboxSession): string {
  return changedEntries(session)
    .map((entry) => `${entry.code} ${entry.path}\0`)
    .join("");
}

function nameStatusZ(session: FakeSandboxSession): string {
  return changedEntries(session)
    .map((entry) => {
      const status = entry.code.includes("D")
        ? "D"
        : entry.code.includes("?")
          ? "A"
          : "M";
      return `${status}\0${entry.path}\0`;
    })
    .join("");
}

function shortStatus(session: FakeSandboxSession): string {
  const lines = changedEntries(session).map((entry) => `${entry.code} ${entry.path}`);
  return lines.length > 0 ? `${lines.join("\n")}\n` : "";
}

export function createFakeSandboxSession(options?: {
  files?: Record<string, string>;
  failOnStop?: boolean;
  gitStatus?: string;
  gitDiff?: string;
  committedFiles?: string[];
}): FakeSandboxSession {
  const initial = options?.files ?? { "README.md": "hello" };
  const files = new Map<string, string>(Object.entries(initial));
  const session: FakeSandboxSession = {
    commands: [],
    files,
    binaries: new Map(),
    original: new Map(files),
    modes: new Map(),
    stopCount: 0,
    previewStops: 0,
    browserStops: 0,
    screenshots: 0,
    browserUrl: "",
    browserText: "BusyBoy browser fixture idle",
    networkPolicies: [],
    workspaceRoot: "/vercel",
    async runShell(command: string) {
      session.commands.push(command);
      return { exitCode: 0, stdout: `ran:${command}`, stderr: "" };
    },
    async runArgv(cmd: string, args: string[]) {
      const command = [cmd, ...args].join(" ");
      session.commands.push(command);
      if (cmd === "stat") {
        const target = args.at(-1) ?? "";
        const relative = target.replace(/^\/vercel\//, "");
        if (!session.files.has(relative) && !session.files.has(target)) {
          return { exitCode: 1, stdout: "", stderr: "missing" };
        }
        return {
          exitCode: 0,
          stdout: `${session.modes.get(relative) ?? "regular file:644"}\n`,
          stderr: "",
        };
      }
      if (cmd !== "git") {
        return { exitCode: 0, stdout: `ran:${command}`, stderr: "" };
      }
      const gitArgs = stripGitSafeArgs(args);
      const gitCommand = gitArgs.join(" ");
      if (gitCommand === "rev-parse --is-inside-work-tree") {
        return { exitCode: 0, stdout: "true\n", stderr: "" };
      }
      if (gitCommand === "status --short") {
        return {
          exitCode: 0,
          stdout: options?.gitStatus ?? shortStatus(session),
          stderr: "",
        };
      }
      if (gitCommand === "status --porcelain=v1 -z -uall") {
        if (options?.committedFiles?.length && porcelainZ(session) === "") {
          return {
            exitCode: 0,
            stdout: options.committedFiles.map((file) => ` M ${file}\0`).join(""),
            stderr: "",
          };
        }
        if (options?.gitStatus && session.files.get("README.md") === session.original.get("README.md")) {
          return { exitCode: 0, stdout: " M README.md\0", stderr: "" };
        }
        return { exitCode: 0, stdout: porcelainZ(session), stderr: "" };
      }
      if (
        gitCommand === "diff --name-status -z" ||
        gitCommand === "diff --cached --name-status -z" ||
        gitCommand.startsWith("diff --name-status -z origin/")
      ) {
        if (gitCommand.startsWith("diff --name-status -z origin/") && options?.committedFiles?.length) {
          return {
            exitCode: 0,
            stdout: options.committedFiles.map((file) => `M\0${file}\0`).join(""),
            stderr: "",
          };
        }
        if (options?.gitStatus && porcelainZ(session) === "" && options.gitStatus.includes("README.md")) {
          return { exitCode: 0, stdout: "M\0README.md\0", stderr: "" };
        }
        return { exitCode: 0, stdout: nameStatusZ(session), stderr: "" };
      }
      if (gitCommand === "diff --stat") {
        const status = shortStatus(session).trim();
        return {
          exitCode: 0,
          stdout: options?.gitDiff ?? (status ? " README.md | 2 +-\n" : ""),
          stderr: "",
        };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    },
    async readFile(path: string) {
      const relative = path.replace(/^\/vercel\/(?:busyboy-alpha\/)?/, "");
      const binary = session.binaries.get(path) ?? session.binaries.get(relative);
      if (binary) return binary.toString("utf8");
      return session.files.get(relative) ?? session.files.get(path) ?? null;
    },
    async readFileBytes(path: string) {
      const relative = path.replace(/^\/vercel\/(?:busyboy-alpha\/)?/, "");
      const binary = session.binaries.get(path) ?? session.binaries.get(relative);
      if (binary) return binary;
      const content = await session.readFile(path);
      return content == null ? null : Buffer.from(content, "utf8");
    },
    async writeFile(path: string, content: string) {
      const relative = path.replace(/^\/vercel\/(?:busyboy-alpha\/)?/, "");
      session.files.set(relative, content);
    },
    async writeScratchFile(filename: string, bytes: Buffer) {
      const resolved = `/tmp/busyboy-attachments/${filename}`;
      session.binaries.set(resolved, bytes);
      session.files.set(resolved, bytes.toString("utf8"));
      return resolved;
    },
    async startBackground(command: string) {
      session.commands.push(`background:${command}`);
    },
    async stopPreview() {
      session.previewStops += 1;
    },
    async startBrowserServer() {},
    async stopBrowser() {
      session.browserStops += 1;
    },
    async restrictPreviewNetwork(previewUrl: string) {
      session.networkPolicies.push(`preview:${previewUrl}`);
    },
    async restrictNetwork() {
      session.networkPolicies.push("worker");
    },
    async runBrowserAction(action) {
      if (action.action === "open") {
        session.browserUrl = action.url ?? "";
        session.browserText = "BusyBoy browser fixture idle";
      }
      if (action.action === "click") {
        session.browserText = "BusyBoy browser fixture verified";
      }
      if (action.action === "type") {
        session.browserText = action.text ?? session.browserText;
      }
      const shot = action.action === "screenshot";
      if (shot) session.screenshots += 1;
      return {
        ok: true,
        url: session.browserUrl || "https://example.com/",
        title: "BusyBoy browser fixture",
        text: session.browserText,
        viewport: action.viewport === "desktop" ? "desktop" : "mobile",
        width: action.viewport === "desktop" ? 1280 : 390,
        height: action.viewport === "desktop" ? 800 : 844,
        ...(shot
          ? { mediaType: "image/png" as const, bytes: TINY_PNG }
          : {}),
      };
    },
    async captureScreenshot(input) {
      session.screenshots += 1;
      return {
        route: input.route,
        viewport: input.viewport,
        width: input.viewport === "desktop" ? 1280 : 390,
        height: input.viewport === "desktop" ? 800 : 844,
        mediaType: "image/png" as const,
        bytes: TINY_PNG,
      };
    },
    async stop() {
      session.stopCount += 1;
      if (options?.failOnStop) {
        throw new Error("already stopped");
      }
    },
  };
  return session;
}

export function mockGithubPublishFetch(options?: {
  token?: string;
  prUrl?: string;
}): {
  fetchFn: typeof fetch;
  calls: Array<{ url: string; method: string; body: unknown; auth: string | null }>;
} {
  const token = options?.token ?? "ghs_installation_token";
  const prUrl =
    options?.prUrl ?? "https://github.com/devjiwonchoi/busyboy-alpha/pull/42";
  const calls: Array<{
    url: string;
    method: string;
    body: unknown;
    auth: string | null;
  }> = [];
  let blobCount = 0;
  let publishedBranch = "busyboy/task-test";
  let openedPull = false;
  const publishedNumber = Number(prUrl.match(/\/pull\/(\d+)/)?.[1] ?? 42);

  const fetchFn = (async (url, init) => {
    const href = String(url);
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    const auth = new Headers(init?.headers).get("authorization");
    calls.push({ url: href, method, body, auth });
    if (auth !== `Bearer ${token}`) {
      return new Response(JSON.stringify({ message: "bad credentials" }), {
        status: 401,
      });
    }
    if (href === "https://api.github.com/repos/devjiwonchoi/busyboy-alpha") {
      return new Response(JSON.stringify({ default_branch: "main" }), { status: 200 });
    }
    if (href.includes("/git/ref/heads/")) {
      return new Response(
        JSON.stringify({ object: { sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" } }),
        { status: 200 },
      );
    }
    if (href.includes("/git/commits/")) {
      return new Response(
        JSON.stringify({ tree: { sha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" } }),
        { status: 200 },
      );
    }
    if (href.includes("/git/refs/heads/") && method === "PATCH") {
      return new Response(JSON.stringify({ object: { sha: body?.sha } }), { status: 200 });
    }
    if (href.endsWith("/git/blobs") && method === "POST") {
      blobCount += 1;
      const sha = `${blobCount}`.padStart(40, "c");
      return new Response(JSON.stringify({ sha }), { status: 201 });
    }
    if (href.endsWith("/git/trees") && method === "POST") {
      return new Response(
        JSON.stringify({ sha: "dddddddddddddddddddddddddddddddddddddddd" }),
        { status: 201 },
      );
    }
    if (href.endsWith("/git/commits") && method === "POST") {
      return new Response(
        JSON.stringify({ sha: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" }),
        { status: 201 },
      );
    }
    if (href.endsWith("/git/refs") && method === "POST") {
      return new Response(JSON.stringify({ ref: body?.ref }), { status: 201 });
    }
    if (href === "https://api.github.com/graphql" && method === "POST") {
      return new Response(
        JSON.stringify({
          data: { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } },
        }),
        { status: 200 },
      );
    }
    if (href.includes("/pulls") && method === "POST") {
      publishedBranch = String(body?.head ?? publishedBranch);
      openedPull = true;
      return new Response(JSON.stringify({ html_url: prUrl, draft: true }), { status: 201 });
    }
    if (href.includes("/pulls?") && method === "GET") {
      if (!openedPull) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      const head = new URL(href).searchParams.get("head") ?? "";
      const branch = head.includes(":") ? (head.split(":")[1] ?? publishedBranch) : publishedBranch;
      publishedBranch = branch || publishedBranch;
      return new Response(
        JSON.stringify([
          {
            number: publishedNumber,
            html_url: prUrl,
            head: {
              ref: publishedBranch,
              sha: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
              repo: { full_name: "devjiwonchoi/busyboy-alpha" },
            },
          },
        ]),
        { status: 200 },
      );
    }
    if (href.includes("/reviews") && method === "GET") {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (href.includes("/comments") && method === "GET") {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (/\/issues\/\d+$/.test(href) && method === "GET") {
      return new Response(
        JSON.stringify({
          number: 1,
          title: "Issue",
          body: "Issue body",
          state: "open",
          html_url: "https://github.com/devjiwonchoi/busyboy-alpha/issues/1",
        }),
        { status: 200 },
      );
    }
    if (/\/pulls\/\d+$/.test(href) && method === "GET") {
      return new Response(
        JSON.stringify({
          number: publishedNumber,
          html_url: prUrl,
          state: "open",
          merged: false,
          title: "BusyBoy change",
          body: "Requested end state",
          draft: true,
          node_id: "PR_test_node",
          head: {
            sha: "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee",
            ref: publishedBranch,
            repo: { full_name: "devjiwonchoi/busyboy-alpha" },
          },
        }),
        { status: 200 },
      );
    }
    if (href.includes("/check-runs") && method === "GET") {
      return new Response(
        JSON.stringify({
          check_runs: [{ status: "completed", conclusion: "success" }],
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ message: `unexpected ${method} ${href}` }), {
      status: 500,
    });
  }) as typeof fetch;

  return { fetchFn, calls };
}
