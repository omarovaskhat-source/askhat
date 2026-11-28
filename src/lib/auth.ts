import { cache } from "react";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { createClient } from "./supabase/server";
import type { Profile, UserRole } from "./types";

/** Current user + profile, or null when signed out. Cached per request. */
export const getViewer = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from("profiles").select("*").eq("id", user.id).single<Profile>();
  if (!profile) return null;
  return { user, profile };
});

/** Require a signed-in, onboarded, non-blocked user (optionally with one of the given roles). */
export async function requireViewer(roles?: UserRole[]) {
  const locale = await getLocale();
  const viewer = await getViewer();
  if (!viewer) redirect({ href: "/login", locale });
  const v = viewer!;
  if (!v.profile.onboarded_at) redirect({ href: "/onboarding", locale });
  if (v.profile.is_blocked) redirect({ href: "/blocked", locale });
  if (roles && !roles.includes(v.profile.role)) redirect({ href: "/dashboard", locale });
  return v;
}
