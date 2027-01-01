import { runWithGatewayAuth } from "@/lib/agent/gateway-auth";
import { executeApprovedTask } from "@/lib/agent/worker";

export async function runApprovedTaskWorkflow(userId: string, taskId: string) {
  "use workflow";
  return executeTaskStep(userId, taskId);
}

async function executeTaskStep(userId: string, taskId: string) {
  "use step";
  try {
    return await runWithGatewayAuth(undefined, () => executeApprovedTask(userId, taskId));
  } catch (error) {
    const { failRunningTask } = await import("@/lib/agent/subagent");
    await failRunningTask(userId, taskId, error);
    throw error;
  }
}
