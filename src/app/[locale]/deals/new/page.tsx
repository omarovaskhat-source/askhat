import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PageTitle } from "@/components/ui";
import { createDeal, createDealWithAI } from "./actions";
import { aiEnabled } from "@/lib/ai";
import { Sparkles } from "lucide-react";
import type { Workshop } from "@/lib/types";

export default async function NewDealPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ workshop?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { workshop: preselected } = await searchParams;
  const { profile } = await requireViewer(["customer", "contractor"]);
  const t = await getTranslations("newDeal");
  const tc = await getTranslations("category");
  const supabase = await createClient();

  const isCustomer = profile.role === "customer";
  const { data } = isCustomer
    ? await supabase.from("workshops").select("*").eq("status", "verified").order("name")
    : await supabase.from("workshops").select("*").eq("owner_id", profile.id);
  const workshops = (data ?? []) as Workshop[];

  return (
    <div className="mx-auto max-w-2xl">
      <PageTitle>{t("title")}</PageTitle>
      {!isCustomer && <p className="mb-4 text-sm text-muted">{t("contractorNote")}</p>}
      {isCustomer && aiEnabled() && (
        <div className="mb-6 rounded-3xl bg-brand-700 p-5 text-white sm:p-6">
          <div className="flex items-center gap-2 font-semibold">
            <Sparkles className="h-5 w-5 text-brand-200" aria-hidden="true" /> {t("aiTitle")}
          </div>
          <p className="mt-1 text-sm text-brand-100">{t("aiSub")}</p>
          <ActionForm action={createDealWithAI} className="mt-4 space-y-3 [&_.input]:text-ink">
            <select name="workshop_id" defaultValue={preselected ?? workshops[0]?.id} className="input" required aria-label={t("workshop")}>
              {workshops.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
            <textarea name="ai_description" rows={4} className="input" placeholder={t("aiPlaceholder")} required minLength={15} maxLength={4000} />
            <input name="ai_budget" type="number" min={0} step={1} className="input" placeholder={t("aiBudget")} />
            <div className="[&>button]:w-full [&>button]:bg-white [&>button]:text-brand-700 sm:[&>button]:w-auto">
              <SubmitButton>{t("aiCreate")}</SubmitButton>
            </div>
            <p className="text-xs text-brand-200">{t("aiNote")}</p>
          </ActionForm>
        </div>
      )}
      <div className="card">
        {isCustomer && aiEnabled() && <h2 className="mb-4 font-semibold">{t("manualTitle")}</h2>}
        <ActionForm action={createDeal} className="space-y-4">
          <input type="hidden" name="as" value={profile.role} />
          <div>
            <label className="label" htmlFor="workshop_id">{t("workshop")}</label>
            <select id="workshop_id" name="workshop_id" defaultValue={preselected ?? workshops[0]?.id} className="input" required>
              {workshops.map((w) => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="title">{t("dealTitle")}</label>
            <input id="title" name="title" className="input" placeholder={t("titlePlaceholder")} required minLength={3} />
          </div>
          <div>
            <label className="label" htmlFor="description">{t("description")}</label>
            <textarea id="description" name="description" rows={3} className="input" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="category">{t("category")}</label>
              <select id="category" name="category" className="input">
                <option value="kitchen">{tc("kitchen")}</option>
                <option value="cabinet_furniture">{tc("cabinet_furniture")}</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="address">{t("address")}</label>
              <input id="address" name="address" className="input" />
            </div>
          </div>
          <div>
            <label className="label" htmlFor="total">{t("total")}</label>
            <input id="total" name="total" type="number" min={1} step={1} className="input" required />
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="use_templates" defaultChecked className="mt-1" />
            <span>{t("useTemplates")}</span>
          </label>
          <SubmitButton>{t("create")}</SubmitButton>
        </ActionForm>
      </div>
    </div>
  );
}
