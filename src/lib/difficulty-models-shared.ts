export const DIFFICULTY_TIERS = [
  "light",
  "standard",
  "advanced",
  "frontier",
] as const;

export type DifficultyTier = (typeof DIFFICULTY_TIERS)[number];

export type DifficultyModels = Record<DifficultyTier, string | null>;

export const DIFFICULTY_TIER_LABELS: Record<DifficultyTier, string> = {
  light: "Light",
  standard: "Standard",
  advanced: "Advanced",
  frontier: "Frontier",
};

export const DIFFICULTY_TIER_HINTS: Record<DifficultyTier, string> = {
  light: "Short answers and quick edits",
  standard: "Everyday tasks",
  advanced: "Multi-step work",
  frontier: "The hardest problems",
};

export function emptyDifficultyModels(): DifficultyModels {
  return {
    light: null,
    standard: null,
    advanced: null,
    frontier: null,
  };
}

export function parseDifficultyModels(value: unknown): DifficultyModels {
  const parsed = emptyDifficultyModels();
  if (!value || typeof value !== "object" || Array.isArray(value)) return parsed;
  const record = value as Record<string, unknown>;
  for (const tier of DIFFICULTY_TIERS) {
    const raw = record[tier];
    if (typeof raw !== "string") continue;
    const id = raw.trim();
    if (!id || id === "auto" || id === "vercel/auto") continue;
    parsed[tier] = id;
  }
  return parsed;
}

export function allDifficultyTiersAuto(models: DifficultyModels): boolean {
  return DIFFICULTY_TIERS.every((tier) => !models[tier]);
}

export function selectModelForDifficulty(
  models: DifficultyModels,
  tier: DifficultyTier | null,
  autoModel = "vercel/auto",
): string {
  if (allDifficultyTiersAuto(models)) return autoModel;
  if (!tier) return autoModel;
  return models[tier]?.trim() || autoModel;
}
