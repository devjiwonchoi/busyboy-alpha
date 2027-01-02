import { spawnSync } from "node:child_process";

const requested = process.env.PLAYWRIGHT_SUITE;
const suites =
  requested === "mobile" ||
  requested === "auth" ||
  requested === "attachments" ||
  requested === "upgrade" ||
  requested === "visual"
    ? [requested]
    : ["mobile", "attachments", "auth", "upgrade", "visual"];

for (const suite of suites) {
  const result = spawnSync("pnpm", ["exec", "playwright", "test"], {
    stdio: "inherit",
    env: { ...process.env, PLAYWRIGHT_SUITE: suite },
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
