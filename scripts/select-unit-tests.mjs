import { spawnSync } from "node:child_process";

const FULL_RUN_PATHS = [
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^vitest\.config\.ts$/,
  /^tsconfig\.json$/,
  /^tests\/setup\.ts$/,
  /^\.github\//,
  /^scripts\//,
  /^src\/lib\/db\//,
];

function git(args) {
  const result = spawnSync("git", args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `git ${args.join(" ")} failed`);
  }
  return (result.stdout || "").trim();
}

function changedFiles(base) {
  const output = git(["diff", "--name-only", `${base}...HEAD`]);
  return output ? output.split("\n").filter(Boolean) : [];
}

const eventName = process.env.GITHUB_EVENT_NAME ?? "";
const forceFull =
  process.env.BUSYBOY_FULL_TESTS === "1" ||
  eventName === "push" ||
  eventName === "workflow_dispatch" ||
  process.env.GITHUB_REF === "refs/heads/main";

if (forceFull) {
  console.log("full");
  process.exit(0);
}

const base =
  process.env.BASE_SHA?.trim() ||
  process.env.GITHUB_BASE_SHA?.trim() ||
  "origin/main";

let files;
try {
  files = changedFiles(base);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  console.log("full");
  process.exit(0);
}

if (files.length === 0 || files.some((file) => FULL_RUN_PATHS.some((pattern) => pattern.test(file)))) {
  console.log("full");
  process.exit(0);
}

console.log(`changed:${base}`);
