"use client";

import type { ReactNode } from "react";
import { Link, usePathname } from "@/i18n/navigation";

export function NavLink({ href, variant, children }: { href: string; variant: "top" | "tab"; children: ReactNode }) {
  const pathname = usePathname();
  const active = pathname === href || (href !== "/admin" && href !== "/dashboard" && href !== "/my-workshop" && pathname.startsWith(href + "/"));
  const cls =
    variant === "top"
      ? `inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition ${
          active ? "bg-brand-50 text-brand-700" : "text-muted hover:bg-brand-50/60 hover:text-ink"
        }`
      : `flex flex-col items-center gap-1 px-1 py-2 text-[11px] font-medium ${active ? "text-brand-700" : "text-muted"}`;
  return (
    <Link href={href} className={cls} aria-current={active ? "page" : undefined}>
      {children}
    </Link>
  );
}
