import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/LegalPage";
import { alertsNavItem, driverNavItems, passengerNavItems, profileNavItem, type NavItem } from "@/components/shell/nav";

export const metadata: Metadata = { title: "מפת אתר", alternates: { canonical: "/site-map" } };

const toLink = ({ href, label }: NavItem) => ({ href, label });

// Every page of the site, as links: another way to find one besides the menus
// (WCAG 2.4.5). Public, linked from the footer of every page. The signed-in
// areas come from the menus' own list (components/shell/nav.ts), so a page
// added to the menu shows here too. The admin pages are left out.
const SECTIONS = [
  {
    title: "מידע כללי",
    links: [
      { href: "/login", label: "דף הבית והתחברות" },
      { href: "/accessibility", label: "הצהרת נגישות" },
      { href: "/privacy", label: "מדיניות פרטיות" },
      { href: "/terms", label: "תנאי שימוש" },
      { href: "/terms#cancellation", label: "מדיניות ביטולים" },
    ],
  },
  { title: "אזור נוסעת", links: passengerNavItems.map(toLink) },
  { title: "אזור נהגת", links: [...driverNavItems.map(toLink), { href: "/routes/new", label: "הוספת מסלול" }] },
  { title: "האזור האישי", links: [alertsNavItem, profileNavItem].map(toLink) },
];

export default function SiteMapPage() {
  return (
    <LegalPage title="מפת אתר" path="/site-map">
      <p>כל העמודים באתר. עמודי האזורים האישיים נפתחים אחרי התחברות.</p>
      {SECTIONS.map(({ title, links }) => (
        <section key={title}>
          <h2>{title}</h2>
          <ul>
            {links.map(({ href, label }) => (
              <li key={href}><Link href={href}>{label}</Link></li>
            ))}
          </ul>
        </section>
      ))}
    </LegalPage>
  );
}
