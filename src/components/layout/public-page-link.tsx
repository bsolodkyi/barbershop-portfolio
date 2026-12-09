import Link from "next/link";
import type { ComponentProps } from "react";

type Props = ComponentProps<"a"> & { href: string };

export function PublicPageLink({ href, ...props }: Props) {
  if (process.env.CABINET_STATIC_CATALOG === "1") {
    return <a href={href} {...props} />;
  }
  return <Link href={href} {...props} prefetch={false} />;
}
