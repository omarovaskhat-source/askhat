"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { createClient } from "@/lib/supabase/client";

/** Uploads a file to Supabase Storage under `${prefix}/…`, then calls onUploaded(path). */
export function UploadButton({
  bucket,
  prefix,
  accept,
  label,
  onUploaded,
}: {
  bucket: string;
  prefix: string;
  accept?: string;
  label: string;
  onUploaded: (path: string, kind: string) => Promise<unknown>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const t = useTranslations("errors");

  async function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    const path = `${prefix}/${crypto.randomUUID()}-${safe}`;
    const supabase = createClient();
    const { error: upErr } = await supabase.storage.from(bucket).upload(path, file);
    if (upErr) {
      setError(t("upload_failed"));
    } else {
      const kind = file.type.startsWith("image/") ? "photo" : "document";
      const res = (await onUploaded(path, kind)) as { error?: string } | undefined;
      if (res?.error) setError(t.has(res.error) ? t(res.error) : t("unknown"));
      router.refresh();
    }
    setBusy(false);
    if (input.current) input.current.value = "";
  }

  return (
    <div>
      <input ref={input} type="file" accept={accept} className="hidden" onChange={onChange} />
      <button type="button" className="btn-secondary" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? "…" : label}
      </button>
      {error && <p className="mt-1 text-sm text-red-600">{error}</p>}
    </div>
  );
}
