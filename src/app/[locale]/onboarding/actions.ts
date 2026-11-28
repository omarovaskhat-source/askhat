"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { errorKey, type ActionState } from "@/lib/actions";

export async function completeOnboarding(_: ActionState, formData: FormData): Promise<ActionState> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_onboarding", {
    p_role: formData.get("role"),
    p_full_name: formData.get("full_name"),
    p_phone: formData.get("phone"),
    p_locale: formData.get("locale"),
    p_data_consent: formData.get("consent") === "on",
    p_acquisition_channel: formData.get("channel") || null,
    p_residential_complex: formData.get("residential_complex") || null,
  });
  if (error) return { error: errorKey(error) };
  const ref = (await cookies()).get("senim_ref")?.value;
  if (ref) await supabase.rpc("set_my_partner", { p_code: ref });
  revalidatePath("/", "layout"); // header menu depends on the finished profile
  const locale = String(formData.get("locale") ?? (await getLocale()));
  redirect({ href: formData.get("role") === "contractor" ? "/my-workshop" : "/dashboard", locale });
}
