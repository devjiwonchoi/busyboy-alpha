import {
  ATTACHMENT_TOO_LARGE,
  ATTACHMENT_TOO_MANY,
  ATTACHMENT_TYPE_REJECTED,
  ATTACHMENT_UPLOAD_FAILED,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
  type PublicAttachment,
} from "./limits";

export type ComposerAttachment = {
  localId: string;
  file: File;
  previewUrl: string | null;
  progress: number;
  status: "uploading" | "ready" | "error";
  error?: string;
  uploaded?: PublicAttachment;
};

export function clientAttachmentError(file: File, currentCount: number): string | null {
  if (currentCount >= MAX_ATTACHMENTS_PER_MESSAGE) return ATTACHMENT_TOO_MANY;
  if (file.size > MAX_ATTACHMENT_BYTES) return ATTACHMENT_TOO_LARGE;
  if (file.size <= 0) return "That file is empty.";
  return null;
}

export function rejectReasonMessage(reason: string): string {
  if (reason === "file-too-large") return ATTACHMENT_TOO_LARGE;
  if (reason === "too-many-files") return ATTACHMENT_TOO_MANY;
  if (reason === "file-type") return ATTACHMENT_TYPE_REJECTED;
  return ATTACHMENT_TYPE_REJECTED;
}

export function uploadAttachment(
  file: File,
  headers: Record<string, string>,
  onProgress: (value: number) => void,
): Promise<PublicAttachment> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/attachments");
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() === "content-type") continue;
      xhr.setRequestHeader(key, value);
    }
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      onProgress(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText) as {
          attachment?: PublicAttachment;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && body.attachment) {
          onProgress(100);
          resolve(body.attachment);
          return;
        }
        reject(new Error(body.error || ATTACHMENT_UPLOAD_FAILED));
      } catch {
        reject(new Error(ATTACHMENT_UPLOAD_FAILED));
      }
    };
    xhr.onerror = () => reject(new Error(ATTACHMENT_UPLOAD_FAILED));
    const form = new FormData();
    form.set("file", file);
    xhr.send(form);
  });
}
