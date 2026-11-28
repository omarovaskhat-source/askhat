import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { LocaleSwitcher } from "./locale-switcher";
import { signOut } from "@/app/[locale]/login/actions";

export async function Header() {
  const t = await getTranslations("nav");
  const tc = await getTranslations("common");
  const viewer = await getViewer();
  const role = viewer?.profile.onboarded_at ? viewer.profile.role : null;

  let unread = 0;
  if (viewer) {
    const supabase = await createClient();
    const { count } = await supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null);
    unread = count ?? 0;
  }

  const links: { href: string; label: string }[] = [];
  if (role === "customer") links.push({ href: "/deals", label: t("deals") }, { href: "/workshops", label: t("workshops") });
  if (role === "contractor") links.push({ href: "/deals", label: t("deals") }, { href: "/my-workshop", label: t("myWorkshop") });
  if (role === "expert") links.push({ href: "/expert", label: t("expert") });
  if (role === "admin")
    links.push(
      { href: "/admin", label: t("admin") },
      { href: "/admin/workshops", label: t("adminWorkshops") },
      { href: "/admin/disputes", label: t("adminDisputes") },
      { href: "/admin/users", label: t("adminUsers") },
    );
  if (!role) links.push({ href: "/workshops", label: t("workshops") });

  return (
    <header className="border-b border-neutral-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
        <Link href={viewer ? "/dashboard" : "/"} className="text-lg font-bold text-brand-700">
          Senim
        </Link>
        <nav className="flex flex-wrap gap-4 text-sm">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className="text-neutral-700 hover:text-brand-700">
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3 text-sm">
          <LocaleSwitcher />
          {viewer ? (
            <>
              <Link href="/notifications" className="relative text-neutral-700 hover:text-brand-700">
                {t("notifications")}
                {unread > 0 && (
                  <span className="ml-1 rounded-full bg-red-600 px-1.5 text-xs text-white">{unread}</span>
                )}
              </Link>
              <form action={signOut}>
                <button className="text-neutral-500 hover:text-neutral-800">{tc("signOut")}</button>
              </form>
            </>
          ) : (
            <Link href="/login" className="btn-primary py-1.5">
              {tc("signIn")}
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
