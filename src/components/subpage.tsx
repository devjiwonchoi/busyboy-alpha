"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { CheckStatusIcon, ChevronIcon } from "@/components/status-icons";
import { Button, Row, Section, Text } from "@/ui/layout";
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
}: {
  testId: string;
  title: string;
  status?: ReactNode;
  backHref: string;
  backLabel?: string;
  backTestId: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Subpage
      testId={testId}
      title={title}
      titleSentence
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
            : "text-foreground";
  return (
    <Row gap={2}>
      <span role="status" className="flex items-center gap-ui-2">
        <CheckStatusIcon status={iconStatus} size={20} />
        <Text as="p" variant="body" className="min-w-0">
          <span className={`font-ui-strong ${wordClass}`}>{word}</span>
          {meta ? <span className="text-muted-foreground"> · {meta}</span> : null}
        </Text>
      </span>
    </Row>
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
    <Section title={title} testId={testId}>
      {children}
    </Section>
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
      : tone === "muted"
        ? "text-muted-foreground"
        : "text-foreground";
  const className = `flex min-h-tap w-full items-center gap-ui-3 text-left text-ui-body no-underline ${
    interactive ? "cursor-pointer hover:opacity-80" : ""
  }`;
  const body = (
    <>
      <span
        className="flex h-icon-md w-icon-md shrink-0 items-center justify-center text-muted-foreground"
        aria-hidden
      >
        {icon}
      </span>
      <span className={`min-w-0 flex-1 break-words ${textClass}`}>{text}</span>
      {trailing}
      {chevron ? (
        <span className="text-muted-foreground">
          <ChevronIcon size={16} />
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
    <Button data-testid={testId} disabled={disabled} onClick={onClick}>
      {label}
    </Button>
  );
}
