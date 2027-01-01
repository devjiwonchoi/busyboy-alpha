import Link from "next/link";
import { CaretLeftIcon } from "@/ui/icons";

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
      className="inline-flex min-h-11 cursor-pointer items-center gap-ui-1 px-ui-1 text-ui-section text-foreground no-underline hover:opacity-70"
    >
      <CaretLeftIcon size={20} />
      {label}
    </Link>
  );
}
