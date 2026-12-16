"use client";

import { SiteFooterBody } from "@/components/legal/SiteFooterBody";
import "./globals.css";

// An error in the root layout itself. It replaces that layout, so it brings its
// own <html>, styles and title; errors inside the signed-in area are caught
// earlier by app/(app)/error.tsx, inside the shell and its footer. The footer
// here fetches nothing, so it shows even when the database is down.
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="he" dir="rtl">
      <body>
        <title>משהו השתבש · בדרך שלך</title>
        <div className="legal-page">
          <main className="legal-card empty-state">
            <strong>משהו השתבש</strong>
            <span>לא הצלחנו לטעון את האתר. נסי שוב בעוד רגע.</span>
            <button className="btn btn-secondary" onClick={() => retry()}>ניסיון חוזר</button>
          </main>
          <div className="legal-footer">
            <SiteFooterBody year={new Date().getFullYear()} />
          </div>
        </div>
      </body>
    </html>
  );
}
