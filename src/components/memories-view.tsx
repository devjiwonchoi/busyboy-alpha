"use client";

import { ScrollArea } from "@/ui/scroll-area";
import { SectionHeader } from "@/ui/layout";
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
      className="flex min-h-0 flex-1 flex-col bg-background text-foreground"
    >
      <PageHeader
        title="Memory"
        backHref="/settings"
        backLabel="Settings"
        backTestId="memories-back"
      />
      <ScrollArea>
        <div className="column py-3 pb-safe">
        {loading ? (
          <p className="py-4 text-ui-body text-muted-foreground">Loading memory…</p>
        ) : null}
        {error ? (
          <p data-testid="memories-error" role="alert" className="py-2 text-ui-body text-destructive">
            {error}
          </p>
        ) : null}
        <section className="flex flex-col gap-2">
          <SectionHeader>Saved findings</SectionHeader>
          {memories.length === 0 && !loading ? (
            <p data-testid="memories-empty" className="text-ui-body text-muted-foreground">
              No memories yet.
            </p>
          ) : null}
          {memories.map((memory) => (
            <article
              key={memory.id}
              data-testid="memory-row"
              className="rounded-ui-lg border border-border bg-background p-3"
            >
              <p className="text-ui-body text-muted-foreground">
                {memory.scope}
                {memory.projectId ? ` · ${memory.projectId}` : ""}
              </p>
              <p className="mt-1 leading-ui-body">{memory.content}</p>
            </article>
          ))}
        </section>
        <section className="mt-4 flex flex-col gap-2">
          <SectionHeader>Retros</SectionHeader>
          {retros.length === 0 && !loading ? (
            <p data-testid="retros-empty" className="text-ui-body text-muted-foreground">
              No retros yet.
            </p>
          ) : null}
          {retros.map((retro) => (
            <article
              key={`${retro.taskId}-${retro.createdAt}`}
              data-testid="retro-row"
              className="rounded-ui-lg border border-border bg-background p-3"
            >
              <p className="text-ui-body text-muted-foreground">{retro.outcome}</p>
              <p className="mt-1 leading-ui-body">{retro.wentWell}</p>
              <p className="mt-1 text-ui-body text-muted-foreground">
                {retro.rememberNext}
              </p>
            </article>
          ))}
        </section>
        </div>
      </ScrollArea>
    </div>
  );
}
