"use client";

import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FormError } from "@/components/form-error";
import { NotificationsSettings } from "@/components/notifications-settings";
import { PasswordInput } from "@/components/password-input";
import { authClient } from "@/lib/auth-client";
import { releaseBrowserPushSubscription } from "@/lib/notifications/client";
import { formatIncludedCreditUsage } from "@/lib/shared-credit-copy";

type CatalogModel = {
  id: string;
  name: string;
  ownedBy: string;
};

type SettingsPayload = {
  mainModel: string | null;
  workerModel: string | null;
  effectiveMainModel: string;
  effectiveWorkerModel: string;
  aiGatewayKeyConfigured: boolean;
  aiGatewayKeySuffix: string | null;
  sharedCredit?: {
    applies: boolean;
    spentUsd: number;
    capUsd: number;
  };
};

const AI_GATEWAY_KEY_CREATE_URL =
  "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys%3FshowCreateKeyModal";

function gatewayKeyStatusText(settings: SettingsPayload | null) {
  if (!settings) return "Loading…";
  if (settings.aiGatewayKeyConfigured) {
    const suffix = settings.aiGatewayKeySuffix?.trim();
    return suffix ? `Using your key ••••${suffix}` : "Using your key";
  }
  return "Using default";
}

type SaveState = "idle" | "saving" | "saved" | "error";

type GithubInstallationView = {
  installationId: string;
  accountLogin: string;
  accountType: string;
  allowedRepoCount: number;
  writableRepoCount: number;
};

type GithubStatusPayload = {
  configured: boolean;
  installations: GithubInstallationView[];
  fallbackPatConfigured: boolean;
};

type ConnectorStatusView = {
  id: string;
  name: string;
  configured: boolean;
  status: "disconnected" | "connected" | "needs_reconnect" | "not_configured";
  accountName: string | null;
};

function parseConnectorStatus(value: unknown): ConnectorStatusView[] | null {
  if (!value || typeof value !== "object") return null;
  const body = value as { connectors?: unknown };
  if (!Array.isArray(body.connectors)) return null;
  const connectors: ConnectorStatusView[] = [];
  for (const row of body.connectors) {
    if (!row || typeof row !== "object") return null;
    const item = row as {
      id?: unknown;
      name?: unknown;
      configured?: unknown;
      status?: unknown;
      accountName?: unknown;
    };
    if (typeof item.id !== "string" || !item.id) return null;
    if (typeof item.name !== "string" || !item.name) return null;
    if (typeof item.configured !== "boolean") return null;
    if (
      item.status !== "disconnected" &&
      item.status !== "connected" &&
      item.status !== "needs_reconnect" &&
      item.status !== "not_configured"
    ) {
      return null;
    }
    connectors.push({
      id: item.id,
      name: item.name,
      configured: item.configured,
      status: item.status,
      accountName: typeof item.accountName === "string" ? item.accountName : null,
    });
  }
  return connectors;
}

function matchesQuery(model: CatalogModel, query: string) {
  if (!query) return true;
  const haystack = `${model.id} ${model.name} ${model.ownedBy}`.toLowerCase();
  return haystack.includes(query);
}

function asCount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;
}

function parseGithubStatus(value: unknown): GithubStatusPayload | null {
  if (!value || typeof value !== "object") return null;
  const body = value as {
    configured?: unknown;
    installations?: unknown;
    fallbackPatConfigured?: unknown;
  };
  if (typeof body.configured !== "boolean") return null;
  if (typeof body.fallbackPatConfigured !== "boolean") return null;
  if (!Array.isArray(body.installations)) return null;
  const installations: GithubInstallationView[] = [];
  for (const row of body.installations) {
    if (!row || typeof row !== "object") return null;
    const item = row as {
      installationId?: unknown;
      accountLogin?: unknown;
      accountType?: unknown;
      allowedRepoCount?: unknown;
      writableRepoCount?: unknown;
    };
    if (typeof item.installationId !== "string" || !item.installationId) return null;
    if (typeof item.accountLogin !== "string" || !item.accountLogin) return null;
    installations.push({
      installationId: item.installationId,
      accountLogin: item.accountLogin,
      accountType: typeof item.accountType === "string" ? item.accountType : "",
      allowedRepoCount: asCount(item.allowedRepoCount),
      writableRepoCount: asCount(item.writableRepoCount),
    });
  }
  return {
    configured: body.configured,
    installations,
    fallbackPatConfigured: body.fallbackPatConfigured,
  };
}

function repoCountLabel(installation: GithubInstallationView) {
  const readable = installation.allowedRepoCount;
  const writable = installation.writableRepoCount;
  if (readable === 0 && writable === 0) return "No linked repos";
  if (writable === readable) {
    return `${readable} ${readable === 1 ? "repo" : "repos"}`;
  }
  return `${readable} readable · ${writable} writable`;
}

export function SettingsView({
  headers,
  onBack,
}: {
  headers: Record<string, string>;
  onBack: () => void;
}) {
  const [models, setModels] = useState<CatalogModel[]>([]);
  const [defaultModel, setDefaultModel] = useState("");
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [mainQuery, setMainQuery] = useState("");
  const [workerQuery, setWorkerQuery] = useState("");
  const [mainModelsOpen, setMainModelsOpen] = useState(false);
  const [workerModelsOpen, setWorkerModelsOpen] = useState(false);
  const [modelRowOpen, setModelRowOpen] = useState(false);
  const [gatewayRowOpen, setGatewayRowOpen] = useState(
    () => typeof window !== "undefined" && window.location.hash === "#ai-gateway-key",
  );
  const [loadError, setLoadError] = useState("");
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState("");
  const [github, setGithub] = useState<GithubStatusPayload | null>(null);
  const [githubError, setGithubError] = useState("");
  const [githubBusyId, setGithubBusyId] = useState("");
  const [gatewayKey, setGatewayKey] = useState("");
  const [gatewayKeyBusy, setGatewayKeyBusy] = useState(false);
  const [gatewayKeyError, setGatewayKeyError] = useState("");
  const [connectors, setConnectors] = useState<ConnectorStatusView[] | null>(null);
  const [connectorError, setConnectorError] = useState("");
  const [connectorBusyId, setConnectorBusyId] = useState("");
  const settingsEpoch = useRef(0);
  const gatewaySectionRef = useRef<HTMLElement | null>(null);

  async function loadConnectors() {
    const response = await fetch("/api/connectors", { headers }).catch(() => null);
    if (!response) {
      setConnectors(null);
      setConnectorError("Could not load connection status.");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | { error?: string }
      | null;
    if (!response.ok) {
      setConnectors(null);
      setConnectorError(
        body?.error || `Could not load connection status. (${response.status})`,
      );
      return;
    }
    const parsed = parseConnectorStatus(body);
    if (!parsed) {
      setConnectors(null);
      setConnectorError("Could not load connection status.");
      return;
    }
    setConnectors(parsed);
    setConnectorError("");
  }

  async function loadGithubStatus() {
    const response = await fetch("/api/github/status", { headers }).catch(() => null);
    if (!response) {
      setGithub(null);
      setGithubError("Could not load GitHub connection status.");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | (GithubStatusPayload & { error?: string })
      | { error?: string }
      | null;
    if (!response.ok) {
      setGithub(null);
      setGithubError(
        (body && "error" in body && body.error) ||
          `Could not load GitHub connection status. (${response.status})`,
      );
      return;
    }
    const parsed = parseGithubStatus(body);
    if (!parsed) {
      setGithub(null);
      setGithubError("Could not load GitHub connection status.");
      return;
    }
    setGithub(parsed);
    setGithubError("");
  }

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#ai-gateway-key") return;
    const timer = window.setTimeout(() => {
      setGatewayRowOpen(true);
      gatewaySectionRef.current?.scrollIntoView({ block: "center" });
      const input = document.querySelector<HTMLInputElement>(
        '[data-testid="settings-gateway-key-input"]',
      );
      input?.focus();
    }, 50);
    return () => window.clearTimeout(timer);
  }, [loading]);

  useEffect(() => {
    let cancelled = false;
    const epoch = settingsEpoch.current;
    async function load() {
      setLoading(true);
      setLoadError("");
      setGithubError("");
      const [settingsRes, modelsRes, githubRes, connectorsRes] = await Promise.all([
        fetch("/api/settings", { headers }),
        fetch("/api/models", { headers }),
        fetch("/api/github/status", { headers }),
        fetch("/api/connectors", { headers }),
      ]).catch(() => [null, null, null, null] as const);
      if (cancelled) return;

      const connectorQueryError =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("connectorError")
          : null;
      if (!connectorsRes) {
        setConnectors(null);
        setConnectorError(connectorQueryError || "Could not load connection status.");
      } else {
        const connectorsBody = (await connectorsRes.json().catch(() => null)) as
          | { error?: string }
          | null;
        if (!connectorsRes.ok) {
          setConnectors(null);
          setConnectorError(
            connectorsBody?.error ||
              `Could not load connection status. (${connectorsRes.status})`,
          );
        } else {
          const parsedConnectors = parseConnectorStatus(connectorsBody);
          if (!parsedConnectors) {
            setConnectors(null);
            setConnectorError("Could not load connection status.");
          } else {
            setConnectors(parsedConnectors);
            setConnectorError(connectorQueryError || "");
          }
        }
      }

      if (!githubRes) {
        setGithub(null);
        setGithubError("Could not load GitHub connection status.");
      } else {
        const githubBody = (await githubRes.json().catch(() => null)) as
          | { error?: string }
          | null;
        if (!githubRes.ok) {
          setGithub(null);
          setGithubError(
            githubBody?.error ||
              `Could not load GitHub connection status. (${githubRes.status})`,
          );
        } else {
          const parsed = parseGithubStatus(githubBody);
          if (!parsed) {
            setGithub(null);
            setGithubError("Could not load GitHub connection status.");
          } else {
            setGithub(parsed);
            setGithubError("");
          }
        }
      }

      if (!settingsRes || !modelsRes) {
        setLoadError("Could not load settings.");
        setLoading(false);
        return;
      }
      if (!settingsRes.ok) {
        const body = (await settingsRes.json().catch(() => null)) as
          | { error?: string }
          | null;
        setLoadError(body?.error || `Could not load settings. (${settingsRes.status})`);
        setLoading(false);
        return;
      }
      if (!modelsRes.ok) {
        const body = (await modelsRes.json().catch(() => null)) as
          | { error?: string }
          | null;
        setLoadError(body?.error || `Could not load models. (${modelsRes.status})`);
        setLoading(false);
        return;
      }
      const nextSettings = (await settingsRes.json()) as SettingsPayload;
      const catalog = (await modelsRes.json()) as {
        models: CatalogModel[];
        defaultModel: string;
      };
      if (cancelled) return;
      if (epoch === settingsEpoch.current) {
        setSettings(nextSettings);
      }
      setModels(catalog.models);
      setDefaultModel(catalog.defaultModel);
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  const filteredMain = useMemo(
    () => models.filter((model) => matchesQuery(model, mainQuery.trim().toLowerCase())),
    [models, mainQuery],
  );
  const filteredWorker = useMemo(
    () =>
      models.filter((model) => matchesQuery(model, workerQuery.trim().toLowerCase())),
    [models, workerQuery],
  );
  const currentModelId = settings?.effectiveMainModel ?? defaultModel;
  const currentModelLabel =
    models.find((model) => model.id === currentModelId)?.name ??
    currentModelId ??
    "Default";

  async function save(patch: { mainModel?: string | null; workerModel?: string | null }) {
    setSaveState("saving");
    setSaveError("");
    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers,
      body: JSON.stringify(patch),
    }).catch(() => null);
    if (!response) {
      setSaveState("error");
      setSaveError("Could not save settings.");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | (SettingsPayload & { error?: string })
      | null;
    if (!response.ok || !body || body.error) {
      setSaveState("error");
      setSaveError(body?.error || `Could not save settings. (${response.status})`);
      return;
    }
    settingsEpoch.current += 1;
    setSettings(body);
    setSaveState("saved");
  }

  async function saveGatewayKey(nextKey: string | null) {
    setGatewayKeyBusy(true);
    setGatewayKeyError("");
    setSaveState("saving");
    setSaveError("");
    const response = await fetch("/api/settings", {
      method: "PATCH",
      headers,
      body: JSON.stringify({ aiGatewayApiKey: nextKey }),
    }).catch(() => null);
    if (!response) {
      setGatewayKeyBusy(false);
      setSaveState("error");
      setGatewayKeyError("Could not save the AI Gateway API key.");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | (SettingsPayload & { error?: string })
      | null;
    if (!response.ok || !body || body.error) {
      setGatewayKeyBusy(false);
      setSaveState("error");
      setGatewayKeyError(
        body?.error || `Could not save the AI Gateway API key. (${response.status})`,
      );
      return;
    }
    settingsEpoch.current += 1;
    setSettings(body);
    setGatewayKey("");
    setGatewayKeyBusy(false);
    setSaveState("saved");
  }

  async function disconnectConnector(connectorId: string) {
    setConnectorBusyId(connectorId);
    setConnectorError("");
    const response = await fetch(`/api/connectors/${connectorId}`, {
      method: "DELETE",
      headers,
    }).catch(() => null);
    if (!response) {
      setConnectorBusyId("");
      setConnectorError("Could not disconnect.");
      return;
    }
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) {
      setConnectorBusyId("");
      setConnectorError(body?.error || `Could not disconnect. (${response.status})`);
      return;
    }
    await loadConnectors();
    setConnectorBusyId("");
  }

  async function disconnectGithub(installationId: string) {
    setGithubBusyId(installationId);
    setGithubError("");
    const response = await fetch(`/api/github/installations/${installationId}`, {
      method: "DELETE",
      headers,
    }).catch(() => null);
    if (!response) {
      setGithubBusyId("");
      setGithubError("Could not disconnect GitHub.");
      return;
    }
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    if (!response.ok) {
      setGithubBusyId("");
      setGithubError(
        body?.error || `Could not disconnect GitHub. (${response.status})`,
      );
      return;
    }
    await loadGithubStatus();
    setGithubBusyId("");
  }

  return (
    <div
      data-testid="settings-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="mx-auto min-h-0 w-full max-w-[720px] flex-1 overflow-y-auto px-5 pb-10 pt-2 md:px-10 md:pt-12">
        <h1 className="mb-6 text-[34px] leading-[1.15] font-semibold tracking-[-0.035em] md:text-[40px]">
          Settings
        </h1>
        {loading ? (
          <p
            data-testid="settings-loading"
            className="mb-3 text-sm text-[var(--ui-muted-foreground)]"
          >
            Loading…
          </p>
        ) : null}

        {loadError ? (
          <FormError data-testid="settings-error">{loadError}</FormError>
        ) : null}

        {saveState === "saved" ? (
          <p
            data-testid="settings-saved"
            className="mb-3 text-sm text-[var(--ui-muted-foreground)]"
          >
            Saved
          </p>
        ) : null}
        {saveState === "saving" ? (
          <p className="mb-3 text-sm text-[var(--ui-muted-foreground)]">Saving…</p>
        ) : null}
        {saveError ? (
          <FormError data-testid="settings-error">{saveError}</FormError>
        ) : null}

        <NotificationsSettings headers={headers} />

        <div className="mb-2 flex flex-col">
          <button
            type="button"
            data-testid="settings-model-row"
            className="flex min-h-14 w-full cursor-pointer items-center justify-between border-b border-[var(--ui-border)] text-left text-[17px] hover:opacity-80"
            style={{ minHeight: 56 }}
            onClick={() => setModelRowOpen((current) => !current)}
          >
            <span>Model</span>
            <span className="text-[var(--ui-muted-foreground)]">
              {currentModelLabel} <span aria-hidden>⌄</span>
            </span>
          </button>
          <button
            type="button"
            data-testid="settings-gateway-row"
            className="flex min-h-14 w-full cursor-pointer items-center justify-between border-b border-[var(--ui-border)] text-left text-[17px] hover:opacity-80"
            style={{ minHeight: 56 }}
            onClick={() => setGatewayRowOpen((current) => !current)}
          >
            <span>AI Gateway key</span>
            <span className="tracking-[0.2em] text-[var(--ui-muted-foreground)]">
              {settings?.aiGatewayKeyConfigured ? "••••••••" : "Not set"}
            </span>
          </button>
          {settings?.sharedCredit?.applies ? (
            <p
              data-testid="settings-shared-credit-usage"
              className="border-b border-[var(--ui-border)] py-3 text-sm text-[var(--ui-muted-foreground)]"
            >
              {formatIncludedCreditUsage(
                settings.sharedCredit.spentUsd,
                settings.sharedCredit.capUsd,
              )}
            </p>
          ) : null}
        </div>

        <nav data-testid="settings-nav-links" className="mb-8 flex flex-col">
          <Link
            href="/memory"
            data-testid="settings-memory-link"
            className="flex min-h-14 cursor-pointer items-center justify-between border-b border-[var(--ui-border)] text-[17px] text-[var(--ui-foreground)] no-underline hover:opacity-80"
            style={{ minHeight: 56 }}
          >
            Memory
            <span aria-hidden className="text-[var(--ui-muted-foreground)]">
              ›
            </span>
          </Link>
          <Link
            href="/usage"
            data-testid="settings-usage-link"
            className="flex min-h-14 cursor-pointer items-center justify-between border-b border-[var(--ui-border)] text-[17px] text-[var(--ui-foreground)] no-underline hover:opacity-80"
            style={{ minHeight: 56 }}
          >
            Usage
            <span aria-hidden className="text-[var(--ui-muted-foreground)]">
              ›
            </span>
          </Link>
          <Link
            href="/settings/capabilities"
            data-testid="settings-capabilities-link"
            className="flex min-h-14 cursor-pointer items-center justify-between border-b border-[var(--ui-border)] text-[17px] text-[var(--ui-foreground)] no-underline hover:opacity-80"
            style={{ minHeight: 56 }}
          >
            Capabilities
            <span aria-hidden className="text-[var(--ui-muted-foreground)]">
              ›
            </span>
          </Link>
          <Link
            href="/settings/password"
            data-testid="settings-password-link"
            className="flex min-h-14 cursor-pointer items-center justify-between border-b border-[var(--ui-border)] text-[17px] text-[var(--ui-foreground)] no-underline hover:opacity-80"
            style={{ minHeight: 56 }}
          >
            Password
            <span aria-hidden className="text-[var(--ui-muted-foreground)]">
              ›
            </span>
          </Link>
        </nav>

        <section
          className={`mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3 ${
            modelRowOpen ? "" : "hidden"
          }`}
        >
          <Field name="main-model">
            <FieldLabel>Main router model</FieldLabel>
            <p className="mb-2 text-sm text-[var(--ui-muted-foreground)]">
              Current {settings?.effectiveMainModel ?? defaultModel ?? "default"}
            </p>
            <Input
              data-testid="main-model-search"
              type="search"
              aria-label="Search main router models"
              placeholder="Search models"
              value={mainQuery}
              onValueChange={setMainQuery}
            />
          </Field>
          <div className="mt-2 flex flex-col">
            <button
              type="button"
              data-testid="main-model-default"
              className="min-h-11 rounded-xl px-2 text-left text-sm"
              style={{ minHeight: 44 }}
              onClick={() => void save({ mainModel: null })}
            >
              Use default
              {settings?.mainModel == null ? " ✓" : ""}
            </button>
            <button
              type="button"
              data-testid="main-model-toggle"
              className="min-h-11 rounded-xl px-2 text-left text-sm"
              style={{ minHeight: 44 }}
              onClick={() => setMainModelsOpen((current) => !current)}
            >
              {mainModelsOpen || mainQuery.trim()
                ? "Hide models"
                : `Show models (${filteredMain.length})`}
            </button>
            {mainModelsOpen || mainQuery.trim()
              ? filteredMain.map((model) => (
              <button
                key={model.id}
                type="button"
                data-testid="main-model-option"
                data-model-id={model.id}
                className="min-h-11 rounded-xl px-2 text-left"
                style={{ minHeight: 44 }}
                onClick={() => void save({ mainModel: model.id })}
              >
                <span className="block truncate text-sm">
                  {model.name}
                  {settings?.mainModel === model.id ? " ✓" : ""}
                </span>
                <span className="block truncate text-sm text-[var(--ui-muted-foreground)]">
                  {model.id}
                </span>
              </button>
            ))
              : null}
          </div>
        </section>

        <section
          className={`mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3 ${
            modelRowOpen ? "" : "hidden"
          }`}
        >
          <Field name="worker-model">
            <FieldLabel>Worker model</FieldLabel>
            <p className="mb-2 text-sm text-[var(--ui-muted-foreground)]">
              Current {settings?.effectiveWorkerModel ?? defaultModel ?? "default"}
            </p>
            <Input
              data-testid="worker-model-search"
              type="search"
              aria-label="Search worker models"
              placeholder="Search models"
              value={workerQuery}
              onValueChange={setWorkerQuery}
            />
          </Field>
          <div className="mt-2 flex flex-col">
            <button
              type="button"
              data-testid="worker-model-same"
              className="min-h-11 rounded-xl px-2 text-left text-sm"
              style={{ minHeight: 44 }}
              onClick={() => void save({ workerModel: null })}
            >
              Same as main model
              {settings?.workerModel == null ? " ✓" : ""}
            </button>
            <button
              type="button"
              data-testid="worker-model-toggle"
              className="min-h-11 rounded-xl px-2 text-left text-sm"
              style={{ minHeight: 44 }}
              onClick={() => setWorkerModelsOpen((current) => !current)}
            >
              {workerModelsOpen || workerQuery.trim()
                ? "Hide models"
                : `Show models (${filteredWorker.length})`}
            </button>
            {workerModelsOpen || workerQuery.trim()
              ? filteredWorker.map((model) => (
              <button
                key={model.id}
                type="button"
                data-testid="worker-model-option"
                data-model-id={model.id}
                className="min-h-11 rounded-xl px-2 text-left"
                style={{ minHeight: 44 }}
                onClick={() => void save({ workerModel: model.id })}
              >
                <span className="block truncate text-sm">
                  {model.name}
                  {settings?.workerModel === model.id ? " ✓" : ""}
                </span>
                <span className="block truncate text-sm text-[var(--ui-muted-foreground)]">
                  {model.id}
                </span>
              </button>
            ))
              : null}
          </div>
        </section>

        <section
          ref={gatewaySectionRef}
          id="ai-gateway-key"
          data-testid="settings-gateway-key"
          className={`mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3 ${
            gatewayRowOpen ? "" : "hidden"
          }`}
        >
          <Field name="ai-gateway-api-key">
            <FieldLabel>AI Gateway API key</FieldLabel>
            <p
              data-testid="settings-gateway-key-status"
              className="mb-2 text-sm text-[var(--ui-muted-foreground)]"
            >
              {gatewayKeyStatusText(settings)}
            </p>
            <p className="mb-2 text-sm text-[var(--ui-muted-foreground)]">
              Create a key in Vercel, then paste it here.{" "}
              <a
                href={AI_GATEWAY_KEY_CREATE_URL}
                data-testid="settings-gateway-key-create"
                className="underline"
                target="_blank"
                rel="noreferrer"
              >
                Create AI Gateway key
              </a>
            </p>
            <PasswordInput
              data-testid="settings-gateway-key-input"
              autoComplete="off"
              aria-label="AI Gateway API key"
              placeholder="Paste AI Gateway API key"
              value={gatewayKey}
              onValueChange={setGatewayKey}
              showLabel="Show AI Gateway API key"
              hideLabel="Hide AI Gateway API key"
            />
          </Field>
          {gatewayKeyError ? (
            <FormError data-testid="settings-gateway-key-error">
              {gatewayKeyError}
            </FormError>
          ) : null}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              data-testid="settings-gateway-key-save"
              className="min-h-11 rounded-xl px-3 text-sm"
              style={{ minHeight: 44 }}
              disabled={gatewayKeyBusy || !gatewayKey.trim()}
              onClick={() => void saveGatewayKey(gatewayKey)}
            >
              {gatewayKeyBusy ? "Saving…" : "Save"}
            </button>
            <button
              type="button"
              data-testid="settings-gateway-key-clear"
              className="min-h-11 rounded-xl px-3 text-sm"
              style={{ minHeight: 44 }}
              disabled={gatewayKeyBusy || !settings?.aiGatewayKeyConfigured}
              onClick={() => void saveGatewayKey(null)}
            >
              Clear
            </button>
          </div>
        </section>

        <section className="mb-8 mt-8">
          <h2 className="sr-only">Account</h2>
          <button
            type="button"
            data-testid="settings-sign-out"
            className="min-h-11 cursor-pointer px-0 text-left text-[17px] text-[var(--ui-foreground)] hover:opacity-80"
            style={{ minHeight: 44 }}
            onClick={() => {
              void (async () => {
                await releaseBrowserPushSubscription(headers);
                document.cookie = "busyboy_test_user=; path=/; max-age=0";
                await authClient.signOut().catch(() => undefined);
                router.push("/sign-in");
                router.refresh();
              })();
            }}
          >
            Sign out
          </button>
        </section>

        <section
          data-testid="settings-connections"
          className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
        >
          <h2 className="text-sm font-medium">Connections</h2>
          {loading && !connectors && !connectorError ? (
            <p className="mt-2 text-sm text-[var(--ui-muted-foreground)]">Loading…</p>
          ) : null}
          {connectorError ? (
            <FormError data-testid="settings-connections-error">{connectorError}</FormError>
          ) : null}
          <div className="mt-2 flex flex-col">
            {(connectors ?? []).map((connector) => (
              <div
                key={connector.id}
                data-testid={`settings-connector-${connector.id}`}
                className="flex min-h-11 items-center justify-between gap-2 py-1"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm">{connector.name}</p>
                  <p
                    data-testid={`settings-connector-${connector.id}-status`}
                    className="truncate text-sm text-[var(--ui-muted-foreground)]"
                  >
                    {connector.status === "not_configured"
                      ? "Not configured"
                      : connector.status === "needs_reconnect"
                        ? `Reconnect ${connector.accountName ?? connector.name}`
                        : connector.status === "connected"
                          ? connector.accountName
                          : "Not connected"}
                  </p>
                </div>
                {connector.status === "not_configured" ? (
                  <span
                    data-testid={`settings-connector-${connector.id}-unconfigured`}
                    className="shrink-0 text-sm text-[var(--ui-muted-foreground)]"
                  >
                    Not configured
                  </span>
                ) : connector.status === "connected" ? (
                  <button
                    type="button"
                    data-testid={`settings-connector-${connector.id}-disconnect`}
                    className="min-h-11 shrink-0 px-2 text-sm"
                    style={{ minHeight: 44 }}
                    disabled={connectorBusyId === connector.id}
                    onClick={() => void disconnectConnector(connector.id)}
                  >
                    {connectorBusyId === connector.id ? "Disconnecting…" : "Disconnect"}
                  </button>
                ) : (
                  <a
                    href={`/api/connectors/${connector.id}/connect`}
                    data-testid={`settings-connector-${connector.id}-connect`}
                    className="inline-flex min-h-11 shrink-0 items-center px-2 text-sm"
                    style={{ minHeight: 44 }}
                  >
                    {connector.status === "needs_reconnect" ? "Reconnect" : "Connect"}
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>

        <section
          data-testid="settings-github"
          className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
        >
          <h2 className="text-sm font-medium">GitHub</h2>
          {loading && !github && !githubError ? (
            <p className="mt-2 text-sm text-[var(--ui-muted-foreground)]">Loading…</p>
          ) : null}
          {githubError ? (
            <FormError data-testid="settings-github-error">{githubError}</FormError>
          ) : null}
          {!githubError && github && !github.configured ? (
            <div data-testid="settings-github-unconfigured" className="mt-2">
              <p className="text-sm text-[var(--ui-muted-foreground)]">
                GitHub App environment variables are not configured.
              </p>
              {github.fallbackPatConfigured ? (
                <p
                  data-testid="settings-github-fallback"
                  className="mt-1 text-sm text-[var(--ui-muted-foreground)]"
                >
                  A fallback GitHub token is configured for the default repository.
                </p>
              ) : null}
            </div>
          ) : null}
          {!githubError && github?.configured && github.installations.length === 0 ? (
            <div className="mt-2">
              <p className="mb-2 text-sm text-[var(--ui-muted-foreground)]">
                Connect a GitHub account to authorize repositories.
              </p>
              <a
                href="/api/github/install"
                data-testid="settings-github-connect"
                className="inline-flex min-h-11 items-center text-sm"
                style={{ minHeight: 44 }}
              >
                Connect GitHub
              </a>
            </div>
          ) : null}
          {!githubError && github?.configured && github.installations.length > 0 ? (
            <div className="mt-2 flex flex-col">
              {github.installations.map((installation) => (
                <div
                  key={installation.installationId}
                  data-testid="settings-github-installation"
                  data-installation-id={installation.installationId}
                  className="flex min-h-11 items-center justify-between gap-2 py-1"
                >
                  <div className="min-w-0">
                    <p
                      data-testid="settings-github-account"
                      className="truncate text-sm"
                    >
                      {installation.accountLogin}
                    </p>
                    <p
                      data-testid="settings-github-repos"
                      className="truncate text-sm text-[var(--ui-muted-foreground)]"
                    >
                      {repoCountLabel(installation)}
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="settings-github-disconnect"
                    className="min-h-11 shrink-0 px-2 text-sm"
                    style={{ minHeight: 44 }}
                    disabled={githubBusyId === installation.installationId}
                    onClick={() => void disconnectGithub(installation.installationId)}
                  >
                    {githubBusyId === installation.installationId
                      ? "Disconnecting…"
                      : "Disconnect"}
                  </button>
                </div>
              ))}
              <a
                href="/api/github/install"
                data-testid="settings-github-manage"
                className="inline-flex min-h-11 items-center text-sm"
                style={{ minHeight: 44 }}
              >
                Connect another account / Manage
              </a>
            </div>
          ) : null}
        </section>

        <button type="button" className="sr-only" onClick={onBack}>
          Back to chat
        </button>
      </div>
    </div>
  );
}
