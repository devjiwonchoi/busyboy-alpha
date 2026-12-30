import { describe, expect, it } from "vitest";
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
} from "@/lib/attachments/storage";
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
