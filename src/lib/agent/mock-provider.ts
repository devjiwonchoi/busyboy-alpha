import "server-only";

import { containsHangul } from "./language";
import type { AgentProvider, Classification } from "./provider";

const ACTIONABLE =
  /\b(draft|write|create|make|build|plan|research|organize|prepare|generate|compile|summarize|schedule|implement|design|list|checklist|todo|to-do)\b|만들어|작성해|정리해|계획해|조사해|찾아줘|해줘|해주세요|해줄래|부탁|리스트|목록|체크리스트|준비해|짜줘|뽑아/i;

const GREETING_OR_CASUAL =
  /^(안녕|하이|ㅎㅇ|반가워|뭐해|누구|고마워|감사|ㅋㅋ|ㅎㅎ|잘\s*지내|hi|hello|hey|thanks|thank you|yo|sup|how are|what's up|whats up|good morning|good night)\b|[?？]$|뭐해|누구야|뭐야/i;

function classifyHeuristic(
  message: string,
  awaitingCount: number,
  activeCount: number,
): Classification {
  const trimmed = message.trim();
  const text = trimmed.toLowerCase();

  if (awaitingCount > 0) {
    if (
      /^(approve|approved|yes|ok|okay|go|confirm|응+|어+|좋아|진행|승인|그래|오케이|ㅇㅇ)\b/.test(
        text,
      ) ||
      /^(응|좋아|진행해|진행해줘|승인해|ㅇㅇ)$/.test(trimmed)
    ) {
      return { kind: "confirm_response", confirmAction: "approve" };
    }
    if (/^(hold|wait|pause|보류|잠깐|대기)\b/.test(text) || /^(보류|보류해)$/.test(trimmed)) {
      return { kind: "confirm_response", confirmAction: "hold" };
    }
    if (
      /^(edit|change|revise|수정|바꿔|고쳐)\b/.test(text) ||
      /^(수정|수정해|바꿔줘)$/.test(trimmed)
    ) {
      return { kind: "confirm_response", confirmAction: "edit" };
    }
  }

  if (
    (activeCount > 0 || awaitingCount > 0) &&
    /^(also|add |plus |note |and |more |그리고 |추가로 |참고로 )/i.test(trimmed)
  ) {
    return { kind: "supplement_active_task" };
  }

  if (ACTIONABLE.test(trimmed)) {
    return { kind: "new_task" };
  }

  if (
    GREETING_OR_CASUAL.test(trimmed) ||
    GREETING_OR_CASUAL.test(text) ||
    trimmed.length <= 24
  ) {
    return { kind: "chat", reply: chatReply(trimmed) };
  }

  return { kind: "chat", reply: chatReply(trimmed) };
}

function chatReply(message: string): string {
  if (containsHangul(message)) {
    return "안녕! 편하게 말해줘. 궁금한 게 있으면 물어보고, 할 일이 있으면 목표를 알려줘.";
  }
  return "Hey, I'm here. Ask me anything, or send a goal and I'll turn it into an end state for you to confirm.";
}

export const FORCE_ROUTER_ERROR_MESSAGE = "__BUSYBOY_FORCE_ROUTER_ERROR__";
export const FORCE_WORKER_ERROR_INTENTION = "__BUSYBOY_FORCE_WORKER_ERROR__";

export const mockProvider: AgentProvider = {
  async classify({ message, activeTasks, awaiting }) {
    if (message.trim() === FORCE_ROUTER_ERROR_MESSAGE) {
      const error = new Error(
        "Forced router failure: gateway auth missing Bearer test-secret-token sk-testsecretvalue",
      );
      error.name = "GatewayAuthenticationError";
      (error as Error & { statusCode: number }).statusCode = 401;
      throw error;
    }
    return classifyHeuristic(message, awaiting.length, activeTasks.length);
  },

  async decompose({ message }) {
    const intention = message.trim();
    if (containsHangul(intention)) {
      const core = intention.replace(/[.?!？]+$/g, "");
      return {
        intention,
        end_state: `${core}가 완료되어 있어야 함`,
        steps: ["목표 상태 맞추기", "작업 진행하기", "결과를 목표와 대조하기"],
        priority: 2,
        projectName: "default",
      };
    }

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
    return chatReply(message);
  },

  async runStep({ intention, endState, step, stepIndex, totalSteps, memories }) {
    if (intention.includes(FORCE_WORKER_ERROR_INTENTION)) {
      const error = new Error("Forced worker failure: postgres://user:s3cret@localhost:5432/busyboy");
      error.name = "GatewayInternalServerError";
      (error as Error & { statusCode: number }).statusCode = 503;
      throw error;
    }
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
