"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

export type GalleryItem = { src: string; alt?: string };

/** Thumbnail grid that opens a full-screen viewer (keyboard: ← → Esc). */
export function Gallery({ items, size = "md" }: { items: GalleryItem[]; size?: "sm" | "md" }) {
  const [open, setOpen] = useState<number | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const step = useCallback((d: number) => setOpen((i) => (i === null ? i : (i + d + items.length) % items.length)), [items.length]);

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, close, step]);

  if (!items.length) return null;
  const grid = size === "sm" ? "grid-cols-4 sm:grid-cols-6 gap-2" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3";

  return (
    <>
      <ul className={`grid ${grid}`}>
        {items.map((it, i) => (
          <li key={it.src}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              className="group block aspect-square w-full overflow-hidden rounded-xl bg-brand-50 ring-1 ring-line focus-visible:ring-4 focus-visible:ring-brand-200 focus-visible:outline-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={it.src} alt={it.alt ?? ""} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105" />
            </button>
          </li>
        ))}
      </ul>
      {open !== null && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-ink/90 p-4" onClick={close}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={items[open].src}
            alt={items[open].alt ?? ""}
            className="max-h-[85vh] max-w-full rounded-xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <button type="button" onClick={close} aria-label="Close" className="absolute top-4 right-4 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25">
            <X className="h-6 w-6" />
          </button>
          {items.length > 1 && (
            <>
              <button type="button" aria-label="Previous" onClick={(e) => { e.stopPropagation(); step(-1); }} className="absolute left-3 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25">
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button type="button" aria-label="Next" onClick={(e) => { e.stopPropagation(); step(1); }} className="absolute right-3 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white hover:bg-white/25">
                <ChevronRight className="h-6 w-6" />
              </button>
              <div className="absolute bottom-4 text-sm text-white/80 tabular-nums">{open + 1} / {items.length}</div>
            </>
          )}
        </div>
      )}
    </>
  );
}
