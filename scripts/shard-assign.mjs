import fs from "node:fs";

export function assignByDuration(items, shardCount, durations = {}) {
  const shards = Array.from({ length: shardCount }, () => ({
    items: [],
    durationMs: 0,
  }));

  const ranked = [...items].sort((left, right) => {
    const delta = (durations[right] ?? 0) - (durations[left] ?? 0);
    return delta !== 0 ? delta : String(left).localeCompare(String(right));
  });

  for (const item of ranked) {
    let target = 0;
    for (let index = 1; index < shards.length; index += 1) {
      if (shards[index].durationMs < shards[target].durationMs) target = index;
    }
    shards[target].items.push(item);
    shards[target].durationMs += durations[item] ?? 1_000;
  }

  return shards;
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}
