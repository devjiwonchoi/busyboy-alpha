import "server-only";

import {
  displayMetaForTool,
  SANDBOX_WORKER_FILE_TOOL_NAMES,
  toolAsksFirst,
  type ToolCategory,
  type ToolLoop,
} from "./agent/tool-display";
import { createMainTools, type MainToolContext } from "./agent/main-tools";
import { GITHUB_READ_TOOL_NAMES } from "./agent/github-tools";
import { getUserAiGatewayKeyStatus } from "./ai-gateway-key";
import { listConnectorStatuses } from "./connectors/status";
import { createScopedDb } from "./db/scoped";
import { isSandboxEnabled } from "./env";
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
};

export type CapabilityConnection = {
  id: string;
  name: string;
  statusLabel: string;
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

function listingContext(): MainToolContext {
  return {
    userId: "capabilities",
    messageId: "capabilities",
    typedRequest: "",
    recentMessages: [],
    attachments: [],
    sources: [],
    toolErrors: [],
    untrustedContent: false,
  };
}

export function listRegisteredMainToolNames(): string[] {
  return Object.keys(createMainTools(listingContext()));
}

export function listRegisteredWorkerToolNames(): string[] {
  return [...GITHUB_READ_TOOL_NAMES, ...SANDBOX_WORKER_FILE_TOOL_NAMES];
}

function toCapabilityTool(name: string, loop: ToolLoop): CapabilityTool {
  const meta = displayMetaForTool(name, loop);
  return {
    name,
    displayName: meta.displayName,
    description: meta.description,
    category: meta.category,
    loop,
    asksFirst: toolAsksFirst(meta),
    irreversible: meta.irreversible,
  };
}

function gatewayEnvKeySet(): boolean {
  return Boolean(
    process.env.AI_GATEWAY_API_KEY?.trim() ||
      process.env.VERCEL_OIDC_TOKEN?.trim(),
  );
}

function connectorStatusLabel(status: string): string {
  if (status === "connected") return "Connected";
  if (status === "needs_reconnect") return "Needs reconnect";
  return "Not connected";
}

export async function getCapabilitiesPayload(
  userId: string,
): Promise<CapabilitiesPayload> {
  const [models, gateway, connectors, installations] = await Promise.all([
    getUserModelSettings(userId),
    getUserAiGatewayKeyStatus(userId),
    listConnectorStatuses(userId),
    createScopedDb(userId).listGithubInstallations(),
  ]);

  const registeredMain = listRegisteredMainToolNames().map((name) =>
    toCapabilityTool(name, "main"),
  );
  const registeredWorker = listRegisteredWorkerToolNames().map((name) =>
    toCapabilityTool(name, "worker"),
  );

  const tools = registeredMain.filter((tool) => tool.category !== "execution");
  const executionTools = [
    ...registeredMain.filter((tool) => tool.category === "execution"),
    ...registeredWorker,
  ];

  const githubLabel = installations.length > 0 ? "Installed" : "Not connected";

  const gatewayKeySet = gateway.aiGatewayKeyConfigured || gatewayEnvKeySet();

  const connections: CapabilityConnection[] = [
    {
      id: "github",
      name: "GitHub App",
      statusLabel: githubLabel,
    },
    {
      id: "ai-gateway",
      name: "AI Gateway",
      statusLabel: gatewayKeySet ? "Key set" : "Key not set",
    },
    ...connectors.map((connector) => ({
      id: connector.id,
      name: connector.name,
      statusLabel: connectorStatusLabel(connector.status),
    })),
    {
      id: "linear",
      name: "Linear",
      statusLabel: "Not connected",
    },
  ];

  return {
    tools,
    execution: {
      sandboxEnabled: isSandboxEnabled(),
      sandboxLabel: isSandboxEnabled()
        ? "Vercel Sandbox on"
        : "Vercel Sandbox off",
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

export function capabilitiesToolNames(payload: CapabilitiesPayload): string[] {
  return [
    ...payload.tools.map((tool) => tool.name),
    ...payload.execution.tools.map((tool) => tool.name),
  ];
}
