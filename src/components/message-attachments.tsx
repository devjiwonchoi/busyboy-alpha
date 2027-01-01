"use client";

import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { attachmentHref, type PublicAttachment } from "@/lib/attachments/limits";
import { useState } from "react";

export function MessageAttachments({
  attachments,
  tone = "agent",
}: {
  attachments: PublicAttachment[];
  tone?: "user" | "agent";
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  if (attachments.length === 0) return null;
  const open = attachments.find((item) => item.id === openId) ?? null;

  return (
    <div
      data-testid="message-attachments"
      className="mt-2 flex flex-wrap gap-2"
    >
      {attachments.map((item) =>
        item.kind === "image" ? (
          <button
            key={item.id}
            type="button"
            data-testid="attachment-image"
            className="min-h-11 min-w-11 overflow-hidden rounded-lg bg-[var(--ui-muted)]"
            style={{ minHeight: 44, minWidth: 44 }}
            onClick={() => setOpenId(item.id)}
          >
            {/* Authenticated same-origin route; next/image cannot attach cookies the same way. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={attachmentHref(item.id)}
              alt={item.filename}
              className="block h-auto max-h-60 w-auto max-w-[min(100%,18rem)] object-contain"
              onLoad={(event) => {
                event.currentTarget.dataset.loaded = "true";
              }}
            />
          </button>
        ) : (
          <a
            key={item.id}
            data-testid="attachment-file"
            href={attachmentHref(item.id)}
            download={item.filename}
            className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm ${
              tone === "user"
                ? "border-[var(--ui-border)]"
                : "border-[var(--ui-border)]"
            }`}
            style={{ minHeight: 44 }}
          >
            {item.filename}
          </a>
        ),
      )}

      <Dialog open={Boolean(open)} onOpenChange={(next) => !next && setOpenId(null)}>
        <DialogBackdrop />
        <DialogContent data-testid="attachment-lightbox">
          <DialogTitle>{open?.filename ?? "Image"}</DialogTitle>
          {open ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={attachmentHref(open.id)}
              alt={open.filename}
              className="max-h-[80dvh] min-h-20 max-w-full bg-[var(--ui-muted)]"
            />
          ) : null}
          <DialogClose className="min-h-11 px-3" style={{ minHeight: 44 }}>
            Close
          </DialogClose>
        </DialogContent>
      </Dialog>
    </div>
  );
}
