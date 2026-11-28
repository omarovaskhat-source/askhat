export function money(amount: number | string | null | undefined, locale: string, currency = "KZT") {
  const n = Number(amount ?? 0);
  const tag = locale === "kk" ? "kk-KZ" : locale === "en" ? "en-US" : "ru-RU";
  return new Intl.NumberFormat(tag, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}

export function dateTime(value: string | null | undefined, locale: string) {
  if (!value) return "—";
  const tag = locale === "kk" ? "kk-KZ" : locale === "en" ? "en-GB" : "ru-RU";
  return new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function date(value: string | null | undefined, locale: string) {
  if (!value) return "—";
  const tag = locale === "kk" ? "kk-KZ" : locale === "en" ? "en-GB" : "ru-RU";
  return new Intl.DateTimeFormat(tag, { dateStyle: "medium" }).format(new Date(value));
}

/** Pick the description for the current locale from a {ru,kk,en} object. */
export function localized(value: Partial<Record<string, string>> | null | undefined, locale: string) {
  if (!value) return "";
  return value[locale] || value.ru || value.en || value.kk || "";
}
