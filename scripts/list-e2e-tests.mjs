import { spawnSync } from "node:child_process";

function normalizeFile(file) {
  if (!file) return "";
  return file.startsWith("e2e/") ? file : `e2e/${file}`;
}

export function listE2eTests(suite) {
  const result = spawnSync(
    "pnpm",
    ["exec", "playwright", "test", "--list", "--reporter=json"],
    {
      encoding: "utf8",
      env: { ...process.env, PLAYWRIGHT_SUITE: suite },
    },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "playwright --list failed");
  }
  const report = JSON.parse(result.stdout);
  const tests = [];

  function walk(node, fileHint, titles) {
    const file = normalizeFile(node.file ?? fileHint);
    const nextTitles = node.title && node.title !== node.file ? [...titles, node.title] : titles;
    for (const spec of node.specs ?? []) {
      const specFile = normalizeFile(spec.file ?? file);
      const titlePath = [...nextTitles, spec.title].filter(Boolean).join(" › ");
      tests.push({
        file: specFile,
        line: spec.line,
        title: spec.title,
        key: `${specFile} › ${titlePath}`,
        arg: `${specFile}:${spec.line}`,
      });
    }
    for (const child of node.suites ?? []) walk(child, file, nextTitles);
  }

  for (const suiteNode of report.suites ?? []) walk(suiteNode, suiteNode.file, []);
  return tests;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const suite = process.argv[2] ?? "mobile";
  for (const test of listE2eTests(suite)) {
    console.log(`${test.arg} ${test.key}`);
  }
}
