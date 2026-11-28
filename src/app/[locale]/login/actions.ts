"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/actions";

export async function signIn(_: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (error) return { error: "invalid_credentials" };
  const locale = await getLocale();
  redirect({ href: "/dashboard", locale });
}

export async function signUp(_: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const locale = await getLocale();
  const role = formData.get("role") === "contractor" ? "contractor" : "customer";
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const { data, error } = await supabase.auth.signUp({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    options: {
      data: { role, locale, full_name: String(formData.get("full_name") ?? "") },
      emailRedirectTo: `${site}/auth/callback?next=/${locale}/onboarding`,
    },
  });
  if (error) return { error: error.message.includes("Password") ? "weak_password" : "signup_failed" };
  if (!data.session) return { ok: true }; // email confirmation required
  redirect({ href: "/onboarding", locale });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const locale = await getLocale();
  redirect({ href: "/", locale });
}
