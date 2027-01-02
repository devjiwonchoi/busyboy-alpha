import path from "node:path";
import { assignByDuration, readJson } from "./shard-assign.mjs";
import { listE2eTests } from "./list-e2e-tests.mjs";
import { listUnitFiles } from "./unit-files.mjs";

function assertCoverage(label, items, shardCount, durations) {
  const shards = assignByDuration(items, shardCount, durations);
  const assigned = shards.flatMap((shard) => shard.items);
  const unique = new Set(assigned);
  if (unique.size !== items.length || assigned.length !== items.length) {
    throw new Error(`${label} shard assignment is not a partition of the full suite`);
  }
  for (const item of items) {
    if (!unique.has(item)) {
      throw new Error(`${label} shard assignment dropped ${item}`);
    }
  }
  if (shards.some((shard) => shard.items.length === 0)) {
    throw new Error(`${label} produced an empty shard`);
  }
  console.log(
    `${label}: ${items.length} items across ${shardCount} shards (${shards
      .map((shard) => `${shard.items.length}/${Math.round(shard.durationMs)}ms`)
      .join(", ")})`,
  );
}

const unitFiles = listUnitFiles();
assertCoverage(
  "unit",
  unitFiles,
  4,
  readJson(path.resolve("scripts/durations/unit.json"), {}),
);

const mobile = listE2eTests("mobile").map((test) => test.key);
assertCoverage(
  "e2e-mobile",
  mobile,
  6,
  readJson(path.resolve("scripts/durations/e2e.json"), {}),
);

const attachments = listE2eTests("attachments");
const auth = listE2eTests("auth");
const upgrade = listE2eTests("upgrade");
const visual = listE2eTests("visual");
if (attachments.length === 0 || auth.length === 0 || upgrade.length === 0 || visual.length === 0) {
  throw new Error("Auth, attachments, upgrade, or visual suite listed zero tests");
}
console.log(`e2e-attachments: ${attachments.length} tests`);
console.log(`e2e-auth: ${auth.length} tests`);
console.log(`e2e-upgrade: ${upgrade.length} tests`);
console.log(`e2e-visual: ${visual.length} tests`);
