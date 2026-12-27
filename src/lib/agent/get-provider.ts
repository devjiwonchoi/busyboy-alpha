import "server-only";

import { agentProviderName } from "../env";
import { gatewayProvider } from "./gateway-provider";
import { mockProvider } from "./mock-provider";
import type { AgentProvider } from "./provider";

export function getAgentProvider(): AgentProvider {
  return agentProviderName() === "gateway" ? gatewayProvider : mockProvider;
}
