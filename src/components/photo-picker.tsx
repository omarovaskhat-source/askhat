"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ImagePlus, X } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

/** Uploads up to `max` photos to public-media/<prefix>/… and keeps their paths in a hidden input. */
export function PhotoPicker({ name, prefix, max = 6, label }: { name: string; prefix: string; max?: number; label: string }) {
  const te = useTranslations("errors");
  const [items, setItems] = useState<{ path: string; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);

  async function onFiles(files: FileList | null) {
    if (!files) return;
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const added: { path: string; url: string }[] = [];
    for (const f of Array.from(files).slice(0, max - items.length)) {
      const path = `${prefix}/${crypto.randomUUID()}.${(f.name.split(".").pop() || "jpg").toLowerCase()}`;
      const { error: e } = await supabase.storage.from("public-media").upload(path, f);
      if (e) { setError(te("upload_failed")); continue; }
      added.push({ path, url: supabase.storage.from("public-media").getPublicUrl(path).data.publicUrl });
    }
    setItems((x) => [...x, ...added]);
    setBusy(false);
  }

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(items.map((i) => i.path))} />
      <input ref={ref} type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
      <div className="flex flex-wrap gap-2">
        {items.map((i) => (
          <div key={i.path} className="relative h-20 w-20 overflow-hidden rounded-xl ring-1 ring-line">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={i.url} alt="" className="h-full w-full object-cover" />
            <button type="button" aria-label="Remove" onClick={() => setItems((x) => x.filter((y) => y.path !== i.path))}
              className="absolute top-1 right-1 grid h-6 w-6 place-items-center rounded-full bg-ink/70 text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {items.length < max && (
          <button type="button" onClick={() => ref.current?.click()} disabled={busy}
            className="grid h-20 w-20 place-items-center rounded-xl border-2 border-dashed border-line text-muted hover:border-brand-200 hover:text-brand-600">
            {busy ? "…" : <ImagePlus className="h-6 w-6" aria-label={label} />}
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
}
