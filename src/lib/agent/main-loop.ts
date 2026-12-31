import "server-only";

import { generateText, isStepCount, type LanguageModel } from "ai";
import { agentProviderName } from "../env";
import { recordGenerateTextUsage } from "../usage";
import { getActiveGatewayModelId } from "./model-context";
import { buildChatModelInput, getGatewayModel } from "./gateway-provider";
import { assembleMainSystemPrompt } from "./harness-prompt";
import {
  createMainTools,
  type MainToolContext,
} from "./main-tools";
import { runMockMainModel } from "./mock-main-model";
import { appendSourceLinks, labelUntrustedAssistantText } from "./web-tools";
import type { ProviderAttachment, RecentMessage } from "./provider";
import { createScopedDb } from "../db/scoped";

export type MainLoopDriver = (input: {
  message: string;
  tools: ReturnType<typeof createMainTools>;
  ctx: MainToolContext;
  system: string;
}) => Promise<string>;

let testDriver: MainLoopDriver | null = null;
let testModel: LanguageModel | null = null;

export function setMainLoopDriverForTests(driver: MainLoopDriver | null) {
  testDriver = driver;
}

export function setMainLoopModelForTests(model: LanguageModel | null) {
  testModel = model;
}

function formatRecentMessages(recentMessages: RecentMessage[]): string {
  if (recentMessages.length === 0) return "(none)";
  return recentMessages
    .map((row) => {
      const task = row.taskId ? ` taskId=${row.taskId}` : "";
      return `${row.role}/${row.kind}${task}: ${labelUntrustedAssistantText(row.role, row.content)}`;
    })
    .join("\n");
}

export async function runMainLoop(input: {
  userId: string;
  messageId: string;
  message: string;
  recentMessages: RecentMessage[];
  attachments: ProviderAttachment[];
}): Promise<{ text: string; sources: MainToolContext["sources"]; toolErrors: string[] }> {
  const db = createScopedDb(input.userId);
  const [globalMemories, projectMemories, listedProjects] = await Promise.all([
    db.listMemories("global"),
    db.listMemories("project"),
    db.listListedProjects(),
  ]);
  const agentNotes = listedProjects.map(
    (project) => `${project.name}: ${project.goal ?? project.status}`,
  );
  const system = assembleMainSystemPrompt({
    globalMemories: globalMemories.map((row) => row.content),
    projectMemories: projectMemories.map((row) => row.content),
    agentNotes,
  });
  const ctx: MainToolContext = {
    userId: input.userId,
    messageId: input.messageId,
    typedRequest: input.message,
    recentMessages: input.recentMessages,
    attachments: input.attachments,
    sources: [],
    toolErrors: [],
  };
  const tools = createMainTools(ctx);

  if (testDriver) {
    const text = await testDriver({
      message: input.message,
      tools,
      ctx,
      system,
    });
    return {
      text: appendSourceLinks(text, ctx.sources),
      sources: ctx.sources,
      toolErrors: ctx.toolErrors,
    };
  }

  if (agentProviderName() === "mock" && !testModel) {
    const text = await runMockMainModel({
      message: input.message,
      tools,
      ctx,
    });
    return {
      text: appendSourceLinks(text, ctx.sources),
      sources: ctx.sources,
      toolErrors: ctx.toolErrors,
    };
  }

  const prompt =
    input.attachments.length > 0
      ? `Message: ${input.message}`
      : [
          `Recent conversation:\n${formatRecentMessages(input.recentMessages)}`,
          `Message: ${input.message}`,
        ].join("\n");
  const modelInput = buildChatModelInput(prompt, input.attachments);
  const result = await generateText({
    model: testModel ?? getGatewayModel(),
    instructions: system,
    tools,
    toolChoice: "auto",
    stopWhen: isStepCount(12),
    ...(typeof modelInput === "string" ? { prompt: modelInput } : { messages: modelInput }),
  });
  await recordGenerateTextUsage(result, {
    role: "main",
    model: getActiveGatewayModelId(),
  });

  const toolErrorText = ctx.toolErrors.join("\n");
  const text = [result.text.trim(), toolErrorText].filter(Boolean).join("\n\n");
  return {
    text: appendSourceLinks(text || toolErrorText || "Done.", ctx.sources),
    sources: ctx.sources,
    toolErrors: ctx.toolErrors,
  };
}
