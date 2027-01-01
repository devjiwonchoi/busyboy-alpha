import { createScopedDb } from "@/lib/db/scoped";
import type { NeedsYouAction } from "@/lib/db/schema";

export function githubActionCopy(connected: boolean): {
  label: string;
  reason: string;
} {
  if (connected) {
    return {
      label: "Reconnect GitHub",
      reason: "GitHub rejected the current credentials.",
    };
  }
  return {
    label: "Connect GitHub",
    reason: "GitHub is not connected.",
  };
}

export async function userHasGithubConnection(userId: string): Promise<boolean> {
  const installations = await createScopedDb(userId).listGithubInstallations();
  return installations.length > 0;
}

export function alignGithubNeedsYouAction<T extends Pick<NeedsYouAction, "kind" | "label" | "reason">>(
  action: T,
  connected: boolean,
): T {
  if (action.kind !== "reconnect_github") return action;
  const copy = githubActionCopy(connected);
  if (connected && action.label === "Restore GitHub read access") {
    return action;
  }
  return {
    ...action,
    label: copy.label,
    reason: copy.reason,
  };
}
