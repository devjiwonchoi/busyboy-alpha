import { MAX_FILE_BYTES, MAX_READ_CHARS } from "./sandbox-security";

export const MAX_COMMAND_OUTPUT_BYTES = MAX_READ_CHARS;
export const MAX_EXPORT_FILES = 200;
export const MAX_EXPORT_TOTAL_BYTES = 2_000_000;

export type BoundedBytes = {
  buffer: Buffer;
  truncated: boolean;
  bytesRead: number;
};

function destroyStream(stream: NodeJS.ReadableStream): void {
  const destroyable = stream as NodeJS.ReadableStream & {
    destroy?: () => void;
    cancel?: () => Promise<void> | void;
  };
  try {
    destroyable.destroy?.();
  } catch {
    // Stream cleanup must not hide the bounded-read result.
  }
  try {
    void destroyable.cancel?.();
  } catch {
    // Ignore cancel failures after the cap is reached.
  }
}

export async function readStreamBounded(
  stream: NodeJS.ReadableStream,
  maxBytes: number,
): Promise<BoundedBytes> {
  const cap = Math.max(0, Math.floor(maxBytes));
  const chunks: Buffer[] = [];
  let total = 0;
  let truncated = false;

  try {
    for await (const chunk of stream) {
      const buf = Buffer.isBuffer(chunk)
        ? chunk
        : Buffer.from(chunk as Uint8Array | string);
      if (total >= cap) {
        truncated = true;
        break;
      }
      const remaining = cap - total;
      if (buf.byteLength > remaining) {
        if (remaining > 0) {
          chunks.push(buf.subarray(0, remaining));
          total += remaining;
        }
        truncated = true;
        break;
      }
      chunks.push(buf);
      total += buf.byteLength;
      if (total >= cap) {
        truncated = true;
        break;
      }
    }
  } finally {
    destroyStream(stream);
  }

  return {
    buffer: Buffer.concat(chunks, total),
    truncated,
    bytesRead: total,
  };
}

export function appendBoundedText(
  current: string,
  currentBytes: number,
  next: string,
  maxBytes: number,
): { text: string; bytes: number; truncated: boolean } {
  if (currentBytes >= maxBytes) {
    return { text: current, bytes: currentBytes, truncated: next.length > 0 };
  }
  const incoming = Buffer.from(next, "utf8");
  const remaining = maxBytes - currentBytes;
  if (incoming.byteLength <= remaining) {
    return {
      text: current + next,
      bytes: currentBytes + incoming.byteLength,
      truncated: false,
    };
  }
  const sliced = incoming.subarray(0, remaining).toString("utf8");
  return {
    text: current + sliced,
    bytes: currentBytes + Buffer.byteLength(sliced, "utf8"),
    truncated: true,
  };
}

export async function collectLogsBounded(
  logs: AsyncIterable<{ stream: string; data: string }> & {
    close?: () => void;
  },
  maxBytes = MAX_COMMAND_OUTPUT_BYTES,
): Promise<{ stdout: string; stderr: string; truncated: boolean }> {
  let stdout = "";
  let stderr = "";
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let truncated = false;

  try {
    for await (const log of logs) {
      if (log.stream === "stdout") {
        const next = appendBoundedText(stdout, stdoutBytes, log.data, maxBytes);
        stdout = next.text;
        stdoutBytes = next.bytes;
        truncated ||= next.truncated;
      } else if (log.stream === "stderr") {
        const next = appendBoundedText(stderr, stderrBytes, log.data, maxBytes);
        stderr = next.text;
        stderrBytes = next.bytes;
        truncated ||= next.truncated;
      }
      if (stdoutBytes >= maxBytes && stderrBytes >= maxBytes) {
        truncated = true;
        break;
      }
    }
  } finally {
    try {
      logs.close?.();
    } catch {
      // Closing the log iterator after the cap is best-effort.
    }
  }

  return { stdout, stderr, truncated };
}

export function decodeUtf8Bounded(buffer: Buffer, maxChars = MAX_READ_CHARS): string {
  const text = buffer.toString("utf8");
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n…[truncated ${text.length - maxChars} chars]`;
}

export { MAX_FILE_BYTES };
