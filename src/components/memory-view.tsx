"use client";

import { FormError } from "@/components/form-error";
import { PageBackLink } from "@/components/page-back-link";
import { MEMORY_LAYER_LABELS } from "@/lib/project-model";
import { Page } from "@/ui/layout";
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
    <Page
      testId="memory-screen"
      header={
        <>
          <div className="hidden px-ui-5 pt-ui-6 md:block">
            <PageBackLink href="/settings" label="Settings" testId="memory-settings-back" />
          </div>
          <div className="mx-auto flex w-full max-w-ui-page shrink-0 flex-col gap-ui-3 px-ui-4 py-ui-2">
            <input
              data-testid="memory-search"
              aria-label="Search memory"
              className="min-h-11 w-full rounded-ui-full border border-border bg-background px-ui-3 text-ui-meta text-foreground"
              style={{ minHeight: 44 }}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search"
            />
            <div className="grid grid-cols-3 rounded-ui-full bg-muted p-ui-1">
              {layers.map((value) => (
                <button
                  key={value}
                  type="button"
                  data-testid={`memory-layer-${value === "agent" ? "projects" : value}`}
                  className={`min-h-11 rounded-ui-full text-ui-meta ${
                    layer === value
                      ? "bg-background font-medium shadow-sm"
                      : "text-muted-foreground"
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
              <div className="flex items-center gap-ui-2">
                <span
                  aria-hidden
                  className="inline-flex h-7 w-7 items-center justify-center rounded-ui-full bg-muted text-ui-meta font-medium text-foreground"
                >
                  {(selectedProject?.name ?? "P").charAt(0).toUpperCase()}
                </span>
                <select
                  data-testid="memory-project-filter"
                  className="min-h-11 flex-1 rounded-ui-full border-0 bg-transparent text-ui-meta font-medium"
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
        </>
      }
      contentClassName="px-ui-4 pb-ui-3 pt-ui-0 md:px-ui-4 md:pt-ui-0"
    >
      {loading ? (
        <p data-testid="memory-loading" className="px-ui-1 py-ui-6 text-ui-meta text-muted-foreground">
          Loading memories…
        </p>
      ) : error ? (
        <div className="flex flex-col items-start gap-ui-2 px-ui-1 py-ui-6">
          <FormError data-testid="memory-error">{error}</FormError>
          <button
            type="button"
            className="min-h-11 text-ui-meta"
            style={{ minHeight: 44 }}
            onClick={onRetry}
          >
            Retry
          </button>
        </div>
      ) : visible.length === 0 ? (
        <p data-testid="memory-empty" className="px-ui-1 py-ui-6 text-ui-meta text-muted-foreground">
          No memories in this layer yet.
        </p>
      ) : (
        <ul data-testid="memory-list" className="flex flex-col">
          {visible.map((memory) => {
            const open = openId === memory.id;
            return (
              <li key={memory.id} data-testid="memory-row" className="border-b border-border py-ui-3">
                <button
                  type="button"
                  className="w-full text-left text-ui-body"
                  onClick={() => setOpenId(open ? null : memory.id)}
                >
                  {memory.content}
                </button>
                {open ? (
                  <div className="mt-ui-2 flex items-start justify-between gap-ui-3 text-ui-meta text-muted-foreground">
                    <p data-testid="memory-meta">
                      {MEMORY_LAYER_LABELS[memory.layer]}
                      {memory.owner ? ` · Owner: ${memory.owner}` : ""}
                      {memory.source ? ` · Source: ${memory.source}` : ""}
                      {memory.sharedWith ? ` · Shared with ${memory.sharedWith}` : ""}
                    </p>
                    <button
                      type="button"
                      data-testid="memory-delete"
                      className="min-h-11 shrink-0 text-ui-meta"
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
    </Page>
  );
}
