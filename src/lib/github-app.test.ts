import { generateKeyPairSync, createVerify } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import "../../tests/helpers";
import { resetDbForTests } from "@/lib/db/client";
import { createScopedDb } from "@/lib/db/scoped";
import { isGitHubAppConfigured } from "@/lib/env";
import {
  createGithubAppJwt,
  createGithubInstallState,
  listInstallationRepos,
  listUserInstallationRepos,
  mintInstallationTokenForRepo,
  mintReadInstallationTokenForRepo,
  mintReadTokenForRepo,
  mintRepoInstallationToken,
  resolveAgentGithubSearchToken,
  normalizeGithubAppPrivateKey,
  resolveRepoAccessForUser,
  resolveSandboxGithubToken,
  verifyGithubInstallState,
} from "@/lib/github-app";
import { GET as getStatus } from "@/app/api/github/status/route";
import { GET as getInstall } from "@/app/api/github/install/route";
import { GET as getCallback } from "@/app/api/github/callback/route";
import { GET as getRepos } from "@/app/api/github/repos/route";
import { DELETE as deleteInstallation } from "@/app/api/github/installations/[installationId]/route";
import { authedRequest } from "../../tests/helpers";
import { GITHUB_INSTALL_STATE_COOKIE } from "@/lib/github-app";

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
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
  "BUSYBOY_DEFAULT_REPO",
  "BETTER_AUTH_SECRET",
] as const;

const originalEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

function configureGithubApp(pem = privateKey) {
  process.env.GITHUB_APP_ID = "123456";
  process.env.GITHUB_APP_PRIVATE_KEY = pem;
  process.env.GITHUB_APP_SLUG = "busyboy-alpha";
  process.env.GITHUB_APP_CLIENT_ID = "Iv1.busyboyclient";
  process.env.GITHUB_APP_CLIENT_SECRET = "busyboy-client-secret";
}

const LINKED_GITHUB_USER = { id: 4242, login: "octocat" };

function githubPermissionResponse(input: {
  permission: string;
  userId?: number;
  status?: number;
}) {
  return new Response(
    JSON.stringify({
      permission: input.permission,
      user: { id: input.userId ?? LINKED_GITHUB_USER.id, login: LINKED_GITHUB_USER.login },
    }),
    { status: input.status ?? 200 },
  );
}

function restoreEnv() {
  for (const key of ENV_KEYS) {
    const value = originalEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  process.env.BETTER_AUTH_SECRET = "test-better-auth-secret-test-better-auth-secret";
}

function decodeJwt(token: string) {
  const [header, payload, signature] = token.split(".");
  return {
    header: JSON.parse(Buffer.from(header ?? "", "base64url").toString("utf8")) as {
      alg: string;
      typ: string;
    },
    payload: JSON.parse(Buffer.from(payload ?? "", "base64url").toString("utf8")) as {
      iat: number;
      exp: number;
      iss: string;
    },
    signingInput: `${header}.${payload}`,
    signature: signature ?? "",
  };
}

describe("GitHub App JWT and PEM handling", () => {
  beforeEach(() => {
    configureGithubApp();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("normalizes escaped single-line PEM values", () => {
    const escaped = privateKey.replace(/\n/g, "\\n");
    expect(escaped).toContain("\\n");
    expect(normalizeGithubAppPrivateKey(escaped)).toBe(privateKey.trim());
    expect(normalizeGithubAppPrivateKey(`"${escaped}"`)).toBe(privateKey.trim());
  });

  it("signs an RS256 JWT with GitHub App claims", () => {
    const now = 1_700_000_000;
    const jwt = createGithubAppJwt(now);
    const decoded = decodeJwt(jwt);
    expect(decoded.header).toEqual({ alg: "RS256", typ: "JWT" });
    expect(decoded.payload).toEqual({
      iat: now - 60,
      exp: now + 540,
      iss: "123456",
    });
    const verifier = createVerify("RSA-SHA256");
    verifier.update(decoded.signingInput);
    verifier.end();
    expect(verifier.verify(publicKey, Buffer.from(decoded.signature, "base64url"))).toBe(
      true,
    );
  });

  it("signs JWTs from \\n-escaped private keys", () => {
    configureGithubApp(privateKey.replace(/\n/g, "\\n"));
    const jwt = createGithubAppJwt(1_700_000_100);
    expect(jwt.split(".")).toHaveLength(3);
  });

  it("reports configuration only when id, key, slug, and OAuth credentials are present", () => {
    expect(isGitHubAppConfigured()).toBe(true);
    delete process.env.GITHUB_APP_SLUG;
    expect(isGitHubAppConfigured()).toBe(false);
    configureGithubApp();
    delete process.env.GITHUB_APP_CLIENT_SECRET;
    expect(isGitHubAppConfigured()).toBe(false);
  });
});

describe("GitHub App CSRF state", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("accepts a matching signed state for the same user", () => {
    const state = createGithubInstallState("tester", 1_700_000_000_000);
    expect(
      verifyGithubInstallState({
        state,
        cookieState: state,
        userId: "tester",
        now: 1_700_000_000_000,
      }),
    ).toBe(true);
  });

  it("rejects mismatched cookies, users, expiry, and tampering", () => {
    const state = createGithubInstallState("tester", 1_700_000_000_000);
    expect(
      verifyGithubInstallState({
        state,
        cookieState: `${state}x`,
        userId: "tester",
        now: 1_700_000_000_000,
      }),
    ).toBe(false);
    expect(
      verifyGithubInstallState({
        state,
        cookieState: state,
        userId: "other",
        now: 1_700_000_000_000,
      }),
    ).toBe(false);
    expect(
      verifyGithubInstallState({
        state,
        cookieState: state,
        userId: "tester",
        now: 1_700_000_000_000 + 11 * 60 * 1000,
      }),
    ).toBe(false);
    expect(
      verifyGithubInstallState({
        state: `${state}tamper`,
        cookieState: `${state}tamper`,
        userId: "tester",
        now: 1_700_000_000_000,
      }),
    ).toBe(false);
  });
});

describe("single-repo token minting", () => {
  beforeEach(() => {
    configureGithubApp();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("requests a 1-hour token scoped to one repository with minimal permissions", async () => {
    const calls: Array<{ url: string; body: unknown; authorization: string }> = [];
    const fetchFn = (async (url, init) => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: String(url),
        body: init?.body ? JSON.parse(String(init.body)) : null,
        authorization: headers.get("authorization") ?? "",
      });
      return new Response(JSON.stringify({ token: "ghs_should_not_leak_in_errors" }), {
        status: 201,
      });
    }) as typeof fetch;

    const token = await mintRepoInstallationToken({
      installationId: "99",
      owner: "acme",
      repo: "sensitive-app",
      fetchFn,
    });
    expect(token).toBe("ghs_should_not_leak_in_errors");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(
      "https://api.github.com/app/installations/99/access_tokens",
    );
    expect(calls[0]?.body).toEqual({
      repositories: ["sensitive-app"],
      permissions: { contents: "write", pull_requests: "write" },
    });
    expect(calls[0]?.authorization.startsWith("Bearer ")).toBe(true);
  });

  it("does not include minted tokens in minting errors", async () => {
    const fetchFn = (async () =>
      new Response(JSON.stringify({ token: "ghs_secret_token_value", message: "nope" }), {
        status: 403,
      })) as typeof fetch;

    await expect(
      mintRepoInstallationToken({
        installationId: "99",
        owner: "acme",
        repo: "sensitive-app",
        fetchFn,
      }),
    ).rejects.toThrow(/could not be minted/);

    try {
      await mintRepoInstallationToken({
        installationId: "99",
        owner: "acme",
        repo: "sensitive-app",
        fetchFn,
      });
    } catch (error) {
      expect(String(error)).not.toContain("ghs_secret_token_value");
    }
  });

  it("lists installation repositories with a metadata-read token", async () => {
    const bodies: unknown[] = [];
    const fetchFn = (async (url, init) => {
      if (String(url).includes("/access_tokens")) {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ token: "ghs_metadata_token" }), {
          status: 201,
        });
      }
      expect(String(url)).toContain("/installation/repositories");
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer ghs_metadata_token",
      );
      return new Response(
        JSON.stringify({
          repositories: [
            { full_name: "acme/sensitive-app", private: true },
            { full_name: "bad name/repo", private: false },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const repos = await listInstallationRepos("99", fetchFn);
    expect(bodies).toEqual([{ permissions: { metadata: "read" } }]);
    expect(repos).toEqual([
      {
        fullName: "acme/sensitive-app",
        owner: "acme",
        repo: "sensitive-app",
        private: true,
        installationId: "99",
        canPush: false,
      },
    ]);
  });
});

describe("sandbox token resolution", () => {
  beforeEach(async () => {
    restoreEnv();
    configureGithubApp();
    await resetDbForTests();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("refuses the default-repo PAT when the user has no linked GitHub identity", async () => {
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_APP_PRIVATE_KEY;
    delete process.env.GITHUB_APP_SLUG;
    process.env.GITHUB_TOKEN = "ghp_default_repo_pat";

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
        fetchFn: (async () => {
          throw new Error("PAT fallback must not skip membership checks");
        }) as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "acme",
        repo: "sensitive-app",
      }),
    ).resolves.toBeNull();
  });

  it("returns the default-repo PAT only after a live collaborator write check", async () => {
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_APP_PRIVATE_KEY;
    delete process.env.GITHUB_APP_SLUG;
    process.env.GITHUB_TOKEN = "ghp_default_repo_pat";
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "devjiwonchoi",
      accountType: "User",
      allowedRepos: ["devjiwonchoi/busyboy-alpha"],
      writableRepos: ["devjiwonchoi/busyboy-alpha"],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const fetchFn = (async (url, init) => {
      const href = String(url);
      expect(href).toContain("/repos/devjiwonchoi/busyboy-alpha/collaborators/octocat/permission");
      expect(new Headers(init?.headers).get("authorization")).toBe(
        "Bearer ghp_default_repo_pat",
      );
      return githubPermissionResponse({ permission: "write" });
    }) as typeof fetch;

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
        fetchFn,
      }),
    ).resolves.toBe("ghp_default_repo_pat");
  });

  it("fails closed when the default-repo PAT user only has read permission", async () => {
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_APP_PRIVATE_KEY;
    delete process.env.GITHUB_APP_SLUG;
    process.env.GITHUB_TOKEN = "ghp_default_repo_pat";
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "devjiwonchoi",
      accountType: "User",
      allowedRepos: ["devjiwonchoi/busyboy-alpha"],
      writableRepos: ["devjiwonchoi/busyboy-alpha"],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
        fetchFn: (async () => githubPermissionResponse({ permission: "read" })) as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("mints a single-repo installation token when the user authorized that repo", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "acme",
      accountType: "Organization",
      allowedRepos: ["acme/sensitive-app"],
      writableRepos: ["acme/sensitive-app"],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const mintedBodies: unknown[] = [];
    const fetchFn = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          repositories?: string[];
          permissions?: Record<string, string>;
        };
        mintedBodies.push(body);
        const token =
          body.permissions?.contents === "write" ? "ghs_repo_scoped" : "ghs_repo_read";
        return new Response(JSON.stringify({ token }), { status: 201 });
      }
      if (href.includes("/collaborators/octocat/permission")) {
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer ghs_repo_read");
        return githubPermissionResponse({ permission: "write" });
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "acme",
        repo: "sensitive-app",
        fetchFn,
      }),
    ).resolves.toBe("ghs_repo_scoped");

    expect(mintedBodies).toEqual([
      {
        repositories: ["sensitive-app"],
        permissions: { metadata: "read", contents: "read" },
      },
      {
        repositories: ["sensitive-app"],
        permissions: { contents: "write", pull_requests: "write" },
      },
    ]);
  });

  it("rejects minting a write token for a repo outside the user's allowlist", async () => {
    process.env.GITHUB_TOKEN = "ghp_default_repo_pat";
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/allowed-repo"],
      writableRepos: ["org/allowed-repo"],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const fetchFn = (async (url) => {
      throw new Error(`write token must not be minted for unauthorized repos: ${String(url)}`);
    }) as typeof fetch;

    await expect(
      resolveRepoAccessForUser({
        userId: "tester",
        owner: "org",
        repo: "secret-repo",
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      mintInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "secret-repo",
        fetchFn,
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "org",
        repo: "secret-repo",
        fetchFn,
      }),
    ).rejects.toMatchObject({
      status: 403,
      message:
        "GitHub write access for org/secret-repo is not available: GitHub repository is not authorized for this user",
    });
  });

  it("treats an empty allowed_repos list as zero authorized repositories", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: [],
      writableRepos: [],
    });

    await expect(
      mintInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "allowed-repo",
        fetchFn: (async () => {
          throw new Error("empty allowlist must not mint");
        }) as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("rejects owner/repo values that fail the allowlist", async () => {
    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "acme/evil",
        repo: "sensitive-app",
      }),
    ).rejects.toThrow(/owner\/repo/);
  });
});

describe("GitHub API routes", () => {
  beforeEach(async () => {
    restoreEnv();
    await resetDbForTests();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("returns 401 for unauthenticated GitHub routes", async () => {
    expect((await getStatus(new Request("http://localhost/api/github/status"))).status).toBe(
      401,
    );
    expect((await getRepos(new Request("http://localhost/api/github/repos"))).status).toBe(
      401,
    );
    expect((await getInstall(new Request("http://localhost/api/github/install"))).status).toBe(
      401,
    );
    expect(
      (await getCallback(new Request("http://localhost/api/github/callback"))).status,
    ).toBe(401);
    expect(
      (
        await deleteInstallation(
          new Request("http://localhost/api/github/installations/42", { method: "DELETE" }),
          { params: Promise.resolve({ installationId: "42" }) },
        )
      ).status,
    ).toBe(401);
  });

  it("returns status without GitHub App credentials", async () => {
    const response = await getStatus(
      authedRequest("http://localhost/api/github/status"),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      configured: false,
      installations: [],
      fallbackPatConfigured: false,
    });
  });

  it("returns linked installation repo counts without secrets", async () => {
    configureGithubApp();
    process.env.GITHUB_TOKEN = "ghp_should_never_leak";
    await createScopedDb("tester").upsertGithubInstallation({
      installationId: "42",
      accountLogin: "acme",
      accountType: "Organization",
      allowedRepos: ["acme/app", "acme/docs"],
      writableRepos: ["acme/app"],
    });

    const response = await getStatus(
      authedRequest("http://localhost/api/github/status"),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      configured: boolean;
      fallbackPatConfigured: boolean;
      installations: Array<{
        installationId: string;
        accountLogin: string;
        allowedRepoCount: number;
        writableRepoCount: number;
      }>;
    };
    expect(body.configured).toBe(true);
    expect(body.fallbackPatConfigured).toBe(true);
    expect(body.installations).toEqual([
      expect.objectContaining({
        installationId: "42",
        accountLogin: "acme",
        allowedRepoCount: 2,
        writableRepoCount: 1,
      }),
    ]);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("ghp_should_never_leak");
    expect(serialized).not.toContain("busyboy-client-secret");
    expect(serialized).not.toContain("acme/app");
  });

  it("returns 503 from install when the GitHub App is not configured", async () => {
    const response = await getInstall(
      authedRequest("http://localhost/api/github/install"),
    );
    expect(response.status).toBe(503);
  });

  it("redirects install to GitHub with a signed state cookie", async () => {
    configureGithubApp();
    const response = await getInstall(
      authedRequest("http://localhost/api/github/install"),
    );
    expect(response.status).toBe(302);
    const location = response.headers.get("location") ?? "";
    expect(location.startsWith("https://github.com/apps/busyboy-alpha/installations/new?state=")).toBe(
      true,
    );
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${GITHUB_INSTALL_STATE_COOKIE}=`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("lists the default repo when falling back to a PAT", async () => {
    process.env.GITHUB_TOKEN = "ghp_default_repo_pat";
    const response = await getRepos(authedRequest("http://localhost/api/github/repos"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      repos: Array<{ fullName: string; installationId: string | null }>;
    };
    expect(body.repos).toEqual([
      expect.objectContaining({
        fullName: "devjiwonchoi/busyboy-alpha",
        installationId: null,
      }),
    ]);
    expect(JSON.stringify(body)).not.toContain("ghp_default_repo_pat");
  });

  it("unlinks only the current user's installation", async () => {
    const alice = createScopedDb("tester");
    const bob = createScopedDb("other");
    await alice.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "acme",
      accountType: "Organization",
    });
    await bob.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "acme",
      accountType: "Organization",
    });

    const stolen = await deleteInstallation(
      authedRequest("http://localhost/api/github/installations/42", {
        method: "DELETE",
        userId: "other",
      }),
      { params: Promise.resolve({ installationId: "42" }) },
    );
    expect(stolen.status).toBe(200);
    expect(await alice.getGithubInstallation("42")).not.toBeNull();
    expect(await bob.getGithubInstallation("42")).toBeNull();
  });
});

describe("GitHub callback installation ownership", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    restoreEnv();
    configureGithubApp();
    await resetDbForTests();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    restoreEnv();
  });

  async function startInstall() {
    const response = await getInstall(authedRequest("http://localhost/api/github/install"));
    expect(response.status).toBe(302);
    const location = response.headers.get("location") ?? "";
    const state = new URL(location).searchParams.get("state") ?? "";
    const cookie = response.headers.get("set-cookie") ?? "";
    const match = cookie.match(new RegExp(`${GITHUB_INSTALL_STATE_COOKIE}=([^;]+)`));
    return {
      state,
      cookie: `${GITHUB_INSTALL_STATE_COOKIE}=${match?.[1] ?? ""}`,
    };
  }

  function callbackRequest(input: {
    state: string;
    cookie: string;
    installationId?: string;
    code?: string;
  }) {
    const url = new URL("http://localhost/api/github/callback");
    url.searchParams.set("state", input.state);
    if (input.installationId) url.searchParams.set("installation_id", input.installationId);
    if (input.code) url.searchParams.set("code", input.code);
    return authedRequest(url.toString(), {
      headers: { cookie: input.cookie },
    });
  }

  it("rejects a callback that is missing the OAuth code and does not save", async () => {
    const { state, cookie } = await startInstall();
    const response = await getCallback(
      callbackRequest({ state, cookie, installationId: "99" }),
    );
    expect(response.status).toBe(400);
    expect(await createScopedDb("tester").getGithubInstallation("99")).toBeNull();
  });

  it("rejects claiming an installation that is not in the caller's GitHub installations", async () => {
    const { state, cookie } = await startInstall();
    globalThis.fetch = (async (url) => {
      const href = String(url);
      if (href === "https://github.com/login/oauth/access_token") {
        return new Response(JSON.stringify({ access_token: "ghu_user_token_value" }), {
          status: 200,
        });
      }
      if (href.includes("/user/installations/") && href.includes("/repositories")) {
        throw new Error("unauthorized installation must not enumerate repositories");
      }
      if (href.startsWith("https://api.github.com/user/installations")) {
        return new Response(JSON.stringify({ installations: [{ id: 7 }] }), {
          status: 200,
        });
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    const response = await getCallback(
      callbackRequest({
        state,
        cookie,
        installationId: "99",
        code: "oauth-code",
      }),
    );
    expect(response.status).toBe(403);
    expect(await createScopedDb("tester").getGithubInstallation("99")).toBeNull();
    expect(JSON.stringify(await response.json())).not.toContain("ghu_user_token_value");
  });

  it("saves the installation when state, code, and caller ownership all match", async () => {
    const { state, cookie } = await startInstall();
    globalThis.fetch = (async (url, init) => {
      const href = String(url);
      const authorization = new Headers(init?.headers).get("authorization") ?? "";
      if (href === "https://github.com/login/oauth/access_token") {
        const body = JSON.parse(String(init?.body)) as {
          client_id?: string;
          client_secret?: string;
          code?: string;
          redirect_uri?: string;
        };
        expect(body).toMatchObject({
          client_id: "Iv1.busyboyclient",
          client_secret: "busyboy-client-secret",
          code: "oauth-code",
          redirect_uri: "http://localhost/api/github/callback",
        });
        return new Response(JSON.stringify({ access_token: "ghu_user_token_value" }), {
          status: 200,
        });
      }
      if (href.includes("/user/installations/99/repositories")) {
        expect(authorization).toBe("Bearer ghu_user_token_value");
        return new Response(
          JSON.stringify({
            repositories: [
              {
                full_name: "Org/Allowed-Repo",
                private: true,
                permissions: { pull: true, push: true },
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (href.startsWith("https://api.github.com/user/installations")) {
        expect(authorization).toBe("Bearer ghu_user_token_value");
        return new Response(JSON.stringify({ installations: [{ id: 99 }] }), {
          status: 200,
        });
      }
      if (href === "https://api.github.com/user") {
        expect(authorization).toBe("Bearer ghu_user_token_value");
        return new Response(JSON.stringify(LINKED_GITHUB_USER), { status: 200 });
      }
      if (href === "https://api.github.com/app/installations/99") {
        return new Response(
          JSON.stringify({
            id: 99,
            account: { login: "org", type: "Organization" },
          }),
          { status: 200 },
        );
      }
      if (href.includes("/installation/repositories") || href.includes("/access_tokens")) {
        throw new Error("callback must not use an installation-wide repository listing");
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    const response = await getCallback(
      callbackRequest({
        state,
        cookie,
        installationId: "99",
        code: "oauth-code",
      }),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://localhost/");
    const saved = await createScopedDb("tester").getGithubInstallation("99");
    expect(saved).toMatchObject({
      installationId: "99",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/allowed-repo"],
      writableRepos: ["org/allowed-repo"],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });
    expect(saved?.allowedRepos).not.toContain("org/secret-repo");
    expect(response.headers.get("set-cookie") ?? "").not.toContain("ghu_user_token_value");
  });

  it("persists only repositories the GitHub user can access in the installation", async () => {
    const { state, cookie } = await startInstall();
    const requested: string[] = [];
    globalThis.fetch = (async (url, init) => {
      const href = String(url);
      const authorization = new Headers(init?.headers).get("authorization") ?? "";
      requested.push(href);
      if (href === "https://github.com/login/oauth/access_token") {
        return new Response(JSON.stringify({ access_token: "ghu_user_token_value" }), {
          status: 200,
        });
      }
      if (href.includes("/user/installations/99/repositories")) {
        expect(authorization).toBe("Bearer ghu_user_token_value");
        return new Response(
          JSON.stringify({
            repositories: [
              {
                full_name: "org/allowed-repo",
                private: true,
                permissions: { pull: true, push: true },
              },
              {
                full_name: "org/read-only-repo",
                private: true,
                permissions: { pull: true, push: false },
              },
              {
                full_name: "org/unknown-perm-repo",
                private: true,
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (href === "https://api.github.com/user") {
        expect(authorization).toBe("Bearer ghu_user_token_value");
        return new Response(JSON.stringify(LINKED_GITHUB_USER), { status: 200 });
      }
      if (href.startsWith("https://api.github.com/user/installations")) {
        return new Response(JSON.stringify({ installations: [{ id: 99 }] }), {
          status: 200,
        });
      }
      if (href === "https://api.github.com/app/installations/99") {
        return new Response(
          JSON.stringify({
            id: 99,
            account: { login: "org", type: "Organization" },
          }),
          { status: 200 },
        );
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    const response = await getCallback(
      callbackRequest({
        state,
        cookie,
        installationId: "99",
        code: "oauth-code",
      }),
    );
    expect(response.status).toBe(302);
    expect(requested.some((href) => href.includes("/user/installations/99/repositories"))).toBe(
      true,
    );
    expect(requested).toContain("https://api.github.com/user");
    const saved = await createScopedDb("tester").getGithubInstallation("99");
    expect(saved?.allowedRepos).toEqual([
      "org/allowed-repo",
      "org/read-only-repo",
      "org/unknown-perm-repo",
    ]);
    expect(saved?.writableRepos).toEqual(["org/allowed-repo"]);
    expect(saved?.writableRepos).not.toContain("org/read-only-repo");
    expect(saved?.writableRepos).not.toContain("org/unknown-perm-repo");
    expect(saved?.allowedRepos).not.toContain("org/secret-repo");
    expect(saved?.githubUserId).toBe(LINKED_GITHUB_USER.id);
    expect(saved?.githubUserLogin).toBe(LINKED_GITHUB_USER.login);
  });
});

describe("per-user GitHub repository scope", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    restoreEnv();
    configureGithubApp();
    await resetDbForTests();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    restoreEnv();
  });

  it("lists only the caller's persisted repositories and never other installation repos", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/allowed-repo", "org/read-only-repo"],
      writableRepos: ["org/allowed-repo"],
    });

    globalThis.fetch = (async (url) => {
      throw new Error(
        `GET /api/github/repos must not list installation-wide repositories: ${String(url)}`,
      );
    }) as typeof fetch;

    const response = await getRepos(authedRequest("http://localhost/api/github/repos"));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      repos: Array<{ fullName: string; canPush: boolean }>;
    };
    expect(body.repos.map((repo) => repo.fullName.toLowerCase())).toEqual([
      "org/allowed-repo",
      "org/read-only-repo",
    ]);
    expect(body.repos).toEqual([
      expect.objectContaining({ fullName: "org/allowed-repo", canPush: true }),
      expect.objectContaining({ fullName: "org/read-only-repo", canPush: false }),
    ]);
    expect(JSON.stringify(body)).not.toContain("org/secret-repo");
  });

  it("returns no repositories when the persisted allowlist is empty", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: [],
    });

    globalThis.fetch = (async (url) => {
      throw new Error(`empty allowlist must not fall back to installation repos: ${String(url)}`);
    }) as typeof fetch;

    const response = await getRepos(authedRequest("http://localhost/api/github/repos"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ repos: [] });
  });

  it("paginates the caller's installation repositories with the user OAuth token", async () => {
    const pages: string[] = [];
    const fetchFn = (async (url, init) => {
      const href = String(url);
      pages.push(href);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer ghu_user_token_value");
      if (new URL(href).searchParams.get("page") === "1") {
        return new Response(
          JSON.stringify({
            repositories: Array.from({ length: 100 }, (_, index) => ({
              full_name: `org/repo-${index}`,
            })),
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          repositories: [{ full_name: "org/allowed-repo" }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const repos = await listUserInstallationRepos("ghu_user_token_value", "99", fetchFn);
    expect(pages[0]).toContain("/user/installations/99/repositories?per_page=100&page=1");
    expect(pages[1]).toContain("page=2");
    expect(repos.allowedRepos).toContain("org/allowed-repo");
    expect(repos.allowedRepos).toHaveLength(101);
    expect(repos.writableRepos).toEqual([]);
  });

  it("rejects write-token minting for a readable repo without push permission", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/read-only-repo", "org/writable-repo"],
      writableRepos: ["org/writable-repo"],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const fetchFn = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          repositories?: string[];
          permissions?: Record<string, string>;
        };
        expect(body.repositories).toEqual(["writable-repo"]);
        const token =
          body.permissions?.contents === "write" ? "ghs_repo_scoped" : "ghs_repo_read";
        return new Response(JSON.stringify({ token }), { status: 201 });
      }
      if (href.includes("/collaborators/octocat/permission")) {
        return githubPermissionResponse({ permission: "admin" });
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    await expect(
      mintInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "read-only-repo",
        fetchFn,
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "org",
        repo: "read-only-repo",
        fetchFn,
      }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      mintInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "writable-repo",
        fetchFn,
      }),
    ).resolves.toBe("ghs_repo_scoped");
  });

  it("treats an empty writable_repos list as zero writable repositories", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/read-only-repo"],
      writableRepos: [],
    });

    await expect(
      mintInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "read-only-repo",
        fetchFn: (async () => {
          throw new Error("empty writable_repos must not mint");
        }) as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("fails closed when a linked installation is missing GitHub user identity", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/writable-repo"],
      writableRepos: ["org/writable-repo"],
    });

    await expect(
      mintInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "writable-repo",
        fetchFn: (async () => {
          throw new Error("missing GitHub identity must not mint");
        }) as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it.each([
    {
      name: "read",
      response: () => githubPermissionResponse({ permission: "read" }),
      removeAllowed: false,
    },
    {
      name: "none",
      response: () => githubPermissionResponse({ permission: "none" }),
      removeAllowed: true,
    },
    {
      name: "404",
      response: () => new Response(JSON.stringify({ message: "Not Found" }), { status: 404 }),
      removeAllowed: true,
    },
    {
      name: "mismatched user id",
      response: () => githubPermissionResponse({ permission: "write", userId: 9999 }),
      removeAllowed: false,
    },
  ])(
    "rejects write-token minting and prunes stale grants when live permission is $name",
    async ({ response, removeAllowed }) => {
      const db = createScopedDb("tester");
      await db.upsertGithubInstallation({
        installationId: "42",
        accountLogin: "org",
        accountType: "Organization",
        allowedRepos: ["org/writable-repo"],
        writableRepos: ["org/writable-repo"],
        githubUserId: LINKED_GITHUB_USER.id,
        githubUserLogin: LINKED_GITHUB_USER.login,
      });

      const mintedWrite = { value: false };
      const fetchFn = (async (url, init) => {
        const href = String(url);
        if (href.includes("/access_tokens")) {
          const body = JSON.parse(String(init?.body)) as {
            permissions?: Record<string, string>;
          };
          if (body.permissions?.contents === "write") {
            mintedWrite.value = true;
            throw new Error("revoked access must not mint a write token");
          }
          return new Response(JSON.stringify({ token: "ghs_repo_read" }), { status: 201 });
        }
        if (href.includes("/collaborators/octocat/permission")) {
          return response();
        }
        throw new Error(`unexpected fetch ${href}`);
      }) as typeof fetch;

      await expect(
        mintInstallationTokenForRepo({
          userId: "tester",
          owner: "org",
          repo: "writable-repo",
          fetchFn,
        }),
      ).rejects.toMatchObject({ status: 403 });
      expect(mintedWrite.value).toBe(false);

      const saved = await db.getGithubInstallation("42");
      expect(saved?.writableRepos).toEqual([]);
      expect(saved?.allowedRepos).toEqual(removeAllowed ? [] : ["org/writable-repo"]);
    },
  );

  it("mints a read token only after a live read-permission check", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/readable-repo"],
      writableRepos: [],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const fetchFn = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          permissions?: Record<string, string>;
        };
        if (body.permissions?.pull_requests === "read") {
          return new Response(JSON.stringify({ token: "ghs_repo_read_tools" }), {
            status: 201,
          });
        }
        return new Response(JSON.stringify({ token: "ghs_repo_read" }), { status: 201 });
      }
      if (href.includes("/collaborators/octocat/permission")) {
        return githubPermissionResponse({ permission: "read" });
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    await expect(
      mintReadInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "readable-repo",
        fetchFn,
      }),
    ).resolves.toBe("ghs_repo_read_tools");
  });

  it("rejects read-token minting when live permission is none", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/readable-repo"],
      writableRepos: [],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const mintedReadTools = { value: false };
    const fetchFn = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          permissions?: Record<string, string>;
        };
        if (body.permissions?.pull_requests === "read") {
          mintedReadTools.value = true;
          throw new Error("revoked access must not mint a read token");
        }
        return new Response(JSON.stringify({ token: "ghs_repo_read" }), { status: 201 });
      }
      if (href.includes("/collaborators/octocat/permission")) {
        return githubPermissionResponse({ permission: "none" });
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    await expect(
      mintReadInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "readable-repo",
        fetchFn,
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(mintedReadTools.value).toBe(false);
    const saved = await db.getGithubInstallation("42");
    expect(saved?.allowedRepos).toEqual([]);
  });
});

describe("read-only installation tokens", () => {
  beforeEach(async () => {
    restoreEnv();
    configureGithubApp();
    await resetDbForTests();
  });

  afterEach(() => {
    restoreEnv();
  });

  it("mints a contents:read token for an allowed read-only repository", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/read-only-repo"],
      writableRepos: [],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const fetchFn = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          repositories?: string[];
          permissions?: Record<string, string>;
        };
        expect(body.repositories).toEqual(["read-only-repo"]);
        expect(body.permissions).toEqual({ metadata: "read", contents: "read" });
        return new Response(JSON.stringify({ token: "ghs_repo_read" }), { status: 201 });
      }
      if (href.includes("/collaborators/octocat/permission")) {
        return githubPermissionResponse({ permission: "read" });
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    await expect(
      mintReadTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "read-only-repo",
        fetchFn,
      }),
    ).resolves.toBe("ghs_repo_read");

    await expect(
      mintInstallationTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "read-only-repo",
        fetchFn,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("refuses a read token for a repository outside allowedRepos", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/read-only-repo"],
      writableRepos: [],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    await expect(
      mintReadTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "other-repo",
        fetchFn: (async () => {
          throw new Error("disallowed repo must not mint");
        }) as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("refuses PAT fallback for code search and mints a repo-scoped installation token", async () => {
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_APP_PRIVATE_KEY;
    delete process.env.GITHUB_APP_SLUG;
    process.env.GITHUB_TOKEN = "ghp_broad_server_pat";
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "devjiwonchoi",
      accountType: "User",
      allowedRepos: ["devjiwonchoi/busyboy-alpha"],
      writableRepos: [],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    await expect(
      resolveAgentGithubSearchToken({
        userId: "tester",
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
        fetchFn: (async (url) => {
          throw new Error(`PAT search token must not be resolved: ${String(url)}`);
        }) as typeof fetch,
      }),
    ).rejects.toMatchObject({ status: 403 });

    configureGithubApp();
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/read-only-repo"],
      writableRepos: [],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const fetchFn = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          repositories?: string[];
          permissions?: Record<string, string>;
        };
        expect(body.repositories).toEqual(["read-only-repo"]);
        expect(body.permissions).toEqual({ metadata: "read", contents: "read" });
        return new Response(JSON.stringify({ token: "ghs_repo_read" }), { status: 201 });
      }
      if (href.includes("/collaborators/octocat/permission")) {
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer ghs_repo_read");
        return githubPermissionResponse({ permission: "read" });
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    await expect(
      resolveAgentGithubSearchToken({
        userId: "tester",
        owner: "org",
        repo: "read-only-repo",
        fetchFn,
      }),
    ).resolves.toBe("ghs_repo_read");
  });

  it("refuses a read token when live permission is none", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "org",
      accountType: "Organization",
      allowedRepos: ["org/read-only-repo"],
      writableRepos: [],
      githubUserId: LINKED_GITHUB_USER.id,
      githubUserLogin: LINKED_GITHUB_USER.login,
    });

    const fetchFn = (async (url, init) => {
      const href = String(url);
      if (href.includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          permissions?: Record<string, string>;
        };
        expect(body.permissions?.contents).toBe("read");
        return new Response(JSON.stringify({ token: "ghs_repo_read" }), { status: 201 });
      }
      if (href.includes("/collaborators/octocat/permission")) {
        return githubPermissionResponse({ permission: "none" });
      }
      throw new Error(`unexpected fetch ${href}`);
    }) as typeof fetch;

    await expect(
      mintReadTokenForRepo({
        userId: "tester",
        owner: "org",
        repo: "read-only-repo",
        fetchFn,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
});
