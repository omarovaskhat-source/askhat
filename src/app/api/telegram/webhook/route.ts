import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/env";
import { sendTelegram, telegramEnabled } from "@/lib/telegram";

const TEXT = {
  ru: { linked: (n: string) => `Готово${n ? ", " + n : ""}! Уведомления Senim будут приходить сюда.`, help: "Откройте Senim → Уведомления → «Подключить Telegram», чтобы получать уведомления здесь." },
  kk: { linked: (n: string) => `Дайын${n ? ", " + n : ""}! Senim хабарламалары осында келеді.`, help: "Senim → Хабарламалар → «Telegram қосу» арқылы хабарламаларды осында алыңыз." },
  en: { linked: (n: string) => `Done${n ? ", " + n : ""}! Senim notifications will arrive here.`, help: "Open Senim → Notifications → “Connect Telegram” to get notifications here." },
};

// Telegram calls this for every message sent to the bot.
export async function POST(request: NextRequest) {
  if (!telegramEnabled() || request.headers.get("x-telegram-bot-api-secret-token") !== process.env.TELEGRAM_SECRET) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  const update = await request.json().catch(() => null);
  const msg = update?.message;
  const chatId: number | undefined = msg?.chat?.id;
  if (!chatId || msg?.chat?.type !== "private") return NextResponse.json({ ok: true });
  const lang = (msg.from?.language_code ?? "ru").startsWith("kk") ? "kk" : (msg.from?.language_code ?? "ru").startsWith("en") ? "en" : "ru";

  const token = /^\/start\s+([0-9a-f-]{36})$/i.exec(String(msg.text ?? "").trim())?.[1];
  if (token) {
    const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
    const { data, error } = await supabase.rpc("telegram_link_chat", {
      p_secret: process.env.TELEGRAM_SECRET,
      p_token: token,
      p_chat_id: chatId,
    });
    if (!error && data !== null) {
      await sendTelegram(chatId, TEXT[lang].linked(String(data)));
      return NextResponse.json({ ok: true });
    }
  }
  await sendTelegram(chatId, TEXT[lang].help);
  return NextResponse.json({ ok: true });
}
