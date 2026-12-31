import "server-only";

import { generateText, stepCountIs } from "ai";
import { createScopedDb } from "../db/scoped";
import { agentProviderName } from "../env";
import { recordGenerateTextUsage } from "../usage";
import { getActiveGatewayModelId } from "./model-context";
import {
  buildChatModelInput,
  getGatewayModel,
} from "./gateway-provider";
import { getAgentProvider } from "./get-provider";
import type { ProviderAttachment, RecentMessage } from "./provider";
import { CHAT_INSTRUCTIONS } from "./reply-style";
import {
  WEB_CHAT_INSTRUCTIONS,
  WEB_SEARCH_STATUS,
  WEB_SEARCH_UNAVAILABLE,
  appendSourceLinks,
  extractWebSources,
  getGatewayWebTools,
  isWebToolName,
  needsWebSearch,
  webSearchFailed,
  type WebSource,
} from "./web-tools";

export type WebChatResult = {
  text: string;
  sources: WebSource[];
  searched: boolean;
};

function formatRecentMessages(recentMessages: RecentMessage[]): string {
  if (recentMessages.length === 0) return "(none)";
  return recentMessages
    .map((row) => {
      const task = row.taskId ? ` taskId=${row.taskId}` : "";
      return `${row.role}/${row.kind}${task}: ${row.content}`;
    })
    .join("\n");
}

export async function insertWebSearchStatus(userId: string) {
  const db = createScopedDb(userId);
  await db.insertMessage({
    role: "assistant",
    kind: "status",
    content: WEB_SEARCH_STATUS,
    payload: { webSearch: true },
  });
}

async function mockWebChat(input: {
  userId: string;
  message: string;
  memories: string[];
  recentMessages: RecentMessage[];
  attachments?: ProviderAttachment[];
}): Promise<WebChatResult> {
  if (needsWebSearch(input.message)) {
    await insertWebSearchStatus(input.userId);
    await new Promise((resolve) => setTimeout(resolve, 700));
    const source = {
      title: "Next.js Docs",
      url: "https://nextjs.org/docs",
    };
    return {
      text: `The latest Next.js documentation is on the Next.js site. Source: [${source.title}](${source.url})`,
      sources: [source],
      searched: true,
    };
  }
  const text = await getAgentProvider().chat({
    message: input.message,
    memories: input.memories,
    recentMessages: input.recentMessages,
    attachments: input.attachments,
  });
  return { text, sources: [], searched: false };
}

export async function runWebAwareChat(input: {
  userId: string;
  message: string;
  answerMessage?: string;
  memories: string[];
  recentMessages: RecentMessage[];
  attachments?: ProviderAttachment[];
  fallbackReply?: string;
}): Promise<WebChatResult> {
  if (agentProviderName() === "mock") {
    if (needsWebSearch(input.message) || !input.fallbackReply) {
      return mockWebChat(input);
    }
    return { text: input.fallbackReply, sources: [], searched: false };
  }

  const prompt = [
    `Memories: ${input.memories.join("\n") || "(none)"}`,
    `Recent conversation:\n${formatRecentMessages(input.recentMessages)}`,
    `Message: ${input.answerMessage ?? input.message}`,
  ].join("\n");
  const modelInput = buildChatModelInput(prompt, input.attachments);
  let searched = needsWebSearch(input.message);
  if (searched) {
    await insertWebSearchStatus(input.userId);
  }

  try {
    const result = await generateText({
      model: getGatewayModel(),
      instructions: [CHAT_INSTRUCTIONS, WEB_CHAT_INSTRUCTIONS].join(" "),
      tools: getGatewayWebTools(),
      stopWhen: stepCountIs(6),
      ...(typeof modelInput === "string" ? { prompt: modelInput } : { messages: modelInput }),
      onToolExecutionStart: async ({ toolCall }) => {
        if (!isWebToolName(toolCall.toolName) || searched) return;
        searched = true;
        await insertWebSearchStatus(input.userId);
      },
    });

    await recordGenerateTextUsage(result, {
      role: "main",
      model: getActiveGatewayModelId(),
    });

    const usedWebTool = (result.toolCalls ?? []).some((call) =>
      isWebToolName(call.toolName),
    );
    if (usedWebTool && !searched) {
      searched = true;
      await insertWebSearchStatus(input.userId);
    }

    const sources = extractWebSources(result);
    const text = result.text.trim();
    if (webSearchFailed({ content: result.content, text })) {
      return { text: WEB_SEARCH_UNAVAILABLE, sources: [], searched: true };
    }
    const reply = appendSourceLinks(text || input.fallbackReply || "Done.", sources);
    return { text: reply, sources, searched: searched || sources.length > 0 };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/gateway|unauthorized|api key|401|403/i.test(message)) {
      throw error;
    }
    if (searched) {
      return { text: WEB_SEARCH_UNAVAILABLE, sources: [], searched: true };
    }
    throw error;
  }
}
