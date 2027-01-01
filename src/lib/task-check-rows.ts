import type { TaskCheckStatus } from "@/lib/db/schema";

export type ProgressCheckStatus = "pending" | "pass" | "fail";

export function progressStatusToStored(status: ProgressCheckStatus): TaskCheckStatus {
  if (status === "pass") return "passed";
  if (status === "fail") return "failed";
  return "pending";
}

export function storedStatusToProgress(status: string): ProgressCheckStatus {
  if (status === "passed" || status === "pass") return "pass";
  if (status === "failed" || status === "fail") return "fail";
  return "pending";
}
