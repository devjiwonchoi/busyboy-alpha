"use client";

import Link from "next/link";
import {
  gatewayCreditRecovery,
  type GatewayCreditRecovery,
} from "@/lib/gateway-credit-copy";

export function GatewayCreditNotice({
  message,
  href,
  label,
  creditSource,
}: {
  message?: string;
  href?: string;
  label?: string;
  creditSource?: "shared" | "user" | null;
}) {
  const fallback: GatewayCreditRecovery = gatewayCreditRecovery(
    creditSource === "user",
  );
  const text = message?.trim() || fallback.message;
  const actionHref = href?.trim() || fallback.href;
  const actionLabel = label?.trim() || fallback.label;
  const external = actionHref.startsWith("http");
  const className =
    "inline-flex min-h-tap w-fit cursor-pointer items-center rounded-ui-lg bg-primary px-4 text-ui-body font-ui-strong text-primary-foreground no-underline hover:opacity-90";

  return (
    <section
      data-testid="gateway-credit-notice"
      className="flex w-full min-w-0 flex-col gap-3 rounded-ui-lg border border-border bg-background px-3 py-3"
      role="alert"
    >
      <p className="text-ui-body text-foreground">{text}</p>
      {external ? (
        <a
          href={actionHref}
          data-testid="gateway-credit-action"
          className={className}
          style={{ minHeight: 44 }}
          target="_blank"
          rel="noreferrer"
        >
          {actionLabel}
        </a>
      ) : (
        <Link
          href={actionHref}
          data-testid="gateway-credit-action"
          className={className}
          style={{ minHeight: 44 }}
        >
          {actionLabel}
        </Link>
      )}
    </section>
  );
}
