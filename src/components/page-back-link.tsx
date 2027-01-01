import Link from "next/link";

export function PageBackLink({
  href,
  label,
  testId,
}: {
  href: string;
  label: string;
  testId: string;
}) {
  return (
    <Link
      href={href}
      data-testid={testId}
      className="inline-flex min-h-11 cursor-pointer items-center gap-1 px-1 text-[17px] text-[var(--ui-foreground)] no-underline hover:opacity-70"
      style={{ minHeight: 44 }}
    >
      <span aria-hidden className="text-[22px] leading-none">
        ‹
      </span>
      {label}
    </Link>
  );
}
