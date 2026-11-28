import { getTranslations, setRequestLocale } from "next-intl/server";
import { BadgeCheck, MapPin, Star, Store } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { localized } from "@/lib/format";
import { Empty, PageTitle } from "@/components/ui";
import { WorkshopCover } from "@/components/illustrations";
import type { Workshop } from "@/lib/types";

export default async function WorkshopsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { category } = await searchParams;
  const t = await getTranslations("workshops");
  const tc = await getTranslations("category");
  const supabase = await createClient();
  let q = supabase.from("workshops").select("*").eq("status", "verified").order("rating", { ascending: false, nullsFirst: false });
  if (category === "kitchen" || category === "cabinet_furniture") q = q.contains("categories", [category]);
  const { data } = await q;
  const items = (data ?? []) as Workshop[];
  const cover = (w: Workshop) =>
    w.portfolio[0] ? supabase.storage.from("public-media").getPublicUrl(w.portfolio[0]).data.publicUrl : null;

  return (
    <div>
      <PageTitle sub={t("sub")}>{t("title")}</PageTitle>
      <div className="mb-6 flex flex-wrap gap-2 text-sm">
        {[undefined, "kitchen", "cabinet_furniture"].map((c) => (
          <Link
            key={c ?? "all"}
            href={c ? `/workshops?category=${c}` : "/workshops"}
            className={`rounded-full px-4 py-2 font-medium ring-1 transition ${
              category === c ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-ink ring-line hover:ring-brand-200"
            }`}
          >
            {c ? tc(c) : t("all")}
          </Link>
        ))}
      </div>
      {items.length === 0 ? (
        <Empty icon={Store}>{t("empty")}</Empty>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((w) => {
            const src = cover(w);
            return (
              <li key={w.id}>
                <Link href={`/workshops/${w.id}`} className="group block h-full overflow-hidden rounded-2xl bg-white ring-1 ring-line transition hover:-translate-y-0.5 hover:shadow-(--shadow-soft) hover:ring-brand-200">
                  <div className="relative aspect-[16/9] overflow-hidden bg-brand-50">
                    {src ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={src} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />
                    ) : (
                      <WorkshopCover name={w.name} className="h-full w-full" />
                    )}
                    <span className="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-brand-700 shadow-sm">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" /> {t("verified")}
                    </span>
                  </div>
                  <div className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {w.logo_path && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={supabase.storage.from("public-media").getPublicUrl(w.logo_path).data.publicUrl} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover ring-1 ring-line" />
                        )}
                        <h2 className="truncate font-semibold">{w.name}</h2>
                      </div>
                      <span className="inline-flex items-center gap-1 text-sm font-semibold text-wood-700">
                        <Star className="h-4 w-4 fill-current" aria-hidden="true" /> {w.rating ?? "—"}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1 text-xs text-muted">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" /> {w.city} · {w.categories.map((c) => tc(c)).join(", ")}
                    </div>
                    <p className="mt-3 line-clamp-2 text-sm text-muted">{localized(w.description, locale)}</p>
                    <div className="mt-3 text-xs font-medium text-brand-700">{t("completedDeals", { count: w.completed_deals_count })}</div>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
