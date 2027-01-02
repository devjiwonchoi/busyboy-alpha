"use client";

import Link from "next/link";
import type { HTMLAttributes, ReactNode } from "react";
import { CaretLeftIcon, GearIcon } from "@/ui/icons";
import { ScrollArea } from "@/ui/scroll-area";
import { cn } from "@/ui/cn";

export function Column({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("column", className)}>{children}</div>;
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

export function SettingsAction({ from }: { from: "chat" | "tasks" }) {
  return (
    <Link
      href={`/settings?from=${from}`}
      data-testid="settings-link"
      aria-label="Settings"
      title="Settings"
      className="page-header-action"
    >
      <GearIcon size={24} />
    </Link>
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
        <p className="page-header-title" data-testid="app-header-title">
          {barLabel ?? ""}
        </p>
        <div>{action}</div>
      </div>
      {title ? (
        <div className="page-title-row column">
          <h1
            data-testid="page-title"
            className={titleSentence ? "page-title page-title-sentence" : "page-title"}
          >
            {title}
          </h1>
          {titleAction}
        </div>
      ) : null}
    </header>
  );
}

export function Page({
  children,
  testId,
  className,
  header,
  contentClassName,
  ...rest
}: {
  children: ReactNode;
  testId?: string;
  className?: string;
  header?: ReactNode;
  contentClassName?: string;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      data-testid={testId}
      className={cn("flex min-h-0 flex-1 flex-col bg-background text-foreground", className)}
      {...rest}
    >
      {header}
      <ScrollArea>
        <div className={cn("column flex flex-col pb-ui-8 pt-ui-2", contentClassName)}>{children}</div>
      </ScrollArea>
    </div>
  );
}

export function Subpage({
  testId,
  title,
  titleSentence = false,
  backHref,
  backLabel,
  backTestId,
  status,
  children,
  action,
  titleAction,
}: {
  testId: string;
  title: string;
  titleSentence?: boolean;
  backHref: string;
  backLabel: string;
  backTestId: string;
  status?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  titleAction?: ReactNode;
}) {
  return (
    <div className="subpage flex min-h-0 flex-1 flex-col" data-testid={testId}>
      <PageHeader
        title={title}
        titleSentence={titleSentence}
        titleAction={titleAction}
        backHref={backHref}
        backLabel={backLabel}
        backTestId={backTestId}
      />
      <ScrollArea>
        <Column>
          {status ? <div className="subpage-status">{status}</div> : null}
          <div className="sections">{children}</div>
        </Column>
      </ScrollArea>
      {action ? (
        <>
          <div className="sticky-clearance" aria-hidden="true" />
          <div className="sticky-action">
            <Column>{action}</Column>
          </div>
        </>
      ) : null}
    </div>
  );
}
