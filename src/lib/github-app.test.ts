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
  mintRepoInstallationToken,
  normalizeGithubAppPrivateKey,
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

  it("falls back to the PAT only for the default repository", async () => {
    delete process.env.GITHUB_APP_ID;
    delete process.env.GITHUB_APP_PRIVATE_KEY;
    delete process.env.GITHUB_APP_SLUG;
    process.env.GITHUB_TOKEN = "ghp_default_repo_pat";

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "devjiwonchoi",
        repo: "busyboy-alpha",
      }),
    ).resolves.toBe("ghp_default_repo_pat");

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "acme",
        repo: "sensitive-app",
      }),
    ).resolves.toBeNull();
  });

  it("mints a single-repo installation token when the user authorized that repo", async () => {
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "acme",
      accountType: "Organization",
    });

    const mintedBodies: unknown[] = [];
    const fetchFn = (async (url, init) => {
      if (String(url).includes("/access_tokens")) {
        const body = JSON.parse(String(init?.body)) as {
          repositories?: string[];
          permissions?: Record<string, string>;
        };
        mintedBodies.push(body);
        const token = body.repositories ? "ghs_repo_scoped" : "ghs_metadata";
        return new Response(JSON.stringify({ token }), { status: 201 });
      }
      return new Response(
        JSON.stringify({
          repositories: [{ full_name: "acme/sensitive-app", private: true }],
        }),
        { status: 200 },
      );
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
      { permissions: { metadata: "read" } },
      {
        repositories: ["sensitive-app"],
        permissions: { contents: "write", pull_requests: "write" },
      },
    ]);
  });

  it("does not use a PAT for a non-default repo missing from installations", async () => {
    process.env.GITHUB_TOKEN = "ghp_default_repo_pat";
    const db = createScopedDb("tester");
    await db.upsertGithubInstallation({
      installationId: "42",
      accountLogin: "acme",
      accountType: "Organization",
    });

    const fetchFn = (async (url) => {
      if (String(url).includes("/access_tokens")) {
        return new Response(JSON.stringify({ token: "ghs_metadata" }), { status: 201 });
      }
      return new Response(
        JSON.stringify({
          repositories: [{ full_name: "acme/other-app", private: true }],
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    await expect(
      resolveSandboxGithubToken({
        userId: "tester",
        owner: "acme",
        repo: "sensitive-app",
        fetchFn,
      }),
    ).resolves.toBeNull();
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
      if (href.startsWith("https://api.github.com/user/installations")) {
        expect(authorization).toBe("Bearer ghu_user_token_value");
        return new Response(JSON.stringify({ installations: [{ id: 99 }] }), {
          status: 200,
        });
      }
      if (href === "https://api.github.com/app/installations/99") {
        return new Response(
          JSON.stringify({
            id: 99,
            account: { login: "acme", type: "Organization" },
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
    expect(response.headers.get("location")).toBe("http://localhost/");
    const saved = await createScopedDb("tester").getGithubInstallation("99");
    expect(saved).toMatchObject({
      installationId: "99",
      accountLogin: "acme",
      accountType: "Organization",
    });
    expect(response.headers.get("set-cookie") ?? "").not.toContain("ghu_user_token_value");
  });
});
