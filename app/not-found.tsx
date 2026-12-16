import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/brand/Logo";
import { SiteFooter } from "@/components/legal/SiteFooter";
import { MAIN_CONTENT_ID, SkipLink } from "@/components/ui/SkipLink";

export const metadata: Metadata = { title: "הדף לא נמצא" };

// Any unknown address, and every notFound() — e.g. a ride id that doesn't exist.
// Public, so it uses the privacy page's layout rather than the signed-in shell.
export default function NotFound() {
  return (
    <div className="legal-page">
      <SkipLink />
      <header className="legal-header"><Logo /></header>
      <main className="legal-card empty-state" id={MAIN_CONTENT_ID} tabIndex={-1}>
        <strong>הדף לא נמצא</strong>
        <span>הקישור שגוי או שהעמוד כבר לא קיים.</span>
        <Link className="btn btn-primary" href="/">חזרה לדף הבית</Link>
      </main>
      <div className="legal-footer"><SiteFooter /></div>
    </div>
  );
}
