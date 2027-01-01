import { spawnSync } from "node:child_process";
import path from "node:path";
import { assignByDuration, readJson } from "./shard-assign.mjs";
import { listUnitFiles } from "./unit-files.mjs";

const shard = Number(process.argv[2]);
const total = Number(process.argv[3] ?? 4);
if (!Number.isInteger(shard) || shard < 1 || shard > total) {
  console.error("Usage: node scripts/run-unit-shard.mjs <shard> <total>");
  process.exit(1);
}

const selection = spawnSync("node", ["scripts/select-unit-tests.mjs"], {
  encoding: "utf8",
  env: process.env,
});
if (selection.status !== 0) {
  console.error(selection.stderr || "unit test selection failed");
  process.exit(1);
}
const selectionMode = (selection.stdout || "").trim();
const files = listUnitFiles();
const durations = readJson(path.resolve("scripts/durations/unit.json"), {});
const shards = assignByDuration(files, total, durations);
const selected = shards[shard - 1]?.items ?? [];
if (selected.length === 0) {
  console.error(`Unit shard ${shard}/${total} has no files`);
  process.exit(1);
}

const assigned = new Set(shards.flatMap((entry) => entry.items));
if (assigned.size !== files.length) {
  console.error("Unit shard assignment dropped or duplicated files");
  process.exit(1);
}

console.log(
  `Unit shard ${shard}/${total}: ${selected.length} files, estimated ${Math.round(shards[shard - 1].durationMs)}ms`,
);
for (const file of selected) console.log(`  ${file}`);

const vitestArgs = ["exec", "vitest", "run", ...selected];
if (selectionMode.startsWith("changed:")) {
  const base = selectionMode.slice("changed:".length);
  console.log(`Unit shard ${shard}/${total}: PR selection against ${base}`);
  vitestArgs.push("--changed", base, "--passWithNoTests");
}

const result = spawnSync("pnpm", vitestArgs, {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
