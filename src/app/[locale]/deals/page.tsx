import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageTitle } from "@/components/ui";
import { DealList } from "@/components/deal-list";
import { OrderList } from "@/components/order-list";
import { loadOrders } from "@/lib/my-orders";
import type { Deal, Stage } from "@/lib/types";

export default async function DealsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile } = await requireViewer(["customer", "contractor"]);
  if (profile.role === "customer") return <CustomerOrders locale={locale} searchParams={searchParams} />;
  const t = await getTranslations("deals");
  const supabase = await createClient();
  const { data } = await supabase.from("deals").select("*, workshops(name)").order("updated_at", { ascending: false });
  const ids = (data ?? []).map((d) => d.id as string);
  const { data: stages } = ids.length ? await supabase.from("deal_stages").select("*").in("deal_id", ids) : { data: [] };
  const sids = (stages ?? []).map((x) => x.id as string);
  const { data: deps } = sids.length ? await supabase.from("stage_dependencies").select("*").in("stage_id", sids) : { data: [] };
  return (
    <div>
      <PageTitle
        action={
          <Link href="/deals/new" className="btn-primary">
            {t("new")}
          </Link>
        }
      >
        {t("title")}
      </PageTitle>
      <DealList deals={(data ?? []) as (Deal & { workshops: { name: string } | null })[]} locale={locale} stages={(stages ?? []) as Stage[]} deps={(deps ?? []) as { stage_id: string; depends_on_stage_id: string }[]} />
    </div>
  );
}

async function CustomerOrders({ locale, searchParams }: { locale: string; searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  const to = await getTranslations("orders");
  const supabase = await createClient();
  const orders = await loadOrders(supabase);
  const done = (s: string) => s === "completed" || s === "cancelled";
  const list = orders.deals.filter((d) => (tab === "done" ? done(d.status) : tab === "all" ? true : !done(d.status)));
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle action={<Link href="/catalog" className="btn-primary">{to("newOrder")}</Link>}>{to("title")}</PageTitle>
      <div className="mb-4 flex gap-1 rounded-xl bg-white p-1 ring-1 ring-line">
        {[["active", undefined], ["done", "done"], ["all", "all"]].map(([k, v]) => (
          <Link key={k} href={v ? `/deals?tab=${v}` : "/deals"} className={`flex-1 rounded-lg px-3 py-2 text-center text-sm font-medium ${(tab ?? undefined) === v ? "bg-brand-600 text-white" : "text-muted hover:text-ink"}`}>
            {to(`tabs.${k}`)}
          </Link>
        ))}
      </div>
      <OrderList deals={list} stages={orders.stages} deps={orders.deps} photos={orders.photos} locale={locale} />
    </div>
  );
}
