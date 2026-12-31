import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import {
  assertReadableRepoPath,
  assertSafeRepoSearchQuery,
  gatherRepoCodeContext,
  listRepoTree,
  MAX_FILE_CHARS,
  MAX_TREE_ENTRIES,
  readRepoFile,
  searchRepoCode,
} from "@/lib/github-read";

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

const ENV_KEYS = [
  "GITHUB_APP_ID",
  "GITHUB_APP_PRIVATE_KEY",
  "GITHUB_APP_SLUG",
  "GITHUB_APP_CLIENT_ID",
  "GITHUB_APP_CLIENT_SECRET",
  "GITHUB_TOKEN",
  "BETTER_AUTH_SECRET",
] as const;

const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
const LINKED_GITHUB_USER = { id: 4242, login: "octocat" };
const READ_TOKEN = "ghs_read_token_secret_value";

function restoreEnv() {
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-test-better-auth-secret";
}

function configureGithubApp() {
  process.env.GITHUB_APP_ID = "123456";
  process.env.GITHUB_APP_PRIVATE_KEY = privateKey;
  process.env.GITHUB_APP_SLUG = "busyboy-alpha";
  process.env.GITHUB_APP_CLIENT_ID = "Iv1.busyboyclient";
  process.env.GITHUB_APP_CLIENT_SECRET = "busyboy-client-secret";
}

async function linkReadRepo() {
  const db = createScopedDb("tester");
  await db.upsertGithubInstallation({
    installationId: "42",
    accountLogin: "acme",
    accountType: "Organization",
    allowedRepos: ["acme/sensitive-app"],
    writableRepos: [],
    githubUserId: LINKED_GITHUB_USER.id,
    githubUserLogin: LINKED_GITHUB_USER.login,
  });
}

function githubFetch(options?: {
  fileContent?: string;
  fileSize?: number;
  treeCount?: number;
}): typeof fetch {
  return (async (url, init) => {
    const href = String(url);
    if (href.includes("/access_tokens")) {
      const body = JSON.parse(String(init?.body)) as {
        permissions?: Record<string, string>;
      };
      expect(body.permissions).toEqual({ metadata: "read", contents: "read" });
      expect(body.permissions?.contents).not.toBe("write");
      return new Response(JSON.stringify({ token: READ_TOKEN }), { status: 201 });
    }
    if (href.includes("/collaborators/octocat/permission")) {
      return new Response(
        JSON.stringify({
          permission: "read",
          user: { id: LINKED_GITHUB_USER.id, login: LINKED_GITHUB_USER.login },
        }),
        { status: 200 },
      );
    }
    if (href.includes("/git/trees/HEAD")) {
      const count = options?.treeCount ?? 3;
      return new Response(
        JSON.stringify({
          tree: Array.from({ length: count }, (_, index) => ({
            path: index === 0 ? "README.md" : `src/file-${index}.ts`,
            type: "blob",
            size: 12,
          })),
        }),
        { status: 200 },
      );
    }
    if (href.includes("/contents/")) {
      const content = options?.fileContent ?? "Hello from the repo.\n";
      return new Response(
        JSON.stringify({
          type: "file",
          encoding: "base64",
          size: options?.fileSize ?? Buffer.byteLength(content),
          content: Buffer.from(content, "utf8").toString("base64"),
        }),
        { status: 200 },
      );
    }
    if (href.includes("/search/code")) {
      const q = new URL(href).searchParams.get("q") ?? "";
      expect(q.endsWith(" repo:acme/sensitive-app")).toBe(true);
      expect(q.match(/repo:/gi)).toHaveLength(1);
      expect(new Headers(init?.headers).get("authorization")).toBe(
        `Bearer ${READ_TOKEN}`,
      );
      return new Response(
        JSON.stringify({
          items: [
            {
              path: "README.md",
              repository: { full_name: "acme/sensitive-app" },
              text_matches: [{ fragment: `token ${READ_TOKEN} leaked` }],
            },
          ],
        }),
        { status: 200 },
      );
    }
    throw new Error(`unexpected fetch ${href}`);
  }) as typeof fetch;
}

describe("read-only GitHub repository access", () => {
  beforeEach(async () => {
    restoreEnv();
    configureGithubApp();
    await resetDbForTests();
    await linkReadRepo();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("rejects path traversal and empty paths", () => {
    expect(() => assertReadableRepoPath("../secret")).toThrow(/\.\./);
    expect(() => assertReadableRepoPath("src/../../etc/passwd")).toThrow(/\.\./);
    expect(() => assertReadableRepoPath("")).toThrow(/required/);
  });

  it("lists a truncated tree with a contents:read token", async () => {
    const tree = await listRepoTree({
      userId: "tester",
      repoFullName: "acme/sensitive-app",
      fetchFn: githubFetch({ treeCount: MAX_TREE_ENTRIES + 25 }),
    });
    expect(tree).toHaveLength(MAX_TREE_ENTRIES);
    expect(tree[0]?.path).toBe("README.md");
  });

  it("reads a file, redacts tokens, and truncates oversized text", async () => {
    const secretFile = await readRepoFile({
      userId: "tester",
      repoFullName: "acme/sensitive-app",
      path: "README.md",
      fetchFn: githubFetch({
        fileContent: `Bearer ${READ_TOKEN}\nghs_abcdefghijklmnopqrstuvwxyz\nHello`,
      }),
    });
    expect(secretFile.content).not.toContain(READ_TOKEN);
    expect(secretFile.content).not.toContain("ghs_abcdefghijklmnopqrstuvwxyz");
    expect(secretFile.content).toContain("[redacted]");

    const long = await readRepoFile({
      userId: "tester",
      repoFullName: "acme/sensitive-app",
      path: "README.md",
      fetchFn: githubFetch({ fileContent: "a".repeat(MAX_FILE_CHARS + 40) }),
    });
    expect(long.content).toContain("[truncated");
  });

  it("refuses files over the byte limit", async () => {
    await expect(
      readRepoFile({
        userId: "tester",
        repoFullName: "acme/sensitive-app",
        path: "README.md",
        fetchFn: githubFetch({ fileSize: 64_001, fileContent: "small" }),
      }),
    ).rejects.toMatchObject({ status: 413 });
  });

  it("searches code and redacts tokens in snippets", async () => {
    const hits = await searchRepoCode({
      userId: "tester",
      repoFullName: "acme/sensitive-app",
      query: "readme",
      fetchFn: githubFetch(),
    });
    expect(hits[0]?.path).toBe("README.md");
    expect(hits[0]?.snippet).not.toContain(READ_TOKEN);
    expect(hits[0]?.snippet).toContain("[redacted]");
  });

  it("rejects repository scope qualifier injection in search queries", async () => {
    expect(() =>
      assertSafeRepoSearchQuery("password repo:other/private-repo"),
    ).toThrow(/scope qualifiers/);
    expect(() => assertSafeRepoSearchQuery("secret ORG:acme")).toThrow(
      /scope qualifiers/,
    );
    expect(() => assertSafeRepoSearchQuery("token user:octocat")).toThrow(
      /scope qualifiers/,
    );
    expect(() => assertSafeRepoSearchQuery("key owner:acme")).toThrow(
      /scope qualifiers/,
    );

    const fetchFn = (async (url) => {
      throw new Error(`qualifier injection must not reach GitHub: ${String(url)}`);
    }) as typeof fetch;

    await expect(
      searchRepoCode({
        userId: "tester",
        repoFullName: "acme/sensitive-app",
        query: "leaked repo:other/private-repo",
        fetchFn,
      }),
    ).rejects.toMatchObject({ status: 400 });

    const context = await gatherRepoCodeContext({
      userId: "tester",
      repoFullName: "acme/sensitive-app",
      message: "search leaked repo:other/private-repo",
      fetchFn: githubFetch(),
    });
    expect(context?.searchHits).toEqual([]);
    expect(context?.note ?? "").toMatch(/scope qualifiers/);
  });

  it("filters search hits whose repository identity is not the authorized repo", async () => {
    const fetchFn = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens") || href.includes("/collaborators/")) {
        return githubFetch()(url, init);
      }
      if (href.includes("/search/code")) {
        return new Response(
          JSON.stringify({
            items: [
              {
                path: "secret.ts",
                repository: { full_name: "other/private-repo" },
                text_matches: [{ fragment: "cross-repo secret" }],
              },
              {
                path: "missing-identity.ts",
                text_matches: [{ fragment: "no repository field" }],
              },
              {
                path: "README.md",
                repository: { full_name: "Acme/Sensitive-App" },
                text_matches: [{ fragment: "authorized snippet" }],
              },
            ],
          }),
          { status: 200 },
        );
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    const hits = await searchRepoCode({
      userId: "tester",
      repoFullName: "acme/sensitive-app",
      query: "secret",
      fetchFn,
    });
    expect(hits).toEqual([{ path: "README.md", snippet: "authorized snippet" }]);
    expect(JSON.stringify(hits)).not.toContain("cross-repo secret");
    expect(JSON.stringify(hits)).not.toContain("other/private-repo");
  });

  it("does not use the server PAT for code search", async () => {
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_APP_PRIVATE_KEY;
    delete process.env.GITHUB_APP_SLUG;
    delete process.env.GITHUB_APP_CLIENT_ID;
    delete process.env.GITHUB_APP_CLIENT_SECRET;
    process.env.GITHUB_TOKEN = "ghp_broad_server_pat";
    await createScopedDb("tester").upsertGithubInstallation({
      installationId: "42",
      accountLogin: "devjiwonchoi",
      accountType: "User",
      allowedRepos: ["devjiwonchoi/busyboy-alpha"],
      writableRepos: [],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const fetchFn = (async (url, init) => {
      const href = String(url);
      const authorization = new Headers(init?.headers).get("authorization") ?? "";
      if (authorization.includes("ghp_broad_server_pat") || href.includes("/search/code")) {
        throw new Error(`PAT must not be used for code search: ${href}`);
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    await expect(
      searchRepoCode({
        userId: "tester",
        repoFullName: "devjiwonchoi/busyboy-alpha",
        query: "readme",
        fetchFn,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("searches with a repo-scoped installation token even when a PAT is configured", async () => {
    process.env.GITHUB_TOKEN = "ghp_broad_server_pat";
    const hits = await searchRepoCode({
      userId: "tester",
      repoFullName: "acme/sensitive-app",
      query: "readme",
      fetchFn: githubFetch(),
    });
    expect(hits[0]?.path).toBe("README.md");
  });

  it("gathers roadmap context from the repository tree and files", async () => {
    const context = await gatherRepoCodeContext({
      userId: "tester",
      repoFullName: "acme/sensitive-app",
      message: "Design the roadmap from the README",
      fetchFn: githubFetch(),
    });
    expect(context?.repoFullName).toBe("acme/sensitive-app");
    expect(context?.tree.some((entry) => entry.path === "README.md")).toBe(true);
    expect(context?.files[0]?.path).toBe("README.md");
    expect(context?.files[0]?.content).toContain("Hello from the repo.");
  });
});
