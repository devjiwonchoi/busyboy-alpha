import type { StepSessionThread } from "./cli-session";

const SECRET_PATTERNS: RegExp[] = [
  /\bBearer\s+[A-Za-z0-9._\-+=\/]+/gi,
  /\bAuthorization:\s*[^\r\n]+/gi,
  /\b(?:x-api-key|x-vercel-oidc-token):\s*[^\s]+/gi,
  /\bsk-[A-Za-z0-9_\-]{8,}/g,
  /\bvck_[A-Za-z0-9_\-]{8,}/g,
  /\bgh[pousr]_[A-Za-z0-9_]{8,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{8,}/g,
  /\bbbr_[A-Za-z0-9_\-]{8,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{8,}/g,
  /\bntn_[A-Za-z0-9]{8,}/g,
  /\bsecret_[A-Za-z0-9]{8,}/g,
  /\beyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/g,
  /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s"'`]+/gi,
  /\bx-access-token:[^@\s"'`]+/gi,
  /\b(?:AI_GATEWAY_API_KEY|VERCEL_OIDC_TOKEN|VERCEL_TOKEN|BLOB_READ_WRITE_TOKEN|DATABASE_URL|BETTER_AUTH_SECRET|SETTINGS_ENCRYPTION_KEY|CRON_SECRET|GITHUB_TOKEN|GITHUB_APP_PRIVATE_KEY|GITHUB_APP_CLIENT_SECRET|SLACK_CLIENT_SECRET|OPENAI_API_KEY|ANTHROPIC_API_KEY)\s*[=:]\s*[^\s"'`]+/gi,
];

const SECRET_ENV_KEY =
  /(TOKEN|SECRET|PASSWORD|API_KEY|PRIVATE_KEY|AUTH|CREDENTIAL|DATABASE_URL|OIDC|GATEWAY)/i;

export function parseDotEnvSecrets(contents: string): string[] {
  const values: string[] = [];
  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = trimmed.match(/^(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[1]?.trim() ?? "";
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (value.length >= 6) values.push(value);
  }
  return values;
}

export function collectRunnerSecrets(
  env: Record<string, string | undefined> = process.env,
  extra: string[] = [],
): string[] {
  const values = new Set<string>();
  for (const [key, raw] of Object.entries(env)) {
    const value = raw?.trim() ?? "";
    if (value.length < 6) continue;
    const matchesPattern = SECRET_PATTERNS.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(value);
    });
    if (SECRET_ENV_KEY.test(key) || matchesPattern) {
      values.add(value);
    }
  }
  for (const value of extra) {
    if (value.trim().length >= 6) values.add(value.trim());
  }
  return [...values].sort((left, right) => right.length - left.length);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function redactSessionText(value: string, secrets: string[] = []): string {
  let text = value;
  for (const secret of secrets) {
    if (!secret) continue;
    text = text.replace(new RegExp(escapeRegExp(secret), "g"), "[redacted]");
  }
  return SECRET_PATTERNS.reduce(
    (next, pattern) => next.replace(pattern, "[redacted]"),
    text,
  );
}

function redactUnknown(value: unknown, secrets: string[]): unknown {
  if (typeof value === "string") return redactSessionText(value, secrets);
  if (Array.isArray(value)) return value.map((item) => redactUnknown(item, secrets));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        redactUnknown(item, secrets),
      ]),
    );
  }
  return value;
}

export function redactSessionThread(
  thread: StepSessionThread,
  secrets: string[] = [],
): StepSessionThread {
  return {
    messages: thread.messages.map((message) => ({
      role: message.role,
      content: redactSessionText(message.content, secrets),
    })),
    toolCalls: thread.toolCalls.map((call) => ({
      name: call.name,
      input: redactUnknown(call.input, secrets),
      output: redactUnknown(call.output, secrets),
    })),
    commands: thread.commands.map((command) => ({
      command: redactSessionText(command.command, secrets),
      output: redactSessionText(command.output, secrets),
      exitCode: command.exitCode,
    })),
    fileEdits: thread.fileEdits.map((edit) => ({
      path: redactSessionText(edit.path, secrets),
      action: edit.action,
      ...(typeof edit.additions === "number" ? { additions: edit.additions } : {}),
      ...(typeof edit.deletions === "number" ? { deletions: edit.deletions } : {}),
    })),
    commitSha: thread.commitSha,
    commitMessage: thread.commitMessage
      ? redactSessionText(thread.commitMessage, secrets)
      : thread.commitMessage,
    events: thread.events?.map((event) => {
      if (event.type === "message") {
        return { ...event, content: redactSessionText(event.content, secrets) };
      }
      if (event.type === "command") {
        return {
          ...event,
          command: redactSessionText(event.command, secrets),
          output: redactSessionText(event.output, secrets),
        };
      }
      if (event.type === "edit") {
        return { ...event, path: redactSessionText(event.path, secrets) };
      }
      if (event.type === "commit") {
        return {
          ...event,
          message: event.message
            ? redactSessionText(event.message, secrets)
            : event.message,
        };
      }
      return event;
    }),
  };
}

export function redactArtifactBytes(
  bytes: Buffer,
  contentType: string,
  secrets: string[] = [],
): Buffer {
  const textLike =
    contentType.startsWith("text/") ||
    contentType.includes("json") ||
    contentType.includes("xml") ||
    contentType.includes("javascript");
  if (!textLike && bytes.includes(0)) {
    let next = bytes;
    for (const secret of secrets) {
      const needle = Buffer.from(secret);
      if (needle.byteLength === 0 || !next.includes(needle)) continue;
      next = Buffer.from(next.toString("latin1").split(secret).join("[redacted]"), "latin1");
    }
    return next;
  }
  return Buffer.from(redactSessionText(bytes.toString("utf8"), secrets), "utf8");
}
