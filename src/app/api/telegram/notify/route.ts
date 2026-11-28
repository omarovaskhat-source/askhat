import { NextResponse, type NextRequest } from "next/server";
import { createTranslator } from "next-intl";
import { sendTelegram, telegramEnabled } from "@/lib/telegram";
import { siteUrl } from "@/lib/site";
import ru from "../../../../../messages/ru.json";
import kk from "../../../../../messages/kk.json";
import en from "../../../../../messages/en.json";

const MESSAGES = { ru, kk, en } as const;

// Called by the database (pg_net trigger on notifications) with a shared secret.
export async function POST(request: NextRequest) {
  if (!telegramEnabled() || request.headers.get("x-senim-secret") !== process.env.TELEGRAM_SECRET) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as
    | { chat_id: number; locale?: string; type: string; payload?: Record<string, unknown> }
    | null;
  if (!body?.chat_id || !body.type) return NextResponse.json({ ok: false }, { status: 400 });

  const locale = (["ru", "kk", "en"].includes(body.locale ?? "") ? body.locale : "ru") as keyof typeof MESSAGES;
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "notifications" });
  const key = `types.${body.type}` as Parameters<typeof t>[0];
  const title = t.has(key) ? t(key) : body.type;
  const dealId = typeof body.payload?.deal_id === "string" ? body.payload.deal_id : null;
  const site = await siteUrl();
  const url = dealId ? `${site}/${locale}/deals/${dealId}` : `${site}/${locale}/notifications`;

  await sendTelegram(body.chat_id, `Senim · ${title}`, { text: t("openDeal"), url });
  return NextResponse.json({ ok: true });
}
