import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ci = fs.readFileSync(path.resolve(__dirname, "../../.github/workflows/ci.yml"), "utf8");
const smoke = fs.readFileSync(
  path.resolve(__dirname, "../../.github/workflows/production-smoke.yml"),
  "utf8",
);

describe("schema upgrade guards", () => {
  it("requires the upgrade-from-base job in the quality gate with no skip", () => {
    expect(ci).toContain("e2e-upgrade-from-base:");
    expect(ci).toContain("node scripts/run-upgrade-from-base.mjs");
    expect(ci).toContain(
      "needs: [commit-identities, static, build, unit, e2e-mobile, e2e-attachments, e2e-auth, e2e-upgrade, e2e-upgrade-from-base, e2e-visual]",
    );
    expect(ci).toContain("E2E_UPGRADE_FROM_BASE");
    const job = ci.split("e2e-upgrade-from-base:")[1]?.split("quality:")[0] ?? "";
    expect(job).toContain("postgres:16");
    expect(job).toContain("fetch-depth: 0");
    expect(job).not.toMatch(/if:\s/);
    expect(job).not.toContain("continue-on-error");
  });

  it("runs production smoke after a successful production deployment and opens an issue on failure", () => {
    expect(smoke).toContain("deployment_status");
    expect(smoke).toContain("github.event.deployment_status.state == 'success'");
    expect(smoke).toContain("github.event.context == 'Vercel'");
    expect(smoke).toContain("git merge-base --is-ancestor");
    expect(smoke).toContain("steps.gate.outputs.run == 'true'");
    expect(smoke).toContain("node scripts/production-smoke.mjs");
    expect(smoke).toContain("gh issue create");
    expect(smoke).toContain("gh issue list");
    expect(smoke).toContain('--repo "$GITHUB_REPOSITORY"');
    expect(smoke).toContain("needs.smoke.result == 'failure'");
    expect(smoke).toContain("ref: main");
    expect(smoke).toContain("persist-credentials: false");
    expect(smoke).toContain("open-issue:");
    expect(smoke).not.toContain("continue-on-error");
    expect(smoke).not.toMatch(/rollback/i);

    const smokeJob = smoke.split("open-issue:")[0] ?? "";
    const issueJob = smoke.split("open-issue:")[1] ?? "";
    expect(smokeJob).toContain("contents: read");
    expect(smokeJob).not.toContain("issues: write");
    expect(smokeJob).toContain("github.event.deployment.sha");
    expect(smokeJob).toContain("github.event.sha");
    expect(issueJob).toContain("issues: write");
    expect(issueJob).not.toContain("actions/checkout");
    expect(issueJob).not.toContain("production-smoke.mjs");

    const script = fs.readFileSync(
      path.resolve(__dirname, "../../scripts/production-smoke.mjs"),
      "utf8",
    );
    expect(script).toContain("/api/auth/sign-in/email");
    expect(script).toContain("signIn.status !== 401");
    expect(script).toContain("signIn.status >= 500");
    expect(script).toContain("/api/health");
    expect(script).toContain("health.status !== 200");
    expect(script).toContain("health.status >= 500");
    expect(script).toMatch(/origin/);
  });
});
