import type { ReactNode } from "react";
import Link from "next/link";
import { SUPPORT_EMAIL } from "@/lib/site/support";

const FOOTER_LINKS = [
  { href: "/accessibility", label: "הצהרת נגישות" },
  { href: "/privacy", label: "מדיניות פרטיות" },
  { href: "/terms", label: "תנאי שימוש" },
  { href: "/terms#cancellation", label: "מדיניות ביטולים" },
  { href: "/site-map", label: "מפת אתר" },
] as const;

type Props = {
  year: ReactNode;
  // The page being shown, so its own link is marked aria-current.
  current?: string;
  // "צרי קשר": the signed-in area passes the contact form's button; public
  // pages (where the form isn't open to visitors) get an email link.
  contact?: ReactNode;
};

// The footer itself, with no data to fetch: it must still show when the
// database is down. Server pages use <SiteFooter />, which adds a cached year;
// the client-only error page (app/global-error.tsx) passes its own.
// Centered, top to bottom: the copyright in small print, then the links in a row.
export function SiteFooterBody({ year, current, contact }: Props) {
  return (
    <footer className="site-footer">
      {/* The Hebrew first, then the English part as one left-to-right unit, so neither mixes into the other. */}
      <p className="site-footer-copy">כל הזכויות שמורות <bdi dir="ltr">© {year} DeveLogic</bdi></p>
      <nav aria-label="קישורים בתחתית העמוד">
        <ul>
          {FOOTER_LINKS.map(({ href, label }) => (
            <li key={href}>
              <Link href={href} aria-current={href === current ? "page" : undefined}>{label}</Link>
            </li>
          ))}
          <li>{contact ?? <a href={`mailto:${SUPPORT_EMAIL}`}>צרי קשר</a>}</li>
        </ul>
      </nav>
    </footer>
  );
}
