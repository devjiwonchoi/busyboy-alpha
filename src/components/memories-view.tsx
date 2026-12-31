"use client";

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
  onBack,
}: {
  memories: MemoryView[];
  retros: RetroView[];
  loading: boolean;
  error: string | null;
  onBack: () => void;
}) {
  return (
    <div
      data-testid="memories-screen"
      className="flex min-h-0 flex-1 flex-col bg-zinc-50 text-[var(--ui-foreground)] dark:bg-black"
    >
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-black/8 px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 dark:border-white/10">
        <button
          type="button"
          data-testid="memories-back"
          className="min-h-11 justify-self-start px-2 text-left"
          style={{ minHeight: 44 }}
          onClick={onBack}
        >
          ‹ Chat
        </button>
        <h1 className="text-center font-medium">Memory</h1>
        <span />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {loading ? (
          <p className="py-4 text-sm text-zinc-500">Loading memory…</p>
        ) : null}
        {error ? (
          <p data-testid="memories-error" role="alert" className="py-2 text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <section className="flex flex-col gap-2">
          <h2 className="text-sm text-zinc-500">Saved findings</h2>
          {memories.length === 0 && !loading ? (
            <p data-testid="memories-empty" className="text-sm text-zinc-500">
              No memories yet.
            </p>
          ) : null}
          {memories.map((memory) => (
            <article
              key={memory.id}
              data-testid="memory-row"
              className="rounded-2xl border border-black/8 bg-white p-3 dark:border-white/10 dark:bg-zinc-900/80"
            >
              <p className="text-xs text-zinc-500">
                {memory.scope}
                {memory.projectId ? ` · ${memory.projectId}` : ""}
              </p>
              <p className="mt-1 leading-relaxed">{memory.content}</p>
            </article>
          ))}
        </section>
        <section className="mt-4 flex flex-col gap-2">
          <h2 className="text-sm text-zinc-500">Retros</h2>
          {retros.length === 0 && !loading ? (
            <p data-testid="retros-empty" className="text-sm text-zinc-500">
              No retros yet.
            </p>
          ) : null}
          {retros.map((retro) => (
            <article
              key={`${retro.taskId}-${retro.createdAt}`}
              data-testid="retro-row"
              className="rounded-2xl border border-black/8 bg-white p-3 dark:border-white/10 dark:bg-zinc-900/80"
            >
              <p className="text-xs text-zinc-500">{retro.outcome}</p>
              <p className="mt-1 leading-relaxed">{retro.wentWell}</p>
              <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-300">
                {retro.rememberNext}
              </p>
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}
