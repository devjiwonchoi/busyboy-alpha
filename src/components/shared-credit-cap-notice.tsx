"use client";

import Link from "next/link";
import {
  SHARED_CREDIT_CAP_MESSAGE,
  SHARED_CREDIT_SETTINGS_HREF,
  SHARED_CREDIT_SETTINGS_LABEL,
} from "@/lib/shared-credit-copy";

export function SharedCreditCapNotice({
  message,
  href = SHARED_CREDIT_SETTINGS_HREF,
}: {
  message?: string;
  href?: string;
}) {
  return (
    <section
      data-testid="shared-credit-cap-notice"
      className="flex w-full min-w-0 flex-col gap-3 rounded-2xl border border-[var(--ui-border)] bg-[var(--ui-background)] px-3.5 py-3"
    >
      <p className="text-[16px] leading-[1.5] text-[var(--ui-foreground)]">
        {message?.trim() || SHARED_CREDIT_CAP_MESSAGE}
      </p>
      <Link
        href={href}
        data-testid="shared-credit-settings-link"
        className="inline-flex min-h-11 w-fit cursor-pointer items-center rounded-xl bg-[var(--ui-primary)] px-4 text-[15px] font-semibold text-[var(--ui-primary-foreground)] no-underline hover:opacity-90"
        style={{ minHeight: 44 }}
      >
        {SHARED_CREDIT_SETTINGS_LABEL}
      </Link>
    </section>
  );
}
