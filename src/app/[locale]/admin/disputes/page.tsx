import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime, money } from "@/lib/format";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, Empty, PageTitle } from "@/components/ui";
import { assignExpert } from "../actions";

export default async function AdminDisputes({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireViewer(["admin"]);
  const t = await getTranslations("admin");
  const tr = await getTranslations("resolution");
  const supabase = await createClient();
  const { data } = await supabase
    .from("disputes")
    .select("*, deals(title), deal_stages(title, amount)")
    .order("created_at", { ascending: false });
  const { data: experts } = await supabase.from("profiles").select("id, full_name").eq("role", "expert").eq("is_blocked", false);
  const rows = data ?? [];
  const expertName = (id: string | null) => experts?.find((e) => e.id === id)?.full_name ?? "—";

  return (
    <div>
      <PageTitle>{t("disputes")}</PageTitle>
      {rows.length === 0 && <Empty>{t("noDisputes")}</Empty>}
      <ul className="space-y-3">
        {rows.map((d) => (
          <li key={d.id} className="card space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link href={`/deals/${d.deal_id}`} className="font-medium hover:underline">
                {d.deals?.title} — {d.deal_stages?.title} ({money(d.deal_stages?.amount, locale)})
              </Link>
              {d.status === "resolved" ? (
                <Badge tone="green">{d.resolution && tr(d.resolution)}</Badge>
              ) : (
                <Badge tone={d.expert_id ? "amber" : "red"}>{d.expert_id ? t("inReview") : t("noExpert")}</Badge>
              )}
            </div>
            <p className="text-sm">{d.reason}</p>
            <p className="text-xs text-neutral-500">
              {t("expertLabel")}: {expertName(d.expert_id)} · {t("dueLabel")}: {dateTime(d.due_at, locale)}
            </p>
            {d.status !== "resolved" && (
              <ActionForm action={assignExpert} className="flex flex-wrap gap-2">
                <input type="hidden" name="dispute_id" value={d.id} />
                <select name="expert_id" defaultValue={d.expert_id ?? ""} className="input w-auto" required>
                  <option value="" disabled>—</option>
                  {(experts ?? []).map((e) => <option key={e.id} value={e.id}>{e.full_name ?? e.id.slice(0, 8)}</option>)}
                </select>
                <SubmitButton variant="secondary">{t("assign")}</SubmitButton>
              </ActionForm>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
