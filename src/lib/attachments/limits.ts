export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_MESSAGE = 8;
export const MAX_ATTACHMENT_FILENAME_CHARS = 180;
export const MAX_EXTRACTED_TEXT_CHARS = 24_000;

export const ATTACHMENT_ACCEPT = [
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".pdf",
  ".txt",
  ".md",
  ".markdown",
  ".csv",
  ".json",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".py",
  ".go",
  ".rs",
  ".java",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".css",
  ".yml",
  ".yaml",
  ".toml",
  ".sh",
  ".sql",
  ".xml",
].join(",");

export const ATTACHMENT_TOO_LARGE = "File is too large (max 10 MB).";
export const ATTACHMENT_TYPE_REJECTED = "That file type isn't supported.";
export const ATTACHMENT_EMPTY = "That file is empty.";
export const ATTACHMENT_TOO_MANY = "You can attach up to 8 files.";
export const ATTACHMENT_UPLOAD_FAILED = "Upload failed. Try again.";
export const ATTACHMENT_STORAGE_UNAVAILABLE = "File storage is not configured.";
export const ATTACHMENT_STILL_UPLOADING = "Wait for uploads to finish.";

export type AttachmentKind = "image" | "pdf" | "text";

export type PublicAttachment = {
  id: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  kind: AttachmentKind;
};

export function attachmentHref(id: string): string {
  return `/api/attachments/${encodeURIComponent(id)}`;
}
