"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Smartphone, X } from "lucide-react";

type PromptEvent = Event & { prompt: () => Promise<void> };

/** Suggests adding Senim to the home screen on phones (PWA). Hidden once installed or dismissed. */
export function InstallHint() {
  const t = useTranslations("install");
  const [show, setShow] = useState(false);
  const [ios, setIos] = useState(false);
  const [evt, setEvt] = useState<PromptEvent | null>(null);

  useEffect(() => {
    let dismissed = false;
    try { dismissed = localStorage.getItem("senim-install-hint") === "no"; } catch {}
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
    const mobile = /iphone|ipad|android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /macintosh/i.test(navigator.userAgent));
    if (dismissed || standalone || !mobile) return;
    setIos(/iphone|ipad|macintosh/i.test(navigator.userAgent));
    setShow(true);
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as PromptEvent); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  if (!show) return null;
  const close = () => { setShow(false); try { localStorage.setItem("senim-install-hint", "no"); } catch {} };
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-brand-200">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700"><Smartphone className="h-5 w-5" aria-hidden="true" /></span>
      <div className="flex-1 text-sm">
        <div className="font-semibold">{t("title")}</div>
        <p className="text-muted">{evt ? t("android") : ios ? t("ios") : t("generic")}</p>
        {evt && <button type="button" className="btn-primary mt-2" onClick={() => evt.prompt().then(close)}>{t("install")}</button>}
      </div>
      <button type="button" onClick={close} aria-label={t("close")} className="text-muted hover:text-ink"><X className="h-5 w-5" /></button>
    </div>
  );
}
