import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { localized } from "@/lib/format";
import { Badge, Empty, PageTitle } from "@/components/ui";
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

  return (
    <div>
      <PageTitle>{t("title")}</PageTitle>
      <div className="mb-4 flex gap-2 text-sm">
        {[undefined, "kitchen", "cabinet_furniture"].map((c) => (
          <Link
            key={c ?? "all"}
            href={c ? `/workshops?category=${c}` : "/workshops"}
            className={`rounded-full border px-3 py-1 ${category === c ? "border-brand-500 bg-brand-50" : "border-neutral-300 bg-white"}`}
          >
            {c ? tc(c) : t("all")}
          </Link>
        ))}
      </div>
      {items.length === 0 ? (
        <Empty>{t("empty")}</Empty>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((w) => (
            <li key={w.id}>
              <Link href={`/workshops/${w.id}`} className="card block h-full hover:border-brand-500">
                <div className="flex items-start justify-between gap-2">
                  <div className="font-semibold">{w.name}</div>
                  <Badge tone="green">{t("verified")}</Badge>
                </div>
                <div className="mt-1 text-xs text-neutral-500">
                  {w.city} · {w.categories.map((c) => tc(c)).join(", ")}
                </div>
                <p className="mt-2 line-clamp-3 text-sm text-neutral-700">{localized(w.description, locale)}</p>
                <div className="mt-3 flex gap-4 text-xs text-neutral-600">
                  <span>★ {w.rating ?? "—"}</span>
                  <span>{t("completedDeals", { count: w.completed_deals_count })}</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
