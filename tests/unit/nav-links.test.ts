import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const COMPONENTS_ROOT = path.resolve("src/components");

/**
 * Programmatic redirects that are not click-to-navigate controls.
 * - sign-in-form: after a successful sign-in
 * - settings-view: after sign-out
 * - chat-app: after copying a task ref, and after sending from a pushed screen
 */
const ROUTER_PUSH_ALLOWLIST: Record<string, number> = {
  "sign-in-form.tsx": 1,
  "settings-view.tsx": 1,
  "chat-app.tsx": 2,
};

function walk(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      files.push(...walk(full));
      continue;
    }
    if (/\.(?:[jt]sx?)$/.test(entry)) files.push(full);
  }
  return files;
}

describe("navigation uses real links", () => {
  it("does not navigate with button click handlers plus router.push", () => {
    const hits: string[] = [];
    for (const file of walk(COMPONENTS_ROOT)) {
      const text = readFileSync(file, "utf8");
      const name = path.basename(file);
      const pushes = [...text.matchAll(/router\.push\(/g)];
      if (pushes.length === 0) continue;
      const allowed = ROUTER_PUSH_ALLOWLIST[name];
      if (allowed == null) {
        hits.push(`${name}: router.push is not on the programmatic allowlist`);
        continue;
      }
      if (pushes.length !== allowed) {
        hits.push(
          `${name}: expected ${allowed} programmatic router.push call(s), found ${pushes.length}`,
        );
      }
      if (name !== "settings-view.tsx" && /<button[\s\S]{0,500}router\.push/.test(text)) {
        hits.push(`${name}: button click handler still calls router.push`);
      }
      if (name !== "settings-view.tsx" && /onClick=\{[^}]*router\.push/.test(text)) {
        hits.push(`${name}: onClick still calls router.push`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("renders next/link for in-app navigation", () => {
    const navLink = readFileSync(path.join(COMPONENTS_ROOT, "nav-link.tsx"), "utf8");
    expect(navLink).toContain('from "next/link"');
    const drawer = readFileSync(path.join(COMPONENTS_ROOT, "app-drawer.tsx"), "utf8");
    expect(drawer).toContain("NavLink");
    expect(drawer).toContain('href="/tasks"');
    expect(drawer).toContain('href="/"');
    expect(drawer).toContain('href="/settings"');
    expect(drawer).not.toContain("Recent threads");
    expect(drawer).not.toContain("drawer-project");
    const header = readFileSync(path.join(COMPONENTS_ROOT, "app-header.tsx"), "utf8");
    expect(header).toContain("backHref");
    expect(header).toContain("<Link");
    const tasks = readFileSync(path.join(COMPONENTS_ROOT, "tasks-list.tsx"), "utf8");
    expect(tasks).toContain('data-testid="project-row"');
    expect(tasks).toContain('data-testid="task-row"');
    expect(tasks).toContain("<NavLink");
    const tasksPage = readFileSync(path.join(COMPONENTS_ROOT, "tasks-page-list.tsx"), "utf8");
    expect(tasksPage).toContain("<NavLink");
    const project = readFileSync(path.join(COMPONENTS_ROOT, "project-detail.tsx"), "utf8");
    expect(project).toContain('data-testid="project-task-row"');
    expect(project).toContain("<NavLink");
    const detail = readFileSync(path.join(COMPONENTS_ROOT, "task-detail.tsx"), "utf8");
    expect(detail).toContain('data-testid="parent-link"');
    expect(detail).toContain('data-testid="child-link"');
    expect(detail).toContain("<NavLink");
  });
});
