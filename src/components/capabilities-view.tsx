"use client";

import { Button } from "@ui-sdk/react/button";
import { useEffect, useState } from "react";
import { FormError } from "@/components/form-error";

type CapabilityTool = {
  name: string;
  displayName: string;
  description: string;
  asksFirst: boolean;
  available: boolean;
  availabilityLabel: string | null;
};

type CapabilitiesPayload = {
  tools: CapabilityTool[];
  execution: {
    sandboxEnabled: boolean;
    sandboxLabel: string;
    tools: CapabilityTool[];
  };
  connections: Array<{
    id: string;
    name: string;
    status: string;
    statusLabel: string;
    tools: CapabilityTool[];
  }>;
  memory: Array<{
    id: string;
    label: string;
    description: string;
  }>;
  model: {
    mainModelId: string;
    workerModelId: string;
  };
};

function parseCapabilities(value: unknown): CapabilitiesPayload | null {
  if (!value || typeof value !== "object") return null;
  const body = value as CapabilitiesPayload;
  if (!Array.isArray(body.tools) || !Array.isArray(body.connections)) return null;
  if (
    body.connections.some(
      (connection) => !connection || !Array.isArray(connection.tools),
    )
  ) {
    return null;
  }
  if (!body.execution || !Array.isArray(body.execution.tools)) return null;
  if (!Array.isArray(body.memory) || !body.model) return null;
  if (typeof body.model.mainModelId !== "string") return null;
  return body;
}

function ToolRow({ tool }: { tool: CapabilityTool }) {
  return (
    <div
      data-testid={`capability-tool-${tool.name}`}
      className="border-t border-[var(--ui-border)] py-2 first:border-t-0 first:pt-0"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium">{tool.displayName}</p>
          <p className="text-sm text-[var(--ui-muted-foreground)]">{tool.name}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {tool.asksFirst ? (
            <span
              data-testid={`capability-tool-${tool.name}-asks-first`}
              className="text-sm text-[var(--ui-muted-foreground)]"
            >
              Asks you first
            </span>
          ) : null}
          {!tool.available && tool.availabilityLabel ? (
            <span
              data-testid={`capability-tool-${tool.name}-unavailable`}
              className="text-sm text-[var(--ui-muted-foreground)]"
            >
              {tool.availabilityLabel}
            </span>
          ) : null}
        </div>
      </div>
      <p className="mt-1 text-sm text-[var(--ui-muted-foreground)]">
        {tool.description}
      </p>
    </div>
  );
}

export function CapabilitiesView({
  headers,
  onBack,
}: {
  headers: Record<string, string>;
  onBack: () => void;
}) {
  const [payload, setPayload] = useState<CapabilitiesPayload | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError("");
      const response = await fetch("/api/capabilities", { headers }).catch(
        () => null,
      );
      if (cancelled) return;
      if (!response) {
        setPayload(null);
        setError("Could not load capabilities.");
        setLoading(false);
        return;
      }
      const body = (await response.json().catch(() => null)) as
        | { error?: string }
        | CapabilitiesPayload
        | null;
      if (!response.ok) {
        setPayload(null);
        setError(
          (body && "error" in body && body.error) ||
            `Could not load capabilities. (${response.status})`,
        );
        setLoading(false);
        return;
      }
      const parsed = parseCapabilities(body);
      if (!parsed) {
        setPayload(null);
        setError("Could not load capabilities.");
        setLoading(false);
        return;
      }
      setPayload(parsed);
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [headers]);

  return (
    <div
      data-testid="capabilities-screen"
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p className="mb-3 text-sm text-[var(--ui-muted-foreground)]">
          Everything the connected model can use. This list is read-only.
        </p>

        {loading ? (
          <p
            data-testid="capabilities-loading"
            className="mb-3 text-sm text-[var(--ui-muted-foreground)]"
          >
            Loading…
          </p>
        ) : null}
        {error ? (
          <FormError data-testid="capabilities-error">{error}</FormError>
        ) : null}

        {payload ? (
          <>
            <section
              data-testid="capabilities-tools"
              className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
            >
              <h2 className="mb-2 text-sm font-medium">Tools</h2>
              {payload.tools.map((tool) => (
                <ToolRow key={tool.name} tool={tool} />
              ))}
            </section>

            <section
              data-testid="capabilities-execution"
              className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
            >
              <h2 className="text-sm font-medium">Execution</h2>
              <p
                data-testid="capabilities-sandbox-status"
                className="mt-1 mb-2 text-sm text-[var(--ui-muted-foreground)]"
              >
                {payload.execution.sandboxLabel}
              </p>
              {payload.execution.tools.map((tool) => (
                <ToolRow key={tool.name} tool={tool} />
              ))}
            </section>

            <section
              data-testid="capabilities-connections"
              className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
            >
              <h2 className="mb-2 text-sm font-medium">Connections</h2>
              {payload.connections.map((connection) => (
                <div
                  key={connection.id}
                  data-testid={`capability-connection-${connection.id}`}
                  className="border-t border-[var(--ui-border)] py-2 first:border-t-0 first:pt-0"
                >
                  <div className="flex min-h-11 items-center justify-between gap-2">
                    <p className="text-sm">{connection.name}</p>
                    <p
                      data-testid={`capability-connection-${connection.id}-status`}
                      className="text-sm text-[var(--ui-muted-foreground)]"
                    >
                      {connection.statusLabel}
                    </p>
                  </div>
                  {connection.tools.map((tool) => (
                    <ToolRow key={tool.name} tool={tool} />
                  ))}
                </div>
              ))}
            </section>

            <section
              data-testid="capabilities-memory"
              className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
            >
              <h2 className="mb-2 text-sm font-medium">Memory</h2>
              {payload.memory.map((layer) => (
                <div
                  key={layer.id}
                  data-testid={`capability-memory-${layer.id}`}
                  className="py-1"
                >
                  <p className="text-sm">{layer.label}</p>
                  <p className="text-sm text-[var(--ui-muted-foreground)]">
                    {layer.description}
                  </p>
                </div>
              ))}
            </section>

            <section
              data-testid="capabilities-model"
              className="mb-4 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-muted)] px-3.5 py-3"
            >
              <h2 className="text-sm font-medium">Model</h2>
              <p
                data-testid="capabilities-main-model"
                className="mt-1 text-sm"
              >
                {payload.model.mainModelId}
              </p>
              {payload.model.workerModelId !== payload.model.mainModelId ? (
                <p
                  data-testid="capabilities-worker-model"
                  className="mt-1 text-sm text-[var(--ui-muted-foreground)]"
                >
                  Worker {payload.model.workerModelId}
                </p>
              ) : null}
            </section>
          </>
        ) : null}

        <div className="mt-4">
          <Button
            className="min-h-11"
            style={{ minHeight: 44 }}
            onClick={onBack}
          >
            Back to settings
          </Button>
        </div>
      </div>
    </div>
  );
}
