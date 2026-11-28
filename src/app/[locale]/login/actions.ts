"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import type { ActionState } from "@/lib/actions";
import { siteUrl } from "@/lib/site";

// Supabase Auth error codes -> translation keys under "errors.*"
function authErrorKey(error: { code?: string; message: string }, fallback: string) {
  const code = error.code ?? "";
  if (code === "email_not_confirmed") return "email_not_confirmed";
  if (code.startsWith("over_email_send_rate_limit") || code === "over_request_rate_limit") return "email_rate_limit";
  if (code === "user_already_exists" || code === "email_exists") return "user_already_exists";
  if (code === "weak_password") return "weak_password";
  if (code === "email_address_invalid") return "email_address_invalid";
  if (code === "signup_disabled" || code === "email_provider_disabled") return "signup_disabled";
  if (code === "invalid_credentials") return "invalid_credentials";
  console.error("auth error", code, error.message);
  return fallback;
}

export async function signIn(_: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
  });
  if (error) return { error: authErrorKey(error, "invalid_credentials") };
  revalidatePath("/", "layout");
  const locale = await getLocale();
  redirect({ href: "/dashboard", locale });
}

export async function signUp(_: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const locale = await getLocale();
  const role = formData.get("role") === "contractor" ? "contractor" : "customer";
  const site = await siteUrl();
  const { data, error } = await supabase.auth.signUp({
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    options: {
      data: { role, locale, full_name: String(formData.get("full_name") ?? "") },
      emailRedirectTo: `${site}/auth/callback?next=/${locale}/onboarding`,
    },
  });
  if (error) return { error: authErrorKey(error, "signup_failed") };
  // Supabase hides "already registered" behind an empty identities list when confirmation is on
  if (data.user && data.user.identities && data.user.identities.length === 0) return { error: "user_already_exists" };
  if (!data.session) return { ok: true }; // email confirmation required
  redirect({ href: "/onboarding", locale });
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  const locale = await getLocale();
  redirect({ href: "/", locale });
}
