"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Camera, Mic, Send, Square } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { ActionState } from "@/lib/actions";

type SendText = (dealId: string, body: string) => Promise<ActionState>;
type SendMedia = (dealId: string, path: string, kind: "photo" | "audio") => Promise<ActionState>;

/** Deal chat input: text, photo and a voice message (MediaRecorder). */
export function ChatComposer({ dealId, sendText, sendMedia }: { dealId: string; sendText: SendText; sendMedia: SendMedia }) {
  const t = useTranslations("chat");
  const te = useTranslations("errors");
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const report = (res: ActionState) => {
    if (res?.error) setError(te.has(res.error) ? te(res.error) : te("unknown"));
    else router.refresh();
  };

  async function upload(blob: Blob, ext: string, kind: "photo" | "audio") {
    setBusy(true);
    setError(null);
    const path = `${dealId}/chat/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await createClient().storage.from("deal-files").upload(path, blob, { contentType: blob.type || undefined });
    if (upErr) setError(te("upload_failed"));
    else report(await sendMedia(dealId, path, kind));
    setBusy(false);
  }

  async function toggleRecord() {
    if (recording) {
      recRef.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ["audio/webm", "audio/mp4", "audio/ogg"].find((m) => MediaRecorder.isTypeSupported(m)) ?? "";
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setRecording(false);
        const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
        const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
        if (blob.size > 0) void upload(blob, ext, "audio");
      };
      recRef.current = rec;
      rec.start();
      setRecording(true);
    } catch {
      setError(t("micDenied"));
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setError(null);
    const res = await sendText(dealId, body);
    if (!res?.error) setText("");
    report(res);
    setBusy(false);
  }

  return (
    <div>
      <form onSubmit={submit} className="flex items-center gap-2">
        <input type="file" accept="image/*" ref={fileRef} className="hidden" onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void upload(f, (f.name.split(".").pop() || "jpg").toLowerCase(), "photo");
          e.target.value = "";
        }} />
        <button type="button" className="btn-secondary h-10 w-10 shrink-0 p-0" disabled={busy || recording} onClick={() => fileRef.current?.click()} aria-label={t("photo")} title={t("photo")}>
          <Camera className="h-4 w-4" />
        </button>
        <button type="button" onClick={toggleRecord} disabled={busy}
          className={`h-10 w-10 shrink-0 p-0 ${recording ? "btn-danger animate-pulse" : "btn-secondary"}`}
          aria-label={recording ? t("stop") : t("voice")} title={recording ? t("stop") : t("voice")}>
          {recording ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>
        <input value={text} onChange={(e) => setText(e.target.value)} className="input" placeholder={recording ? t("recording") : t("placeholder")} disabled={recording} maxLength={4000} />
        <button type="submit" className="btn-primary h-10 w-10 shrink-0 p-0" disabled={busy || recording || !text.trim()} aria-label={t("send")}>
          <Send className="h-4 w-4" />
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
    </div>
  );
}
