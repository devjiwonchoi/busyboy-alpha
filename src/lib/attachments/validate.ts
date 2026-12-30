import {
  ATTACHMENT_EMPTY,
  ATTACHMENT_TOO_LARGE,
  ATTACHMENT_TYPE_REJECTED,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENT_FILENAME_CHARS,
  type AttachmentKind,
} from "./limits";

const TEXT_EXTENSIONS = new Set([
  "txt",
  "md",
  "markdown",
  "csv",
  "json",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "go",
  "rs",
  "java",
  "c",
  "h",
  "cpp",
  "hpp",
  "css",
  "yml",
  "yaml",
  "toml",
  "sh",
  "sql",
  "xml",
]);

const BLOCKED_EXTENSIONS = new Set([
  "html",
  "htm",
  "xhtml",
  "svg",
  "shtml",
  "mhtml",
]);

const BLOCKED_DECLARED_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
]);

const IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/gif": "gif",
  "image/webp": "webp",
} as const;

export class AttachmentValidationError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "AttachmentValidationError";
    this.status = status;
  }
}

export type ValidatedAttachment = {
  filename: string;
  contentType: string;
  sizeBytes: number;
  kind: AttachmentKind;
  bytes: Buffer;
};

function startsWith(bytes: Buffer, signature: number[]): boolean {
  if (bytes.length < signature.length) return false;
  return signature.every((value, index) => bytes[index] === value);
}

function asciiAt(bytes: Buffer, start: number, length: number): string {
  return bytes.subarray(start, start + length).toString("ascii");
}

export function sniffContentType(bytes: Buffer): string | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return "image/png";
  }
  if (asciiAt(bytes, 0, 6) === "GIF87a" || asciiAt(bytes, 0, 6) === "GIF89a") {
    return "image/gif";
  }
  if (
    bytes.length >= 12 &&
    asciiAt(bytes, 0, 4) === "RIFF" &&
    asciiAt(bytes, 8, 4) === "WEBP"
  ) {
    return "image/webp";
  }
  if (asciiAt(bytes, 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

export function sanitizeAttachmentFilename(input: string | null | undefined): string {
  const raw = (input ?? "").replace(/\\/g, "/").split("/").pop() ?? "";
  const cleaned = raw
    .replace(/[\0\r\n\t]/g, "")
    .replace(/[^\w.\- ()[\]]+/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, MAX_ATTACHMENT_FILENAME_CHARS);
  return cleaned || "file";
}

export function attachmentExtension(filename: string): string {
  const match = filename.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? "";
}

function isUtf8Text(bytes: Buffer): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

function textContentType(filename: string, declared: string): string {
  const ext = attachmentExtension(filename);
  if (ext === "json" || declared === "application/json") return "application/json";
  if (ext === "csv" || declared === "text/csv") return "text/csv";
  if (ext === "md" || ext === "markdown" || declared === "text/markdown") {
    return "text/markdown";
  }
  return "text/plain";
}

function kindFor(contentType: string): AttachmentKind {
  if (contentType.startsWith("image/")) return "image";
  if (contentType === "application/pdf") return "pdf";
  return "text";
}

export function validateAttachmentBytes(input: {
  bytes: Buffer;
  filename?: string | null;
  declaredType?: string | null;
}): ValidatedAttachment {
  const bytes = input.bytes;
  if (bytes.byteLength === 0) {
    throw new AttachmentValidationError(ATTACHMENT_EMPTY);
  }
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new AttachmentValidationError(ATTACHMENT_TOO_LARGE, 413);
  }

  const filename = sanitizeAttachmentFilename(input.filename);
  const declared = (input.declaredType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const ext = attachmentExtension(filename);
  if (BLOCKED_EXTENSIONS.has(ext) || BLOCKED_DECLARED_TYPES.has(declared)) {
    throw new AttachmentValidationError(ATTACHMENT_TYPE_REJECTED);
  }
  const sniffed = sniffContentType(bytes);

  if (sniffed) {
    if (declared.startsWith("image/") && !sniffed.startsWith("image/")) {
      throw new AttachmentValidationError(ATTACHMENT_TYPE_REJECTED);
    }
    if (declared === "application/pdf" && sniffed !== "application/pdf") {
      throw new AttachmentValidationError(ATTACHMENT_TYPE_REJECTED);
    }
    if (
      sniffed.startsWith("image/") &&
      declared &&
      declared !== "application/octet-stream" &&
      declared !== sniffed &&
      !(declared === "image/jpg" && sniffed === "image/jpeg")
    ) {
      throw new AttachmentValidationError(ATTACHMENT_TYPE_REJECTED);
    }
    return {
      filename,
      contentType: sniffed,
      sizeBytes: bytes.byteLength,
      kind: kindFor(sniffed),
      bytes,
    };
  }

  const declaredText =
    declared.startsWith("text/") ||
    declared === "application/json" ||
    declared === "application/xml";
  if (!TEXT_EXTENSIONS.has(ext) && !declaredText) {
    throw new AttachmentValidationError(ATTACHMENT_TYPE_REJECTED);
  }
  if (!isUtf8Text(bytes)) {
    throw new AttachmentValidationError(ATTACHMENT_TYPE_REJECTED);
  }

  const contentType = textContentType(filename, declared);
  return {
    filename,
    contentType,
    sizeBytes: bytes.byteLength,
    kind: "text",
    bytes,
  };
}

export function isImageContentType(contentType: string): boolean {
  return contentType in IMAGE_TYPES;
}

export function contentDispositionFor(
  filename: string,
  kind: AttachmentKind,
): string {
  const safe = sanitizeAttachmentFilename(filename).replace(/"/g, "");
  const encoded = encodeURIComponent(safe);
  const type = kind === "image" ? "inline" : "attachment";
  return `${type}; filename="${safe}"; filename*=UTF-8''${encoded}`;
}

