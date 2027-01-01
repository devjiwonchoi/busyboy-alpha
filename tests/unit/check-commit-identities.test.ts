import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const repoRoot = path.resolve(__dirname, "../..");
const script = path.join(repoRoot, "scripts/check-commit-identities.ts");
const tsxCli = path.join(repoRoot, "node_modules/tsx/dist/cli.mjs");
const allowedEmail = "cursoragent@cursor.com";
const foreignEmail = "busyboy@users.noreply.github.com";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function run(
  command: string,
  args: string[],
  cwd: string,
  env?: Record<string, string>,
) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed (${result.status}): ${result.stderr || result.stdout}`,
    );
  }
  return result.stdout.trim();
}

function initRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "commit-identity-"));
  tempDirs.push(dir);
  run("git", ["init"], dir);
  run("git", ["config", "user.name", "Cursor Agent"], dir);
  run("git", ["config", "user.email", allowedEmail], dir);
  fs.mkdirSync(path.join(dir, "src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "src/ok.ts"), "export const ok = true;\n");
  run("git", ["add", "src/ok.ts"], dir);
  run("git", ["commit", "-m", "base"], dir, {
    GIT_AUTHOR_NAME: "Cursor Agent",
    GIT_AUTHOR_EMAIL: allowedEmail,
    GIT_COMMITTER_NAME: "Cursor Agent",
    GIT_COMMITTER_EMAIL: allowedEmail,
  });
  return dir;
}

function commit(dir: string, message: string, identity: {
  authorEmail?: string;
  committerEmail?: string;
}) {
  fs.writeFileSync(
    path.join(dir, "src/ok.ts"),
    `export const ok = ${JSON.stringify(message)};\n`,
  );
  run("git", ["add", "src/ok.ts"], dir);
  run("git", ["commit", "-m", message], dir, {
    GIT_AUTHOR_NAME: "Tester",
    GIT_AUTHOR_EMAIL: identity.authorEmail ?? allowedEmail,
    GIT_COMMITTER_NAME: "Tester",
    GIT_COMMITTER_EMAIL: identity.committerEmail ?? allowedEmail,
  });
}

function runChecker(dir: string, base: string, head: string) {
  return spawnSync(
    process.execPath,
    [tsxCli, script, "--repo", dir, "--base", base, "--head", head],
    { encoding: "utf8" },
  );
}

describe("check-commit-identities", () => {
  it("passes commits whose author, committer, and trailers are allowlisted", () => {
    const dir = initRepo();
    const base = run("git", ["rev-parse", "HEAD"], dir);
    commit(
      dir,
      "allowed change\n\nCo-authored-by: Cursor Agent <cursoragent@cursor.com>",
      {},
    );
    const head = run("git", ["rev-parse", "HEAD"], dir);
    const result = runChecker(dir, base, head);
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/Commit identities OK/);
  });

  it("fails when the author email is the foreign busyboy noreply address", () => {
    const dir = initRepo();
    const base = run("git", ["rev-parse", "HEAD"], dir);
    commit(dir, "foreign author", { authorEmail: foreignEmail });
    const head = run("git", ["rev-parse", "HEAD"], dir);
    const result = runChecker(dir, base, head);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(head);
    expect(result.stderr).toContain(foreignEmail);
    expect(result.stderr).toMatch(/author email/);
  });

  it("fails when the committer email is the foreign busyboy noreply address", () => {
    const dir = initRepo();
    const base = run("git", ["rev-parse", "HEAD"], dir);
    commit(dir, "foreign committer", { committerEmail: foreignEmail });
    const head = run("git", ["rev-parse", "HEAD"], dir);
    const result = runChecker(dir, base, head);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(head);
    expect(result.stderr).toContain(foreignEmail);
    expect(result.stderr).toMatch(/committer email/);
  });

  it("fails when a Co-authored-by trailer uses the foreign busyboy noreply address", () => {
    const dir = initRepo();
    const base = run("git", ["rev-parse", "HEAD"], dir);
    commit(
      dir,
      `foreign trailer\n\nCo-authored-by: BusyBoy <${foreignEmail}>`,
      {},
    );
    const head = run("git", ["rev-parse", "HEAD"], dir);
    const result = runChecker(dir, base, head);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain(head);
    expect(result.stderr).toContain(foreignEmail);
    expect(result.stderr).toMatch(/Co-authored-by trailer/);
  });

  it("fails when tracked source hardcodes the foreign busyboy noreply address", () => {
    const dir = initRepo();
    const base = run("git", ["rev-parse", "HEAD"], dir);
    fs.writeFileSync(
      path.join(dir, "src/identity.ts"),
      `export const email = "${foreignEmail}";\n`,
    );
    run("git", ["add", "src/identity.ts"], dir);
    run("git", ["commit", "-m", "hardcoded foreign identity"], dir, {
      GIT_AUTHOR_NAME: "Cursor Agent",
      GIT_AUTHOR_EMAIL: allowedEmail,
      GIT_COMMITTER_NAME: "Cursor Agent",
      GIT_COMMITTER_EMAIL: allowedEmail,
    });
    const head = run("git", ["rev-parse", "HEAD"], dir);
    const result = runChecker(dir, base, head);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("src/identity.ts");
    expect(result.stderr).toContain(foreignEmail);
  });
});
