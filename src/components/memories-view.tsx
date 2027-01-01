"use client";

import { PageHeader } from "@/ui/shell";

export type MemoryView = {
  id: string;
  scope: string;
  projectId?: string | null;
  content: string;
  createdAt?: string | Date | null;
};

export type RetroView = {
  taskId: string;
  projectId: string | null;
  prUrl: string | null;
  outcome: string;
  wentWell: string;
  rememberNext: string;
  createdAt: string;
};

export function MemoriesView({
  memories,
  retros,
  loading,
  error,
}: {
  memories: MemoryView[];
  retros: RetroView[];
  loading: boolean;
  error: string | null;
}) {
  return (
    <div
      data-testid="memories-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <PageHeader
        title="Memory"
        backHref="/settings"
        backLabel="Settings"
        backTestId="memories-back"
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {loading ? (
          <p className="py-4 text-ui-body text-[var(--ui-muted-foreground)]">Loading memory…</p>
        ) : null}
        {error ? (
          <p data-testid="memories-error" role="alert" className="py-2 text-ui-body text-[var(--ui-destructive)]">
            {error}
          </p>
        ) : null}
        <section className="flex flex-col gap-2">
          <h2 className="text-ui-body text-[var(--ui-muted-foreground)]">Saved findings</h2>
          {memories.length === 0 && !loading ? (
            <p data-testid="memories-empty" className="text-ui-body text-[var(--ui-muted-foreground)]">
              No memories yet.
            </p>
          ) : null}
          {memories.map((memory) => (
            <article
              key={memory.id}
              data-testid="memory-row"
              className="rounded-ui-lg border border-[var(--ui-border)] bg-[var(--ui-background)] p-3"
            >
              <p className="text-ui-body text-[var(--ui-muted-foreground)]">
                {memory.scope}
                {memory.projectId ? ` · ${memory.projectId}` : ""}
              </p>
              <p className="mt-1 leading-ui-body">{memory.content}</p>
            </article>
          ))}
        </section>
        <section className="mt-4 flex flex-col gap-2">
          <h2 className="text-ui-body text-[var(--ui-muted-foreground)]">Retros</h2>
          {retros.length === 0 && !loading ? (
            <p data-testid="retros-empty" className="text-ui-body text-[var(--ui-muted-foreground)]">
              No retros yet.
            </p>
          ) : null}
          {retros.map((retro) => (
            <article
              key={`${retro.taskId}-${retro.createdAt}`}
              data-testid="retro-row"
              className="rounded-ui-lg border border-[var(--ui-border)] bg-[var(--ui-background)] p-3"
            >
              <p className="text-ui-body text-[var(--ui-muted-foreground)]">{retro.outcome}</p>
              <p className="mt-1 leading-ui-body">{retro.wentWell}</p>
              <p className="mt-1 text-ui-body text-[var(--ui-muted-foreground)]">
                {retro.rememberNext}
              </p>
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}
