"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { CheckStatusIcon, ChevronIcon } from "@/components/status-icons";

export type SubpageStatusTone = "passed" | "failed" | "running" | "needs" | "pending";

const TITLE_CLASS =
  "text-[28px] leading-[1.15] font-bold tracking-[-0.03em] text-[var(--ui-foreground)]";

export function SubpageShell({
  testId,
  title,
  status,
  backHref,
  backTestId,
  children,
  action,
}: {
  testId: string;
  title: string;
  status: ReactNode;
  backHref: string;
  backTestId: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="flex min-h-0 flex-1 flex-col bg-[var(--ui-background)] text-[var(--ui-foreground)]"
    >
      <div className="hidden items-center justify-between px-5 pt-6 md:flex md:px-10">
        <Link
          href={backHref}
          data-testid={backTestId}
          aria-label="Back to Task"
          className="inline-flex h-11 w-11 items-center justify-center text-[var(--ui-foreground)] no-underline hover:opacity-70"
        >
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m15 18-6-6 6-6" />
          </svg>
        </Link>
        <Link
          href="/settings"
          aria-label="Settings"
          className="flex h-11 w-11 items-center justify-center rounded-xl text-[var(--ui-foreground)] no-underline hover:bg-[var(--ui-muted)]"
        >
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
          </svg>
        </Link>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-2 md:px-10 md:pt-4">
        <div className="mx-auto flex w-full max-w-[720px] flex-col">
          <h1 className={TITLE_CLASS}>{title}</h1>
          <div className="mt-3">{status}</div>
          <div className="mt-8 flex flex-col gap-8">{children}</div>
        </div>
      </div>
      {action ? (
        <div className="sticky bottom-0 bg-[var(--ui-background)] px-5 py-3 md:px-10">
          <div className="mx-auto w-full max-w-[720px]">{action}</div>
        </div>
      ) : null}
    </div>
  );
}

export function SubpageStatus({
  tone,
  word,
  meta,
}: {
  tone: SubpageStatusTone;
  word: string;
  meta?: string | null;
}) {
  const iconStatus =
    tone === "passed"
      ? "passed"
      : tone === "failed"
        ? "failed"
        : tone === "running"
          ? "running"
          : "human";
  const wordClass =
    tone === "passed"
      ? "text-[var(--ui-success)]"
      : tone === "failed"
        ? "text-[var(--ui-destructive)]"
        : tone === "running"
          ? "text-[var(--ui-running)]"
          : tone === "needs"
            ? "text-[var(--ui-needs)]"
            : "text-[var(--ui-foreground)]";
  return (
    <div className="flex items-center gap-2.5" role="status">
      <CheckStatusIcon status={iconStatus} size={20} />
      <p className="min-w-0 text-[16px] leading-[22px]">
        <span className={`font-semibold ${wordClass}`}>{word}</span>
        {meta ? (
          <span className="text-[var(--ui-muted-foreground)]"> · {meta}</span>
        ) : null}
      </p>
    </div>
  );
}

export function SubpageSection({
  title,
  testId,
  children,
}: {
  title: string;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <section data-testid={testId}>
      <h2 className="mb-2 text-[17px] leading-6 font-bold">{title}</h2>
      <div className="flex flex-col">{children}</div>
    </section>
  );
}

export function SubpageRow({
  icon,
  text,
  href,
  onClick,
  chevron = false,
  trailing,
  tone = "plain",
  testId,
  expanded,
  ariaLabel,
  download,
}: {
  icon: ReactNode;
  text: ReactNode;
  href?: string;
  onClick?: () => void;
  chevron?: boolean;
  trailing?: ReactNode;
  tone?: "plain" | "done" | "failed" | "needs" | "muted";
  testId?: string;
  expanded?: boolean;
  ariaLabel?: string;
  download?: string;
}) {
  const interactive = Boolean(href || onClick);
  const textClass =
    tone === "failed"
      ? "text-[var(--ui-destructive)]"
      : tone === "done"
        ? "text-[var(--ui-foreground)]"
        : tone === "needs"
          ? "text-[var(--ui-foreground)]"
          : tone === "muted"
            ? "text-[var(--ui-muted-foreground)]"
            : "text-[var(--ui-foreground)]";
  const className = `flex min-h-[30px] w-[calc(100%+16px)] items-center gap-3 rounded-lg px-2 py-1 text-left text-[16px] leading-5 no-underline ${
    interactive
      ? "cursor-pointer hover:bg-[color-mix(in_srgb,var(--ui-foreground)_4.5%,var(--ui-background))] active:bg-[color-mix(in_srgb,var(--ui-foreground)_8%,var(--ui-background))]"
      : ""
  } -mx-2`;
  const body = (
    <>
      <span
        className="flex h-5 w-5 shrink-0 items-center justify-center text-[var(--ui-muted-foreground)]"
        aria-hidden
      >
        {icon}
      </span>
      <span className={`min-w-0 flex-1 break-words ${textClass}`}>{text}</span>
      {trailing}
      {chevron ? (
        <span className="text-[var(--ui-muted-foreground)]">
          <ChevronIcon />
        </span>
      ) : null}
    </>
  );

  if (href) {
    const external = href.startsWith("http") || href.startsWith("/api/");
    if (external) {
      return (
        <a
          href={href}
          data-testid={testId}
          aria-label={ariaLabel}
          download={download}
          className={className}
        >
          {body}
        </a>
      );
    }
    return (
      <Link href={href} data-testid={testId} aria-label={ariaLabel} className={className}>
        {body}
      </Link>
    );
  }

  if (onClick) {
    return (
      <button
        type="button"
        data-testid={testId}
        aria-label={ariaLabel}
        aria-expanded={expanded}
        className={`${className} border-0 bg-transparent`}
        onClick={onClick}
      >
        {body}
      </button>
    );
  }

  return (
    <div data-testid={testId} className={className}>
      {body}
    </div>
  );
}

export function StickyAction({
  label,
  testId,
  disabled,
  onClick,
}: {
  label: string;
  testId: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      className="flex h-12 w-full cursor-pointer items-center justify-center rounded-2xl border-0 bg-[var(--ui-accent)] text-[16px] font-semibold text-[var(--ui-accent-foreground)] disabled:opacity-60"
      onClick={onClick}
    >
      {label}
    </button>
  );
}
