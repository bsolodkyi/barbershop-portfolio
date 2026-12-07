"use client";

import Link from "next/link";
import type { ReactNode } from "react";

export function BookingStartLink({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) {
  return (
    <Link
      prefetch={false}
      href="/booking"
      className={className}
      onNavigate={(event) => {
        if (window.location.pathname !== "/booking") return;
        event.preventDefault();
        // Start a fresh form when the booking page is already open.
        window.location.reload();
      }}
    >
      {children}
    </Link>
  );
}
