import { getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/format";
import { PageTitle, Stat } from "@/components/ui";
import { FileText, Landmark, Wallet } from "lucide-react";
import { DealList } from "@/components/deal-list";
import type { Deal, EscrowTx, Workshop } from "@/lib/types";

export default async function Dashboard({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile } = await requireViewer();
  if (profile.role === "admin") redirect({ href: "/admin", locale });
  if (profile.role === "expert") redirect({ href: "/expert", locale });

  const t = await getTranslations("dashboard");
  const supabase = await createClient();
  const { data: deals } = await supabase
    .from("deals")
    .select("*, workshops(name)")
    .order("updated_at", { ascending: false });
  const list = (deals ?? []) as (Deal & { workshops: { name: string } | null })[];
  const { data: txData } = await supabase.from("escrow_transactions").select("*");
  const txs = (txData ?? []) as EscrowTx[];

  const sum = (f: (x: EscrowTx) => boolean) => txs.filter(f).reduce((a, x) => a + Number(x.amount), 0);
  const deposited = sum((x) => x.type === "deposit");
  const released = sum((x) => x.type === "release" && x.party === "contractor");
  const refunded = sum((x) => x.type === "refund");
  const fees = sum((x) => x.type === "fee");
  const inEscrow = deposited - released - refunded - fees;

  let workshop: Workshop | null = null;
  if (profile.role === "contractor") {
    const { data } = await supabase.from("workshops").select("*").eq("owner_id", profile.id).maybeSingle();
    workshop = data as Workshop | null;
  }

  return (
    <div className="space-y-6">
      <PageTitle
        action={
          profile.role === "customer" ? (
            <Link href="/workshops" className="btn-primary">{t("newDeal")}</Link>
          ) : workshop?.status === "verified" ? (
            <Link href="/deals/new" className="btn-primary">{t("newDeal")}</Link>
          ) : null
        }
      >
        {t("hello", { name: profile.full_name ?? "" })}
      </PageTitle>

      {profile.role === "contractor" && workshop?.status !== "verified" && (
        <div className="card border-wood-300 bg-wood-50 text-sm">
          {workshop ? t("workshopPending") : t("workshopMissing")}{" "}
          <Link href="/my-workshop" className="link">{t("openWorkshop")}</Link>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat icon={FileText} label={t("activeDeals")} value={list.filter((d) => d.status === "active").length} />
        <Stat icon={Landmark} label={t("inEscrow")} value={money(inEscrow, locale)} />
        <Stat
          icon={Wallet}
          label={profile.role === "contractor" ? t("paidOut") : t("released")}
          value={money(released, locale)}
        />
      </div>

      <DealList deals={list} locale={locale} />
    </div>
  );
}
