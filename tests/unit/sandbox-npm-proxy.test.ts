import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  handleSandboxNpmProxy,
  isAllowedNpmProxyHost,
} from "@/lib/agent/sandbox-npm-proxy";
import {
  SANDBOX_WORKER_NETWORK_POLICY,
  sandboxNpmProxyUrl,
} from "@/lib/agent/sandbox-security";

describe("sandbox npm download proxy", () => {
  it("forwards registry GET and HEAD and denies publish methods", async () => {
    const fetchFn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://registry.npmjs.org/playwright");
      expect(init?.method).toBe("GET");
      expect(new Headers(init?.headers).get("accept")).toBe(
        "application/vnd.npm.install-v1+json",
      );
      return new Response('{"name":"playwright"}', {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    const downloaded = await handleSandboxNpmProxy(
      new Request("https://registry.npmjs.org/playwright", {
        method: "GET",
        headers: { accept: "application/vnd.npm.install-v1+json" },
      }),
      fetchFn as typeof fetch,
    );
    expect(downloaded.status).toBe(200);
    expect(await downloaded.text()).toContain("playwright");

    for (const method of ["PUT", "POST", "PATCH", "DELETE"]) {
      const denied = await handleSandboxNpmProxy(
        new Request("https://registry.npmjs.org/playwright", {
          method,
          body: method === "DELETE" ? undefined : "private-attachment",
        }),
        fetchFn as typeof fetch,
      );
      expect(denied.status).toBe(403);
    }
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("refuses to proxy hosts outside the package registries", async () => {
    expect(isAllowedNpmProxyHost("registry.npmjs.org")).toBe(true);
    expect(isAllowedNpmProxyHost("storage.googleapis.com")).toBe(false);
    const denied = await handleSandboxNpmProxy(
      new Request("https://storage.googleapis.com/bucket/secret", { method: "GET" }),
    );
    expect(denied.status).toBe(403);
  });

  it("accepts forwarded registry paths on the proxy route", () => {
    const route = path.resolve(
      __dirname,
      "../../src/app/api/sandbox/npm-registry/[[...path]]/route.ts",
    );
    expect(fs.existsSync(route)).toBe(true);
    expect(
      fs.existsSync(
        path.resolve(__dirname, "../../src/app/api/sandbox/npm-registry/route.ts"),
      ),
    ).toBe(false);
  });

  it("keeps worker registry traffic on the download-only proxy", () => {
    expect(SANDBOX_WORKER_NETWORK_POLICY.allow["registry.npmjs.org"]).toEqual([
      { forwardURL: sandboxNpmProxyUrl() },
    ]);
    expect(JSON.stringify(SANDBOX_WORKER_NETWORK_POLICY)).not.toContain(
      "storage.googleapis.com",
    );
  });
});
