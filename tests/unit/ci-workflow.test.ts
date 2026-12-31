import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const workflow = fs.readFileSync(
  path.resolve(__dirname, "../../.github/workflows/ci.yml"),
  "utf8",
);

describe("CI workflow credential isolation", () => {
  it("keeps Vercel secrets out of the quality job", () => {
    const quality = workflow.split("sandbox-integration:")[0] ?? "";
    expect(quality).toContain("quality:");
    expect(quality).not.toMatch(/VERCEL_OIDC_TOKEN|VERCEL_TOKEN|VERCEL_TEAM_ID|VERCEL_PROJECT_ID/);
  });

  it("runs real sandbox integration only on main behind vercel-integration", () => {
    expect(workflow).toContain("sandbox-integration:");
    expect(workflow).toContain("environment: vercel-integration");
    expect(workflow).toContain(
      "github.ref == 'refs/heads/main' && (github.event_name == 'push' || github.event_name == 'workflow_dispatch')",
    );
    expect(workflow).toContain("pnpm test:sandbox");
    expect(workflow).toContain("sandbox-integration did not run");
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
});
