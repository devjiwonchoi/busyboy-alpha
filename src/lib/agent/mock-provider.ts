import "server-only";

import type { AgentProvider, Classification } from "./provider";

function classifyHeuristic(message: string, awaitingCount: number, activeCount: number): Classification {
  const text = message.trim().toLowerCase();
  if (awaitingCount > 0) {
    if (/^(approve|approved|yes|ok|go|confirm)\b/.test(text)) {
      return { kind: "confirm_response", confirmAction: "approve" };
    }
    if (/^(hold|wait|pause)\b/.test(text)) {
      return { kind: "confirm_response", confirmAction: "hold" };
    }
    if (/^(edit|change|revise)\b/.test(text)) {
      return { kind: "confirm_response", confirmAction: "edit" };
    }
  }
  if (activeCount > 0 && /^(also|add |plus |note |and |more )/i.test(message)) {
    return { kind: "supplement_active_task" };
  }
  if (/^(hi|hello|hey|thanks|thank you|what|who|how are)\b/.test(text)) {
    return { kind: "chat", reply: "I am here. Send a goal and I will turn it into an end state for you to confirm." };
  }
  return { kind: "new_task" };
}

export const mockProvider: AgentProvider = {
  async classify({ message, activeTasks, awaiting }) {
    return classifyHeuristic(message, awaiting.length, activeTasks.length);
  },

  async decompose({ message }) {
    const intention = message.trim();
    const end = intention.replace(/^[.]+|[.]+$/g, "");
    return {
      intention,
      end_state: end.toLowerCase().startsWith("it should")
        ? end
        : `It should ${end.charAt(0).toLowerCase()}${end.slice(1)}`,
      steps: [
        "Align the end state",
        "Carry out the work",
        "Verify the result against the end state",
      ],
      priority: 2,
      projectName: "default",
    };
  },

  async chat({ message }) {
    return `Noted: ${message}`;
  },

  async runStep({ endState, step, stepIndex, totalSteps, memories }) {
    const shared = memories.length > 0 ? ` Shared findings: ${memories.join(" | ")}` : "";
    return {
      summary: `Completed step ${stepIndex + 1}/${totalSteps}: ${step}.${shared}`,
      finding: `Finding from "${step}" toward ${endState}`,
      done: stepIndex + 1 >= totalSteps,
      tokens: 40,
    };
  },

  async compact({ transcript }) {
    return `Compact summary: ${transcript.slice(0, 400)}`;
  },
};
