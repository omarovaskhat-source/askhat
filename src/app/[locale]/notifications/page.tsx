import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { Link } from "@/i18n/navigation";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { dateTime } from "@/lib/format";
import { Empty, PageTitle } from "@/components/ui";
import type { Notification } from "@/lib/types";
import { TelegramCard } from "@/components/telegram-card";

async function markAllRead() {
  "use server";
  const supabase = await createClient();
  await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
  revalidatePath(`/${await getLocale()}/notifications`);
}

export default async function NotificationsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireViewer();
  const t = await getTranslations("notifications");
  const supabase = await createClient();
  const { data } = await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(100);
  const items = (data ?? []) as Notification[];

  return (
    <div>
      <PageTitle
        action={
          <form action={markAllRead}>
            <button className="btn-secondary">{t("markAllRead")}</button>
          </form>
        }
      >
        {t("title")}
      </PageTitle>
      <div className="mb-4"><TelegramCard /></div>
      {items.length === 0 ? (
        <Empty>{t("empty")}</Empty>
      ) : (
        <ul className="space-y-2">
          {items.map((n) => {
            const dealId = typeof n.payload.deal_id === "string" ? n.payload.deal_id : null;
            const label = t.has(`types.${n.type}`) ? t(`types.${n.type}`) : n.type;
            return (
              <li key={n.id} className={`card flex flex-wrap items-center justify-between gap-2 ${n.read_at ? "opacity-60" : ""}`}>
                <div>
                  <div className="text-sm font-medium">{label}</div>
                  <div className="text-xs text-muted">{dateTime(n.created_at, locale)}</div>
                </div>
                {dealId && (
                  <Link className="link text-sm" href={`/deals/${dealId}`}>
                    {t("openDeal")}
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
