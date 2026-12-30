import "server-only";

import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { get, put } from "@vercel/blob";
import { isProductionRuntime } from "../env";
import { ATTACHMENT_STORAGE_UNAVAILABLE, MAX_ATTACHMENT_BYTES } from "./limits";

const STORAGE_KEY = /^users\/[A-Za-z0-9_-]{1,128}\/[A-Za-z0-9-]{1,80}$/;

export class AttachmentStorageError extends Error {
  readonly status: number;

  constructor(message: string, status = 503) {
    super(message);
    this.name = "AttachmentStorageError";
    this.status = status;
  }
}

export function attachmentStorageKey(userId: string, attachmentId: string): string {
  const uid = userId.trim();
  const id = attachmentId.trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(uid) || !/^[A-Za-z0-9-]{1,80}$/.test(id)) {
    throw new AttachmentStorageError("Attachment path is invalid", 400);
  }
  return `users/${uid}/${id}`;
}

export function assertStorageKey(key: string): string {
  if (!STORAGE_KEY.test(key) || key.includes("..") || key.includes("\0")) {
    throw new AttachmentStorageError("Attachment path is invalid", 400);
  }
  return key;
}

export function assertOwnedStorageKey(
  userId: string,
  attachmentId: string,
  key: string,
): string {
  const expected = attachmentStorageKey(userId, attachmentId);
  if (assertStorageKey(key) !== expected) {
    throw new AttachmentStorageError("Attachment path is invalid", 400);
  }
  return expected;
}

async function readStreamBounded(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Promise<Buffer | null> {
  const reader = stream.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      if (total + value.byteLength > maxBytes) {
        return null;
      }
      chunks.push(Buffer.from(value));
      total += value.byteLength;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Stream cleanup must not hide the bounded-read result.
    }
  }
  return Buffer.concat(chunks, total);
}

function blobConfigured(): boolean {
  return Boolean(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() || process.env.BLOB_STORE_ID?.trim(),
  );
}

function shouldUseLocalStore(): boolean {
  if (process.env.BUSYBOY_ATTACHMENT_STORE === "local") {
    return process.env.VERCEL !== "1";
  }
  if (blobConfigured()) return false;
  return !isProductionRuntime();
}

function localRoot(): string {
  const configured = process.env.BUSYBOY_ATTACHMENT_DIR?.trim();
  return configured || path.join(/* turbopackIgnore: true */ process.cwd(), ".attachments");
}

function localPath(key: string): string {
  const safe = assertStorageKey(key);
  const root = path.resolve(/* turbopackIgnore: true */ localRoot());
  const resolved = path.resolve(/* turbopackIgnore: true */ root, safe);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new AttachmentStorageError("Attachment path is invalid", 400);
  }
  return resolved;
}

export async function putAttachmentBytes(
  key: string,
  bytes: Buffer,
  contentType: string,
): Promise<void> {
  const safe = assertStorageKey(key);
  if (shouldUseLocalStore()) {
    const filePath = localPath(safe);
    await mkdir(/* turbopackIgnore: true */ path.dirname(filePath), { recursive: true });
    await writeFile(/* turbopackIgnore: true */ filePath, bytes);
    return;
  }
  if (!blobConfigured() && isProductionRuntime()) {
    throw new AttachmentStorageError(ATTACHMENT_STORAGE_UNAVAILABLE);
  }
  await put(safe, bytes, {
    access: "private",
    contentType,
    addRandomSuffix: false,
    allowOverwrite: false,
  });
}

export async function getAttachmentBytes(key: string): Promise<Buffer | null> {
  const safe = assertStorageKey(key);
  if (shouldUseLocalStore()) {
    try {
      const filePath = localPath(safe);
      const info = await stat(/* turbopackIgnore: true */ filePath);
      if (!info.isFile() || info.size > MAX_ATTACHMENT_BYTES) return null;
      const bytes = await readFile(/* turbopackIgnore: true */ filePath);
      if (bytes.byteLength > MAX_ATTACHMENT_BYTES) return null;
      return bytes;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }
  if (!blobConfigured() && isProductionRuntime()) {
    throw new AttachmentStorageError(ATTACHMENT_STORAGE_UNAVAILABLE);
  }
  const result = await get(safe, { access: "private", useCache: false });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return readStreamBounded(result.stream, MAX_ATTACHMENT_BYTES);
}
