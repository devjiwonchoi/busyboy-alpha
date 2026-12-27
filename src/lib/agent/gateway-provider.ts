import "server-only";

import { createGateway, gateway } from "@ai-sdk/gateway";
import { generateText, Output } from "ai";
import { gatewayModel } from "../env";
import { getCapturedGatewayOidcToken } from "./gateway-auth";
import {
  classificationSchema,
  decompositionSchema,
  normalizeClassification,
  normalizeDecomposition,
  normalizeStepResult,
  stepResultSchema,
  type AgentProvider,
} from "./provider";

function languageModel() {
  const apiKey = process.env.AI_GATEWAY_API_KEY?.trim();
  if (apiKey) {
    return gateway(gatewayModel());
  }

  // @ai-sdk/gateway v4 resolves OIDC from request context / getVercelOidcToken().
  // after() can lose that context, so prefer a token captured before background work.
  const oidcToken = getCapturedGatewayOidcToken();
  if (oidcToken) {
    return createGateway({ apiKey: oidcToken })(gatewayModel());
  }

  return gateway(gatewayModel());
}

const CLASSIFY_INSTRUCTIONS = [
  "You classify messages for BusyBoy, a conversational assistant that can also turn clear goals into confirmable tasks.",
  "Be conversational and intuitive. Prefer natural chat over forcing a task.",
  "Return one kind: chat, new_task, supplement_active_task, or confirm_response.",
  "Choose chat for greetings (안녕?, 하이, ㅎㅇ, hi, hello, hey), casual talk, questions, check-ins, opinions, brainstorming, acknowledgements, thanks, or short/ambiguous messages that do not clearly ask BusyBoy to execute work or create a deliverable.",
  "Choose new_task ONLY when the user gives a clear actionable goal, to-do, or request to do, build, research, plan, write, organize, or otherwise produce something.",
  "Choose confirm_response when a task is awaiting confirmation and the user is answering that card. Korean or English both count: 응, 좋아, 진행해, 승인, approve, yes, 보류, hold, 수정, edit.",
  "Set confirmAction to approve, hold, or edit when kind is confirm_response.",
  "Choose supplement_active_task when the user is adding details or constraints to an active or awaiting task.",
  "Never convert a greeting or casual question into a task.",
].join(" ");

const CHAT_INSTRUCTIONS = [
  "You are BusyBoy, a warm, concise, helpful assistant.",
  "Always reply in the same language the user wrote in: Korean for Korean messages, English for English messages.",
  "Have a natural conversation. Answer questions directly.",
  "Never force task conversion, confirmation cards, or a rigid end-state format when the user is just chatting or asking a question.",
].join(" ");

const DECOMPOSE_INSTRUCTIONS = [
  "Decompose a clear user goal into a structured task.",
  "Write intention, end_state, and steps in the same language as the user's message.",
  'If the user wrote English, end_state should start with "It should ".',
  "If the user wrote Korean, write a natural Korean end state such as \"~가 완료되어 있어야 함\" or \"~을 정리해서 ...\". Do not prepend English \"It should\" to Korean text.",
  "Keep steps concrete and in the user's language.",
].join(" ");

const RUN_STEP_INSTRUCTIONS = [
  "Execute one worker step and stay within the given end state.",
  "Write the summary and finding in the same language as the intention and end state.",
].join(" ");

export const gatewayProvider: AgentProvider = {
  async classify({ message, activeTasks, awaiting }) {
    const { output } = await generateText({
      model: languageModel(),
      instructions: CLASSIFY_INSTRUCTIONS,
      output: Output.object({ schema: classificationSchema }),
      prompt: [
        `Awaiting confirmation: ${JSON.stringify(awaiting)}`,
        `Active tasks: ${JSON.stringify(activeTasks)}`,
        `Message: ${message}`,
      ].join("\n"),
    });
    return normalizeClassification(classificationSchema.parse(output));
  },

  async decompose({ message, memories }) {
    const { output } = await generateText({
      model: languageModel(),
      instructions: DECOMPOSE_INSTRUCTIONS,
      output: Output.object({ schema: decompositionSchema }),
      prompt: [
        `Memories: ${memories.join("\n") || "(none)"}`,
        `Goal: ${message}`,
      ].join("\n"),
    });
    return normalizeDecomposition(decompositionSchema.parse(output));
  },

  async chat({ message, memories }) {
    const { text } = await generateText({
      model: languageModel(),
      instructions: CHAT_INSTRUCTIONS,
      prompt: [
        `Memories: ${memories.join("\n") || "(none)"}`,
        `Message: ${message}`,
      ].join("\n"),
    });
    return text;
  },

  async runStep({ intention, endState, step, stepIndex, totalSteps, memories }) {
    const { output } = await generateText({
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
    const parsed = normalizeStepResult(stepResultSchema.parse(output));
    return { ...parsed, tokens: parsed.tokens || 80 };
  },

  async compact({ transcript }) {
    const { text } = await generateText({
      model: languageModel(),
      instructions:
        "Compact this Main transcript into durable memory. Keep the original language of the conversation.",
      prompt: transcript,
    });
    return text;
  },
};
