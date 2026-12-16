import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { iconProps } from "@/components/ui/icon";
import { MAIN_CONTENT_ID, SkipLink } from "@/components/ui/SkipLink";
import { SiteFooter } from "./SiteFooter";

// `path`: the page's own address, marked as current in the footer.
// `updated`: when the text last changed; left out on the site map.
type Props = { title: string; updated?: string; path: string; children: ReactNode };

// The frame of the public legal pages, linked from the footer of every page.
export function LegalPage({ title, updated, path, children }: Props) {
  return (
    <div className="legal-page">
      <SkipLink />
      <header className="legal-header">
        <Logo />
        <Link className="back-link" href="/login">
          <ArrowLeft {...iconProps} size={17} /> חזרה להתחברות
        </Link>
      </header>

      <main className="legal-card" id={MAIN_CONTENT_ID} tabIndex={-1}>
        <h1>{title}</h1>
        {updated && <p className="legal-updated">עודכן לאחרונה: {updated}</p>}
        {children}
      </main>

      <div className="legal-footer">
        <SiteFooter current={path} />
      </div>
    </div>
  );
}
