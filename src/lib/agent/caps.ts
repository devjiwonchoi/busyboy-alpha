export const WORKER_CAPS = {
  maxSteps: 8,
  maxTokens: 4000,
  maxDurationMs: 60_000,
  toolAllowlist: ["read_memory", "write_memory", "record_finding"] as const,
};

export type AllowedTool = (typeof WORKER_CAPS.toolAllowlist)[number];

export function assertToolAllowed(name: string): asserts name is AllowedTool {
  if (!WORKER_CAPS.toolAllowlist.includes(name as AllowedTool)) {
    throw new Error(`Tool not allowed: ${name}`);
  }
}

export function assertWithinBudget(input: {
  steps: number;
  tokens: number;
  startedAt: number;
}) {
  if (input.steps > WORKER_CAPS.maxSteps) {
    throw new Error("Worker exceeded max steps");
  }
  if (input.tokens > WORKER_CAPS.maxTokens) {
    throw new Error("Worker exceeded max tokens");
  }
  if (Date.now() - input.startedAt > WORKER_CAPS.maxDurationMs) {
    throw new Error("Worker exceeded max duration");
  }
}
