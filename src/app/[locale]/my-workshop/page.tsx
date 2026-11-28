import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, PageTitle } from "@/components/ui";
import { UploadButton } from "@/components/upload-button";
import { saveWorkshop, addPortfolioImage } from "./actions";
import type { Workshop } from "@/lib/types";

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
      {w?.status !== "verified" && <div className="card bg-amber-50 text-sm">{t("reviewNote")}</div>}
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
              <p className="mt-1 text-xs text-neutral-500">{t("binHint")}</p>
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
      </div>
      {w && (
        <div className="card space-y-3">
          <h2 className="font-semibold">{t("portfolio")}</h2>
          <div className="grid grid-cols-3 gap-2">
            {w.portfolio.map((p) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={p} alt="" className="aspect-square rounded-lg object-cover"
                src={supabase.storage.from("public-media").getPublicUrl(p).data.publicUrl} />
            ))}
          </div>
          <UploadButton bucket="public-media" prefix={profile.id} accept="image/*" onUploaded={addPortfolioImage} label={t("addPhoto")} />
        </div>
      )}
    </div>
  );
}
