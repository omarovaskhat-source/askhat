import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, PageTitle } from "@/components/ui";
import type { Workshop } from "@/lib/types";
import { addCheck, setWorkshopStatus } from "../actions";

export default async function AdminWorkshops({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireViewer(["admin"]);
  const t = await getTranslations("admin");
  const tw = await getTranslations("workshops");
  const tv = await getTranslations("verification");
  const supabase = await createClient();
  const { data } = await supabase.from("workshops").select("*").order("created_at", { ascending: false });
  const { data: checks } = await supabase.from("verification_checks").select("*");
  const items = (data ?? []) as Workshop[];

  return (
    <div>
      <PageTitle>{t("workshops")}</PageTitle>
      <ul className="space-y-3">
        {items.map((w) => (
          <li key={w.id} className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <Link href={`/workshops/${w.id}`} className="font-semibold hover:underline">{w.name}</Link>
                <div className="text-xs text-neutral-500">{t("binLabel")}: {w.bin} · {w.city}</div>
              </div>
              <Badge tone={w.status === "verified" ? "green" : w.status === "pending" ? "amber" : "red"}>{tw(`status.${w.status}`)}</Badge>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {(checks ?? []).filter((c) => c.workshop_id === w.id).map((c) => (
                <Badge key={c.id} tone={c.result === "passed" ? "green" : c.result === "warning" ? "amber" : "red"}>
                  {tv(`types.${c.check_type}`)}: {tv(`results.${c.result}`)}
                </Badge>
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <ActionForm action={addCheck} className="flex flex-wrap gap-2">
                <input type="hidden" name="workshop_id" value={w.id} />
                <select name="check_type" className="input w-auto">
                  {(["bin", "tax_debt", "court_cases", "other"] as const).map((c) => <option key={c} value={c}>{tv(`types.${c}`)}</option>)}
                </select>
                <select name="result" className="input w-auto">
                  {(["passed", "warning", "failed"] as const).map((c) => <option key={c} value={c}>{tv(`results.${c}`)}</option>)}
                </select>
                <input name="source" className="input w-40" placeholder={t("source")} />
                <SubmitButton variant="secondary">{t("addCheck")}</SubmitButton>
              </ActionForm>
              <ActionForm action={setWorkshopStatus} className="flex flex-wrap gap-2">
                <input type="hidden" name="workshop_id" value={w.id} />
                <select name="status" defaultValue={w.status} className="input w-auto">
                  {(["pending", "verified", "suspended", "excluded"] as const).map((st) => <option key={st} value={st}>{tw(`status.${st}`)}</option>)}
                </select>
                <input name="comment" className="input w-40" placeholder={t("comment")} />
                <SubmitButton>{t("apply")}</SubmitButton>
              </ActionForm>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
