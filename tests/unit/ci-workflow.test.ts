import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../..");
const workflow = fs.readFileSync(
  path.join(repoRoot, ".github/workflows/ci.yml"),
  "utf8",
);
const vitestConfig = fs.readFileSync(path.join(repoRoot, "vitest.config.ts"), "utf8");
const vitestSandboxConfig = fs.readFileSync(
  path.join(repoRoot, "vitest.sandbox.config.ts"),
  "utf8",
);
const playwrightConfig = fs.readFileSync(
  path.join(repoRoot, "playwright.config.ts"),
  "utf8",
);

describe("CI workflow credential isolation", () => {
  it("keeps Vercel secrets out of the quality job", () => {
    const quality = workflow.split("sandbox-integration:")[0] ?? "";
    expect(quality).toContain("quality:");
    expect(quality).not.toMatch(/VERCEL_OIDC_TOKEN|VERCEL_TOKEN|VERCEL_TEAM_ID|VERCEL_PROJECT_ID/);
  });

  it("keeps model API keys and live evals out of CI", () => {
    expect(workflow).not.toContain("live-gateway-web-search");
    expect(workflow).not.toContain("BUSYBOY_LIVE_GATEWAY");
    expect(workflow).not.toContain("AI_GATEWAY_API_KEY");
    expect(workflow).not.toContain("tests/integration/live-gateway-web-search.test.ts");
    expect(workflow).not.toContain("evals/");
    expect(workflow).not.toContain("eval:web-search");
  });

  it("excludes evals from unit and E2E configs", () => {
    expect(vitestConfig).toContain("evals/**");
    expect(vitestSandboxConfig).toContain("evals/**");
    expect(playwrightConfig).toContain("evals/**");
  });

  it("runs real sandbox integration only on main behind vercel-integration", () => {
    expect(workflow).toContain("sandbox-integration:");
    expect(workflow).toContain("environment: vercel-integration");
    expect(workflow).toContain(
      "github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')",
    );
    expect(workflow).toContain("pnpm test:sandbox");
    expect(workflow).toContain("sandbox-integration did not run");
    expect(workflow).toContain("/api/sandbox/npm-registry/playwright");
    expect(workflow).toContain("sandbox-integration proxy not ready");
    expect(workflow).toContain("exit 1");
    expect(workflow).not.toContain("Skipping real sandbox integration");
    expect(workflow).not.toMatch(/Skipping real sandbox integration[\s\S]*exit 0/);
  });

  it("runs pull requests without duplicate branch pushes and cancels superseded PR runs", () => {
    expect(workflow).toMatch(/push:\n\s+branches: \[main\]/);
    expect(workflow).toContain("pull_request:");
    expect(workflow).toContain("cancel-in-progress:");
    expect(workflow).toContain("github.event.pull_request.number || github.ref");
  });

  it("keeps quality as the aggregate gate over the full parallel suite", () => {
    expect(workflow).toContain("commit-identities:");
    expect(workflow).toContain("pnpm exec tsx scripts/check-commit-identities.ts");
    expect(workflow).toContain("needs: [commit-identities, static, build, unit, e2e-mobile, e2e-attachments, e2e-auth, e2e-upgrade, e2e-upgrade-from-base, e2e-visual]");
    expect(workflow).toContain("if: always()");
    expect(workflow).toContain("Require every CI job to succeed");
    expect(workflow).toContain("node scripts/run-unit-shard.mjs");
    expect(workflow).toContain("node scripts/run-e2e-shard.mjs");
    expect(workflow).toContain("PLAYWRIGHT_SUITE=attachments pnpm test:e2e");
    expect(workflow).toContain("PLAYWRIGHT_SUITE=auth pnpm test:e2e");
    expect(workflow).toContain("PLAYWRIGHT_SUITE=upgrade pnpm test:e2e");
    expect(workflow).toContain("PLAYWRIGHT_SUITE=visual pnpm test:e2e");
    expect(workflow).toContain("e2e-upgrade:");
    expect(workflow).toContain("e2e-visual:");
    expect(workflow).toContain("e2e-upgrade-from-base:");
    expect(workflow).toContain("node scripts/run-upgrade-from-base.mjs");
    expect(workflow).toContain("pnpm typecheck");
    expect(workflow).toContain("pnpm lint");
    expect(workflow).toContain("node scripts/check-theme-hex.mjs");
    expect(workflow).toContain("pnpm build");
    expect(workflow).toContain("shard: [1, 2, 3, 4, 5, 6]");
    expect(workflow).toContain("node scripts/run-e2e-shard.mjs ${{ matrix.shard }} 6");
    expect(workflow).toContain("./.github/actions/playwright");
    expect(workflow).toContain("BASE_SHA:");
  });
});
