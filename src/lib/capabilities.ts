import "server-only";

import {
  displayMetaForTool,
  SANDBOX_WORKER_FILE_TOOL_NAMES,
  type ToolCategory,
  type ToolLoop,
} from "./agent/tool-display";
import {
  createRuntimeMainTools,
  mainToolAsksFirst,
  type MainToolContext,
} from "./agent/main-tools";
import { createGithubReadTools } from "./agent/github-tools";
import { getUserAiGatewayKeyStatus } from "./ai-gateway-key";
import {
  connectorRuntimeStatusLabel,
  listConnectorStatuses,
} from "./connectors/status";
import {
  CONNECTOR_TOOL_NAMES,
  connectorIdForTool,
  isConnectorToolName,
} from "./connectors/tools";
import { createScopedDb } from "./db/scoped";
import { getGithubToken, isGitHubAppConfigured, isSandboxEnabled } from "./env";
import { getUserModelSettings } from "./model-settings";
import { MEMORY_LAYER_LABELS } from "./project-model";

export type CapabilityTool = {
  name: string;
  displayName: string;
  description: string;
  category: ToolCategory;
  loop: ToolLoop;
  asksFirst: boolean;
  irreversible: boolean;
  available: boolean;
  availabilityLabel: string | null;
};

export type CapabilityConnection = {
  id: string;
  name: string;
  status: string;
  statusLabel: string;
  tools: CapabilityTool[];
};

export type CapabilityMemoryLayer = {
  id: "global" | "agent" | "ephemeral";
  label: string;
  description: string;
};

export type CapabilitiesPayload = {
  tools: CapabilityTool[];
  execution: {
    sandboxEnabled: boolean;
    sandboxLabel: string;
    tools: CapabilityTool[];
  };
  connections: CapabilityConnection[];
  memory: CapabilityMemoryLayer[];
  model: {
    mainModelId: string;
    workerModelId: string;
  };
};

function listingContext(userId: string): MainToolContext {
  return {
    userId,
    messageId: "capabilities",
    typedRequest: "",
    recentMessages: [],
    attachments: [],
    sources: [],
    toolErrors: [],
    untrustedContent: false,
  };
}

export async function listRuntimeMainToolNames(userId: string): Promise<string[]> {
  return Object.keys(await createRuntimeMainTools(listingContext(userId)));
}

export function listRegisteredWorkerToolNames(): string[] {
  return [
    ...Object.keys(createGithubReadTools(null)),
    ...SANDBOX_WORKER_FILE_TOOL_NAMES,
  ];
}

function toCapabilityTool(
  name: string,
  loop: ToolLoop,
  available = true,
): CapabilityTool {
  const meta = displayMetaForTool(name, loop);
  return {
    name,
    displayName: meta.displayName,
    description: meta.description,
    category: meta.category,
    loop,
    asksFirst: loop === "main" ? mainToolAsksFirst(name) : meta.irreversible,
    irreversible: meta.irreversible,
    available,
    availabilityLabel: available ? null : "Unavailable — not connected",
  };
}

function gatewayRuntimeKeySet(userKeyConfigured: boolean): boolean {
  return Boolean(
    userKeyConfigured ||
      process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim(),
  );
}

function githubRuntimeStatus(input: {
  configured: boolean;
  installationCount: number;
  fallbackPatConfigured: boolean;
}): { status: string; statusLabel: string } {
  if (input.installationCount > 0) {
    return { status: "connected", statusLabel: "Installed" };
  }
  if (input.fallbackPatConfigured) {
    return { status: "fallback", statusLabel: "Fallback token configured" };
  }
  if (!input.configured) {
    return { status: "not_configured", statusLabel: "Not configured" };
  }
  return { status: "disconnected", statusLabel: "Not connected" };
}

export async function getCapabilitiesPayload(
  userId: string,
): Promise<CapabilitiesPayload> {
  const [models, gateway, connectors, installations, runtimeMainNames] =
    await Promise.all([
      getUserModelSettings(userId),
      getUserAiGatewayKeyStatus(userId),
      listConnectorStatuses(userId),
      createScopedDb(userId).listGithubInstallations(),
      listRuntimeMainToolNames(userId),
    ]);

  const runtimeMain = new Set(runtimeMainNames);
  const registeredMain = runtimeMainNames.map((name) =>
    toCapabilityTool(name, "main"),
  );
  const registeredWorker = listRegisteredWorkerToolNames().map((name) =>
    toCapabilityTool(name, "worker"),
  );

  const tools = registeredMain.filter(
    (tool) =>
      tool.category !== "execution" && !isConnectorToolName(tool.name),
  );
  const executionTools = [
    ...registeredMain.filter((tool) => tool.category === "execution"),
    ...registeredWorker,
  ];

  const github = githubRuntimeStatus({
    configured: isGitHubAppConfigured(),
    installationCount: installations.length,
    fallbackPatConfigured: Boolean(getGithubToken()),
  });
  const gatewayKeySet = gatewayRuntimeKeySet(gateway.aiGatewayKeyConfigured);
  const sandboxEnabled = isSandboxEnabled();

  const connections: CapabilityConnection[] = [
    {
      id: "github",
      name: "GitHub App",
      status: github.status,
      statusLabel: github.statusLabel,
      tools: [],
    },
    {
      id: "ai-gateway",
      name: "AI Gateway",
      status: gatewayKeySet ? "key_set" : "key_not_set",
      statusLabel: gatewayKeySet ? "Key set" : "Key not set",
      tools: [],
    },
    ...connectors.map((connector) => {
      const available = connector.status === "connected";
      return {
        id: connector.id,
        name: connector.name,
        status: connector.status,
        statusLabel: connectorRuntimeStatusLabel(connector.status),
        tools: CONNECTOR_TOOL_NAMES.filter(
          (name) => connectorIdForTool(name) === connector.id,
        ).map((name) =>
          toCapabilityTool(name, "main", available && runtimeMain.has(name)),
        ),
      };
    }),
  ];

  return {
    tools,
    execution: {
      sandboxEnabled,
      sandboxLabel: sandboxEnabled
        ? "Vercel Sandbox on. Preview verification runs in a separate sandbox."
        : "Vercel Sandbox off. Preview verification is disabled.",
      tools: executionTools,
    },
    connections,
    memory: [
      {
        id: "global",
        label: MEMORY_LAYER_LABELS.global,
        description: "Main agent memory, shared across projects.",
      },
      {
        id: "agent",
        label: MEMORY_LAYER_LABELS.agent,
        description: "Project agent memory for one project.",
      },
      {
        id: "ephemeral",
        label: MEMORY_LAYER_LABELS.ephemeral,
        description: "Task worker findings, discarded when the task finishes.",
      },
    ],
    model: {
      mainModelId: models.effectiveMainModel,
      workerModelId: models.effectiveWorkerModel,
    },
  };
}

export function capabilitiesRuntimeToolNames(
  payload: CapabilitiesPayload,
): string[] {
  const connectorTools = payload.connections.flatMap((connection) =>
    connection.tools.filter((tool) => tool.available).map((tool) => tool.name),
  );
  return [
    ...payload.tools.map((tool) => tool.name),
    ...connectorTools,
    ...payload.execution.tools
      .filter((tool) => tool.loop === "main")
      .map((tool) => tool.name),
  ];
}

export function capabilitiesToolNames(payload: CapabilitiesPayload): string[] {
  return [
    ...capabilitiesRuntimeToolNames(payload),
    ...payload.execution.tools
      .filter((tool) => tool.loop === "worker")
      .map((tool) => tool.name),
  ];
}
