const SECRET_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._\-+=\/]+/gi,
  /\bsk-[A-Za-z0-9_\-]{8,}/g,
  /\bvck_[A-Za-z0-9_\-]{8,}/g,
  /\beyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/g,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'`]+/gi,
  /\b(?:AI_GATEWAY_API_KEY|VERCEL_OIDC_TOKEN|DATABASE_URL|BETTER_AUTH_SECRET|SETTINGS_ENCRYPTION_KEY|CRON_SECRET|GITHUB_TOKEN|GITHUB_APP_PRIVATE_KEY|GITHUB_APP_CLIENT_SECRET|SLACK_CLIENT_SECRET)\s*[=:]\s*[^\s"'`]+/gi,
  /\bxox[abprs]-[A-Za-z0-9-]{8,}/g,
  /\bntn_[A-Za-z0-9]{8,}/g,
  /\bsecret_[A-Za-z0-9]{8,}/g,
  /\bgh[pousr]_[A-Za-z0-9_]{8,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{8,}/g,
  /\bx-access-token:[^@\s"'`]+/gi,
  /\bAUTHORIZATION:\s*(?:basic|bearer)\s+[A-Za-z0-9._\-+=\/]+/gi,
];

export type FormattedUserError = {
  errorName: string;
  statusCode?: number;
  message: string;
  content: string;
};

export function redactSecrets(value: string): string {
  return SECRET_PATTERNS.reduce(
    (text, pattern) => text.replace(pattern, "[redacted]"),
    value,
  );
}

function readStatusCode(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined;
  const record = error as Record<string, unknown>;
  for (const key of ["statusCode", "status", "code"] as const) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && /^\d{3}$/.test(value)) return Number(value);
  }
  return undefined;
}

function readCauseMessage(error: unknown): string | undefined {
  if (!error || typeof error !== "object" || !("cause" in error)) return undefined;
  const cause = (error as { cause?: unknown }).cause;
  if (cause instanceof Error && cause.message.trim()) return cause.message;
  if (typeof cause === "string" && cause.trim()) return cause;
  if (cause && typeof cause === "object" && "message" in cause) {
    const message = (cause as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  return undefined;
}

export const GATEWAY_KEY_HINT =
  "Add your AI Gateway key in Settings or pick a free-tier model.";

function collectErrorText(error: unknown, formattedBits: string[]): string {
  const parts = [...formattedBits];
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    for (const key of ["type", "code", "error"] as const) {
      const value = record[key];
      if (typeof value === "string") parts.push(value);
    }
  }
  return parts.join(" ").toLowerCase();
}

export function isGatewayAccessRestrictionError(
  error: unknown,
  formatted?: Pick<FormattedUserError, "errorName" | "statusCode" | "message">,
): boolean {
  const errorName =
    formatted?.errorName ||
    (error instanceof Error && error.name.trim() ? error.name : "");
  const statusCode = formatted?.statusCode ?? readStatusCode(error);
  const message =
    formatted?.message ||
    (error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "");
  const cause = readCauseMessage(error) ?? "";
  const haystack = collectErrorText(error, [errorName, message, cause]);
  if (haystack.includes("restrictedmodelserror")) return true;
  if (haystack.includes("no_providers_available")) return true;
  if (
    statusCode === 403 &&
    (haystack.includes("free tier") ||
      haystack.includes("free-tier") ||
      haystack.includes("restricted"))
  ) {
    return true;
  }
  return errorName === "RestrictedModelsError";
}

export function isGatewayInsufficientFundsError(
  error: unknown,
  formatted?: Pick<FormattedUserError, "errorName" | "statusCode" | "message">,
): boolean {
  const errorName =
    formatted?.errorName ||
    (error instanceof Error && error.name.trim() ? error.name : "");
  const statusCode = formatted?.statusCode ?? readStatusCode(error);
  const message =
    formatted?.message ||
    (error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "");
  const cause = readCauseMessage(error) ?? "";
  const haystack = collectErrorText(error, [errorName, message, cause]);
  if (haystack.includes("insufficient_funds")) return true;
  if (haystack.includes("positive credit balance")) return true;
  if (statusCode === 402) return true;
  return false;
}

export function isGatewayInsufficientFundsText(value: string | null | undefined): boolean {
  return isGatewayInsufficientFundsError(value ?? "");
}

export function formatErrorForUser(error: unknown): FormattedUserError {
  const errorName =
    error instanceof Error && error.name.trim() ? error.name : "Error";
  const statusCode = readStatusCode(error);
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Unknown error";
  const causeMessage = readCauseMessage(error);
  const message = redactSecrets(rawMessage.trim() || "Unknown error");
  const cause = causeMessage ? redactSecrets(causeMessage) : undefined;
  const status = statusCode != null ? ` (${statusCode})` : "";
  const causeSuffix =
    cause && cause !== message ? ` Cause: ${cause}` : "";
  let content = redactSecrets(
    `${errorName}${status}: ${message}${causeSuffix}`,
  );
  if (
    isGatewayAccessRestrictionError(error, {
      errorName,
      statusCode,
      message,
    })
  ) {
    content = `${content}\n${GATEWAY_KEY_HINT}`;
  }

  return {
    errorName: redactSecrets(errorName),
    statusCode,
    message,
    content,
  };
}
