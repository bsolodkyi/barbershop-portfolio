"use client";

import { PublicPageLink } from "./public-page-link";
import { useEffect, useRef } from "react";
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

  useEffect(() => {
    const element = header.current;
    const shell = element?.parentElement;
    if (!element || !shell) return;

    const resize = new ResizeObserver(([entry]) => {
      const height = entry.borderBoxSize[0].blockSize;
      shell.style.setProperty("--site-header-height", `${height}px`);
    });
    resize.observe(element, { box: "border-box" });
    return () => {
      resize.disconnect();
      shell.style.removeProperty("--site-header-height");
    };
  }, []);

  return (
    <header ref={header} className="site-header">
      <div className="site-container site-header__content">
        <PublicPageLink href="/" className="site-brand">
          {business.name}
        </PublicPageLink>
        <nav aria-label="Головна навігація" className="site-nav">
          {navigation.map(({ href, label }) => (
            <PublicPageLink key={href} href={href}>
              {label}
            </PublicPageLink>
          ))}
        </nav>
        <BookingStartLink className="site-button site-header__book">
          Записатися
        </BookingStartLink>
      </div>
    </header>
  );
}
