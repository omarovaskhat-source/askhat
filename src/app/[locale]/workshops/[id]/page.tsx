import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/auth";
import { date, localized } from "@/lib/format";
import { Badge, PageTitle } from "@/components/ui";
import type { Workshop } from "@/lib/types";

export default async function WorkshopPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("workshops");
  const tc = await getTranslations("category");
  const tv = await getTranslations("verification");
  const supabase = await createClient();
  const { data } = await supabase.from("workshops").select("*").eq("id", id).maybeSingle();
  if (!data) notFound();
  const w = data as Workshop;
  const { data: checks } = await supabase.from("verification_checks").select("*").eq("workshop_id", id).order("checked_at", { ascending: false });
  const { data: reviews } = await supabase.from("reviews").select("*").eq("target_workshop_id", id).order("created_at", { ascending: false }).limit(20);
  const viewer = await getViewer();
  const mediaUrls = w.portfolio.map((p) => supabase.storage.from("public-media").getPublicUrl(p).data.publicUrl);

  return (
    <div className="space-y-6">
      <PageTitle
        action={
          viewer?.profile.role === "customer" && w.status === "verified" ? (
            <Link href={`/deals/new?workshop=${w.id}`} className="btn-primary">{t("proposeDeal")}</Link>
          ) : !viewer ? (
            <Link href="/login?mode=signup&role=customer" className="btn-primary">{t("proposeDeal")}</Link>
          ) : null
        }
      >
        {w.name}
      </PageTitle>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card space-y-3 lg:col-span-2">
          <div className="flex flex-wrap gap-2">
            {w.categories.map((c) => <Badge key={c}>{tc(c)}</Badge>)}
            <Badge tone={w.status === "verified" ? "green" : "amber"}>{t(`status.${w.status}`)}</Badge>
          </div>
          <p className="whitespace-pre-line text-sm">{localized(w.description, locale)}</p>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div><dt className="text-neutral-500">{t("city")}</dt><dd>{w.city}</dd></div>
            <div><dt className="text-neutral-500">{t("bin")}</dt><dd>{w.bin}</dd></div>
            <div><dt className="text-neutral-500">{t("rating")}</dt><dd>★ {w.rating ?? "—"}</dd></div>
            <div><dt className="text-neutral-500">{t("deals")}</dt><dd>{w.completed_deals_count}</dd></div>
          </dl>
          {mediaUrls.length > 0 && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {mediaUrls.map((u) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={u} src={u} alt="" className="aspect-square w-full rounded-lg object-cover" />
              ))}
            </div>
          )}
        </div>
        <div className="card">
          <h2 className="mb-1 font-semibold">{tv("title")}</h2>
          <p className="mb-3 text-xs text-neutral-500">{tv("explain")}</p>
          <ul className="space-y-2 text-sm">
            {(checks ?? []).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span>{tv(`types.${c.check_type}`)}</span>
                <Badge tone={c.result === "passed" ? "green" : c.result === "warning" ? "amber" : "red"}>
                  {tv(`results.${c.result}`)} · {date(c.checked_at, locale)}
                </Badge>
              </li>
            ))}
            {(checks ?? []).length === 0 && <li className="text-neutral-500">—</li>}
          </ul>
        </div>
      </div>
      <section>
        <h2 className="mb-2 font-semibold">{t("reviews")}</h2>
        <p className="mb-3 text-xs text-neutral-500">{t("reviewsNote")}</p>
        <ul className="space-y-2">
          {(reviews ?? []).map((r) => (
            <li key={r.id} className="card text-sm">
              <div className="font-medium">★ {r.score_overall}</div>
              {r.comment && <p className="mt-1 text-neutral-700">{r.comment}</p>}
              <div className="mt-1 text-xs text-neutral-500">{date(r.created_at, locale)}</div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
