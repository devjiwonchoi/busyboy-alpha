"use client";

import { FormError } from "@/components/form-error";
import { PageBackLink } from "@/components/page-back-link";
import { MEMORY_LAYER_LABELS } from "@/lib/project-model";
import { useMemo, useState } from "react";

export type MemoryRow = {
  id: string;
  layer: "global" | "agent" | "ephemeral";
  scope: string;
  kind?: string | null;
  writer?: string | null;
  projectId?: string | null;
  content: string;
  title?: string;
  owner?: string;
  source?: string;
  sharedWith?: string;
  createdAt?: string | Date | null;
};

export function MemoryView({
  memories,
  projects,
  loading,
  error,
  layer,
  projectId,
  onLayer,
  onProject,
  onDelete,
  onRetry,
}: {
  memories: MemoryRow[];
  projects: Array<{ id: string; name: string }>;
  loading: boolean;
  error: string | null;
  layer: "all" | "global" | "agent" | "ephemeral";
  projectId: string;
  onBack?: () => void;
  onLayer: (layer: "all" | "global" | "agent" | "ephemeral") => void;
  onProject: (projectId: string) => void;
  onDelete: (memoryId: string) => void;
  onRetry: () => void;
}) {
  const layers: Array<"global" | "agent" | "ephemeral"> = [
    "global",
    "agent",
    "ephemeral",
  ];
  const [query, setQuery] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const selectedProject = projects.find((project) => project.id === projectId);
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return memories;
    return memories.filter((memory) => memory.content.toLowerCase().includes(needle));
  }, [memories, query]);

  return (
    <div
      data-testid="memory-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="hidden px-5 pt-6 md:block">
        <PageBackLink href="/settings" label="Settings" testId="memory-settings-back" />
      </div>
      <div className="flex shrink-0 flex-col gap-3 px-4 py-2">
        <input
          data-testid="memory-search"
          aria-label="Search memory"
          className="min-h-11 w-full rounded-full border border-[var(--ui-border)] bg-[var(--ui-background)] px-3 text-sm text-[var(--ui-foreground)]"
          style={{ minHeight: 44 }}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search"
        />
        <div className="grid grid-cols-3 rounded-full bg-[var(--ui-muted)] p-1">
          {layers.map((value) => (
            <button
              key={value}
              type="button"
              data-testid={`memory-layer-${value === "agent" ? "projects" : value}`}
              className={`min-h-11 rounded-full text-sm ${
                layer === value
                  ? "bg-[var(--ui-background)] font-medium shadow-sm"
                  : "text-[var(--ui-muted-foreground)]"
              }`}
              style={{ minHeight: 44 }}
              onClick={() => onLayer(value)}
            >
              {MEMORY_LAYER_LABELS[value]}
            </button>
          ))}
        </div>
        <button
          type="button"
          data-testid="memory-layer-agent"
          className="sr-only"
          onClick={() => onLayer("agent")}
        >
          Projects
        </button>
        {layer === "agent" || layer === "all" ? (
          <div className="flex items-center gap-2">
            <span
              aria-hidden
              className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[var(--ui-muted)] text-sm font-medium text-[var(--ui-foreground)]"
            >
              {(selectedProject?.name ?? "P").charAt(0).toUpperCase()}
            </span>
            <select
              data-testid="memory-project-filter"
              className="min-h-11 flex-1 rounded-full border-0 bg-transparent text-sm font-medium"
              value={projectId}
              onChange={(event) => onProject(event.target.value)}
            >
              <option value="">All projects</option>
              {projects.map((project) => (
                <option key={project.id} value={project.id}>
                  {project.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        {loading ? (
          <p data-testid="memory-loading" className="px-1 py-6 text-sm text-[var(--ui-muted-foreground)]">
            Loading memories…
          </p>
        ) : error ? (
          <div className="flex flex-col items-start gap-2 px-1 py-6">
            <FormError data-testid="memory-error">{error}</FormError>
            <button
              type="button"
              className="min-h-11 text-sm"
              style={{ minHeight: 44 }}
              onClick={onRetry}
            >
              Retry
            </button>
          </div>
        ) : visible.length === 0 ? (
          <p data-testid="memory-empty" className="px-1 py-6 text-sm text-[var(--ui-muted-foreground)]">
            No memories in this layer yet.
          </p>
        ) : (
          <ul data-testid="memory-list" className="flex flex-col">
            {visible.map((memory) => {
              const open = openId === memory.id;
              return (
                <li key={memory.id} data-testid="memory-row" className="border-b border-[var(--ui-border)] py-3">
                  <button
                    type="button"
                    className="w-full text-left text-[15px] leading-relaxed"
                    onClick={() => setOpenId(open ? null : memory.id)}
                  >
                    {memory.content}
                  </button>
                  {open ? (
                    <div className="mt-2 flex items-start justify-between gap-3 text-sm text-[var(--ui-muted-foreground)]">
                      <p data-testid="memory-meta">
                        {MEMORY_LAYER_LABELS[memory.layer]}
                        {memory.owner ? ` · Owner: ${memory.owner}` : ""}
                        {memory.source ? ` · Source: ${memory.source}` : ""}
                        {memory.sharedWith ? ` · Shared with ${memory.sharedWith}` : ""}
                      </p>
                      <button
                        type="button"
                        data-testid="memory-delete"
                        className="min-h-11 shrink-0 text-sm"
                        style={{ minHeight: 44 }}
                        onClick={() => onDelete(memory.id)}
                      >
                        Delete
                      </button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
