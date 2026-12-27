import "server-only";

import { runSubAgent, UnapprovedTaskError } from "./subagent";

export { UnapprovedTaskError };

export async function executeApprovedTask(userId: string, taskId: string) {
  return runSubAgent(userId, taskId);
}
