export type ResearchSource = {
  title: string;
  url: string;
};

export type TaskResearchBrief = {
  summary: string;
  sources: ResearchSource[];
  findings: string[];
  practices: string[];
};

export function isTaskResearchBrief(value: unknown): value is TaskResearchBrief {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.summary === "string" &&
    Array.isArray(row.sources) &&
    Array.isArray(row.findings) &&
    Array.isArray(row.practices)
  );
}
