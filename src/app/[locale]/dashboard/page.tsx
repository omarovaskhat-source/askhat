import { getTranslations, setRequestLocale } from "next-intl/server";
import { ArrowRight, BadgeCheck, FileText, Landmark, PenTool, Search, Star, Store, Wallet, Handshake } from "lucide-react";
import { redirect, Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/format";
import { nextActions } from "@/lib/next-actions";
import { PageTitle, Stat } from "@/components/ui";
import { DealList } from "@/components/deal-list";
import { NextActions } from "@/components/next-actions";
import { WorkshopCover } from "@/components/illustrations";
import { InstallHint } from "@/components/install-hint";
import { CustomerHome } from "@/components/customer-home";
import type { Deal, EscrowTx, PlatformSettings, Stage, Workshop } from "@/lib/types";

export default async function Dashboard({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile } = await requireViewer();
  if (profile.role === "admin") redirect({ href: "/admin", locale });
  if (profile.role === "expert") redirect({ href: "/expert", locale });
  if (profile.role === "customer") return <CustomerHome profile={profile} locale={locale} />;
  const role = profile.role as string as "customer" | "contractor";

  const t = await getTranslations("dashboard");
  const tc = await getTranslations("category");
  const supabase = await createClient();
  const { data: dealsData } = await supabase.from("deals").select("*, workshops(name)").order("updated_at", { ascending: false });
  const deals = (dealsData ?? []) as (Deal & { workshops: { name: string } | null })[];
  const dealIds = deals.map((d) => d.id);

  const [stagesRes, txRes, reviewsRes, settingsRes] = await Promise.all([
    dealIds.length ? supabase.from("deal_stages").select("*").in("deal_id", dealIds) : Promise.resolve({ data: [] }),
    supabase.from("escrow_transactions").select("*"),
    supabase.from("reviews").select("deal_id").eq("author_id", profile.id),
    supabase.from("platform_settings").select("*").single(),
  ]);
  const stages = (stagesRes.data ?? []) as Stage[];
  const txs = (txRes.data ?? []) as EscrowTx[];
  const settings = settingsRes.data as PlatformSettings | null;
  const stageIds = stages.map((s) => s.id);
  const { data: depsData } = stageIds.length
    ? await supabase.from("stage_dependencies").select("*").in("stage_id", stageIds)
    : { data: [] };

  const actions = nextActions({
    role,
    deals,
    stages,
    deps: (depsData ?? []) as { stage_id: string; depends_on_stage_id: string }[],
    reviewedDealIds: new Set((reviewsRes.data ?? []).map((r) => r.deal_id as string)),
    silentHours: settings?.silent_acceptance_hours ?? 72,
  });

  const sum = (f: (x: EscrowTx) => boolean) => txs.filter((x) => x.status !== "held" && x.status !== "cancelled").filter(f).reduce((a, x) => a + Number(x.amount), 0);
  const released = sum((x) => x.type === "release" && x.party === "contractor");
  const inEscrow = sum((x) => x.type === "deposit") - released - sum((x) => x.type === "refund") - sum((x) => x.type === "fee");

  let workshop: Workshop | null = null;
  let featured: Workshop[] = [];
  if (role === "contractor") {
    const { data } = await supabase.from("workshops").select("*").eq("owner_id", profile.id).maybeSingle();
    workshop = data as Workshop | null;
  } else if (deals.length === 0) {
    const { data } = await supabase.from("workshops").select("*").eq("status", "verified").order("rating", { ascending: false, nullsFirst: false }).limit(3);
    featured = (data ?? []) as Workshop[];
  }
  const coverOf = (w: Workshop) => (w.portfolio[0] ? supabase.storage.from("public-media").getPublicUrl(w.portfolio[0]).data.publicUrl : null);
  const isNew = deals.length === 0;

  return (
    <div className="space-y-8">
      <PageTitle
        sub={role === "customer" ? t("subCustomer") : t("subContractor")}
        action={
          role === "customer" ? (
            <Link href="/workshops" className="btn-primary">{t("newDeal")}</Link>
          ) : workshop?.status === "verified" ? (
            <Link href="/deals/new" className="btn-primary">{t("newDeal")}</Link>
          ) : null
        }
      >
        {t("hello", { name: profile.full_name ?? "" })}
      </PageTitle>

      <InstallHint />

      {role === "contractor" && workshop?.status !== "verified" && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-wood-50 p-4 text-sm ring-1 ring-wood-100">
          <Store className="h-5 w-5 text-wood-700" aria-hidden="true" />
          <span className="flex-1">{workshop ? t("workshopPending") : t("workshopMissing")}</span>
          <Link href="/my-workshop" className="btn-wood">{t("openWorkshop")}</Link>
        </div>
      )}

      {isNew ? (
        <>
          {/* onboarding for a first visit */}
          <section className="rounded-3xl bg-white p-6 ring-1 ring-line sm:p-8">
            <h2 className="text-xl font-bold">{t("startTitle")}</h2>
            <ol className="mt-5 grid gap-4 md:grid-cols-3">
              {(role === "customer"
                ? [{ icon: Search, k: "c1" }, { icon: PenTool, k: "c2" }, { icon: Landmark, k: "c3" }]
                : [{ icon: Store, k: "w1" }, { icon: BadgeCheck, k: "w2" }, { icon: Handshake, k: "w3" }]
              ).map((s, i) => (
                <li key={s.k} className="flex gap-3">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700">
                    <s.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <div className="font-semibold">{i + 1}. {t(`steps.${s.k}.title`)}</div>
                    <p className="text-sm text-muted">{t(`steps.${s.k}.text`)}</p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {role === "customer" && featured.length > 0 && (
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-lg font-bold">{t("featured")}</h2>
                <Link href="/workshops" className="link inline-flex items-center gap-1 text-sm">{t("allWorkshops")} <ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>
              </div>
              <ul className="grid gap-4 sm:grid-cols-3">
                {featured.map((w) => {
                  const src = coverOf(w);
                  return (
                    <li key={w.id}>
                      <Link href={`/workshops/${w.id}`} className="block overflow-hidden rounded-2xl bg-white ring-1 ring-line hover:ring-brand-200">
                        <div className="aspect-[16/9] bg-brand-50">
                          {src ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={src} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <WorkshopCover name={w.name} className="h-full w-full" />
                          )}
                        </div>
                        <div className="flex items-center justify-between gap-2 p-3">
                          <div className="min-w-0">
                            <div className="truncate font-semibold">{w.name}</div>
                            <div className="text-xs text-muted">{w.categories.map((c) => tc(c)).join(", ")}</div>
                          </div>
                          <span className="inline-flex items-center gap-1 text-sm font-semibold text-wood-700">
                            <Star className="h-4 w-4 fill-current" aria-hidden="true" /> {w.rating ?? "—"}
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </>
      ) : (
        <>
          <NextActions actions={actions} locale={locale} />
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat icon={FileText} label={t("activeDeals")} value={deals.filter((d) => d.status === "active").length} />
            <Stat icon={Landmark} label={t("inEscrow")} value={money(inEscrow, locale)} hint={t("inEscrowHint")} />
            <Stat icon={Wallet} label={role === "contractor" ? t("paidOut") : t("released")} value={money(released, locale)} />
          </div>
          <section>
            <h2 className="mb-3 text-lg font-bold">{t("myDeals")}</h2>
            <DealList deals={deals} locale={locale} stages={stages} deps={(depsData ?? []) as { stage_id: string; depends_on_stage_id: string }[]} />
          </section>
        </>
      )}
    </div>
  );
}
