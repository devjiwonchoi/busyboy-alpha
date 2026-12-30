export function mentionsConnector(message: string): boolean {
  return /\b(notion|slack)\b|노션|슬랙/i.test(message);
}

export function isConnectorWriteIntent(message: string): boolean {
  if (!mentionsConnector(message)) return false;
  return /\b(post|send|write|create|edit|update|publish)\b|올려|보내|작성|만들어|수정|게시/i.test(
    message,
  );
}

export function isConnectorReadIntent(message: string): boolean {
  if (!mentionsConnector(message)) return false;
  return !isConnectorWriteIntent(message);
}

export function parseMockConnectorWrite(message: string): {
  toolName: "slack_send_message" | "notion_create_page" | "notion_update_page";
  args: Record<string, unknown>;
} | null {
  const slack = message.match(
    /(?:post|send|write).{0,40}slack(?:\s+(?:to|in|#)?\s*([#\w-]+))?\s*[:\-]?\s*(.+)$/i,
  );
  if (slack) {
    return {
      toolName: "slack_send_message",
      args: {
        channel: slack[1]?.replace(/^#/, "") || "general",
        text: slack[2]?.trim() || message,
      },
    };
  }
  const notionCreate = message.match(
    /(?:create|write|make).{0,40}notion(?:\s+page)?\s*[:\-]?\s*(.+)$/i,
  );
  if (notionCreate) {
    const title = notionCreate[1]?.trim() || "Untitled";
    return {
      toolName: "notion_create_page",
      args: { title, content: title },
    };
  }
  const notionUpdate = message.match(
    /(?:edit|update).{0,40}notion(?:\s+page)?\s*[:\-]?\s*(.+)$/i,
  );
  if (notionUpdate) {
    return {
      toolName: "notion_update_page",
      args: { pageId: "roadmap", content: notionUpdate[1]?.trim() || message },
    };
  }
  if (/\bslack\b|슬랙/i.test(message) && isConnectorWriteIntent(message)) {
    return {
      toolName: "slack_send_message",
      args: { channel: "general", text: message },
    };
  }
  if (/\bnotion\b|노션/i.test(message) && isConnectorWriteIntent(message)) {
    return {
      toolName: "notion_create_page",
      args: { title: message.slice(0, 80), content: message },
    };
  }
  return null;
}
