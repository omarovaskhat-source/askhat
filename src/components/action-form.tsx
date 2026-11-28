"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useTranslations } from "next-intl";
import type { ActionState } from "@/lib/actions";

// literal class names so Tailwind generates them
const VARIANT = { primary: "btn-primary", secondary: "btn-secondary", danger: "btn-danger" } as const;

export function SubmitButton({
  children,
  variant = "primary",
  confirm,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "danger";
  confirm?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className={VARIANT[variant]}
      onClick={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {pending ? "…" : children}
    </button>
  );
}

/** Form bound to a server action returning ActionState; shows translated errors. */
export function ActionForm({
  action,
  children,
  className,
  successText,
}: {
  action: (state: ActionState, formData: FormData) => Promise<ActionState>;
  children: ReactNode;
  className?: string;
  successText?: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  const t = useTranslations("errors");
  return (
    <form action={formAction} className={className}>
      {children}
      {state?.error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {t.has(state.error) ? t(state.error) : t("unknown")}
        </p>
      )}
      {state?.ok && successText && <p className="mt-2 text-sm text-emerald-700">{successText}</p>}
    </form>
  );
}
