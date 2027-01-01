export type StepSessionThreadRef = {
  kind: "message" | "tool" | "command" | "file";
  index: number;
};

export type StepSessionFileEdit = {
  path: string;
  action: string;
  additions?: number;
  deletions?: number;
};

export type StepSessionEvent =
  | { type: "message"; role: string; content: string }
  | { type: "command"; command: string; output: string; exitCode: number | null }
  | { type: "edit"; path: string; additions?: number; deletions?: number }
  | { type: "artifact"; artifactIds: string[] }
  | { type: "file"; artifactId: string }
  | { type: "commit"; sha: string; message?: string | null };

export type StepSessionThread = {
  messages: Array<{ role: string; content: string }>;
  toolCalls: Array<{ name: string; input: unknown; output: unknown }>;
  commands: Array<{ command: string; output: string; exitCode: number | null }>;
  fileEdits: StepSessionFileEdit[];
  commitSha: string | null;
  commitMessage?: string | null;
  events?: StepSessionEvent[];
};

export type ParsedCliSession = {
  cliSessionId: string | null;
  output: string;
  thread: StepSessionThread;
};

function emptyThread(): StepSessionThread {
  return {
    messages: [],
    toolCalls: [],
    commands: [],
    fileEdits: [],
    commitSha: null,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function textOf(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        const row = asRecord(item);
        if (typeof item === "string") return item;
        if (row && typeof row.text === "string") return row.text;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function parseJsonLines(output: string): unknown[] {
  const rows: unknown[] = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      rows.push(JSON.parse(trimmed));
    } catch {
      // Keep scanning; CLI output can mix logs with JSON events.
    }
  }
  if (rows.length === 0) {
    try {
      rows.push(JSON.parse(output));
    } catch {
      return [];
    }
  }
  return rows;
}

export function resumeCommandFor(cli: string | null, sessionId: string | null): string | null {
  if (!cli || !sessionId) return null;
  if (cli === "claude") return `claude --resume ${sessionId}`;
  if (cli === "codex") return `codex resume ${sessionId}`;
  return null;
}

export function parseClaudeSession(output: string): ParsedCliSession {
  const thread = emptyThread();
  let cliSessionId: string | null = null;
  let resultText = "";
  for (const row of parseJsonLines(output)) {
    const event = asRecord(row);
    if (!event) continue;
    if (typeof event.session_id === "string" && event.session_id.trim()) {
      cliSessionId = event.session_id.trim();
    }
    if (event.type === "assistant" || event.type === "user") {
      const message = asRecord(event.message) ?? event;
      const role = typeof message.role === "string" ? message.role : String(event.type);
      const content = textOf(message.content) || textOf(event.content);
      if (content) thread.messages.push({ role, content });
      const blocks = Array.isArray(message.content) ? message.content : [];
      for (const block of blocks) {
        const item = asRecord(block);
        if (!item) continue;
        if (item.type === "tool_use") {
          thread.toolCalls.push({
            name: typeof item.name === "string" ? item.name : "tool",
            input: item.input ?? null,
            output: null,
          });
        }
        if (item.type === "tool_result") {
          const last = thread.toolCalls[thread.toolCalls.length - 1];
          if (last && last.output == null) last.output = item.content ?? item.output ?? null;
        }
      }
    }
    if (event.type === "result") {
      resultText = typeof event.result === "string" ? event.result : resultText;
      if (resultText) thread.messages.push({ role: "assistant", content: resultText });
    }
  }
  if (thread.messages.length === 0 && output.trim()) {
    thread.messages.push({ role: "assistant", content: output.trim() });
  }
  return {
    cliSessionId,
    output: resultText || output.trim(),
    thread,
  };
}

export function parseCodexSession(output: string): ParsedCliSession {
  const thread = emptyThread();
  let cliSessionId: string | null = null;
  const messages: string[] = [];
  for (const row of parseJsonLines(output)) {
    const event = asRecord(row);
    if (!event) continue;
    if (event.type === "thread.started" && typeof event.thread_id === "string") {
      cliSessionId = event.thread_id.trim();
    }
    const item = asRecord(event.item);
    if (!item || (event.type !== "item.completed" && event.type !== "item.started")) {
      continue;
    }
    if (event.type !== "item.completed") continue;
    if (item.type === "agent_message" && typeof item.text === "string") {
      thread.messages.push({ role: "assistant", content: item.text });
      messages.push(item.text);
    }
    if (item.type === "command_execution") {
      thread.commands.push({
        command: typeof item.command === "string" ? item.command : "",
        output:
          typeof item.aggregated_output === "string"
            ? item.aggregated_output
            : typeof item.output === "string"
              ? item.output
              : "",
        exitCode: typeof item.exit_code === "number" ? item.exit_code : null,
      });
    }
    if (item.type === "file_change") {
      const changes = Array.isArray(item.changes) ? item.changes : [];
      for (const change of changes) {
        const rowChange = asRecord(change);
        if (!rowChange || typeof rowChange.path !== "string") continue;
        thread.fileEdits.push({
          path: rowChange.path,
          action: typeof rowChange.kind === "string" ? rowChange.kind : "update",
        });
      }
    }
    if (item.type === "mcp_tool_call" || item.type === "tool_call") {
      thread.toolCalls.push({
        name: typeof item.name === "string" ? item.name : "tool",
        input: item.input ?? item.arguments ?? null,
        output: item.output ?? item.result ?? null,
      });
    }
  }
  if (thread.messages.length === 0 && output.trim()) {
    thread.messages.push({ role: "assistant", content: output.trim() });
  }
  return {
    cliSessionId,
    output: messages.join("\n") || output.trim(),
    thread,
  };
}

export function parseCliSession(cli: string, output: string): ParsedCliSession {
  return cli === "codex" ? parseCodexSession(output) : parseClaudeSession(output);
}

export function artifactKindFor(filename: string): "screenshot" | "image" | "video" | "file" {
  const lower = filename.toLowerCase();
  if (/\.(png|jpe?g|gif|webp)$/.test(lower) && /screenshot|screen-shot|capture/.test(lower)) {
    return "screenshot";
  }
  if (/\.(png|jpe?g|gif|webp|svg)$/.test(lower)) return "image";
  if (/\.(mp4|webm|mov|mkv)$/.test(lower)) return "video";
  return "file";
}

export function contentTypeFor(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".mov")) return "video/quicktime";
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".md")) return "text/markdown";
  if (lower.endsWith(".txt") || lower.endsWith(".csv")) return "text/plain";
  return "application/octet-stream";
}

export function isStepArtifactName(filename: string): boolean {
  const lower = filename.toLowerCase();
  if (artifactKindFor(filename) !== "file") return true;
  return /\.(pdf|csv|json|txt|md|html|zip)$/.test(lower);
}

export function safeWorkspaceRelativePath(filename: string): string | null {
  const normalized = filename.replace(/\\/g, "/").trim();
  if (!normalized || normalized.startsWith("/") || normalized.includes("\0")) {
    return null;
  }
  const parts = normalized.split("/").filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.some((part) => part === "..")) return null;
  return parts.join("/");
}
