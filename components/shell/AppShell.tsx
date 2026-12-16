import { Suspense, type ReactNode } from "react";
import { getCurrentUser } from "@/lib/auth/session";
import { initialsOf } from "@/lib/utils/format";
import { AdminNavLink, Sidebar } from "./Sidebar";
import { Header, UserMenu } from "./Header";
import { BottomNav } from "./BottomNav";
import { IdleLogout } from "@/components/auth/IdleLogout";
import { ToastHost } from "@/components/ui/Toast";
import { SiteFooter } from "@/components/legal/SiteFooter";
import { ContactButton } from "@/components/contact/ContactButton";
import { MAIN_CONTENT_ID, SkipLink } from "@/components/ui/SkipLink";

// The signed-in layout from the design: sidebar, top bar, mobile tab bar, footer.
// Menus read the URL and the user, so they stream in behind <Suspense>;
// pages do their own auth checks (requireUser / requireAdmin).
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <SkipLink />
      <Suspense fallback={<aside className="sidebar" />}>
        <Sidebar
          adminSlot={
            <Suspense fallback={null}>
              <AdminOnly><AdminNavLink /></AdminOnly>
            </Suspense>
          }
        />
      </Suspense>
      <div className="main-shell">
        <Suspense fallback={<header className="topbar" />}>
          <Header
            userSlot={
              <Suspense fallback={null}>
                <CurrentUserMenu />
              </Suspense>
            }
          />
        </Suspense>
        <div id={MAIN_CONTENT_ID} tabIndex={-1}>{children}</div>
        <SiteFooter contact={<ContactButton variant="link" />} />
      </div>
      <Suspense fallback={null}>
        <BottomNavForUser />
      </Suspense>
      <IdleLogout />
      <ToastHost />
    </div>
  );
}

async function AdminOnly({ children }: { children: ReactNode }) {
  const user = await getCurrentUser();
  return user?.isAdmin ? children : null;
}

async function CurrentUserMenu() {
  const user = await getCurrentUser();
  if (!user) return null;
  return <UserMenu name={user.fullName} initials={initialsOf(user.fullName)} />;
}

async function BottomNavForUser() {
  const user = await getCurrentUser();
  return <BottomNav isAdmin={Boolean(user?.isAdmin)} />;
}
