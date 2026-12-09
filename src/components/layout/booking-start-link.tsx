"use client";

import Link from "next/link";
import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<"a">, "href"> & {
  href?: "/booking" | `/booking?${string}`;
};

export function BookingStartLink({ href = "/booking", ...props }: Props) {
  if (process.env.CABINET_CLOUDFLARE_PREVIEW === "1") {
    return <a href={href} {...props} />;
  }

  return (
    <Link
      {...props}
      prefetch={false}
      href={href}
      onNavigate={(event) => {
        if (href !== "/booking" || window.location.pathname !== "/booking")
          return;
        event.preventDefault();
        // Start a fresh form when the booking page is already open.
        window.location.reload();
      }}
    />
  );
}
