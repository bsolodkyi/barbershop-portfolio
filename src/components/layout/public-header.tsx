"use client";

import Link from "next/link";
import { useLayoutEffect, useRef } from "react";
import { business } from "../../features/public-site/business";
import { BookingStartLink } from "./booking-start-link";

const navigation = [
  { href: "/services", label: "Послуги" },
  { href: "/barbers", label: "Майстри" },
  { href: "/reviews", label: "Відгуки" },
  { href: "/#contacts", label: "Контакти" },
];

export function PublicHeader() {
  const header = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const element = header.current;
    const shell = element?.parentElement;
    if (!element || !shell) return;

    const measure = () => {
      shell.style.setProperty(
        "--site-header-height",
        `${element.getBoundingClientRect().height}px`,
      );
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(element);
    return () => {
      resize.disconnect();
      shell.style.removeProperty("--site-header-height");
    };
  }, []);

  return (
    <header ref={header} className="site-header">
      <div className="site-container site-header__content">
        <Link prefetch={false} href="/" className="site-brand">
          {business.name}
        </Link>
        <nav aria-label="Головна навігація" className="site-nav">
          {navigation.map(({ href, label }) => (
            <Link prefetch={false} key={href} href={href}>
              {label}
            </Link>
          ))}
        </nav>
        <BookingStartLink className="site-button site-header__book">
          Записатися
        </BookingStartLink>
      </div>
    </header>
  );
}
