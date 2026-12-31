import type { ProjectPlanMilestone } from "../db/schema";

const PROJECT_START =
  /\b(?:start|create|begin|kick off|open)\b[\s\S]{0,40}\bproject\b|\bproject\s*:/i;

const HANDOFF = /\bhand(?:\s|-)?off\b/i;

export function isProjectStartMessage(message: string): boolean {
  return PROJECT_START.test(message.trim());
}

export function isHandoffMessage(message: string): boolean {
  return HANDOFF.test(message.trim());
}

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

export function mockProjectRoadmap(
  name: string,
  code?: {
    repoFullName: string;
    tree: Array<{ path: string }>;
    files: Array<{ path: string }>;
    note?: string | null;
  } | null,
): {
  goal: string;
  completionCriterion: string;
  milestones: ProjectPlanMilestone[];
} {
  const groundedFiles = [
    ...(code?.files.map((file) => file.path) ?? []),
    ...(code?.tree.map((entry) => entry.path) ?? []),
  ].filter((path, index, all) => path && all.indexOf(path) === index);
  const repo = code?.repoFullName?.trim();
  const fileHint = groundedFiles.slice(0, 3).join(", ");
  if (repo && fileHint) {
    return {
      goal: `Ship ${name} against ${repo}, starting from ${fileHint}.`,
      completionCriterion: `${name} is verified against ${repo} (${fileHint}).`,
      milestones: [
        {
          title: `Read ${fileHint} in ${repo}`,
          completionCriterion: `The current ${repo} code in ${fileHint} is understood.`,
          tasks: [
            {
              key: "connect-primary",
              intention: `Inspect ${groundedFiles[0]} in ${repo} for ${name}`,
              endState: `${groundedFiles[0]} in ${repo} is read and summarized.`,
              steps: [
                `Read ${groundedFiles[0]} from ${repo}`,
                "Note the current structure",
                "Verify the summary against the file",
              ],
            },
            {
              key: "connect-secondary",
              intention: `Map remaining ${repo} files for ${name}`,
              endState: `The relevant ${repo} tree for ${name} is listed.`,
              steps: [
                `List the ${repo} tree`,
                "Identify the next files to change",
                "Verify the list against the repository",
              ],
            },
          ],
        },
        {
          title: "Ship the first slice",
          completionCriterion: `The first usable slice of ${name} matches ${repo}.`,
          tasks: [
            {
              key: "ship-slice",
              intention: `Ship the first slice of ${name} on ${repo}`,
              endState: `The first slice of ${name} is ready in ${repo}.`,
              steps: [
                "Assemble the first slice from the inspected files",
                "Verify it against the completion criterion",
              ],
              dependsOn: "connect-primary",
            },
          ],
        },
      ],
    };
  }
  return {
    goal: `Ship ${name} as a working project.`,
    completionCriterion: `${name} is connected, verified, and ready to use.`,
    milestones: [
      {
        title: "Connect services",
        completionCriterion: "The required services for this project are connected.",
        tasks: [
          {
            key: "connect-primary",
            intention: `Connect the primary service for ${name}`,
            endState: `The primary service for ${name} is connected.`,
            steps: [
              "Identify the primary service",
              "Connect it",
              "Verify the connection",
            ],
          },
          {
            key: "connect-secondary",
            intention: `Connect the secondary service for ${name}`,
            endState: `The secondary service for ${name} is connected.`,
            steps: [
              "Identify the secondary service",
              "Connect it",
              "Verify the connection",
            ],
          },
        ],
      },
      {
        title: "Ship the first slice",
        completionCriterion: "The first usable slice of the project is ready.",
        tasks: [
          {
            key: "ship-slice",
            intention: `Ship the first slice of ${name}`,
            endState: `The first slice of ${name} is ready.`,
            steps: [
              "Assemble the first slice",
              "Verify it against the completion criterion",
            ],
            dependsOn: "connect-primary",
          },
        ],
      },
    ],
  };
}
