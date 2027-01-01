export type ReplyQuote = {
  messageId: string;
  author: string;
  snippet: string;
  content: string;
};

const SNIPPET_MAX = 80;

export function isUserChatRole(role: string, kind: string): boolean {
  return role === "user" || kind === "user";
}

export function authorForMessage(message: { role: string; kind: string }): string {
  return isUserChatRole(message.role, message.kind) ? "You" : "BusyBoy";
}

export function snippetFromText(text: string, max = SNIPPET_MAX): string {
  const collapsed = text.trim().replace(/\s+/g, " ");
  if (!collapsed) return "Message";
  if (collapsed.length <= max) return collapsed;
  return `${collapsed.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

export function quoteContentFromMessage(message: {
  content: string;
  kind: string;
  payload?: Record<string, unknown> | null;
}): string {
  const payload = message.payload ?? {};
  if (message.kind === "confirmation") {
    if (typeof payload.title === "string" && payload.title.trim()) {
      return payload.title.trim();
    }
    if (typeof payload.summary === "string" && payload.summary.trim()) {
      return payload.summary.trim();
    }
    if (typeof payload.end_state === "string" && payload.end_state.trim()) {
      return payload.end_state.trim();
    }
    if (typeof payload.name === "string" && payload.name.trim()) {
      const goal = typeof payload.goal === "string" ? payload.goal.trim() : "";
      return goal ? `${payload.name.trim()}: ${goal}` : payload.name.trim();
    }
  }
  return message.content.trim() || "Message";
}

export function quoteFromMessage(message: {
  id: string;
  role: string;
  kind: string;
  content: string;
  payload?: Record<string, unknown> | null;
}): ReplyQuote {
  const content = quoteContentFromMessage(message);
  return {
    messageId: message.id,
    author: authorForMessage(message),
    snippet: snippetFromText(content),
    content,
  };
}

const QUOTE_TEXT_MAX = 500;

function plainQuoteText(value: string, max: number): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").slice(0, max);
}

export function parseReplyQuote(value: unknown): ReplyQuote | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.messageId !== "string" || !row.messageId.trim()) return null;
  if (typeof row.author !== "string" || !row.author.trim()) return null;
  if (typeof row.snippet !== "string") return null;
  if (typeof row.content !== "string") return null;
  const author = row.author.trim() === "You" ? "You" : "BusyBoy";
  return {
    messageId: row.messageId.trim().slice(0, 80),
    author,
    snippet: plainQuoteText(row.snippet, SNIPPET_MAX),
    content: plainQuoteText(row.content, QUOTE_TEXT_MAX),
  };
}

export function replyQuoteFromPayload(
  payload?: Record<string, unknown> | null,
): ReplyQuote | null {
  return parseReplyQuote(payload?.replyTo);
}

export function formatQuotedUserMessage(
  content: string,
  quote: ReplyQuote | null | undefined,
): string {
  if (!quote) return content;
  const quoted = quote.content.trim() || quote.snippet;
  return `Replying to ${quote.author}: ${quoted}\n\n${content}`.trim();
}

export function replyChipLabel(quote: ReplyQuote): string {
  return `Replying to ${quote.author} · ${quote.snippet}`;
}
