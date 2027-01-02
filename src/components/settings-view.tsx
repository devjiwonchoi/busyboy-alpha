"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FormError } from "@/components/form-error";
import { Icon } from "@/components/icons";
import { NotificationsSettings } from "@/components/notifications-settings";
import { applyAppearance, readAppearance, type AppearanceChoice } from "@/lib/appearance";
import { authClient } from "@/lib/auth-client";
import {
  DIFFICULTY_TIER_HINTS,
  DIFFICULTY_TIER_LABELS,
  DIFFICULTY_TIERS,
  emptyDifficultyModels,
  type DifficultyModels,
  type DifficultyTier,
} from "@/lib/difficulty-models-shared";
import { releaseBrowserPushSubscription } from "@/lib/notifications/client";
import { formatIncludedCreditUsage } from "@/lib/shared-credit-copy";
import { CaretRightIcon, CheckCircleIcon } from "@/ui/icons";
import { ScrollArea } from "@/ui/scroll-area";
import { PageHeader } from "@/ui/shell";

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
  difficultyModels?: DifficultyModels;
  sharedCredit?: {
    applies: boolean;
    spentUsd: number;
    capUsd: number;
  };
};

type SaveState = "idle" | "saving" | "saved" | "error";

function DifficultyTierPicker({
  tier,
  selected,
  models,
  onClose,
  onPick,
}: {
  tier: DifficultyTier;
  selected: string | null;
  models: CatalogModel[];
  onClose: () => void;
  onPick: (modelId: string | null) => void;
}) {
  const options = [
    { id: null as string | null, label: "Auto (vercel/auto decides)" },
    ...models
      .filter((model) => model.id !== "vercel/auto")
      .map((model) => ({ id: model.id, label: model.id })),
  ];

  return (
    <Dialog
      open
      presentation="sheet"
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogBackdrop className="scrim" />
      <DialogContent
        data-testid="difficulty-tier-sheet"
        className="sheet-layer tier-sheet-layer"
      >
        <div className="sheet" data-tier-sheet="">
          <div className="sheet-head">
            <DialogTitle className="t-section">
              {DIFFICULTY_TIER_LABELS[tier]} requests
            </DialogTitle>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close"
              onClick={onClose}
            >
              <Icon name="x" size={20} />
            </button>
          </div>
          <div className="picker-list">
            {options.map((option) => {
              const pressed = selected === option.id;
              return (
                <button
                  key={option.id ?? "auto"}
                  type="button"
                  className="list-row"
                  data-testid={
                    option.id
                      ? `difficulty-${tier}-option`
                      : `difficulty-${tier}-auto`
                  }
                  data-model-id={option.id ?? undefined}
                  aria-pressed={pressed}
                  onClick={() => onPick(option.id)}
                >
                  <span className="t-body grow">{option.label}</span>
                  {pressed ? (
                    <span className="trail">
                      <CheckCircleIcon size={20} className="c-success" />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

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
}: {
  headers: Record<string, string>;
}) {
  const [models, setModels] = useState<CatalogModel[]>([]);
  const [defaultModel, setDefaultModel] = useState("");
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [mainQuery] = useState("");
  const [mainModelsOpen, setMainModelsOpen] = useState(false);
  const [workerModelsOpen, setWorkerModelsOpen] = useState(false);
  const [difficultyTierOpen, setDifficultyTierOpen] = useState<DifficultyTier | null>(
    null,
  );
  const [modelRowOpen, setModelRowOpen] = useState(false);
  const [appearance, setAppearance] = useState<AppearanceChoice>(() => readAppearance());
  const [loadError, setLoadError] = useState("");
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState("");
  const [github, setGithub] = useState<GithubStatusPayload | null>(null);
  const [githubError, setGithubError] = useState("");
  const [githubBusyId, setGithubBusyId] = useState("");
  const [connectors, setConnectors] = useState<ConnectorStatusView[] | null>(null);
  const [connectorError, setConnectorError] = useState("");
  const [connectorBusyId, setConnectorBusyId] = useState("");
  const settingsEpoch = useRef(0);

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
    applyAppearance(appearance);
  }, [appearance]);

  useEffect(() => {
    if (saveState !== "saved") return;
    document
      .querySelector("[data-testid='settings-saved']")
      ?.scrollIntoView({ block: "nearest" });
  }, [saveState]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.location.hash !== "#ai-gateway-key") return;
    router.replace("/settings/key");
  }, [router]);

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
  const filteredWorker = models;

  async function save(patch: {
    mainModel?: string | null;
    workerModel?: string | null;
    difficultyModels?: DifficultyModels;
  }) {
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

  async function loadConnectors() {
    const response = await fetch("/api/connectors", { headers }).catch(() => null);
    if (!response) {
      setConnectors(null);
      setConnectorError("Could not load connection status.");
      return;
    }
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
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

  const usageTrail = settings?.sharedCredit?.applies
    ? `$${(settings.sharedCredit.spentUsd ?? 0).toFixed(2)} of $${(settings.sharedCredit.capUsd ?? 5).toFixed(2)}`
    : null;
  const keyTrail = "••••••";
  const modelTrail = settings?.effectiveMainModel ?? defaultModel ?? "vercel/auto";

  return (
    <div className="subpage flex min-h-0 flex-1 flex-col">
      <PageHeader
        title="Settings"
        backHref="/"
        backLabel="Chat"
        backTestId="settings-back"
      />
      <div data-testid="settings-screen" className="flex min-h-0 flex-1 flex-col">
        <ScrollArea>
          <div className="column page-pad sections">
            {loading ? (
              <p data-testid="settings-loading" className="t-meta muted">
                Loading…
              </p>
            ) : null}
            {loadError ? (
              <FormError data-testid="settings-error">{loadError}</FormError>
            ) : null}
            {saveState === "saved" ? (
              <p data-testid="settings-saved" className="t-meta muted">Saved</p>
            ) : null}
            {saveError ? (
              <FormError data-testid="settings-error">{saveError}</FormError>
            ) : null}

            <div className="stack stack-1">
              <Link
                href="/settings/key"
                data-testid="settings-gateway-row"
                className="list-row"
              >
                <span className="t-body grow">AI Gateway key</span>
                <span className="trail">
                  {keyTrail ? <span className="t-body muted">{keyTrail}</span> : null}
                  <CaretRightIcon size={16} />
                </span>
              </Link>
              <button
                type="button"
                data-testid="settings-model-row"
                className="list-row is-static"
                onClick={() => setModelRowOpen((current) => !current)}
              >
                <span className="t-body grow">Model</span>
                <span className="trail">
                  <span className="t-body muted">{modelTrail}</span>
                </span>
              </button>
              <Link href="/memory" data-testid="settings-memory-link" className="list-row">
                <span className="t-body grow">Memory</span>
                <span className="trail"><CaretRightIcon size={16} /></span>
              </Link>
              <Link href="/usage" data-testid="settings-usage-link" className="list-row">
                <span className="t-body grow">Usage</span>
                <span className="trail">
                  {usageTrail ? <span className="t-body muted">{usageTrail}</span> : null}
                  <CaretRightIcon size={16} />
                </span>
              </Link>
              <Link
                href="/settings/password"
                data-testid="settings-password-link"
                className="list-row"
              >
                <span className="t-body grow">Password</span>
                <span className="trail"><CaretRightIcon size={16} /></span>
              </Link>
              <NotificationsSettings headers={headers} />
            </div>

            <p data-testid="settings-shared-credit-usage" className="sr-only">
              {settings?.sharedCredit
                ? formatIncludedCreditUsage(
                    settings.sharedCredit.spentUsd,
                    settings.sharedCredit.capUsd,
                  )
                : ""}
            </p>

            <section className="section">
              <h2 className="section-title" data-section-header="">Appearance</h2>
              <div className="segmented" role="group" aria-label="Appearance">
                {(["system", "light", "dark"] as const).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    aria-pressed={appearance === choice}
                    onClick={() => {
                      setAppearance(choice);
                      applyAppearance(choice);
                    }}
                  >
                    {choice.charAt(0).toUpperCase() + choice.slice(1)}
                  </button>
                ))}
              </div>
            </section>

            <section className="section" data-testid="settings-difficulty-models">
              <h2 className="section-title" data-section-header="">Model per difficulty</h2>
              <p className="t-meta muted">
                vercel/auto picks a model for each request. Choose a model to use for a difficulty instead.
              </p>
              <div className="stack stack-1">
                {DIFFICULTY_TIERS.map((tier) => {
                  const selected =
                    settings?.difficultyModels?.[tier] ?? emptyDifficultyModels()[tier];
                  return (
                    <button
                      key={tier}
                      type="button"
                      className="tier-row"
                      data-testid={`difficulty-${tier}-row`}
                      aria-haspopup="dialog"
                      onClick={() => setDifficultyTierOpen(tier)}
                    >
                      <span className="row-text">
                        <span className="t-body">{DIFFICULTY_TIER_LABELS[tier]}</span>
                        <span className="t-meta muted">{DIFFICULTY_TIER_HINTS[tier]}</span>
                      </span>
                      <span className="trail">
                        <span className="t-body">{selected ?? "Auto"}</span>
                        <CaretRightIcon size={16} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
            {difficultyTierOpen ? (
              <DifficultyTierPicker
                tier={difficultyTierOpen}
                selected={
                  settings?.difficultyModels?.[difficultyTierOpen] ??
                  emptyDifficultyModels()[difficultyTierOpen]
                }
                models={models}
                onClose={() => setDifficultyTierOpen(null)}
                onPick={(modelId) => {
                  const tier = difficultyTierOpen;
                  setDifficultyTierOpen(null);
                  void save({
                    difficultyModels: {
                      ...emptyDifficultyModels(),
                      ...settings?.difficultyModels,
                      [tier]: modelId,
                    },
                  });
                }}
              />
            ) : null}

            <p className="t-meta muted">
              Included credit resets monthly. Add your own key to go beyond $5.00.
            </p>

            <div className={modelRowOpen ? "stack stack-2" : "hidden"}>
              <p className="t-body strong">Main router model</p>
              <button
                type="button"
                data-testid="main-model-toggle"
                className="list-row"
                onClick={() => setMainModelsOpen((current) => !current)}
              >
                <span className="t-body grow">
                  {mainModelsOpen || mainQuery.trim()
                    ? "Hide models"
                    : `Show models (${filteredMain.length})`}
                </span>
              </button>
              <button
                type="button"
                data-testid="main-model-default"
                className="list-row"
                onClick={() => void save({ mainModel: null })}
              >
                <span className="t-body grow">Use default</span>
              </button>
              {mainModelsOpen || mainQuery.trim()
                ? filteredMain.map((model) => (
                    <button
                      key={model.id}
                      type="button"
                      data-testid="main-model-option"
                      data-model-id={model.id}
                      className="list-row"
                      onClick={() => void save({ mainModel: model.id })}
                    >
                      <span className="t-body grow">
                        {model.name}
                        {settings?.mainModel === model.id ? " ✓" : ""}
                      </span>
                      <span className="t-meta muted">{model.id}</span>
                    </button>
                  ))
                : null}
              <p className="t-body strong">Worker model</p>
              <button
                type="button"
                data-testid="worker-model-same"
                className="list-row"
                onClick={() => void save({ workerModel: null })}
              >
                <span className="t-body grow">
                  Same as main model
                  {settings?.workerModel == null ? " ✓" : ""}
                </span>
              </button>
              <button
                type="button"
                data-testid="worker-model-toggle"
                className="list-row"
                onClick={() => setWorkerModelsOpen((current) => !current)}
              >
                <span className="t-body grow">
                  {workerModelsOpen
                    ? "Hide models"
                    : `Show models (${filteredWorker.length})`}
                </span>
              </button>
              {workerModelsOpen
                ? filteredWorker.map((model) => (
                    <button
                      key={model.id}
                      type="button"
                      data-testid="worker-model-option"
                      data-model-id={model.id}
                      className="list-row"
                      onClick={() => void save({ workerModel: model.id })}
                    >
                      <span className="t-body grow">
                        {model.name}
                        {settings?.workerModel === model.id ? " ✓" : ""}
                      </span>
                      <span className="t-meta muted">{model.id}</span>
                    </button>
                  ))
                : null}
            </div>

            <nav data-testid="settings-nav-links" className="stack stack-1">
              <Link
                href="/settings/capabilities"
                data-testid="settings-capabilities-link"
                className="list-row"
              >
                <span className="t-body grow">Capabilities</span>
                <span className="trail"><CaretRightIcon size={16} /></span>
              </Link>
            </nav>

            <section data-testid="settings-connections" className="section">
              <h2 className="section-title" data-section-header="">Connections</h2>
              {connectorError ? (
                <FormError data-testid="settings-connections-error">{connectorError}</FormError>
              ) : null}
              {(connectors ?? []).map((connector) => (
                <div
                  key={connector.id}
                  data-testid={`settings-connector-${connector.id}`}
                  className="list-row is-static"
                >
                  <span className="t-body grow">{connector.name}</span>
                  <span
                    data-testid={`settings-connector-${connector.id}-status`}
                    className="t-meta muted"
                  >
                    {connector.status === "connected"
                      ? connector.accountName
                      : connector.status === "needs_reconnect"
                        ? "Reconnect"
                        : connector.status === "not_configured"
                          ? "Not configured"
                          : "Not connected"}
                  </span>
                  {connector.status === "not_configured" ? (
                    <span
                      data-testid={`settings-connector-${connector.id}-unconfigured`}
                      className="sr-only"
                    >
                      Not configured
                    </span>
                  ) : connector.status === "connected" ? (
                    <button
                      type="button"
                      data-testid={`settings-connector-${connector.id}-disconnect`}
                      className="min-h-tap t-body"
                      disabled={connectorBusyId === connector.id}
                      onClick={() => void disconnectConnector(connector.id)}
                    >
                      {connectorBusyId === connector.id ? "Disconnecting…" : "Disconnect"}
                    </button>
                  ) : (
                    <a
                      href={`/api/connectors/${connector.id}/connect`}
                      data-testid={`settings-connector-${connector.id}-connect`}
                      className="inline-flex min-h-tap items-center t-body"
                    >
                      Connect
                    </a>
                  )}
                </div>
              ))}
            </section>

            <section data-testid="settings-github" className="section">
              <h2 className="section-title" data-section-header="">GitHub</h2>
              {githubError ? (
                <FormError data-testid="settings-github-error">{githubError}</FormError>
              ) : null}
              {!githubError && github && !github.configured ? (
                <div data-testid="settings-github-unconfigured">
                  <p className="t-meta muted">
                    GitHub App environment variables are not configured.
                  </p>
                  {github.fallbackPatConfigured ? (
                    <p data-testid="settings-github-fallback" className="t-meta muted">
                      A fallback GitHub token is configured for the default repository.
                    </p>
                  ) : null}
                </div>
              ) : null}
              {!githubError && github?.configured && github.installations.length === 0 ? (
                <a
                  href="/api/github/install"
                  data-testid="settings-github-connect"
                  className="list-row"
                >
                  <span className="t-body grow">Connect GitHub</span>
                </a>
              ) : null}
              {!githubError && github?.configured && github.installations.length > 0
                ? github.installations.map((installation) => (
                    <div
                      key={installation.installationId}
                      data-testid="settings-github-installation"
                      data-installation-id={installation.installationId}
                      className="list-row is-static"
                    >
                      <span className="row-text grow">
                        <span data-testid="settings-github-account" className="t-body">
                          {installation.accountLogin}
                        </span>
                        <span data-testid="settings-github-repos" className="t-meta muted">
                          {repoCountLabel(installation)}
                        </span>
                      </span>
                      <button
                        type="button"
                        data-testid="settings-github-disconnect"
                        className="min-h-tap t-body"
                        disabled={githubBusyId === installation.installationId}
                        onClick={() => void disconnectGithub(installation.installationId)}
                      >
                        Disconnect
                      </button>
                    </div>
                  ))
                : null}
              {!githubError && github?.configured && github.installations.length > 0 ? (
                <a
                  href="/api/github/install"
                  data-testid="settings-github-manage"
                  className="list-row"
                >
                  <span className="t-body grow">Connect another account / Manage</span>
                </a>
              ) : null}
            </section>

            <button
              type="button"
              data-testid="settings-sign-out"
              className="list-row"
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
              <span className="t-body grow">Sign out</span>
            </button>
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}
