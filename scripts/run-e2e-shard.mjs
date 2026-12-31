import { spawnSync } from "node:child_process";
import path from "node:path";
import { assignByDuration, readJson } from "./shard-assign.mjs";
import { listE2eTests } from "./list-e2e-tests.mjs";

const shard = Number(process.argv[2]);
const total = Number(process.argv[3] ?? 4);
if (!Number.isInteger(shard) || shard < 1 || shard > total) {
  console.error("Usage: node scripts/run-e2e-shard.mjs <shard> <total>");
  process.exit(1);
}

const tests = listE2eTests("mobile");
const durations = readJson(path.resolve("scripts/durations/e2e.json"), {});
const keyed = tests.map((test) => test.key);
const shards = assignByDuration(keyed, total, durations);
const selectedKeys = new Set(shards[shard - 1]?.items ?? []);
const selected = tests.filter((test) => selectedKeys.has(test.key));

const assigned = new Set(shards.flatMap((entry) => entry.items));
if (assigned.size !== tests.length || selected.length === 0) {
  console.error("E2E shard assignment dropped tests or produced an empty shard");
  process.exit(1);
}

console.log(
  `E2E mobile shard ${shard}/${total}: ${selected.length} tests, estimated ${Math.round(shards[shard - 1].durationMs)}ms`,
);
for (const test of selected) console.log(`  ${test.arg} ${test.title}`);

const result = spawnSync(
  "pnpm",
  ["exec", "playwright", "test", ...selected.map((test) => test.arg)],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      PLAYWRIGHT_SUITE: "mobile",
      PLAYWRIGHT_SHARD: String(shard),
    },
  },
);
process.exit(result.status ?? 1);
