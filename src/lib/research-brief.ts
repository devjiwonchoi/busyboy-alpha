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

export function researchSourceType(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "").toLowerCase();
    if (host === "notion.so" || host.endsWith(".notion.so") || host.endsWith(".notion.site")) {
      return "Notion";
    }
    if (host === "slack.com" || host.endsWith(".slack.com")) return "Slack";
    if (host === "github.com" || host.endsWith(".github.com")) return "GitHub";
  } catch {
    return "Web article";
  }
  return "Web article";
}
