import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, PageTitle } from "@/components/ui";
import { UploadButton } from "@/components/upload-button";
import { saveWorkshop, addPortfolioImage, removePortfolioImage, setLogo, translateWorkshopDescription } from "./actions";
import { aiEnabled } from "@/lib/ai";
import { WorkshopCover } from "@/components/illustrations";
import type { Workshop } from "@/lib/types";
import { Link } from "@/i18n/navigation";
import { RatingLine, SegmentBadge } from "@/components/segment";

export default async function MyWorkshopPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile } = await requireViewer(["contractor"]);
  const t = await getTranslations("myWorkshop");
  const tw = await getTranslations("workshops");
  const tc = await getTranslations("category");
  const supabase = await createClient();
  const { data } = await supabase.from("workshops").select("*").eq("owner_id", profile.id).maybeSingle();
  const w = data as Workshop | null;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <PageTitle action={w && <Badge tone={w.status === "verified" ? "green" : "amber"}>{tw(`status.${w.status}`)}</Badge>}>
        {t("title")}
      </PageTitle>
      {w?.status !== "verified" && <div className="card bg-wood-50 text-sm">{t("reviewNote")}</div>}
      {w && (
        <Link href="/my-workshop/segment" className="card flex flex-wrap items-center justify-between gap-3 transition hover:ring-brand-200">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-semibold">{t("segmentCard")} <SegmentBadge segment={w.segment} /></div>
            <RatingLine w={w} locale={locale} />
          </div>
          <span className="text-sm font-medium text-brand-700">{t("segmentOpen")} →</span>
        </Link>
      )}
      <div className="card">
        <ActionForm action={saveWorkshop} className="space-y-4" successText={t("saved")}>
          {w && <input type="hidden" name="id" value={w.id} />}
          <div>
            <label className="label" htmlFor="name">{t("name")}</label>
            <input id="name" name="name" defaultValue={w?.name} className="input" required />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="bin">{t("bin")}</label>
              <input id="bin" name="bin" defaultValue={w?.bin} inputMode="numeric" pattern="\d{12}" className="input" required />
              <p className="mt-1 text-xs text-muted">{t("binHint")}</p>
            </div>
            <div>
              <label className="label" htmlFor="city">{t("city")}</label>
              <input id="city" name="city" defaultValue={w?.city ?? "Астана"} className="input" required />
            </div>
          </div>
          <fieldset>
            <legend className="label">{t("categories")}</legend>
            <div className="flex gap-4 text-sm">
              {(["kitchen", "cabinet_furniture"] as const).map((c) => (
                <label key={c} className="flex items-center gap-2">
                  <input type="checkbox" name="categories" value={c} defaultChecked={w?.categories.includes(c) ?? true} />
                  {tc(c)}
                </label>
              ))}
            </div>
          </fieldset>
          {(["ru", "kk", "en"] as const).map((l) => (
            <div key={l}>
              <label className="label" htmlFor={`description_${l}`}>{t("description")} ({l.toUpperCase()})</label>
              <textarea id={`description_${l}`} name={`description_${l}`} rows={3} defaultValue={w?.description?.[l] ?? ""} className="input" />
            </div>
          ))}
          <SubmitButton>{t("save")}</SubmitButton>
        </ActionForm>
        {w && aiEnabled() && (
          <ActionForm action={translateWorkshopDescription} className="mt-4 border-t border-line pt-4" successText={t("translated")}>
            <p className="mb-2 text-xs text-muted">{t("translateHint")}</p>
            <SubmitButton variant="secondary">{t("translate")}</SubmitButton>
          </ActionForm>
        )}
      </div>
      {w && (
        <div className="card space-y-4">
          <div className="flex items-center gap-4">
            <div className="h-16 w-16 overflow-hidden rounded-2xl bg-brand-50 ring-1 ring-line">
              {w.logo_path ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img alt="" className="h-full w-full object-cover" src={supabase.storage.from("public-media").getPublicUrl(w.logo_path).data.publicUrl} />
              ) : (
                <WorkshopCover name={w.name} className="h-full w-full" />
              )}
            </div>
            <div className="flex-1">
              <h2 className="font-semibold">{t("logo")}</h2>
              <p className="text-xs text-muted">{t("logoHint")}</p>
            </div>
            <UploadButton bucket="public-media" prefix={`${profile.id}/logo`} accept="image/*" onUploaded={setLogo} label={t("uploadLogo")} />
          </div>
          <div>
            <h2 className="font-semibold">{t("portfolio")}</h2>
            <p className="mb-3 text-xs text-muted">{t("portfolioHint")}</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {w.portfolio.map((p) => (
                <div key={p} className="group relative aspect-square overflow-hidden rounded-xl ring-1 ring-line">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img alt="" className="h-full w-full object-cover" src={supabase.storage.from("public-media").getPublicUrl(p).data.publicUrl} />
                  <form action={removePortfolioImage.bind(null, p)} className="absolute top-1 right-1">
                    <button className="grid h-7 w-7 place-items-center rounded-full bg-ink/70 text-xs text-white" aria-label={t("removePhoto")}>✕</button>
                  </form>
                </div>
              ))}
            </div>
            <div className="mt-3">
              <UploadButton bucket="public-media" prefix={profile.id} accept="image/*" multiple onUploaded={addPortfolioImage} label={t("addPhoto")} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
