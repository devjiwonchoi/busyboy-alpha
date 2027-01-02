"use client";

import { useEffect, useState } from "react";
import { FormError } from "@/components/form-error";
import { PageBackLink } from "@/components/page-back-link";
import { Page, Section, Text } from "@/ui/layout";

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
      className="py-ui-2 first:pt-ui-0"
    >
      <div className="flex items-start justify-between gap-ui-2">
        <div className="min-w-0">
          <Text variant="body">
            {tool.displayName}
          </Text>
          <Text variant="meta">{tool.name}</Text>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-ui-1">
          {tool.asksFirst ? (
            <span
              data-testid={`capability-tool-${tool.name}-asks-first`}
              className="text-ui-meta text-muted-foreground"
            >
              Asks you first
            </span>
          ) : null}
          {!tool.available && tool.availabilityLabel ? (
            <span
              data-testid={`capability-tool-${tool.name}-unavailable`}
              className="text-ui-meta text-muted-foreground"
            >
              {tool.availabilityLabel}
            </span>
          ) : null}
        </div>
      </div>
      <Text variant="meta" className="mt-ui-1">
        {tool.description}
      </Text>
    </div>
  );
}

export function CapabilitiesView({
  headers,
}: {
  headers: Record<string, string>;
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
    <Page
      testId="capabilities-screen"
      header={
        <div className="hidden px-ui-4 pt-ui-6 md:block">
          <PageBackLink
            href="/settings"
            label="Settings"
            testId="capabilities-settings-back"
          />
        </div>
      }
    >
      <Text variant="title" className="mb-ui-3">
        Capabilities
      </Text>
      <Text variant="meta" className="mb-ui-3">
        Everything the connected model can use. This list is read-only.
      </Text>

      {loading ? (
        <p
          data-testid="capabilities-loading"
          className="mb-ui-3 text-ui-meta text-muted-foreground"
        >
          Loading…
        </p>
      ) : null}
      {error ? (
        <FormError data-testid="capabilities-error">{error}</FormError>
      ) : null}

      {payload ? (
        <>
          <Section title="Tools" testId="capabilities-tools">
            {payload.tools.map((tool) => (
              <ToolRow key={tool.name} tool={tool} />
            ))}
          </Section>

          <Section title="Execution" testId="capabilities-execution">
            <p
              data-testid="capabilities-sandbox-status"
              className="text-ui-meta text-muted-foreground"
            >
              {payload.execution.sandboxLabel}
            </p>
            {payload.execution.tools.map((tool) => (
              <ToolRow key={tool.name} tool={tool} />
            ))}
          </Section>

          <Section title="Connections" testId="capabilities-connections">
            {payload.connections.map((connection) => (
              <div
                key={connection.id}
                data-testid={`capability-connection-${connection.id}`}
                className="py-ui-2 first:pt-ui-0"
              >
                <div className="flex min-h-11 items-center justify-between gap-ui-2">
                  <Text variant="body">{connection.name}</Text>
                  <p
                    data-testid={`capability-connection-${connection.id}-status`}
                    className="text-ui-meta text-muted-foreground"
                  >
                    {connection.statusLabel}
                  </p>
                </div>
                {connection.tools.map((tool) => (
                  <ToolRow key={tool.name} tool={tool} />
                ))}
              </div>
            ))}
          </Section>

          <Section title="Memory" testId="capabilities-memory">
            {payload.memory.map((layer) => (
              <div
                key={layer.id}
                data-testid={`capability-memory-${layer.id}`}
                className="py-ui-1"
              >
                <Text variant="body">{layer.label}</Text>
                <Text variant="meta">{layer.description}</Text>
              </div>
            ))}
          </Section>

          <Section title="Model" testId="capabilities-model">
            <p data-testid="capabilities-main-model" className="text-ui-body">
              {payload.model.mainModelId}
            </p>
            {payload.model.workerModelId !== payload.model.mainModelId ? (
              <p
                data-testid="capabilities-worker-model"
                className="text-ui-meta text-muted-foreground"
              >
                Worker {payload.model.workerModelId}
              </p>
            ) : null}
          </Section>
        </>
      ) : null}
    </Page>
  );
}
