import { getLocale, getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { FlaskConical } from "lucide-react";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import type { UserRole } from "@/lib/types";

async function switchRole(formData: FormData) {
  "use server";
  const supabase = await createClient();
  await supabase.rpc("switch_my_role", { p_role: String(formData.get("role")) });
  revalidatePath("/", "layout");
  redirect({ href: "/dashboard", locale: await getLocale() });
}

/** Staff-only: switch your own role to test every screen with one account. */
export async function RoleSwitcher({ role }: { role: UserRole }) {
  const t = await getTranslations("roles");
  const tt = await getTranslations("testMode");
  return (
    <form action={switchRole} className="flex items-center gap-1.5 rounded-xl bg-wood-50 py-1 pr-1 pl-2.5 ring-1 ring-wood-100" title={tt("hint")}>
      <FlaskConical className="h-4 w-4 text-wood-700" aria-hidden="true" />
      <label htmlFor="test-role" className="sr-only">{tt("label")}</label>
      <select id="test-role" name="role" defaultValue={role} className="h-8 rounded-lg border-0 bg-transparent text-xs font-semibold text-wood-700 focus:ring-2 focus:ring-wood-300">
        {(["customer", "contractor", "expert", "admin"] as const).map((r) => (
          <option key={r} value={r}>{t(r)}</option>
        ))}
      </select>
      <button className="rounded-lg bg-wood-500 px-2 py-1 text-xs font-semibold text-white hover:bg-wood-700">{tt("apply")}</button>
    </form>
  );
}
