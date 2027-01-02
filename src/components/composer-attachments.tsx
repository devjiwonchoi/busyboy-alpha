"use client";

import { Button } from "@ui-sdk/react/button";
import {
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
} from "@ui-sdk/react/file-input";
import {
  Progress,
  ProgressIndicator,
  ProgressTrack,
} from "@ui-sdk/react/progress";
import { FormError } from "@/components/form-error";
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS_PER_MESSAGE,
} from "@/lib/attachments/limits";
import type { ComposerAttachment } from "@/lib/attachments/client";
import { useEffect, useRef, type ReactNode } from "react";

export function ComposerSendButton({
  disabled,
}: {
  disabled?: boolean;
}) {
  return (
    <Button
      type="submit"
      aria-label="Send"
      disabled={disabled}
      className="flex h-tap w-tap shrink-0 items-center justify-center rounded-ui-lg border-0 bg-[var(--ui-primary)] p-0 text-[var(--ui-primary-foreground)] hover:opacity-90 disabled:opacity-40"
      style={{ minHeight: 44, minWidth: 44 }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 19V5" />
        <path d="m6 11 6-6 6 6" />
      </svg>
    </Button>
  );
}

export function ComposerAttachments({
  items,
  error,
  pasteTarget,
  onAdd,
  onRemove,
  onReject,
  children,
}: {
  items: ComposerAttachment[];
  error: string | null;
  pasteTarget: () => HTMLTextAreaElement | null;
  onAdd: (files: File[]) => void;
  onRemove: (localId: string) => void;
  onReject: (message: string) => void;
  children: ReactNode;
}) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const input = rootRef.current?.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement) || !input.files?.length) return;
    onAdd(Array.from(input.files));
    // Recover files chosen before hydration. Run once after mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={rootRef} className="w-full">
      <FileInput
        multiple
        className="w-full max-w-none"
        value={items.map((item) => item.file)}
        accept={ATTACHMENT_ACCEPT}
        maxFiles={MAX_ATTACHMENTS_PER_MESSAGE}
        maxSize={MAX_ATTACHMENT_BYTES}
        onReject={(rejected) => {
          const first = rejected[0];
          if (!first) return;
          if (first.reasons.includes("file-too-large")) {
            onReject("File is too large (max 10 MB).");
            return;
          }
          if (first.reasons.includes("too-many-files")) {
            onReject("You can attach up to 8 files.");
            return;
          }
          onReject("That file type isn't supported.");
        }}
        onValueChange={(files, details) => {
          if (details.added.length > 0) onAdd(details.added);
          if (details.removed.length > 0) {
            for (const file of details.removed) {
              const match = items.find((item) => item.file === file);
              if (match) onRemove(match.localId);
            }
          }
        }}
      >
        <FileInputDropzone
          pasteTarget={pasteTarget}
          target="document"
          className="flex w-full max-w-none flex-col items-stretch gap-2 border-0 bg-transparent p-0 text-[var(--ui-foreground)]"
        >
          {error ? (
            <FormError data-testid="attachment-error">{error}</FormError>
          ) : null}
          {items.length > 0 ? (
            <FileInputList
              aria-label="Attachments"
              data-testid="composer-attachments"
              className="flex flex-wrap gap-2"
            >
              <FileInputItem className="flex min-h-tap items-center gap-2 rounded-ui-lg border border-[var(--ui-border)] px-2 py-1">
                {({ file }) => {
                  const item = items.find((row) => row.file === file);
                  return (
                    <span
                      data-testid="composer-attachment"
                      data-status={item?.status ?? "uploading"}
                      className="flex items-center gap-2"
                    >
                      {item?.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.previewUrl}
                          alt=""
                          className="h-auto max-h-header w-auto max-w-header rounded-ui object-contain"
                        />
                      ) : (
                        <span className="max-w-ui-page truncate text-ui-body">{file.name}</span>
                      )}
                      {item?.status === "uploading" ? (
                        <Progress
                          value={item.progress}
                          aria-label={`Uploading ${file.name}`}
                          className="w-header"
                        >
                          <ProgressTrack>
                            <ProgressIndicator />
                          </ProgressTrack>
                        </Progress>
                      ) : null}
                      <FileInputItemRemove
                        className="min-h-tap min-w-tap"
                        style={{ minHeight: 44, minWidth: 44 }}
                      />
                    </span>
                  );
                }}
              </FileInputItem>
            </FileInputList>
          ) : null}
          <div className="composer-pill" data-testid="composer-pill">
            <FileInputTrigger
              data-testid="attach-button"
              aria-label="Attach files"
              className="flex h-tap w-tap shrink-0 items-center justify-center rounded-ui-lg border-0 bg-transparent p-0 text-[22px] font-ui-strong text-[var(--ui-muted-foreground)]"
              style={{ minHeight: 44, minWidth: 44 }}
            >
              +
            </FileInputTrigger>
            {children}
          </div>
        </FileInputDropzone>
      </FileInput>
    </div>
  );
}
