"use client";

import { useState } from "react";
import { FormError } from "@/components/form-error";
import type { RetroView } from "@/components/memories-view";
import { PageHeader } from "@/ui/shell";
import { ScrollArea } from "@/ui/scroll-area";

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

function findingMeta(
  memory: MemoryRow,
  projects: Array<{ id: string; name: string }>,
) {
  if (memory.layer === "global") return "Everyone";
  const project = projects.find((item) => item.id === memory.projectId);
  if (project) return `Project · ${project.name}`;
  return memory.owner ? `Project · ${memory.owner}` : "Project";
}

export function MemoryView({
  memories,
  projects,
  retros,
  tasks,
  loading,
  error,
  onDelete,
  onRetry,
}: {
  memories: MemoryRow[];
  projects: Array<{ id: string; name: string }>;
  retros: RetroView[];
  tasks: Array<{ id: string; shortTitle?: string | null; intention?: string }>;
  loading: boolean;
  error: string | null;
  layer?: "all" | "global" | "agent" | "ephemeral";
  projectId?: string;
  onLayer?: (layer: "all" | "global" | "agent" | "ephemeral") => void;
  onProject?: (projectId: string) => void;
  onDelete: (memoryId: string) => void;
  onRetry: () => void;
}) {
  const findings = memories.filter((memory) => memory.layer !== "ephemeral");
  const [openId, setOpenId] = useState<string | null>(null);

  return (
    <div className="subpage flex min-h-0 flex-1 flex-col" data-testid="memory-screen">
      <PageHeader
        title="Memory"
        backHref="/settings"
        backLabel="Settings"
        backTestId="memory-back"
      />
      <ScrollArea>
        <div className="column page-pad sections">
          {loading ? (
            <p data-testid="memory-loading" className="t-meta muted">
              Loading memories…
            </p>
          ) : null}
          {error ? (
            <div className="stack stack-2">
              <FormError data-testid="memory-error">{error}</FormError>
              <button type="button" className="btn btn-secondary" onClick={onRetry}>
                Retry
              </button>
            </div>
          ) : null}
          {!loading && !error ? (
            <>
              <section className="section">
                <h2 className="section-title" data-section-header="">Saved findings</h2>
                {findings.length === 0 ? (
                  <p data-testid="memory-empty" className="t-meta muted">
                    No memories in this layer yet.
                  </p>
                ) : (
                  <div className="stack stack-2" data-testid="memory-list">
                    {findings.map((memory) => {
                      const open = openId === memory.id;
                      return (
                        <article
                          key={memory.id}
                          className="memory-card"
                          data-testid="memory-row"
                          tabIndex={0}
                          onClick={() => setOpenId(open ? null : memory.id)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setOpenId(open ? null : memory.id);
                            }
                          }}
                        >
                          <p className="t-meta muted">{findingMeta(memory, projects)}</p>
                          <p className="t-body">{memory.content}</p>
                          {open ? (
                            <button
                              type="button"
                              data-testid="memory-delete"
                              className="min-h-tap t-meta"
                              onClick={(event) => {
                                event.stopPropagation();
                                onDelete(memory.id);
                              }}
                            >
                              Delete
                            </button>
                          ) : null}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
              <section className="section">
                <h2 className="section-title" data-section-header="">Retros</h2>
                <div className="stack stack-2">
                  {retros.map((retro) => {
                    const task = tasks.find((item) => item.id === retro.taskId);
                    const title =
                      task?.shortTitle?.trim() || task?.intention?.trim() || "Task";
                    const done = retro.outcome === "merged" ? "Done" : "Closed";
                    return (
                      <article key={retro.taskId} className="memory-card">
                        <p className="t-meta muted">
                          {done} · {title}
                        </p>
                        <p className="t-body">{retro.wentWell}</p>
                        {retro.rememberNext ? (
                          <p className="t-body muted">{retro.rememberNext}</p>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </section>
            </>
          ) : null}
        </div>
      </ScrollArea>
    </div>
  );
}
