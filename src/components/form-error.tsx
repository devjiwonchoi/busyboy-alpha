import type { ReactNode } from "react";

export function FormError({
  children,
  "data-testid": testId,
}: {
  children: ReactNode;
  "data-testid"?: string;
}) {
  return (
    <p
      data-slot="field-error"
      data-testid={testId}
      role="alert"
      aria-live="assertive"
    >
      {children}
    </p>
  );
}
