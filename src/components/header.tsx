import { getTranslations } from "next-intl/server";
import {
  Bell, Building2, ChartColumn, Package, Gavel, LayoutGrid, LogOut, Scale, Store, Users, FileText, House,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { LocaleSwitcher } from "./locale-switcher";
import { Logo } from "./logo";
import { NavLink } from "./nav-link";
import { RoleSwitcher } from "./role-switcher";
import { signOut } from "@/app/[locale]/login/actions";

type Item = { href: string; label: string; icon: LucideIcon };

export async function Header() {
  const t = await getTranslations("nav");
  const tc = await getTranslations("common");
  const viewer = await getViewer();
  const role = viewer?.profile.onboarded_at ? viewer.profile.role : null;

  let unread = 0;
  if (viewer) {
    const supabase = await createClient();
    const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
    unread = count ?? 0;
  }

  const items: Item[] = [];
  if (role === "customer")
    items.push(
      { href: "/dashboard", label: t("home"), icon: House },
      { href: "/catalog", label: t("catalog"), icon: LayoutGrid },
      { href: "/deals", label: t("orders"), icon: Package },
      { href: "/workshops", label: t("workshops"), icon: Store },
    );
  if (role === "contractor")
    items.push(
      { href: "/dashboard", label: t("home"), icon: House },
      { href: "/deals", label: t("deals"), icon: FileText },
      { href: "/my-workshop/products", label: t("products"), icon: Package },
      { href: "/my-workshop", label: t("myWorkshop"), icon: Store },
    );
  if (role === "expert") items.push({ href: "/expert", label: t("expert"), icon: Scale });
  if (role === "admin")
    items.push(
      { href: "/admin", label: t("admin"), icon: ChartColumn },
      { href: "/admin/workshops", label: t("adminWorkshops"), icon: Store },
      { href: "/admin/disputes", label: t("adminDisputes"), icon: Gavel },
      { href: "/admin/users", label: t("adminUsers"), icon: Users },
      { href: "/admin/partners", label: t("adminPartners"), icon: Building2 },
    );
  if (!role) items.push({ href: "/catalog", label: t("catalog"), icon: LayoutGrid }, { href: "/workshops", label: t("workshops"), icon: Store });

  return (
    <>
      <header className="sticky top-0 z-30 print:hidden border-b border-line/80 bg-white/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
          <Link href={viewer ? "/dashboard" : "/"} aria-label="Senim">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {items.map((i) => (
              <NavLink key={i.href} href={i.href} variant="top">
                <i.icon className="h-4 w-4" aria-hidden="true" />
                {i.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            {viewer?.profile.is_staff && <RoleSwitcher role={viewer.profile.role} />}
            <LocaleSwitcher />
            {viewer ? (
              <>
                <Link
                  href="/notifications"
                  className="relative grid h-10 w-10 place-items-center rounded-xl text-muted hover:bg-brand-50 hover:text-brand-700"
                  aria-label={t("notifications")}
                >
                  <Bell className="h-5 w-5" />
                  {unread > 0 && (
                    <span className="absolute top-1 right-1 min-w-5 rounded-full bg-wood-500 px-1 text-center text-[11px] leading-5 font-semibold text-white">
                      {unread}
                    </span>
                  )}
                </Link>
                <form action={signOut}>
                  <button
                    className="grid h-10 w-10 place-items-center rounded-xl text-muted hover:bg-brand-50 hover:text-brand-700"
                    aria-label={tc("signOut")}
                    title={tc("signOut")}
                  >
                    <LogOut className="h-5 w-5" />
                  </button>
                </form>
              </>
            ) : (
              <Link href="/login" className="btn-primary">
                {tc("signIn")}
              </Link>
            )}
          </div>
        </div>
      </header>

      {/* bottom tab bar on phones */}
      {items.length > 1 && (
        <nav
          className="fixed inset-x-0 bottom-0 z-30 print:hidden border-t border-line bg-white/95 backdrop-blur md:hidden"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
            {items.map((i) => (
              <NavLink key={i.href} href={i.href} variant="tab">
                <i.icon className="h-5 w-5" aria-hidden="true" />
                <span className="truncate">{i.label}</span>
              </NavLink>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}
