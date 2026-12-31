import "server-only";

import { generateText } from "ai";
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
  labelUntrustedAssistantText,
  retrievePublicWeb,
  type PublicWebRetrieval,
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
      return `${row.role}/${row.kind}${task}: ${labelUntrustedAssistantText(row.role, row.content)}`;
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
  answerMessage?: string;
  memories: string[];
  recentMessages: RecentMessage[];
  attachments?: ProviderAttachment[];
  retrieval?: PublicWebRetrieval;
}): Promise<WebChatResult> {
  const retrieval = input.retrieval ?? (await retrievePublicWeb(input.message));
  if (retrieval.searched) {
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
    message: input.answerMessage ?? input.message,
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
  retrieval?: PublicWebRetrieval;
}): Promise<WebChatResult> {
  const retrieval = input.retrieval ?? (await retrievePublicWeb(input.message));
  if (agentProviderName() === "mock") {
    const searched = retrieval.searched;
    const needsPrivateAnswer =
      (input.attachments?.length ?? 0) > 0 ||
      Boolean(input.answerMessage && input.answerMessage !== input.message);
    if (searched || needsPrivateAnswer || !input.fallbackReply) {
      return mockWebChat({ ...input, retrieval });
    }
    return { text: input.fallbackReply, sources: [], searched: false };
  }

  if (retrieval.searched) {
    await insertWebSearchStatus(input.userId);
  }
  if (retrieval.failed) {
    return { text: WEB_SEARCH_UNAVAILABLE, sources: [], searched: true };
  }

  const prompt = [
    `Memories: ${input.memories.join("\n") || "(none)"}`,
    `Recent conversation:\n${formatRecentMessages(input.recentMessages)}`,
    `Message: ${input.answerMessage ?? input.message}`,
    retrieval.brief,
  ]
    .filter(Boolean)
    .join("\n");
  const modelInput = buildChatModelInput(prompt, input.attachments);

  try {
    const result = await generateText({
      model: getGatewayModel(),
      instructions: [CHAT_INSTRUCTIONS, WEB_CHAT_INSTRUCTIONS].join(" "),
      ...(typeof modelInput === "string" ? { prompt: modelInput } : { messages: modelInput }),
    });

    await recordGenerateTextUsage(result, {
      role: "main",
      model: getActiveGatewayModelId(),
    });

    const text = result.text.trim();
    const reply = appendSourceLinks(
      text || input.fallbackReply || "Done.",
      retrieval.sources,
    );
    return {
      text: reply,
      sources: retrieval.sources,
      searched: retrieval.searched,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/gateway|unauthorized|api key|401|403/i.test(message)) {
      throw error;
    }
    if (retrieval.searched) {
      return { text: WEB_SEARCH_UNAVAILABLE, sources: [], searched: true };
    }
    throw error;
  }
}
