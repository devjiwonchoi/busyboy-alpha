"use client";

import { useEffect, useState } from "react";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/ui/shell";
import { ScrollArea } from "@/ui/scroll-area";

type SettingsPayload = {
  aiGatewayKeyConfigured: boolean;
  aiGatewayKeySuffix: string | null;
};

function gatewayKeyStatusText(settings: SettingsPayload | null) {
  if (!settings) return "Loading…";
  if (settings.aiGatewayKeyConfigured) {
    const suffix = settings.aiGatewayKeySuffix?.trim();
    return suffix ? `Using your key ••••${suffix}` : "Using your key";
  }
  return "Using default";
}

export function GatewayKeyView({
  headers,
}: {
  headers: Record<string, string>;
}) {
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [gatewayKey, setGatewayKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const response = await fetch("/api/settings", { headers }).catch(() => null);
      if (cancelled) return;
      if (!response?.ok) {
        setError("Could not load the AI Gateway key.");
        return;
      }
      const body = (await response.json().catch(() => null)) as SettingsPayload | null;
      if (!cancelled && body) setSettings(body);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  async function save(nextKey: string | null) {
    setBusy(true);
    setError("");
    setSaved(false);
    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ aiGatewayApiKey: nextKey }),
    }).catch(() => null);
    if (!response) {
      setBusy(false);
      setError("Could not save the AI Gateway API key.");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | (SettingsPayload & { error?: string })
      | null;
    if (!response.ok || !body || body.error) {
      setBusy(false);
      setError(body?.error || `Could not save the AI Gateway API key. (${response.status})`);
      return;
    }
    setSettings(body);
    setGatewayKey("");
    setBusy(false);
    setSaved(true);
  }

  const configured = Boolean(settings?.aiGatewayKeyConfigured);

  return (
    <div className="subpage flex min-h-0 flex-1 flex-col" data-testid="key-screen">
      <PageHeader
        title="AI Gateway key"
        backHref="/settings"
        backLabel="Settings"
        backTestId="key-back"
      />
      <ScrollArea>
        <div className="column page-pad sections">
          <form
            className="stack stack-4"
            data-testid="settings-gateway-key"
            onSubmit={(event) => {
              event.preventDefault();
              if (!gatewayKey.trim()) {
                if (configured) void save(null);
                return;
              }
              void save(gatewayKey);
            }}
          >
            <label className="field">
              <span className="t-body strong">AI Gateway API key</span>
              <input
                className="input"
                data-testid="settings-gateway-key-input"
                type="password"
                placeholder="Paste your key"
                autoComplete="off"
                aria-label="AI Gateway API key"
                value={gatewayKey}
                onChange={(event) => setGatewayKey(event.target.value)}
              />
            </label>
            <p className="t-meta muted">
              Your key is stored encrypted. Leave it empty to use the included credit.
            </p>
            {configured ? (
              <p
                data-testid="settings-gateway-key-status"
                className="t-meta muted"
              >
                {gatewayKeyStatusText(settings)}
              </p>
            ) : (
              <p data-testid="settings-gateway-key-status" className="sr-only">
                {gatewayKeyStatusText(settings)}
              </p>
            )}
            {error ? (
              <FormError data-testid="settings-gateway-key-error">{error}</FormError>
            ) : null}
            {saved ? (
              <p data-testid="settings-saved" className="t-meta muted">
                Saved
              </p>
            ) : null}
            <button
              className="btn btn-primary btn-block"
              type="submit"
              data-testid="settings-gateway-key-save"
              disabled={busy}
            >
              {busy ? "Saving…" : "Save key"}
            </button>
            {configured ? (
              <button
                className="btn btn-secondary btn-block"
                type="button"
                data-testid="settings-gateway-key-clear"
                disabled={busy}
                onClick={() => void save(null)}
              >
                Clear
              </button>
            ) : null}
          </form>
        </div>
      </ScrollArea>
    </div>
  );
}
