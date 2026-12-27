"use client";

import { Button } from "@ui-sdk/react/button";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import { useEffect, useMemo, useState } from "react";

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
};

type SaveState = "idle" | "saving" | "saved" | "error";

function matchesQuery(model: CatalogModel, query: string) {
  if (!query) return true;
  const haystack = `${model.id} ${model.name} ${model.ownedBy}`.toLowerCase();
  return haystack.includes(query);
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
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError("");
      const [settingsRes, modelsRes] = await Promise.all([
        fetch("/api/settings", { headers }),
        fetch("/api/models", { headers }),
      ]).catch(() => [null, null] as const);
      if (cancelled) return;
      if (!settingsRes || !modelsRes) {
        setLoadError("설정을 불러오지 못했습니다.");
        setLoading(false);
        return;
      }
      if (!settingsRes.ok) {
        const body = (await settingsRes.json().catch(() => null)) as
          | { error?: string }
          | null;
        setLoadError(body?.error || `설정을 불러오지 못했습니다. (${settingsRes.status})`);
        setLoading(false);
        return;
      }
      if (!modelsRes.ok) {
        const body = (await modelsRes.json().catch(() => null)) as
          | { error?: string }
          | null;
        setLoadError(body?.error || `모델 목록을 불러오지 못했습니다. (${modelsRes.status})`);
        setLoading(false);
        return;
      }
      const nextSettings = (await settingsRes.json()) as SettingsPayload;
      const catalog = (await modelsRes.json()) as {
        models: CatalogModel[];
        defaultModel: string;
      };
      if (cancelled) return;
      setSettings(nextSettings);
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
      setSaveError("설정을 저장하지 못했습니다.");
      return;
    }
    const body = (await response.json().catch(() => null)) as
      | (SettingsPayload & { error?: string })
      | null;
    if (!response.ok || !body || body.error) {
      setSaveState("error");
      setSaveError(body?.error || `설정을 저장하지 못했습니다. (${response.status})`);
      return;
    }
    setSettings(body);
    setSaveState("saved");
  }

  return (
    <div
      data-testid="settings-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <header className="grid shrink-0 grid-cols-[1fr_auto_1fr] items-center px-2 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2">
        <button
          type="button"
          data-testid="settings-back"
          className="min-h-11 justify-self-start px-2 text-left text-[var(--ui-foreground)]"
          style={{ minHeight: 44 }}
          onClick={onBack}
        >
          ‹ 대화
        </button>
        <h1 className="text-center font-medium">설정</h1>
        <span />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {loading ? (
          <p
            data-testid="settings-loading"
            className="mb-3 text-sm text-[var(--ui-muted-foreground)]"
          >
            불러오는 중…
          </p>
        ) : null}

        {loadError ? (
          <p
            data-testid="settings-error"
            role="alert"
            className="mb-3 rounded-2xl border border-red-600 bg-red-50 px-3.5 py-2.5 text-sm text-red-950"
          >
            {loadError}
          </p>
        ) : null}

        {saveState === "saved" ? (
          <p
            data-testid="settings-saved"
            className="mb-3 text-sm text-[var(--ui-muted-foreground)]"
          >
            저장됨
          </p>
        ) : null}
        {saveState === "saving" ? (
          <p className="mb-3 text-sm text-[var(--ui-muted-foreground)]">저장 중…</p>
        ) : null}
        {saveError ? (
          <p
            data-testid="settings-error"
            role="alert"
            className="mb-3 rounded-2xl border border-red-600 bg-red-50 px-3.5 py-2.5 text-sm text-red-950"
          >
            {saveError}
          </p>
        ) : null}

        <section className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3">
          <Field name="main-model">
            <FieldLabel>메인 라우터 모델</FieldLabel>
            <p className="mb-2 text-xs text-[var(--ui-muted-foreground)]">
              현재 {settings?.effectiveMainModel ?? defaultModel ?? "기본값"}
            </p>
            <Input
              data-testid="main-model-search"
              type="search"
              aria-label="메인 라우터 모델 검색"
              placeholder="모델 검색"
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
              기본값 사용
              {settings?.mainModel == null ? " ✓" : ""}
            </button>
            {filteredMain.map((model) => (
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
                <span className="block truncate text-xs text-[var(--ui-muted-foreground)]">
                  {model.id}
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3">
          <Field name="worker-model">
            <FieldLabel>워커 모델</FieldLabel>
            <p className="mb-2 text-xs text-[var(--ui-muted-foreground)]">
              현재 {settings?.effectiveWorkerModel ?? defaultModel ?? "기본값"}
            </p>
            <Input
              data-testid="worker-model-search"
              type="search"
              aria-label="워커 모델 검색"
              placeholder="모델 검색"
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
              메인 모델과 동일
              {settings?.workerModel == null ? " ✓" : ""}
            </button>
            {filteredWorker.map((model) => (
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
                <span className="block truncate text-xs text-[var(--ui-muted-foreground)]">
                  {model.id}
                </span>
              </button>
            ))}
          </div>
        </section>

        <div className="mt-4">
          <Button
            className="min-h-11"
            style={{ minHeight: 44 }}
            onClick={onBack}
          >
            대화로 돌아가기
          </Button>
        </div>
      </div>
    </div>
  );
}
