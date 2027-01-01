import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {
  isAllowedCommitEmail,
  normalizeCommitEmail,
} from "../src/lib/git-commit-identity";

const SOURCE_ROOTS = ["src", "scripts", ".github"] as const;
const NOREPLY_EMAIL =
  /[A-Za-z0-9._%+\-*\[\]]+@users\.noreply\.github\.com/gi;
const IDENTITY_LITERAL =
  /(?:git\s+(?:-c\s+)?(?:config(?:\s+\S+)*\s+)?user\.email|GIT_AUTHOR_EMAIL|GIT_COMMITTER_EMAIL)\s*(?:=|:|\s)\s*['"]?([^\s'"]+)/gi;
const CO_AUTHORED_BY =
  /^[ \t]*co-authored-by:[ \t]*(?:.*<([^>]+)>|(\S+@\S+))[ \t]*$/gim;

type CommitIdentity = {
  sha: string;
  authorEmail: string;
  committerEmail: string;
  body: string;
};

function parseArgs(argv: string[]) {
  const options: { repo: string; base?: string; head?: string } = {
    repo: process.cwd(),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--repo" && next) {
      options.repo = path.resolve(next);
      i += 1;
    } else if (arg === "--base" && next) {
      options.base = next;
      i += 1;
    } else if (arg === "--head" && next) {
      options.head = next;
      i += 1;
    }
  }
  return options;
}

function git(repo: string, args: string[]): string {
  const result = spawnSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(
      `git ${args.join(" ")} failed: ${(result.stderr || result.stdout).trim()}`,
    );
  }
  return result.stdout;
}

function isZeroSha(value: string | undefined): boolean {
  return !value || /^0+$/.test(value);
}

function resolveRange(repo: string, base?: string, head?: string) {
  const resolvedHead = head || process.env.HEAD_SHA || "HEAD";
  let resolvedBase = base || process.env.BASE_SHA || "";
  if (isZeroSha(resolvedBase)) {
    const parent = spawnSync("git", ["-C", repo, "rev-parse", `${resolvedHead}^`], {
      encoding: "utf8",
    });
    resolvedBase = parent.status === 0 ? parent.stdout.trim() : resolvedHead;
  }
  return { base: resolvedBase, head: resolvedHead };
}

function listCommits(repo: string, base: string, head: string): CommitIdentity[] {
  if (base === head) return [];
  const raw = git(repo, [
    "log",
    "--format=%H%x00%ae%x00%ce%x00%B%x00",
    `${base}..${head}`,
  ]);
  const parts = raw.split("\0");
  const commits: CommitIdentity[] = [];
  for (let i = 0; i + 3 < parts.length; i += 4) {
    const sha = parts[i]?.trim();
    if (!sha) continue;
    commits.push({
      sha,
      authorEmail: parts[i + 1] ?? "",
      committerEmail: parts[i + 2] ?? "",
      body: parts[i + 3] ?? "",
    });
  }
  return commits;
}

function trailerEmails(body: string): string[] {
  const emails: string[] = [];
  for (const match of body.matchAll(CO_AUTHORED_BY)) {
    const email = match[1] || match[2];
    if (email) emails.push(email);
  }
  return emails;
}

function checkCommits(commits: CommitIdentity[]): string[] {
  const failures: string[] = [];
  for (const commit of commits) {
    const checks: Array<{ role: string; email: string }> = [
      { role: "author", email: commit.authorEmail },
      { role: "committer", email: commit.committerEmail },
      ...trailerEmails(commit.body).map((email) => ({
        role: "Co-authored-by trailer",
        email,
      })),
    ];
    for (const check of checks) {
      if (!isAllowedCommitEmail(check.email)) {
        failures.push(
          `Commit ${commit.sha} has disallowed ${check.role} email ${normalizeCommitEmail(check.email) || "(empty)"}`,
        );
      }
    }
  }
  return failures;
}

function listTrackedSourceFiles(repo: string): string[] {
  const listed = git(repo, ["ls-files", "-z", "--", ...SOURCE_ROOTS]);
  return listed
    .split("\0")
    .map((file) => file.trim())
    .filter(Boolean);
}

function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+$/.test(value);
}

function checkSource(repo: string): string[] {
  const failures: string[] = [];
  for (const relative of listTrackedSourceFiles(repo)) {
    const absolute = path.join(repo, relative);
    let contents: string;
    try {
      contents = fs.readFileSync(absolute, "utf8");
    } catch {
      continue;
    }
    if (contents.includes("\0")) continue;

    for (const match of contents.matchAll(NOREPLY_EMAIL)) {
      const email = match[0];
      if (!isAllowedCommitEmail(email)) {
        failures.push(
          `${relative} contains hardcoded disallowed email ${normalizeCommitEmail(email)}`,
        );
      }
    }

    for (const match of contents.matchAll(IDENTITY_LITERAL)) {
      const literal = match[1]?.replace(/[;,]+$/, "") ?? "";
      if (!looksLikeEmail(literal)) continue;
      if (!isAllowedCommitEmail(literal)) {
        failures.push(
          `${relative} sets a git identity literal to disallowed email ${normalizeCommitEmail(literal)}`,
        );
      }
    }
  }
  return failures;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  const repo = options.repo;
  const { base, head } = resolveRange(repo, options.base, options.head);
  const failures = [
    ...checkCommits(listCommits(repo, base, head)),
    ...checkSource(repo),
  ];
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(failure);
    }
    process.exit(1);
  }
  console.log(
    `Commit identities OK for ${base}..${head} and tracked source under ${SOURCE_ROOTS.join(", ")}`,
  );
}

main();
