import "server-only";

// Telegram Bot API. Requires TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME, TELEGRAM_SECRET.
export const telegramEnabled = () =>
  Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_BOT_USERNAME && process.env.TELEGRAM_SECRET);

export const botUsername = () => process.env.TELEGRAM_BOT_USERNAME?.replace(/^@/, "") ?? "";

async function call(method: string, body: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as { ok: boolean; description?: string };
}

export function sendTelegram(chatId: number, text: string, button?: { text: string; url: string }) {
  return call("sendMessage", {
    chat_id: chatId,
    text,
    disable_web_page_preview: true,
    ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {}),
  });
}

export function setTelegramWebhook(url: string) {
  return call("setWebhook", {
    url,
    secret_token: process.env.TELEGRAM_SECRET,
    allowed_updates: ["message"],
    drop_pending_updates: true,
  });
}
