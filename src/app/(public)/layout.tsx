import type { Viewport } from "next";
import { urbanTheme } from "../urban-theme";
import { PublicPageLink } from "../../components/layout/public-page-link";
import type { ReactNode } from "react";
import { PublicHeader } from "../../components/layout/public-header";
import "./public.css";
import { getPublicContacts } from "../../features/public-site/contacts";
import { business } from "../../features/public-site/business";

export const viewport: Viewport = { viewportFit: "cover" };

export default async function PublicLayout({
  children,
}: {
  children: ReactNode;
}) {
  const contacts = await getPublicContacts();

  return (
    <div className={`site-shell ${urbanTheme}`}>
      <a className="site-skip" href="#site-content">
        Перейти до вмісту
      </a>
      <PublicHeader />
      <div id="site-content" tabIndex={-1}>
        {children}
      </div>
      <footer className="site-footer">
        <div className="site-container site-footer__content">
          <PublicPageLink href="/" className="site-brand">
            {business.name}
          </PublicPageLink>
          <a
            href={contacts.instagramUrl}
            aria-label={`Instagram ${contacts.instagramLabel}`}
          >
            <span className="site-footer__instagram-label">Instagram</span>
            {contacts.instagramLabel}
          </a>
          <PublicPageLink href="/#contacts">Контакти</PublicPageLink>
        </div>
      </footer>
    </div>
  );
}
