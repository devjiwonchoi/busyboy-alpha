import { executeApprovedTask } from "@/lib/agent/worker";

export async function runApprovedTaskWorkflow(userId: string, taskId: string) {
  "use workflow";
  return executeTaskStep(userId, taskId);
}

async function executeTaskStep(userId: string, taskId: string) {
  "use step";
  return executeApprovedTask(userId, taskId);
}
