import type { ReactNode } from "react";
import { cacheLife } from "next/cache";
import { SiteFooterBody } from "./SiteFooterBody";

type Props = { current?: string; contact?: ReactNode };

// The footer of every page: sign-in, the legal pages, the signed-in area,
// "not found" and (through SiteFooterBody) the site-wide error page. The
// accessibility statement must be reachable from every page (Service
// Accessibility Regulations, 2013, §35).
export function SiteFooter(props: Props) {
  return <SiteFooterBody year={<CopyrightYear />} {...props} />;
}

// Cached, so the pages around it can still be prerendered; refreshed daily,
// so the year turns over on its own.
async function CopyrightYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}
