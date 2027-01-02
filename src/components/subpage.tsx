"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { CheckStatusIcon, ChevronIcon } from "@/components/status-icons";
import { CaretDownIcon } from "@/ui/icons";
import { Subpage } from "@/ui/shell";

export type SubpageStatusTone = "passed" | "failed" | "running" | "needs" | "pending";

export function SubpageShell({
  testId,
  title,
  status,
  children,
  action,
  backHref,
  backLabel = "Task",
  backTestId,
  titleSentence = false,
}: {
  testId: string;
  title: string;
  status?: ReactNode;
  backHref: string;
  backLabel?: string;
  backTestId: string;
  titleSentence?: boolean;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Subpage
      testId={testId}
      title={title}
      titleSentence={titleSentence}
      backHref={backHref}
      backLabel={backLabel}
      backTestId={backTestId}
      status={status}
      action={action}
    >
      {children}
    </Subpage>
  );
}

export function SubpageStatus({
  tone,
  word,
  meta,
  note,
}: {
  tone: SubpageStatusTone;
  word: string;
  meta?: string | null;
  note?: string | null;
}) {
  const iconStatus =
    tone === "passed"
      ? "passed"
      : tone === "failed"
        ? "failed"
        : tone === "running"
          ? "running"
          : tone === "needs"
            ? "human"
            : "pending";
  const wordClass =
    tone === "passed"
      ? "c-success"
      : tone === "failed"
        ? "c-destructive"
        : tone === "running"
          ? "c-running"
          : tone === "needs"
            ? "c-needs"
            : "muted";
  return (
    <>
      <span role="status" className="contents">
        <CheckStatusIcon status={iconStatus} size={20} />
        <span className={`t-body strong ${wordClass}`}>{word}</span>
        {meta ? <span className="t-body muted">· {meta}</span> : null}
      </span>
      {note ? <span className="t-body grow">{note}</span> : null}
    </>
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
    <section data-testid={testId} className="section">
      <h2 className="section-title" data-section-header="">
        {title}
      </h2>
      <div className="stack stack-1">{children}</div>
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
      ? "c-destructive"
      : tone === "muted"
        ? "muted"
        : "";
  const className = `list-row${interactive ? "" : " is-static"}`;
  const body = (
    <>
      <span className="muted" aria-hidden>
        {icon}
      </span>
      <span className={`t-body grow ${textClass}`}>{text}</span>
      {trailing || chevron ? (
        <span className="trail">
          {trailing}
          {chevron ? (
            expanded == null ? (
              <ChevronIcon size={16} />
            ) : (
              <CaretDownIcon size={16} />
            )
          ) : null}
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
        className={className}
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
      className="btn btn-primary btn-block"
      onClick={onClick}
    >
      {label}
    </button>
  );
}
