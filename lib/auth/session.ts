import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Data Access Layer: the only place that reads the session and the profile.
// Call these from components rendered behind <Suspense> (they read cookies).

type CurrentUser = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  isAdmin: boolean;
};

// Wrapped in cache() so the shell and the page share one lookup per request.
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data: claimsData } = await supabase.auth.getClaims();
  const userId = claimsData?.claims?.sub;
  if (!userId) return null;

  // No row yet (a brand-new sign-in) is fine: she's sent to onboarding. A failed
  // read is not — treating it as "no profile" sent a signed-in user to /login as
  // if she had never finished signing up. It's thrown instead, so the page shows
  // its error with "ניסיון חוזר".
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("full_name, email, phone, is_admin")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`PROFILE_UNAVAILABLE: ${error.message}`);

  return {
    id: userId,
    email: profile?.email || (claimsData.claims.email as string | undefined) || "",
    fullName: profile?.full_name ?? "",
    phone: profile?.phone ?? null,
    isAdmin: profile?.is_admin ?? false,
  };
});

export function needsOnboarding(user: CurrentUser) {
  return !user.phone;
}

// Where each role lands after login.
export function homePathFor(user: CurrentUser) {
  return user.isAdmin ? "/admin/groups" : "/";
}

// Signed in with a completed profile, or redirected to /login.
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user || needsOnboarding(user)) redirect("/login");
  return user;
}

// Admins only; regular users are sent back to the passenger home.
export async function requireAdmin() {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/");
  return user;
}
