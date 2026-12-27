import "server-only";

import { generateText, Output } from "ai";
import { gatewayModel } from "../env";
import {
  classificationSchema,
  decompositionSchema,
  stepResultSchema,
  type AgentProvider,
} from "./provider";

export const gatewayProvider: AgentProvider = {
  async classify({ message, activeTasks, awaiting }) {
    const { output } = await generateText({
      model: gatewayModel(),
      output: Output.object({ schema: classificationSchema }),
      prompt: [
        "Classify the user message for BusyBoy.",
        "Kinds: new_task, supplement_active_task, confirm_response, chat.",
        `Awaiting confirmation: ${JSON.stringify(awaiting)}`,
        `Active tasks: ${JSON.stringify(activeTasks)}`,
        `Message: ${message}`,
      ].join("\n"),
    });
    return classificationSchema.parse(output);
  },

  async decompose({ message, memories }) {
    const { output } = await generateText({
      model: gatewayModel(),
      output: Output.object({ schema: decompositionSchema }),
      prompt: [
        "Decompose the user goal into a structured task.",
        'end_state must start with "It should ".',
        `Memories: ${memories.join("\n") || "(none)"}`,
        `Goal: ${message}`,
      ].join("\n"),
    });
    return decompositionSchema.parse(output);
  },

  async chat({ message, memories }) {
    const { text } = await generateText({
      model: gatewayModel(),
      prompt: [
        "You are BusyBoy Main. Reply briefly.",
        `Memories: ${memories.join("\n") || "(none)"}`,
        `Message: ${message}`,
      ].join("\n"),
    });
    return text;
  },

  async runStep({ intention, endState, step, stepIndex, totalSteps, memories }) {
    const { output } = await generateText({
      model: gatewayModel(),
      output: Output.object({ schema: stepResultSchema }),
      prompt: [
        "Execute one worker step. Stay within the end state.",
        `Intention: ${intention}`,
        `End state: ${endState}`,
        `Step ${stepIndex + 1}/${totalSteps}: ${step}`,
        `Project memories: ${memories.join("\n") || "(none)"}`,
      ].join("\n"),
    });
    const parsed = stepResultSchema.parse(output);
    return { ...parsed, tokens: parsed.tokens || 80 };
  },

  async compact({ transcript }) {
    const { text } = await generateText({
      model: gatewayModel(),
      prompt: `Compact this Main transcript into durable memory:\n${transcript}`,
    });
    return text;
  },
};
