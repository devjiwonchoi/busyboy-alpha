"use client";

import { Icon } from "@/components/icons/icon";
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
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

export function ComposerSendButton({
  disabled,
}: {
  disabled?: boolean;
}) {
  return (
    <button
      type="submit"
      aria-label="Send"
      disabled={disabled}
      className="send"
    >
      <Icon name="arrow-up" size={20} />
    </button>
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
  const recoveredRef = useRef(false);
  const capturedFilesRef = useRef<File[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [seenItemCount, setSeenItemCount] = useState(items.length);
  if (items.length !== seenItemCount) {
    setSeenItemCount(items.length);
    if (items.length === 0) setPendingFiles([]);
  }
  const visibleFiles =
    items.length > 0 ? items.map((item) => item.file) : pendingFiles;

  const captureNativeFiles = (node: HTMLElement | null) => {
    if (!node || recoveredRef.current) return;
    const input = node.parentElement?.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement) || !input.files?.length) return;
    capturedFilesRef.current = Array.from(input.files);
  };

  useLayoutEffect(() => {
    if (recoveredRef.current) return;
    const recovered = capturedFilesRef.current;
    if (recovered.length === 0) return;
    recoveredRef.current = true;
    setPendingFiles(recovered);
    onAdd(recovered);
    // Recover files chosen before hydration. FileInput clears the native
    // input when it binds, so the snapshot has to happen in the earlier ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const matchItem = (file: File) =>
    items.find((row) => row.file === file) ??
    items.find(
      (row) =>
        row.file.name === file.name &&
        row.file.size === file.size &&
        row.file.lastModified === file.lastModified,
    );

  return (
    <div ref={rootRef} className="w-full">
      <span hidden ref={captureNativeFiles} />
      <FileInput
        multiple
        className="w-full max-w-none"
        value={visibleFiles}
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
          setPendingFiles(files);
          if (details.added.length > 0) {
            onAdd(details.added);
          }
          if (details.removed.length > 0) {
            for (const file of details.removed) {
              const match = matchItem(file);
              if (match) onRemove(match.localId);
            }
          }
        }}
      >
        <FileInputDropzone
          pasteTarget={pasteTarget}
          target="document"
          className="flex w-full max-w-none flex-col items-stretch gap-2 border-0 bg-transparent p-0 text-foreground"
        >
          {error ? (
            <FormError data-testid="attachment-error">{error}</FormError>
          ) : null}
          {visibleFiles.length > 0 || items.length > 0 ? (
            <FileInputList
              aria-label="Attachments"
              data-testid="composer-attachments"
              className="flex flex-wrap gap-2"
            >
              <FileInputItem className="flex min-h-tap items-center gap-2 rounded-ui-lg border border-border px-2 py-1">
                {({ file }) => {
                  const item = matchItem(file);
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
          <div className="composer" data-testid="composer-pill">
            <FileInputTrigger
              data-testid="attach-button"
              aria-label="Add attachment"
              className="icon-btn"
            >
              <Icon name="plus" size={20} />
            </FileInputTrigger>
            {children}
          </div>
        </FileInputDropzone>
      </FileInput>
    </div>
  );
}
