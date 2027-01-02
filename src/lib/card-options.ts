import { sanitizeCardOptionLabel } from "@/lib/card-copy";

export type CardOption = {
  label: string;
  value?: string;
  recommended?: boolean;
};

export type CardOptionAction = "approve" | "edit" | "stop" | "answer";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function parseCardOptions(value: unknown): CardOption[] {
  if (!Array.isArray(value)) return [];
  const options: CardOption[] = [];
  for (const item of value) {
    const row = asRecord(item);
    const rawLabel = typeof row.label === "string" ? row.label.trim() : "";
    if (!rawLabel) continue;
    const option: CardOption = { label: sanitizeCardOptionLabel(rawLabel) };
    if (typeof row.value === "string" && row.value.trim()) {
      option.value = row.value.trim();
    }
    if (row.recommended === true) option.recommended = true;
    options.push(option);
    if (options.length >= 8) break;
  }
  return options;
}

export function defaultCardOptions(
  payload?: Record<string, unknown> | null,
): CardOption[] {
  const data = payload ?? {};
  const action = asRecord(data.needsYouAction);
  const actionLabel =
    typeof action.label === "string" && action.label.trim()
      ? sanitizeCardOptionLabel(action.label.trim())
      : "";
  if (actionLabel) {
    return [
      { label: actionLabel, value: "approve", recommended: true },
      { label: "Change the plan", value: "edit" },
      { label: "Stop this task", value: "stop" },
    ];
  }
  if (typeof data.projectPlanId === "string" || typeof data.taskId === "string") {
    return [
      { label: "Approve", value: "approve", recommended: true },
      { label: "Edit plan", value: "edit" },
    ];
  }
  return [
    { label: "Approve", value: "approve", recommended: true },
    { label: "Edit", value: "edit" },
  ];
}

function isLegacyNeedsYouOptions(options: CardOption[]): boolean {
  if (options.length !== 2) return false;
  const second = options[1];
  return (
    second?.value === "edit" &&
    (second.label === "Edit" || second.label === "Edit plan")
  );
}

export function resolveCardOptions(
  payload?: Record<string, unknown> | null,
): CardOption[] {
  const parsed = parseCardOptions(payload?.options);
  const needsYou = Boolean(payload?.needsYouAction || payload?.recoveryExhausted);
  if (parsed.length > 0 && !(needsYou && isLegacyNeedsYouOptions(parsed))) {
    return parsed;
  }
  return defaultCardOptions(payload);
}

export function withCardOptions(
  payload?: Record<string, unknown> | null,
): Record<string, unknown> {
  const data = { ...(payload ?? {}) };
  data.options = resolveCardOptions(data);
  return data;
}

export function cardOptionAction(option: CardOption): CardOptionAction {
  if (option.value === "edit") return "edit";
  if (option.value === "stop") return "stop";
  if (!option.value || option.value === "approve") return "approve";
  return "answer";
}
