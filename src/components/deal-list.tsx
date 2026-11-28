import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { money, date } from "@/lib/format";
import { Badge, Empty, dealTone } from "./ui";
import type { Deal } from "@/lib/types";

export async function DealList({
  deals,
  locale,
}: {
  deals: (Deal & { workshops: { name: string } | null })[];
  locale: string;
}) {
  const t = await getTranslations("deals");
  const ts = await getTranslations("dealStatus");
  if (deals.length === 0) return <Empty>{t("empty")}</Empty>;
  return (
    <ul className="space-y-2">
      {deals.map((d) => (
        <li key={d.id}>
          <Link href={`/deals/${d.id}`} className="card flex flex-wrap items-center justify-between gap-3 hover:border-brand-500">
            <div>
              <div className="font-medium">{d.title}</div>
              <div className="text-xs text-neutral-500">
                {d.workshops?.name} · {date(d.created_at, locale)}
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium">{money(d.total_amount, locale)}</span>
              <Badge tone={dealTone[d.status]}>{ts(d.status)}</Badge>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
