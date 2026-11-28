import { getTranslations, setRequestLocale } from "next-intl/server";
import { Eye, EyeOff, Plus } from "lucide-react";
import { requireViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/format";
import { CATEGORIES, categoryIcon, type Product } from "@/lib/catalog";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { PhotoPicker } from "@/components/photo-picker";
import { Badge, PageTitle } from "@/components/ui";
import { deleteProduct, saveProduct } from "./actions";
import { Link } from "@/i18n/navigation";
import { SEGMENTS, segmentRank } from "@/lib/segments";
import type { Segment } from "@/lib/types";

export default async function MyProductsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { profile } = await requireViewer(["contractor"]);
  const t = await getTranslations("myProducts");
  const tc = await getTranslations("productCategory");
  const ts = await getTranslations("segment");
  const supabase = await createClient();
  const { data: w } = await supabase.from("workshops").select("id, status, segment").eq("owner_id", profile.id).maybeSingle();
  const { data } = w ? await supabase.from("products").select("*").eq("workshop_id", w.id).order("created_at", { ascending: false }) : { data: [] };
  const items = (data ?? []) as Product[];
  const allowed = SEGMENTS.filter((x) => segmentRank(x) <= segmentRank((w?.segment as Segment) ?? "comfort"));
  const url = (p: string) => supabase.storage.from("public-media").getPublicUrl(p).data.publicUrl;

  const Form = ({ p }: { p?: Product }) => (
    <ActionForm action={saveProduct} className="space-y-3" successText={t("saved")}>
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="sm:col-span-2"><span className="label">{t("title")}</span><input name="title" defaultValue={p?.title} className="input" required maxLength={160} placeholder={t("titlePlaceholder")} /></label>
        <label><span className="label">{t("category")}</span>
          <select name="category" defaultValue={p?.category ?? "kitchen"} className="input">
            {CATEGORIES.map((c) => <option key={c.key} value={c.key}>{tc(c.key)}</option>)}
          </select>
        </label>
        <label><span className="label">{t("segment")}</span>
          <select name="segment" defaultValue={p?.segment ?? "comfort"} className="input">
            {allowed.map((x) => <option key={x} value={x}>{ts(x)}</option>)}
          </select>
          {allowed.length < SEGMENTS.length && (
            <Link href="/my-workshop/segment" className="mt-1 block text-xs text-brand-700 underline">{t("segmentUpgrade")}</Link>
          )}
        </label>
        <label><span className="label">{t("priceFrom")}</span><input name="price_from" type="number" min={0} step={1000} defaultValue={p?.price_from ?? ""} className="input" /></label>
        <label><span className="label">{t("leadTime")}</span><input name="lead_time_days" type="number" min={1} max={365} defaultValue={p?.lead_time_days ?? ""} className="input" /></label>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={p?.is_active ?? true} />{t("visible")}</label>
        <label className="sm:col-span-2"><span className="label">{t("description")}</span><textarea name="description" rows={3} defaultValue={p?.description ?? ""} className="input" maxLength={4000} placeholder={t("descriptionPlaceholder")} /></label>
      </div>
      <div>
        <span className="label">{p ? t("addPhotos") : t("photos")}</span>
        <PhotoPicker name="photos" prefix={`${profile.id}/products`} max={10 - (p?.photos.length ?? 0)} label={t("photos")} />
      </div>
      <SubmitButton>{p ? t("save") : t("create")}</SubmitButton>
    </ActionForm>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageTitle sub={t("sub")}>{t("pageTitle")}</PageTitle>
      {w?.status !== "verified" && <div className="card bg-wood-50 text-sm">{t("notVerified")}</div>}
      <details className="card" open={items.length === 0}>
        <summary className="flex cursor-pointer items-center gap-2 font-semibold text-brand-700"><Plus className="h-5 w-5" aria-hidden="true" />{t("new")}</summary>
        <div className="mt-4"><Form /></div>
      </details>
      <ul className="space-y-3">
        {items.map((p) => {
          const Icon = categoryIcon(p.category);
          return (
            <li key={p.id}>
              <details className="card">
                <summary className="flex cursor-pointer items-center gap-4">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-paper ring-1 ring-line">
                    {p.photos[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={url(p.photos[0])} alt="" className="h-full w-full object-cover" />
                    ) : <div className="grid h-full place-items-center"><Icon className="h-7 w-7 text-muted" aria-hidden="true" /></div>}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{p.title}</div>
                    <div className="text-xs text-muted">{tc(p.category)} · {p.price_from ? money(p.price_from, locale) : "—"} · {t("photosCount", { n: p.photos.length })}</div>
                  </div>
                  <Badge tone={p.is_active ? "green" : "neutral"}>{p.is_active ? <><Eye className="h-3.5 w-3.5" aria-hidden="true" />{t("shown")}</> : <><EyeOff className="h-3.5 w-3.5" aria-hidden="true" />{t("hidden")}</>}</Badge>
                </summary>
                <div className="mt-4 space-y-4">
                  {p.photos.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p.photos.map((ph) => <img key={ph} src={url(ph)} alt="" className="h-20 w-20 rounded-lg object-cover ring-1 ring-line" />)}
                    </div>
                  )}
                  <Form p={p} />
                  <ActionForm action={deleteProduct}>
                    <input type="hidden" name="id" value={p.id} />
                    <SubmitButton variant="secondary" confirm={t("deleteConfirm")}>{t("delete")}</SubmitButton>
                  </ActionForm>
                </div>
              </details>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
