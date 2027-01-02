export function findingMeta(
  memory: {
    layer: string;
    projectId?: string | null;
    owner?: string | null;
  },
  projects: Array<{ id: string; name: string }>,
) {
  if (memory.layer === "global") return "Everyone";
  const projectName = memory.projectId
    ? projects.find((item) => item.id === memory.projectId)?.name.trim()
    : "";
  if (projectName) return `Project · ${projectName}`;
  const owner = memory.owner?.trim() ?? "";
  if (owner && owner !== "Project") return `Project · ${owner}`;
  return "Project";
}
