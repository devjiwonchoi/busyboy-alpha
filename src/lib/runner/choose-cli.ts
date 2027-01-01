import "server-only";

import { generateText } from "ai";
import { agentProviderName } from "../env";
import { getGatewayModel } from "../agent/gateway-provider";
import { getUserModelSettings } from "../model-settings";

export async function chooseLocalCli(input: {
  userId: string;
  clis: string[];
  intention: string;
  typedRequest?: string;
}): Promise<string> {
  const clis = input.clis.map((cli) => cli.trim().toLowerCase()).filter(Boolean);
  if (clis.length === 0) {
    throw new Error("The local runner has no claude or codex CLI available.");
  }
  if (clis.length === 1) return clis[0]!;

  const request = [input.intention, input.typedRequest ?? ""].filter(Boolean).join("\n");
  if (agentProviderName() === "mock" || process.env.VITEST === "true") {
    const text = request.toLowerCase();
    if (clis.includes("codex") && /\bcodex\b/.test(text)) return "codex";
    if (clis.includes("claude")) return "claude";
    return clis[0]!;
  }

  const settings = await getUserModelSettings(input.userId);
  const result = await generateText({
    model: getGatewayModel(undefined, settings.effectiveWorkerModel),
    prompt: [
      "Choose which local CLI should run this coding task.",
      `Available CLIs: ${clis.join(", ")}`,
      "Reply with exactly one CLI name and nothing else.",
      "",
      request,
    ].join("\n"),
  });
  const chosen = result.text.trim().toLowerCase();
  const match = clis.find((cli) => chosen === cli || chosen.includes(cli));
  if (!match) {
    throw new Error(`The model did not choose a local CLI from: ${clis.join(", ")}`);
  }
  return match;
}
