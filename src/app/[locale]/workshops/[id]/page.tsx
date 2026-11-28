import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/auth";
import { date, localized } from "@/lib/format";
import { Badge, PageTitle } from "@/components/ui";
import { Gallery } from "@/components/gallery";
import { WorkshopCover } from "@/components/illustrations";
import { BadgeCheck, MapPin, Star } from "lucide-react";
import type { Workshop } from "@/lib/types";
import { RatingLine, SegmentBadge } from "@/components/segment";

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
        <span className="inline-flex items-center gap-3">
          {w.logo_path && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={supabase.storage.from("public-media").getPublicUrl(w.logo_path).data.publicUrl} alt="" className="h-12 w-12 rounded-xl object-cover ring-1 ring-line" />
          )}
          {w.name}
        </span>
      </PageTitle>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="card space-y-3 lg:col-span-2">
          <div className="flex flex-wrap gap-2">
            <SegmentBadge segment={w.segment} />
            {w.categories.map((c) => <Badge key={c}>{tc(c)}</Badge>)}
            <Badge tone={w.status === "verified" ? "green" : "amber"}>{w.status === "verified" && <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />}{t(`status.${w.status}`)}</Badge>
            <span className="inline-flex items-center gap-1 text-xs text-muted"><MapPin className="h-3.5 w-3.5" aria-hidden="true" />{w.city}</span>
          </div>
          <RatingLine w={w} locale={locale} full />
          <p className="whitespace-pre-line text-sm">{localized(w.description, locale)}</p>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div><dt className="text-muted">{t("city")}</dt><dd>{w.city}</dd></div>
            <div><dt className="text-muted">{t("bin")}</dt><dd>{w.bin}</dd></div>
            <div><dt className="text-muted">{t("rating")}</dt><dd className="inline-flex items-center gap-1 font-semibold text-wood-700"><Star className="h-4 w-4 fill-current" aria-hidden="true" />{w.rating ?? "—"}</dd></div>
            <div><dt className="text-muted">{t("deals")}</dt><dd>{w.completed_deals_count}</dd></div>
            {w.staff_count != null && <div><dt className="text-muted">{t("staff")}</dt><dd>{w.staff_count}</dd></div>}
            {w.years_experience != null && <div><dt className="text-muted">{t("experience")}</dt><dd>{t("years", { n: w.years_experience })}</dd></div>}
          </dl>
          {mediaUrls.length > 0 ? (
            <Gallery items={mediaUrls.map((src) => ({ src, alt: w.name }))} />
          ) : (
            <WorkshopCover name={w.name} className="aspect-[16/7] w-full rounded-xl" />
          )}
        </div>
        <div className="card">
          <h2 className="mb-1 font-semibold">{tv("title")}</h2>
          <p className="mb-3 text-xs text-muted">{tv("explain")}</p>
          <ul className="space-y-2 text-sm">
            {(checks ?? []).map((c) => (
              <li key={c.id} className="flex items-center justify-between gap-2">
                <span>{tv(`types.${c.check_type}`)}</span>
                <Badge tone={c.result === "passed" ? "green" : c.result === "warning" ? "amber" : "red"}>
                  {tv(`results.${c.result}`)} · {date(c.checked_at, locale)}
                </Badge>
              </li>
            ))}
            {(checks ?? []).length === 0 && <li className="text-muted">—</li>}
          </ul>
        </div>
      </div>
      <section>
        <h2 className="mb-2 font-semibold">{t("reviews")}</h2>
        <p className="mb-3 text-xs text-muted">{t("reviewsNote")}</p>
        <ul className="space-y-2">
          {(reviews ?? []).map((r) => (
            <li key={r.id} className="card text-sm">
              <div className="inline-flex items-center gap-1 font-semibold text-wood-700"><Star className="h-4 w-4 fill-current" aria-hidden="true" />{r.score_overall}</div>
              {r.comment && <p className="mt-1 text-ink">{r.comment}</p>}
              {(r.photos ?? []).length > 0 && (
                <div className="mt-3">
                  <Gallery size="sm" items={(r.photos as string[]).map((p) => ({ src: supabase.storage.from("public-media").getPublicUrl(p).data.publicUrl }))} />
                </div>
              )}
              <div className="mt-1 text-xs text-muted">{date(r.created_at, locale)}</div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
