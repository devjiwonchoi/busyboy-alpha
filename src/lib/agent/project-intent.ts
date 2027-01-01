export function extractProjectName(message: string): string {
  const trimmed = message.trim();
  const labeled = trimmed.match(/\bproject\s*:\s*(.+)$/i);
  if (labeled?.[1]) {
    return labeled[1].replace(/[.?!]+$/g, "").trim().slice(0, 80);
  }
  const named = trimmed.match(
    /\b(?:start|create|begin|kick off|open)\s+(?:a\s+|the\s+)?project(?:\s+(?:called|named))?\s+(.+)$/i,
  );
  if (named?.[1]) {
    return named[1].replace(/[.?!]+$/g, "").trim().slice(0, 80);
  }
  return trimmed.replace(/[.?!]+$/g, "").slice(0, 80) || "Untitled project";
}

export function parseHandoffTargets(message: string): {
  fromName: string | null;
  toName: string | null;
} {
  const match = message.match(
    /\bfrom\s+(.+?)\s+to\s+(.+?)(?:[.?!]|$)/i,
  );
  if (!match) return { fromName: null, toName: null };
  return {
    fromName: match[1]?.trim() || null,
    toName: match[2]?.trim() || null,
  };
}

export function matchProjectByName<T extends { name: string }>(
  needle: string | null | undefined,
  projects: T[],
): T | null {
  if (!needle) return null;
  const normalized = needle.trim().toLowerCase();
  if (!normalized) return null;
  return (
    projects.find((project) => project.name.toLowerCase() === normalized) ??
    projects.find((project) => project.name.toLowerCase().includes(normalized)) ??
    projects.find((project) => normalized.includes(project.name.toLowerCase())) ??
    null
  );
}

export function mentionedProject<T extends { name: string }>(
  message: string,
  projects: T[],
): T | null {
  const lower = message.toLowerCase();
  const ranked = [...projects].sort((a, b) => b.name.length - a.name.length);
  return ranked.find((project) => lower.includes(project.name.toLowerCase())) ?? null;
}

export { mockProjectRoadmap } from "./project-roadmap";
