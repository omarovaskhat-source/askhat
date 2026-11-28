import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageTitle } from "@/components/ui";
import { DealList } from "@/components/deal-list";
import type { Deal, Stage } from "@/lib/types";

export default async function DealsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile } = await requireViewer(["customer", "contractor"]);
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
          <Link href={profile.role === "customer" ? "/workshops" : "/deals/new"} className="btn-primary">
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
