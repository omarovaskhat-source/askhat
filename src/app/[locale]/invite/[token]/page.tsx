import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { Link } from "@/i18n/navigation";
import { getViewer } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { money } from "@/lib/format";
import { errorKey, type ActionState } from "@/lib/actions";
import { ActionForm, SubmitButton } from "@/components/action-form";

async function claim(_: ActionState, formData: FormData): Promise<ActionState> {
  "use server";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("claim_deal_invite", { p_token: String(formData.get("token")) });
  if (error) return { error: errorKey(error) };
  redirect({ href: `/deals/${data}`, locale: await getLocale() });
}

export default async function InvitePage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("invite");
  const viewer = await getViewer();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_deal_invite", { p_token: token });
  const invite = (data as { title: string; workshop_name: string; total_amount: number }[] | null)?.[0];

  if (!invite) return <div className="card mx-auto max-w-md text-center">{t("notFound")}</div>;
  return (
    <div className="card mx-auto max-w-md space-y-3">
      <h1 className="text-xl font-semibold">{t("title")}</h1>
      <p className="text-sm">{t("text", { workshop: invite.workshop_name })}</p>
      <div className="rounded-lg bg-neutral-50 p-3">
        <div className="font-medium">{invite.title}</div>
        <div className="text-sm text-neutral-600">{money(invite.total_amount, locale)}</div>
      </div>
      {!viewer ? (
        <Link href="/login?mode=signup&role=customer" className="btn-primary">{t("signUp")}</Link>
      ) : viewer.profile.role !== "customer" ? (
        <p className="text-sm text-red-600">{t("customersOnly")}</p>
      ) : (
        <ActionForm action={claim}>
          <input type="hidden" name="token" value={token} />
          <SubmitButton>{t("accept")}</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
