import { getTranslations } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { Send, CircleCheck } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { botUsername, telegramEnabled } from "@/lib/telegram";

async function disconnect() {
  "use server";
  const supabase = await createClient();
  await supabase.rpc("disconnect_telegram");
  revalidatePath(`/${await getLocale()}/notifications`);
}

export async function TelegramCard() {
  if (!telegramEnabled()) return null;
  const t = await getTranslations("telegram");
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_telegram_link");
  const link = (data as { link_token: string; linked: boolean }[] | null)?.[0];
  if (!link) return null;
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-white p-4 ring-1 ring-line">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-sky-50 text-sky-700">
        <Send className="h-5 w-5" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">{t("title")}</div>
        <p className="text-sm text-muted">{link.linked ? t("linked") : t("sub")}</p>
      </div>
      {link.linked ? (
        <form action={disconnect} className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1 text-sm font-medium text-brand-700"><CircleCheck className="h-4 w-4" aria-hidden="true" />{t("on")}</span>
          <button className="btn-secondary">{t("disconnect")}</button>
        </form>
      ) : (
        <a href={`https://t.me/${botUsername()}?start=${link.link_token}`} target="_blank" rel="noreferrer" className="btn-primary">
          {t("connect")}
        </a>
      )}
    </div>
  );
}
