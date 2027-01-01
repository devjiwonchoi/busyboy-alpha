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
      className="inline-flex min-h-11 items-center px-4 text-sm text-[var(--ui-foreground)]"
      style={{ minHeight: 44 }}
    >
      {label}
    </Link>
  );
}
