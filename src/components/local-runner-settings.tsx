"use client";

import { useEffect, useState } from "react";
import { FormError } from "@/components/form-error";

type LocalRunnerView = {
  id: string;
  name: string;
  live: boolean;
  lastHeartbeatAt: string | null;
  clis: string[];
  limitHit: boolean;
  limitResetAt: string | null;
};

function statusText(runner: LocalRunnerView) {
  if (runner.limitHit) {
    return runner.limitResetAt
      ? `Waiting for the subscription limit to reset at ${runner.limitResetAt}`
      : "Waiting for the subscription limit to reset";
  }
  if (runner.live) {
    const clis = runner.clis.length > 0 ? runner.clis.join(", ") : "no CLI reported";
    return `Live · ${clis}`;
  }
  return "Offline";
}

export function LocalRunnerSettings({
  headers,
}: {
  headers: Record<string, string>;
}) {
  const [runners, setRunners] = useState<LocalRunnerView[]>([]);
  const [code, setCode] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await fetch("/api/runners", { headers }).catch(() => null);
      if (cancelled) return;
      if (!response) {
        setError("Could not load the local runner.");
        return;
      }
      const body = (await response.json().catch(() => null)) as
        | { runners?: LocalRunnerView[]; error?: string }
        | null;
      if (cancelled) return;
      if (!response.ok) {
        setError(body?.error || `Could not load the local runner. (${response.status})`);
        return;
      }
      setRunners(Array.isArray(body?.runners) ? body.runners : []);
      setError("");
    }
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 5_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [headers]);

  async function createCode() {
    setBusy(true);
    const response = await fetch("/api/runners/pair/start", {
      method: "POST",
      headers,
    }).catch(() => null);
    setBusy(false);
    if (!response) {
      setError("Could not create a pairing code.");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | { code?: string; expiresAt?: string; error?: string }
      | null;
    if (!response.ok || !body?.code) {
      setError(body?.error || "Could not create a pairing code.");
      return;
    }
    setCode(body.code);
    setExpiresAt(body.expiresAt ?? null);
    setError("");
  }

  return (
    <section
      data-testid="settings-local-runner"
      className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
    >
      <h2 className="text-sm font-medium">Local runner</h2>
      <p className="mt-2 text-sm text-[var(--ui-muted-foreground)]">
        Pair a MacBook daemon to run task steps with the local Claude or Codex CLI.
      </p>
      {error ? (
        <FormError data-testid="settings-local-runner-error">{error}</FormError>
      ) : null}
      {runners.length === 0 ? (
        <p
          data-testid="settings-local-runner-status"
          className="mt-2 text-sm text-[var(--ui-muted-foreground)]"
        >
          No MacBook is paired.
        </p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {runners.map((runner) => (
            <li key={runner.id}>
              <p className="text-sm">{runner.name}</p>
              <p
                data-testid="settings-local-runner-status"
                className="text-sm text-[var(--ui-muted-foreground)]"
              >
                {statusText(runner)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        data-testid="settings-local-runner-pair"
        className="mt-2 min-h-11 px-2 text-sm"
        style={{ minHeight: 44 }}
        disabled={busy}
        onClick={() => void createCode()}
      >
        {busy ? "Creating code…" : "Create pairing code"}
      </button>
      {code ? (
        <p data-testid="settings-local-runner-code" className="mt-2 text-sm">
          Pairing code {code}
          {expiresAt ? ` · expires ${expiresAt}` : ""}
        </p>
      ) : null}
    </section>
  );
}
