"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { CaretLeftIcon } from "@/ui/icons";

export function Column({
  children,
  wide = false,
  className,
}: {
  children: ReactNode;
  wide?: boolean;
  className?: string;
}) {
  return <div className={["column", wide ? "column-wide" : "", className].filter(Boolean).join(" ")}>{children}</div>;
}

export function AppShell({
  children,
  nav,
  screen,
}: {
  children: ReactNode;
  nav?: ReactNode;
  screen?: string;
}) {
  return (
    <div className="app-shell" data-screen={screen}>
      <div className="app-main">{children}</div>
      {nav}
    </div>
  );
}

export function PageHeader({
  barLabel,
  title,
  titleSentence = false,
  titleAction,
  backHref,
  backLabel,
  backTestId,
  action,
}: {
  barLabel?: string;
  title?: string;
  titleSentence?: boolean;
  titleAction?: ReactNode;
  backHref?: string;
  backLabel?: string;
  backTestId?: string;
  action?: ReactNode;
}) {
  return (
    <header className="page-header" data-testid="app-header">
      <div className="page-header-bar column" data-testid="page-header-bar">
        <div>
          {backHref ? (
            <Link
              href={backHref}
              data-testid={backTestId ?? "nav-back"}
              aria-label={backLabel ? `Back to ${backLabel}` : "Back"}
              className="page-header-back"
            >
              <CaretLeftIcon size={24} />
              <span>{backLabel ?? "Back"}</span>
            </Link>
          ) : null}
        </div>
        <p
          className="page-header-title"
          data-testid="app-header-title"
        >
          {barLabel ?? ""}
        </p>
        <div>{action}</div>
      </div>
      {title ? (
        <div className="page-title-row column">
          <h1 className={titleSentence ? "page-title page-title-sentence" : "page-title"}>{title}</h1>
          {titleAction}
        </div>
      ) : null}
    </header>
  );
}

export function Subpage({
  testId,
  title,
  backHref,
  backLabel,
  backTestId,
  status,
  children,
  action,
}: {
  testId: string;
  title: string;
  backHref: string;
  backLabel: string;
  backTestId: string;
  status?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="subpage flex min-h-0 flex-1 flex-col" data-testid={testId}>
      <PageHeader
        title={title}
        titleSentence
        backHref={backHref}
        backLabel={backLabel}
        backTestId={backTestId}
      />
      <div className="page-body">
        <Column>
          {status ? <div className="subpage-status">{status}</div> : null}
          <div className="sections">{children}</div>
        </Column>
      </div>
      {action ? (
        <div className="sticky-action">
          <Column>{action}</Column>
        </div>
      ) : null}
    </div>
  );
}
