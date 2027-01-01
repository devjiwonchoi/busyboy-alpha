"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

export function NavLink({
  className = "",
  ...props
}: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      className={`cursor-pointer no-underline hover:opacity-90 ${className}`.trim()}
    />
  );
}
