import "server-only";

import { createGateway, gateway } from "@ai-sdk/gateway";
import { generateText, Output } from "ai";
import { getCapturedUserGatewayApiKey } from "../ai-gateway-key";
import { gatewayModel } from "../env";
import { recordGenerateTextUsage } from "../usage";
import { getCapturedGatewayOidcToken } from "./gateway-auth";
import { getActiveGatewayModelId } from "./model-context";
import {
  classificationSchema,
  decompositionSchema,
  normalizeClassification,
  normalizeDecomposition,
  normalizeStepResult,
  stepResultSchema,
  type AgentProvider,
  type RecentMessage,
  type TaskRevision,
  type TaskSummary,
} from "./provider";

export type GatewayAuthResolution = {
  source: "user" | "env" | "oidc" | "default";
  apiKey?: string;
};

export function resolveGatewayAuth(oidcToken?: string): GatewayAuthResolution {
  const userKey = getCapturedUserGatewayApiKey();
  if (userKey) {
    return { source: "user", apiKey: userKey };
  }

  const apiKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (apiKey) {
    return { source: "env", apiKey };
  }

  // @ai-sdk/gateway v4 resolves OIDC from request context / getVercelOidcToken().
  // after() can lose that context, so prefer a token captured before background work.
  const token = oidcToken?.trim() || getCapturedGatewayOidcToken();
  if (token) {
    return { source: "oidc", apiKey: token };
  }

  return { source: "default" };
}

export function getGatewayModel(oidcToken?: string, modelId?: string) {
  const resolvedModel = modelId?.trim() || getActiveGatewayModelId() || gatewayModel();
  const auth = resolveGatewayAuth(oidcToken);
  if (auth.source === "user" && auth.apiKey) {
    return createGateway({ apiKey: auth.apiKey })(resolvedModel);
  }
  if (auth.source === "env") {
    return gateway(resolvedModel);
  }
  if (auth.source === "oidc" && auth.apiKey) {
    return createGateway({ apiKey: auth.apiKey })(resolvedModel);
  }
  return gateway(resolvedModel);
}

function languageModel() {
  return getGatewayModel();
}

function formatRecentMessages(recentMessages: RecentMessage[]): string {
  if (recentMessages.length === 0) return "(none)";
  return recentMessages
    .map((row) => {
      const task = row.taskId ? ` taskId=${row.taskId}` : "";
      return `${row.role}/${row.kind}${task}: ${row.content}`;
    })
    .join("\n");
}

function formatTasks(label: string, tasks: TaskSummary[]): string {
  return `${label}: ${JSON.stringify(tasks)}`;
}

function formatRevision(revision: TaskRevision | null | undefined): string {
  if (!revision) return "Revision context: (none)";
  return [
    "Revision context:",
    `Existing intention: ${revision.intention}`,
    `Existing end state: ${revision.endState}`,
    `Existing steps: ${JSON.stringify(revision.steps)}`,
    `Existing priority: ${revision.priority}`,
  ].join("\n");
}

const CLASSIFY_INSTRUCTIONS = [
  "You classify messages for BusyBoy, a conversational assistant that can also turn clear goals into confirmable tasks.",
  "Be conversational and intuitive. Prefer natural chat over forcing a task.",
  "Use the recent conversation, awaiting tasks, active tasks, and editing tasks to resolve follow-ups such as \"아까 그거 말고 이걸로 해줘\" or \"방금 얘기한 거 정리해줘\".",
  "Always write any reply in the same language the user wrote in: Korean for Korean messages, English for English messages.",
  "Return one kind: chat, new_task, supplement_active_task, confirm_response, or revise_task.",
  "Choose chat for greetings (안녕, 안녕?, 안녕하세요, 하이, ㅎㅇ, hi, hello, hey), laughter (ㅋㅋ, ㅎㅎ), thanks (고마워, 감사, thanks), casual talk, questions, check-ins, opinions, brainstorming, acknowledgements, or short/ambiguous messages that do not clearly ask BusyBoy to execute work or create a deliverable.",
  "Choose new_task ONLY when the user gives a clear actionable goal, to-do, or request to do, build, research, plan, write, organize, or otherwise produce something, and they are not revising an existing pending or editing task.",
  "Choose confirm_response when a task is awaiting confirmation, editing, or held and the user is answering that card. Korean or English both count: 응, 좋아, 진행해, 승인, approve, yes, 보류, hold, 수정, edit.",
  "Set confirmAction to approve, hold, or edit when kind is confirm_response.",
  "Choose supplement_active_task when the user is adding details or constraints to an active, awaiting, or editing task without replacing the whole end state.",
  "Choose revise_task when a task is waiting for an edit, or the user asks to modify or revise a specific needs_you task, for example \"로그인 건은 OAuth 빼고 이메일만 하게 바꿔줘\".",
  "Set targetTaskId to the matching task id whenever the user refers to a specific task by topic, keyword, recent confirmation card, or short reference number such as #8.",
  "Each task summary includes refNumber. If the user writes #N, match the task whose refNumber is N and set targetTaskId to that task id.",
  "When several tasks are open, never default to the first task if the message names, numbers, or clearly refers to another one.",
  "Task statuses are needs_you, in_progress, todo, done, and canceled. Treat needs_you as awaiting the user, in_progress as active work, and todo as waiting or held.",
  "Never convert a greeting, thanks, laughter, or other phatic short message into a task. Messages such as 안녕?, 하이, hello, hi, 고마워, ㅋㅋ, 응, ㅇㅇ, and 네 are chat unless the user is answering an awaiting confirmation card.",
  "Always return targetTaskId, confirmAction, and reply. Use null for unused fields.",
].join(" ");

const CHAT_INSTRUCTIONS = [
  "You are BusyBoy, a warm, concise, helpful assistant.",
  "Always reply in the same language the user wrote in: Korean for Korean messages, English for English messages.",
  "Use the recent conversation so follow-up references like \"아까 그거 말고 이걸로 해줘\" or \"방금 얘기한 거 정리해줘\" stay coherent.",
  "Have a natural conversation. Answer questions directly.",
  "Never force task conversion, confirmation cards, or a rigid end-state format when the user is just chatting or asking a question.",
].join(" ");

const DECOMPOSE_INSTRUCTIONS = [
  "Decompose a clear user goal into a structured task.",
  "Write intention, end_state, and steps in the same language as the user's message.",
  'If the user wrote English, end_state should start with "It should ".',
  "If the user wrote Korean, write a natural Korean end state such as \"~가 완료되어 있어야 함\" or \"~을 정리해서 ...\". Do not prepend English \"It should\" to Korean text.",
  "Keep steps concrete and in the user's language.",
  "Set priority to one of urgent, high, medium, low, or none. Default to medium unless the user clearly signals a different urgency.",
  "Use recent conversation for continuity when the current message refers to earlier turns.",
  "If revision context is provided, update the existing intention, end state, and steps to incorporate the user's edit request. Preserve the original language of the task unless the user switched languages.",
].join(" ");

const RUN_STEP_INSTRUCTIONS = [
  "Execute one worker step and stay within the given end state.",
  "Write the summary and finding in the same language as the intention and end state.",
].join(" ");

export const gatewayProvider: AgentProvider = {
  async classify({ message, activeTasks, awaiting, editingTasks, recentMessages }) {
    const result = await generateText({
      model: languageModel(),
      instructions: CLASSIFY_INSTRUCTIONS,
      output: Output.object({ schema: classificationSchema }),
      prompt: [
        formatTasks("Awaiting confirmation", awaiting),
        formatTasks("Active tasks", activeTasks),
        formatTasks("Editing tasks", editingTasks),
        `Recent conversation:\n${formatRecentMessages(recentMessages)}`,
        `Message: ${message}`,
      ].join("\n"),
    });
    await recordGenerateTextUsage(result, { role: "main", model: getActiveGatewayModelId() });
    return normalizeClassification(classificationSchema.parse(result.output));
  },

  async decompose({ message, memories, recentMessages, revision }) {
    const result = await generateText({
      model: languageModel(),
      instructions: DECOMPOSE_INSTRUCTIONS,
      output: Output.object({ schema: decompositionSchema }),
      prompt: [
        `Memories: ${memories.join("\n") || "(none)"}`,
        `Recent conversation:\n${formatRecentMessages(recentMessages)}`,
        formatRevision(revision),
        `Goal: ${message}`,
      ].join("\n"),
    });
    await recordGenerateTextUsage(result, { role: "main", model: getActiveGatewayModelId() });
    return normalizeDecomposition(decompositionSchema.parse(result.output));
  },

  async chat({ message, memories, recentMessages }) {
    const result = await generateText({
      model: languageModel(),
      instructions: CHAT_INSTRUCTIONS,
      prompt: [
        `Memories: ${memories.join("\n") || "(none)"}`,
        `Recent conversation:\n${formatRecentMessages(recentMessages)}`,
        `Message: ${message}`,
      ].join("\n"),
    });
    await recordGenerateTextUsage(result, { role: "main", model: getActiveGatewayModelId() });
    return result.text;
  },

  async runStep({ intention, endState, step, stepIndex, totalSteps, memories }) {
    const result = await generateText({
      model: languageModel(),
      instructions: RUN_STEP_INSTRUCTIONS,
      output: Output.object({ schema: stepResultSchema }),
      prompt: [
        `Intention: ${intention}`,
        `End state: ${endState}`,
        `Step ${stepIndex + 1}/${totalSteps}: ${step}`,
        `Project memories: ${memories.join("\n") || "(none)"}`,
      ].join("\n"),
    });
    await recordGenerateTextUsage(result, { role: "worker", model: getActiveGatewayModelId() });
    const parsed = normalizeStepResult(stepResultSchema.parse(result.output));
    const usageTokens =
      (result.usage?.totalTokens ?? 0) ||
      (result.usage?.inputTokens ?? 0) + (result.usage?.outputTokens ?? 0);
    return { ...parsed, tokens: usageTokens || parsed.tokens || 80 };
  },

  async compact({ transcript }) {
    const result = await generateText({
      model: languageModel(),
      instructions:
        "Compact this Main transcript into durable memory. Keep the original language of the conversation.",
      prompt: transcript,
    });
    await recordGenerateTextUsage(result, { role: "main", model: getActiveGatewayModelId() });
    return result.text;
  },
};
