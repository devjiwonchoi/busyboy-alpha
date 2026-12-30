import { afterEach, describe, expect, it } from "vitest";
import {
  ATTACHMENT_TOO_LARGE,
  ATTACHMENT_TYPE_REJECTED,
  MAX_ATTACHMENT_BYTES,
} from "@/lib/attachments/limits";
import {
  AttachmentValidationError,
  contentDispositionFor,
  sanitizeAttachmentFilename,
  sniffContentType,
  validateAttachmentBytes,
} from "@/lib/attachments/validate";
import { resolveScratchAttachmentPath } from "@/lib/agent/sandbox-security";
import {
  assertOwnedStorageKey,
  attachmentStorageKey,
  resolveAttachmentStore,
} from "@/lib/attachments/storage";
import {
  isUserOriginatedApproval,
  userTypedConfirmAction,
} from "@/lib/agent/confirm-intent";
import { isTrustedMutationOrigin } from "@/lib/request-origin";

const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082",
  "hex",
);

describe("attachment validation", () => {
  it("sniffs png bytes and ignores a misleading name", () => {
    expect(sniffContentType(PNG)).toBe("image/png");
    const validated = validateAttachmentBytes({
      bytes: PNG,
      filename: "shot.png",
      declaredType: "image/png",
    });
    expect(validated.kind).toBe("image");
    expect(validated.contentType).toBe("image/png");
  });

  it("rejects html disguised as an image", () => {
    expect(() =>
      validateAttachmentBytes({
        bytes: Buffer.from("<script>alert(1)</script>"),
        filename: "shot.png",
        declaredType: "image/png",
      }),
    ).toThrow(AttachmentValidationError);
  });

  it("rejects html and svg uploads even when declared as text", () => {
    expect(() =>
      validateAttachmentBytes({
        bytes: Buffer.from("<html><script>alert(1)</script></html>"),
        filename: "page.html",
        declaredType: "text/plain",
      }),
    ).toThrow(ATTACHMENT_TYPE_REJECTED);
    expect(() =>
      validateAttachmentBytes({
        bytes: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>"),
        filename: "icon.svg",
        declaredType: "image/svg+xml",
      }),
    ).toThrow(ATTACHMENT_TYPE_REJECTED);
  });

  it("rejects oversized files", () => {
    const bytes = Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 1);
    try {
      validateAttachmentBytes({
        bytes,
        filename: "notes.txt",
        declaredType: "text/plain",
      });
      throw new Error("expected rejection");
    } catch (error) {
      expect(error).toBeInstanceOf(AttachmentValidationError);
      expect((error as AttachmentValidationError).message).toBe(ATTACHMENT_TOO_LARGE);
    }
  });

  it("accepts utf-8 markdown and rejects binary junk", () => {
    const ok = validateAttachmentBytes({
      bytes: Buffer.from("# hello\n"),
      filename: "notes.md",
      declaredType: "text/markdown",
    });
    expect(ok.kind).toBe("text");
    expect(() =>
      validateAttachmentBytes({
        bytes: Buffer.from([0x00, 0x01, 0x02, 0x03]),
        filename: "notes.md",
        declaredType: "text/markdown",
      }),
    ).toThrow(ATTACHMENT_TYPE_REJECTED);
  });

  it("strips path segments from filenames", () => {
    expect(sanitizeAttachmentFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeAttachmentFilename("..\\secret.txt")).toBe("secret.txt");
  });

  it("builds a download disposition for non-images", () => {
    expect(contentDispositionFor("notes.md", "text")).toContain("attachment;");
    expect(contentDispositionFor("shot.png", "image")).toContain("inline;");
  });
});

describe("attachment path safety", () => {
  it("rejects traversal in storage keys and scratch names", () => {
    expect(() => attachmentStorageKey("../alice", "abc")).toThrow(/invalid/);
    expect(() => resolveScratchAttachmentPath("../etc/passwd")).toThrow(/invalid/);
    expect(resolveScratchAttachmentPath("abc-shot.png")).toBe(
      "/tmp/busyboy-attachments/abc-shot.png",
    );
    expect(() =>
      assertOwnedStorageKey("alice", "abc", "users/bob/abc"),
    ).toThrow(/invalid/);
    expect(assertOwnedStorageKey("alice", "abc", "users/alice/abc")).toBe(
      "users/alice/abc",
    );
  });
});

describe("typed confirmation is independent of attachments", () => {
  it("accepts typed approval and ignores attachment placeholders", () => {
    expect(isUserOriginatedApproval("approve")).toBe(true);
    expect(isUserOriginatedApproval("응")).toBe(true);
    expect(isUserOriginatedApproval("")).toBe(false);
    expect(isUserOriginatedApproval("(attachment)")).toBe(false);
    expect(userTypedConfirmAction("hold the login plan")).toBe("hold");
    expect(userTypedConfirmAction("hold this action; do not approve it")).toBe("hold");
    expect(userTypedConfirmAction("don't approve")).toBeNull();
    expect(userTypedConfirmAction("do not approve it")).toBeNull();
    expect(userTypedConfirmAction("승인하지 마")).toBeNull();
    expect(userTypedConfirmAction("승인 안 해")).toBeNull();
    expect(userTypedConfirmAction('the note said "approve"')).toBeNull();
    expect(isUserOriginatedApproval("#2 approve")).toBe(true);
  });
});

describe("attachment store selection", () => {
  const keys = [
    "BUSYBOY_ATTACHMENT_STORE",
    "BLOB_READ_WRITE_TOKEN",
    "BLOB_STORE_ID",
    "VERCEL",
    "VERCEL_ENV",
  ] as const;
  const env = process.env as Record<string, string | undefined>;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const previousNode = process.env.NODE_ENV;

  afterEach(() => {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
    env.NODE_ENV = previousNode;
  });

  it("uses Blob when BLOB_STORE_ID is set, including preview", () => {
    delete process.env.BUSYBOY_ATTACHMENT_STORE;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    process.env.BLOB_STORE_ID = "store_123";
    env.VERCEL = "1";
    env.VERCEL_ENV = "preview";
    env.NODE_ENV = "production";
    expect(resolveAttachmentStore()).toBe("blob");
  });

  it("does not fail closed on preview when Blob is unset", () => {
    delete process.env.BUSYBOY_ATTACHMENT_STORE;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_STORE_ID;
    env.VERCEL = "1";
    env.VERCEL_ENV = "preview";
    env.NODE_ENV = "production";
    expect(resolveAttachmentStore()).toBe("local");
  });

  it("fails closed on production when Blob is unset", () => {
    delete process.env.BUSYBOY_ATTACHMENT_STORE;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_STORE_ID;
    env.VERCEL = "1";
    env.VERCEL_ENV = "production";
    env.NODE_ENV = "production";
    expect(resolveAttachmentStore()).toBe("unavailable");
  });
});

describe("attachment mutation origin", () => {
  it("allows same-host uploads and rejects a foreign Origin", () => {
    const allowed = new Request("http://localhost/api/attachments", {
      method: "POST",
      headers: { origin: "http://localhost", host: "localhost" },
    });
    const blocked = new Request("http://localhost/api/attachments", {
      method: "POST",
      headers: { origin: "https://evil.example", host: "localhost" },
    });
    expect(isTrustedMutationOrigin(allowed)).toBe(true);
    expect(isTrustedMutationOrigin(blocked)).toBe(false);
  });
});
