import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { date } from "@/lib/format";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, PageTitle } from "@/components/ui";
import type { Profile } from "@/lib/types";
import { setBlocked, setRole } from "../actions";

export default async function AdminUsers({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile: me } = await requireViewer(["admin"]);
  const t = await getTranslations("admin");
  const tr = await getTranslations("roles");
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("*").order("created_at", { ascending: false }).limit(200);
  const users = (data ?? []) as Profile[];

  return (
    <div>
      <PageTitle>{t("users")}</PageTitle>
      <ul className="space-y-2">
        {users.map((u) => (
          <li key={u.id} className="card flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-medium">{u.full_name ?? "—"} {u.is_blocked && <Badge tone="red">{t("blocked")}</Badge>}</div>
              <div className="text-xs text-neutral-500">{u.phone ?? "—"} · {date(u.created_at, locale)} · ★ {u.customer_rating ?? "—"}</div>
            </div>
            {u.id !== me.id && (
              <div className="flex flex-wrap gap-2">
                <ActionForm action={setRole} className="flex gap-2">
                  <input type="hidden" name="user_id" value={u.id} />
                  <select name="role" defaultValue={u.role} className="input w-auto">
                    {(["customer", "contractor", "expert", "admin"] as const).map((r) => <option key={r} value={r}>{tr(r)}</option>)}
                  </select>
                  <SubmitButton variant="secondary">{t("apply")}</SubmitButton>
                </ActionForm>
                <ActionForm action={setBlocked}>
                  <input type="hidden" name="user_id" value={u.id} />
                  <input type="hidden" name="blocked" value={String(!u.is_blocked)} />
                  <SubmitButton variant={u.is_blocked ? "secondary" : "danger"}>{u.is_blocked ? t("unblock") : t("block")}</SubmitButton>
                </ActionForm>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
