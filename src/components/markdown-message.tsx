"use client";

import { code } from "@streamdown/code";
import type { ComponentProps } from "react";
import {
  Streamdown,
  defaultComponents,
  type ExtraProps,
} from "streamdown";
import { safeMarkdownHref } from "@/lib/public-http-url";

const GITHUB_PULL_URL =
  /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/[0-9]+$/;

const DefaultLink = defaultComponents.a;

function omitNode<T extends ExtraProps>(props: T): Omit<T, "node"> {
  const rest = { ...props };
  delete rest.node;
  return rest;
}

function MarkdownLink(props: ComponentProps<"a"> & ExtraProps) {
  const { href, children, ...rest } = omitNode(props);
  const safeHref = safeMarkdownHref(typeof href === "string" ? href : undefined);
  if (!safeHref) {
    return <span>{children}</span>;
  }
  const isPullRequest = GITHUB_PULL_URL.test(safeHref);
  return (
    <DefaultLink
      {...rest}
      href={safeHref}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={isPullRequest ? "pr-link" : undefined}
    >
      {children}
    </DefaultLink>
  );
}

function MarkdownStrong(props: ComponentProps<"strong"> & ExtraProps) {
  const { children, className, ...rest } = omitNode(props);
  return (
    <strong
      className={className ?? "font-ui-strong"}
      data-streamdown="strong"
      {...rest}
    >
      {children}
    </strong>
  );
}

export function MarkdownMessage({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <div
      className={`markdown-message min-w-0 max-w-full overflow-x-auto break-words [overflow-wrap:anywhere] ${className ?? ""}`}
    >
      <Streamdown
        mode="static"
        plugins={{ code }}
        linkSafety={{ enabled: false }}
        components={{
          a: MarkdownLink,
          strong: MarkdownStrong,
        }}
      >
        {children}
      </Streamdown>
    </div>
  );
}
