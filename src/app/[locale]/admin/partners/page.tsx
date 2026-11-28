import { getTranslations, setRequestLocale } from "next-intl/server";
import { Building2, Link2 } from "lucide-react";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { siteUrl } from "@/lib/site";
import { date } from "@/lib/format";
import { errorKey, type ActionState } from "@/lib/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Empty, PageTitle } from "@/components/ui";

async function addPartner(_: ActionState, f: FormData): Promise<ActionState> {
  "use server";
  const supabase = await createClient();
  const { error } = await supabase.from("partners").insert({
    code: String(f.get("code") ?? "").trim().toLowerCase(),
    name: String(f.get("name") ?? "").trim(),
    residential_complex: String(f.get("rc") ?? "").trim() || null,
  });
  if (error) return { error: errorKey(error) };
  revalidatePath(`/${await getLocale()}/admin/partners`);
  return { ok: true };
}

type Row = { code: string; name: string; residential_complex: string | null; users: number; customers_with_deal: number; completed_deals: number; created_at: string };

export default async function PartnersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireViewer(["admin"]);
  const t = await getTranslations("partners");
  const supabase = await createClient();
  const { data } = await supabase.rpc("admin_partner_stats");
  const rows = (data ?? []) as Row[];
  const site = await siteUrl();

  return (
    <div className="space-y-6">
      <PageTitle sub={t("sub")}>{t("title")}</PageTitle>
      <div className="card">
        <h2 className="mb-3 font-semibold">{t("add")}</h2>
        <ActionForm action={addPartner} className="grid gap-3 sm:grid-cols-4" successText={t("added")}>
          <input name="name" className="input" placeholder={t("name")} required />
          <input name="rc" className="input" placeholder={t("rc")} />
          <input name="code" className="input lowercase" placeholder={t("code")} pattern="[A-Za-z0-9\-]{3,40}" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
          <SubmitButton>{t("create")}</SubmitButton>
        </ActionForm>
        <p className="mt-2 text-xs text-muted">{t("codeHint")}</p>
      </div>
      {rows.length === 0 ? (
        <Empty icon={Building2}>{t("empty")}</Empty>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.code} className="card space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="font-semibold">{r.name}</div>
                  <div className="text-xs text-muted">{r.residential_complex ?? "—"} · {date(r.created_at, locale)}</div>
                </div>
                <div className="grid grid-cols-3 gap-4 text-center text-sm">
                  <div><div className="text-lg font-bold tabular-nums">{r.users}</div><div className="text-xs text-muted">{t("users")}</div></div>
                  <div><div className="text-lg font-bold tabular-nums">{r.customers_with_deal}</div><div className="text-xs text-muted">{t("withDeal")}</div></div>
                  <div><div className="text-lg font-bold tabular-nums">{r.completed_deals}</div><div className="text-xs text-muted">{t("completed")}</div></div>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-paper p-2.5 text-sm ring-1 ring-line">
                <Link2 className="h-4 w-4 shrink-0 text-brand-600" aria-hidden="true" />
                <code className="break-all">{`${site}/r/${r.code}`}</code>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
