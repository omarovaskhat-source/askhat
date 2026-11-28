import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime, money } from "@/lib/format";
import { Badge, Empty, PageTitle } from "@/components/ui";

export default async function ExpertPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile } = await requireViewer(["expert"]);
  const t = await getTranslations("expert");
  const tr = await getTranslations("resolution");
  const supabase = await createClient();
  const { data } = await supabase
    .from("disputes")
    .select("*, deals(title), deal_stages(title, amount)")
    .eq("expert_id", profile.id)
    .order("created_at", { ascending: false });
  const rows = data ?? [];
  const open = rows.filter((d) => d.status !== "resolved");
  const done = rows.filter((d) => d.status === "resolved");

  const Item = ({ d }: { d: (typeof rows)[number] }) => (
    <li>
      <Link href={`/deals/${d.deal_id}`} className="card block hover:border-brand-500">
        <div className="flex flex-wrap justify-between gap-2">
          <div>
            <div className="font-medium">{d.deals?.title} — {d.deal_stages?.title}</div>
            <div className="text-xs text-neutral-500">{money(d.deal_stages?.amount, locale)}</div>
          </div>
          {d.status === "resolved" ? (
            <Badge tone="green">{d.resolution && tr(d.resolution)}</Badge>
          ) : (
            <Badge tone="amber">{t("due", { at: dateTime(d.due_at, locale) })}</Badge>
          )}
        </div>
        <p className="mt-2 line-clamp-2 text-sm text-neutral-700">
          {d.kind === "silent_acceptance" ? t("silent") : d.reason}
        </p>
      </Link>
    </li>
  );

  return (
    <div className="space-y-6">
      <PageTitle>{t("title")}</PageTitle>
      <p className="text-sm text-neutral-600">{t("rules")}</p>
      <section>
        <h2 className="mb-2 font-semibold">{t("open")}</h2>
        {open.length ? <ul className="space-y-2">{open.map((d) => <Item key={d.id} d={d} />)}</ul> : <Empty>{t("empty")}</Empty>}
      </section>
      {done.length > 0 && (
        <section>
          <h2 className="mb-2 font-semibold">{t("resolved")}</h2>
          <ul className="space-y-2">{done.map((d) => <Item key={d.id} d={d} />)}</ul>
        </section>
      )}
    </div>
  );
}
