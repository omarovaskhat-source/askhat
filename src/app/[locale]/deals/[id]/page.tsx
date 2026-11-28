import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireViewer } from "@/lib/auth";
import { siteUrl } from "@/lib/site";
import { createClient } from "@/lib/supabase/server";
import { dateTime, money } from "@/lib/format";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge, dealTone } from "@/components/ui";
import { FileSignature, Hourglass, Landmark } from "lucide-react";
import { Link } from "@/i18n/navigation";
import type {
  Act, Attachment, Deal, Dispute, EscrowTx, Message, PlatformSettings, Profile, Stage, StageEvent, Workshop,
} from "@/lib/types";
import { StageCard } from "./stage-card";
import { StageEditor } from "./stage-editor";
import { ChatComposer } from "@/components/chat-composer";
import { Gantt } from "@/components/gantt";
import { planSchedule } from "@/lib/schedule";
import { PhotoPicker } from "@/components/photo-picker";
import {
  cancelDeal, fundDeal, fundBalance, leaveReview, proposeExtra, signDeal, updateDealTerms, sendChatText, sendChatMedia,
} from "./actions";

export default async function DealPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const { profile: me } = await requireViewer();
  const supabase = await createClient();
  const t = await getTranslations("deal");
  const ts = await getTranslations("dealStatus");

  const { data: dealRow } = await supabase.from("deals").select("*, workshops(*)").eq("id", id).maybeSingle();
  if (!dealRow) notFound();
  const deal = dealRow as Deal & { workshops: Workshop };
  const workshop = deal.workshops;

  const [stagesRes, attRes, eventsRes, msgRes, dispRes, actsRes, txRes, settingsRes, reviewsRes] = await Promise.all([
    supabase.from("deal_stages").select("*").eq("deal_id", id).order("position"),
    supabase.from("stage_attachments").select("*").eq("deal_id", id).order("created_at"),
    supabase.from("stage_events").select("*").eq("deal_id", id).order("created_at", { ascending: false }),
    supabase.from("messages").select("*").eq("deal_id", id).order("created_at"),
    supabase.from("disputes").select("*").eq("deal_id", id).order("created_at"),
    supabase.from("acceptance_acts").select("*").eq("deal_id", id).order("signed_at"),
    supabase.from("escrow_transactions").select("*").eq("deal_id", id).order("created_at"),
    supabase.from("platform_settings").select("*").single(),
    supabase.from("reviews").select("author_id").eq("deal_id", id),
  ]);
  const stages = (stagesRes.data ?? []) as Stage[];
  const attachments = (attRes.data ?? []) as Attachment[];
  const events = (eventsRes.data ?? []) as StageEvent[];
  const messages = (msgRes.data ?? []) as Message[];
  const disputes = (dispRes.data ?? []) as Dispute[];
  const acts = (actsRes.data ?? []) as Act[];
  const txs = (txRes.data ?? []) as EscrowTx[];
  const settings = settingsRes.data as PlatformSettings;
  const reviewed = (reviewsRes.data ?? []).some((r) => r.author_id === me.id);

  const stageIds = stages.map((s) => s.id);
  const { data: depsData } = stageIds.length
    ? await supabase.from("stage_dependencies").select("*").in("stage_id", stageIds)
    : { data: [] };
  const deps = (depsData ?? []) as { stage_id: string; depends_on_stage_id: string }[];

  const peopleIds = [deal.customer_id, workshop.owner_id, ...disputes.map((d) => d.expert_id)].filter(Boolean) as string[];
  const { data: peopleData } = await supabase.from("profiles").select("id, full_name, phone, role").in("id", peopleIds);
  const people = new Map(((peopleData ?? []) as Pick<Profile, "id" | "full_name" | "phone" | "role">[]).map((p) => [p.id, p]));

  const paths = [...attachments.map((a) => a.storage_path), ...messages.filter((m) => m.attachment_path).map((m) => m.attachment_path!)];
  const { data: signed } = paths.length
    ? await supabase.storage.from("deal-files").createSignedUrls(paths, 3600)
    : { data: [] };
  const urls = new Map((signed ?? []).map((s) => [s.path, s.signedUrl]));

  const nameOf = (uid: string | null) => (uid ? people.get(uid)?.full_name ?? "—" : t("system"));
  const isCustomer = deal.customer_id === me.id;
  const isContractor = workshop.owner_id === me.id;
  const isParty = isCustomer || isContractor;
  const isAdmin = me.role === "admin";
  const editable = isParty && (deal.status === "draft" || deal.status === "pending_signature");
  // a staff test account can be both sides: the selected role decides which signature is "mine"
  const signsAsContractor = isContractor && (!isCustomer || me.role === "contractor");
  const mySignedVersion = signsAsContractor ? deal.contractor_signed_version : isCustomer ? deal.customer_signed_version : null;

  const regularTotal = stages.filter((s) => s.kind === "regular").reduce((a, s) => a + Number(s.amount), 0);
  // the customer pays per the contract: prepay_percent after signing, the remainder in one payment
  const contractTotal = stages.filter((s) => s.kind === "regular" && !s.pre_contract).reduce((a, s) => a + Number(s.amount), 0);
  const prepay = deal.prepay_percent ?? 100;
  const feePct = Number(deal.customer_fee_percent ?? settings.customer_fee_percent);
  const prepayAmount = Math.round((contractTotal * prepay) / 100);
  const prepayFee = deal.fee_waived ? 0 : Math.round(prepayAmount * feePct) / 100;
  const balance = Math.max(contractTotal - Number(deal.deposited_amount ?? 0), 0);
  const balanceFee = deal.fee_waived ? 0 : Math.round(balance * feePct) / 100;
  const balanceNeeded = deal.status === "active" && balance > 0 && stages.some((x) => x.kind === "regular" && !x.pre_contract && !x.is_funded && !x.closed_at);
  const preStages = stages.filter((s) => s.pre_contract).sort((a, b) => a.position - b.position);
  const measure = preStages[0];
  const design = preStages[1];
  const openPre = preStages.find((s) => !s.closed_at);
  const measureDone = !openPre;
  const contractorName = nameOf(workshop.owner_id);
  const customerName = deal.customer_id ? nameOf(deal.customer_id) : t("noCustomerYet");
  const phase =
    deal.status === "cancelled" ? -1
    : !deal.customer_id ? 0
    : measure && !measure.closed_at ? 1
    : design && !design.closed_at ? 2
    : deal.status === "draft" || deal.status === "pending_signature" ? 3
    : deal.status === "awaiting_funding" ? 4
    : deal.status === "active" ? 5 : 6;
  const waiting = (() => {
    if (phase === 0) return t("wait.customerJoin");
    if (phase === 1 && measure) {
      if (measure.status === "draft") return t("wait.measureStart", { name: `${workshop.name} (${contractorName})` });
      if (measure.status === "in_progress") return t("wait.measureSubmit", { name: `${workshop.name} (${contractorName})` });
      if (measure.status === "submitted") return t("wait.measureAccept", { name: customerName });
    }
    if (phase === 2 && design) {
      if (design.status === "draft") return t("wait.designStart", { name: `${workshop.name} (${contractorName})` });
      if (design.status === "in_progress") return t("wait.designWork", { name: `${workshop.name} (${contractorName})` });
      if (design.status === "submitted") return t("wait.designAccept", { name: customerName });
    }
    const unpriced = stages.some((x) => x.kind === "regular" && !x.pre_contract && Number(x.amount) <= 0);
    if (phase === 3 && unpriced) return t("wait.pricing", { name: `${workshop.name} (${contractorName})` });
    if (phase === 3) {
      const c = deal.customer_signed_version === deal.version;
      const w = deal.contractor_signed_version === deal.version;
      if (!c && !w) return t("wait.bothSign");
      if (!w) return t("wait.sign", { name: `${workshop.name} (${contractorName})` });
      if (!c) return t("wait.sign", { name: customerName });
    }
    if (phase === 4) return t("wait.payment", { name: customerName, percent: prepay });
    return null;
  })();
  const countable = stages.filter((x) => x.kind === "regular" || x.is_funded);
  const closedCount = countable.filter((x) => x.closed_at).length;
  const funded = stages.filter((x) => x.is_funded).reduce((a, x) => a + Number(x.amount), 0);
  const heldStageIds = new Set(txs.filter((x) => x.status === "held" && x.stage_id).map((x) => x.stage_id!));
  const paid = acts.filter((a) => !heldStageIds.has(a.stage_id)).reduce((a, x) => a + Number(x.amount), 0);
  const heldForFinal = acts.filter((a) => heldStageIds.has(a.stage_id)).reduce((a, x) => a + Number(x.amount), 0);
  const refunded = txs.filter((x) => x.type === "refund").reduce((a, x) => a + Number(x.amount), 0);
  const held = Math.max(funded - paid - refunded - heldForFinal, 0);
  const pct = (v: number) => (funded > 0 ? `${(100 * v) / funded}%` : "0%");
  const site = await siteUrl();
  const schedule = planSchedule(stages.filter((x) => x.kind === "regular" || x.is_funded), deps, deal.created_at);

  return (
    <div className="space-y-6">
      {/* ------------------------------------------------ header */}
      <div className="card space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold sm:text-3xl">{deal.title}</h1>
            <div className="mt-1 text-sm text-muted">
              {workshop.name} · {t("customer")}: {deal.customer_id ? nameOf(deal.customer_id) : t("noCustomerYet")}
            </div>
          </div>
          <Badge tone={dealTone[deal.status]}>{ts(deal.status)}</Badge>
        </div>
        {phase >= 0 && (
          <ol className="grid grid-cols-4 gap-1.5 sm:grid-cols-7" aria-label={t("flow.title")}>
            {(["request", "measure", "design", "agree", "advance", "work", "done"] as const).map((k, i) => (
              <li key={k} className={`rounded-lg px-2 py-1.5 text-center text-xs font-semibold ${
                i < phase ? "bg-brand-600 text-white" : i === phase ? "bg-wood-100 text-wood-700 ring-1 ring-wood-300" : "bg-paper text-muted ring-1 ring-line"
              }`}>
                {i + 1}. {t(`flow.${k}`)}
              </li>
            ))}
          </ol>
        )}
        {waiting && (
          <p className="flex items-center gap-2 rounded-xl bg-wood-50 p-3 text-sm font-medium text-wood-700 ring-1 ring-wood-100">
            <Hourglass className="h-4 w-4 shrink-0" aria-hidden="true" /> {waiting}
          </p>
        )}
        {deal.description && <p className="whitespace-pre-line text-sm">{deal.description}</p>}
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-muted">{t("total")}</dt><dd className="font-semibold">{Number(deal.total_amount) > 0 ? money(deal.total_amount, locale) : <span className="font-normal text-wood-700">{t("priceLater")}</span>}</dd></div>
          <div>
            <dt className="text-muted">{t("customerFee")}</dt>
            <dd>{deal.fee_waived ? t("feeWaived") : `${deal.customer_fee_percent ?? settings.customer_fee_percent}%`}</dd>
          </div>
          <div>
            <dt className="text-muted">{t("contractorFee")}</dt>
            <dd>{deal.fee_waived ? t("feeWaived") : `${deal.contractor_fee_percent ?? settings.contractor_fee_percent}%`}</dd>
          </div>
          <div><dt className="text-muted">{t("version")}</dt><dd>v{deal.version}</dd></div>
        </dl>
        {funded > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold">{t("progress", { done: closedCount, total: countable.length })}</span>
              <span className="text-muted">{money(funded, locale)}</span>
            </div>
            <div className="flex h-3 overflow-hidden rounded-full bg-paper ring-1 ring-line" aria-hidden="true">
              <div className="bg-brand-600" style={{ width: pct(paid) }} />
              <div className="bg-wood-500" style={{ width: pct(heldForFinal) }} />
              <div className="bg-wood-300" style={{ width: pct(refunded) }} />
              <div className="bg-brand-200" style={{ width: pct(held) }} />
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-brand-600" />{t("barPaid")}: <b className="text-ink">{money(paid, locale)}</b></span>
              <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-brand-200" />{t("barHeld")}: <b className="text-ink">{money(held, locale)}</b></span>
              {heldForFinal > 0 && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-wood-500" />{t("barHeldFinal")}: <b className="text-ink">{money(heldForFinal, locale)}</b></span>}
              {refunded > 0 && <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-wood-300" />{t("barRefunded")}: <b className="text-ink">{money(refunded, locale)}</b></span>}
            </div>
          </div>
        )}
        <p className="flex items-center gap-2 rounded-xl bg-brand-50 p-3 text-xs text-brand-700">
          <Landmark className="h-4 w-4 shrink-0" aria-hidden="true" />
          {t("bankNote", { bank: settings.bank_partner_name })}
        </p>

        {/* invite link for contractor-created drafts */}
        {isContractor && !deal.customer_id && (
          <div className="rounded-lg border border-dashed border-line p-3 text-sm">
            <div className="font-medium">{t("inviteTitle")}</div>
            <code className="mt-1 block break-all text-xs">{`${site}/${locale}/invite/${deal.invite_token}`}</code>
          </div>
        )}

        {/* signing */}
        {(deal.status === "draft" || deal.status === "pending_signature") && (
          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3 text-sm">
            <span>
              {t("signCustomer")} ({customerName}): {deal.customer_signed_version === deal.version ? "✓" : "—"}
            </span>
            <span>
              {t("signContractor")} ({workshop.name}): {deal.contractor_signed_version === deal.version ? "✓" : "—"}
            </span>
            <Link href={`/deals/${deal.id}/contract`} className="link inline-flex items-center gap-1"><FileSignature className="h-4 w-4" aria-hidden="true" />{t("openContract", { version: deal.version })}</Link>
            {!measureDone && <span className="text-xs font-medium text-wood-700">{t("signAfterMeasure")}</span>}
            {measureDone && isParty && mySignedVersion !== deal.version && (
              <ActionForm action={signDeal}>
                <input type="hidden" name="deal_id" value={deal.id} />
                <input type="hidden" name="version" value={deal.version} />
                <SubmitButton confirm={t("signConfirm")}>{t("signContract", { version: deal.version })}</SubmitButton>
              </ActionForm>
            )}
            <span className="text-xs text-muted">{t("signHint")}</span>
          </div>
        )}

        {!["draft", "pending_signature"].includes(deal.status) && (
          <Link href={`/deals/${deal.id}/contract`} className="link inline-flex items-center gap-1 text-sm"><FileSignature className="h-4 w-4" aria-hidden="true" />{t("openSignedContract")}</Link>
        )}

        {/* payment per the contract */}
        {deal.status === "awaiting_funding" && (
          <div className="border-t border-line pt-3 text-sm">
            {isCustomer ? (
              <ActionForm action={fundDeal} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="deal_id" value={deal.id} />
                <span>{t("payContract", { percent: prepay, amount: money(prepayAmount, locale), fee: money(prepayFee, locale), total: money(prepayAmount + prepayFee, locale) })}</span>
                <SubmitButton>{t("payMock")}</SubmitButton>
              </ActionForm>
            ) : (
              <span>{t("waitingFunding")}</span>
            )}
          </div>
        )}
        {balanceNeeded && (
          <div className="rounded-xl bg-wood-50 p-3 text-sm ring-1 ring-wood-100">
            {isCustomer ? (
              <ActionForm action={fundBalance} className="flex flex-wrap items-center gap-3">
                <input type="hidden" name="deal_id" value={deal.id} />
                <span className="font-medium">{t("payBalance", { amount: money(balance, locale), fee: money(balanceFee, locale), total: money(balance + balanceFee, locale) })}</span>
                <SubmitButton>{t("payMock")}</SubmitButton>
              </ActionForm>
            ) : (
              <span className="font-medium text-wood-700">{t("waitBalance", { amount: money(balance, locale) })}</span>
            )}
          </div>
        )}

        {/* cancel */}
        {((isParty && ["draft", "pending_signature", "awaiting_funding"].includes(deal.status)) ||
          (isAdmin && deal.status === "active")) && (
          <details className="text-sm">
            <summary className="cursor-pointer text-red-600">{t("cancel")}</summary>
            <ActionForm action={cancelDeal} className="mt-2 flex flex-wrap gap-2">
              <input type="hidden" name="deal_id" value={deal.id} />
              <input name="reason" className="input max-w-sm" placeholder={t("cancelReason")} />
              <SubmitButton variant="danger" confirm={t("cancelConfirm")}>{t("cancel")}</SubmitButton>
            </ActionForm>
          </details>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* ------------------------------------------------ stages */}
        <section className="space-y-3 lg:col-span-2">
          <Gantt
            stages={stages.filter((x) => x.kind === "regular" || x.is_funded).sort((a, b) => a.position - b.position)}
            plan={schedule.plan}
            rangeStart={schedule.rangeStart}
            finalDeadline={schedule.finalDeadline}
            today={schedule.today}
            locale={locale}
          />
          <h2 className="text-lg font-semibold">{t("stages")}</h2>

          {editable && (
            <details className="card">
              <summary className="cursor-pointer text-sm font-medium">{t("editContractTerms")}</summary>
              <ActionForm action={updateDealTerms} className="mt-3 space-y-3">
                <input type="hidden" name="deal_id" value={deal.id} />
                <input name="title" defaultValue={deal.title} className="input" required />
                <textarea name="description" defaultValue={deal.description ?? ""} rows={3} className="input" />
                <input name="address" defaultValue={deal.address ?? ""} className="input" placeholder={t("address")} />
                <label className="block">
                  <span className="label">{t("prepayPercent")}</span>
                  <input name="prepay_percent" type="number" min={10} max={100} defaultValue={deal.prepay_percent ?? 100} className="input" />
                  <span className="mt-1 block text-xs text-muted">{t("prepayHint")}</span>
                </label>
                <label className="block">
                  <span className="label">{t("warranty")}</span>
                  <input name="warranty_months" type="number" min={0} max={120} defaultValue={deal.warranty_months ?? 12} className="input" />
                </label>
                <label className="block">
                  <span className="label">{t("specialTerms")}</span>
                  <textarea name="special_terms" rows={4} maxLength={4000} defaultValue={deal.special_terms ?? ""} className="input" placeholder={t("specialTermsPlaceholder")} />
                </label>
                <SubmitButton>{t("save")}</SubmitButton>
              </ActionForm>
            </details>
          )}

          {stages.map((s) =>
            editable && s.kind === "regular" && !s.pre_contract ? (
              <StageEditor key={s.id} deal={deal} stage={s} stages={stages} deps={deps} />
            ) : (
              <StageCard
                key={s.id}
                deal={deal}
                stage={s}
                stages={stages}
                deps={deps}
                attachments={attachments.filter((a) => a.stage_id === s.id)}
                urls={urls}
                dispute={disputes.filter((d) => d.stage_id === s.id).at(-1) ?? null}
                acts={acts.filter((a) => a.stage_id === s.id)}
                settings={settings}
                me={me}
                isCustomer={isCustomer}
                isContractor={isContractor}
                locale={locale}
                expertName={nameOf(disputes.filter((d) => d.stage_id === s.id).at(-1)?.expert_id ?? null)}
                plan={schedule.plan.get(s.id) ?? null}
                heldPayout={heldStageIds.has(s.id)}
              />
            ),
          )}
          {editable && <StageEditor deal={deal} stage={null} stages={stages} deps={deps} />}

          {deal.status === "active" && isParty && (
            <details className="card">
              <summary className="cursor-pointer text-sm font-medium">{t("proposeExtra")}</summary>
              <p className="mt-2 text-xs text-muted">{t("proposeExtraHint")}</p>
              <ActionForm action={proposeExtra} className="mt-3 space-y-3">
                <input type="hidden" name="deal_id" value={deal.id} />
                <select name="parent_stage_id" className="input">
                  <option value="">{t("noParent")}</option>
                  {stages.filter((s) => s.kind === "regular").map((s) => (
                    <option key={s.id} value={s.id}>{s.title}</option>
                  ))}
                </select>
                <input name="title" className="input" placeholder={t("stageTitle")} required />
                <textarea name="description" className="input" rows={2} placeholder={t("description")} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <input name="amount" type="number" min={1} className="input" placeholder={t("amount")} required />
                  <input name="due_date" type="date" className="input" />
                </div>
                <textarea name="criteria" className="input" rows={2} placeholder={t("criteriaPlaceholder")} />
                <SubmitButton>{t("propose")}</SubmitButton>
              </ActionForm>
            </details>
          )}

          {deal.status === "completed" && isParty && !reviewed && (
            <div className="card">
              <h3 className="mb-2 font-semibold">{t("reviewTitle")}</h3>
              <ActionForm action={leaveReview} className="space-y-3">
                <input type="hidden" name="deal_id" value={deal.id} />
                <div className="grid gap-3 sm:grid-cols-3">
                  {(["score_overall", "score_quality", "score_timing"] as const).map((k) => (
                    <label key={k} className="text-sm">
                      <span className="label">{t(k)}</span>
                      <select name={k} className="input" defaultValue="5" required={k === "score_overall"}>
                        {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{"★".repeat(n)}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                {isCustomer && (
                  <label className="block text-sm">
                    <span className="label">{t("nps")}</span>
                    <select name="nps" className="input" defaultValue="">
                      <option value="">—</option>
                      {Array.from({ length: 11 }, (_, i) => <option key={i} value={i}>{i}</option>)}
                    </select>
                  </label>
                )}
                <textarea name="comment" className="input" rows={3} placeholder={t("reviewComment")} />
                <div>
                  <span className="label">{t("reviewPhotos")}</span>
                  <PhotoPicker name="photos" prefix={`${me.id}/reviews`} label={t("reviewPhotos")} />
                </div>
                <SubmitButton>{t("sendReview")}</SubmitButton>
              </ActionForm>
            </div>
          )}
        </section>

        {/* ------------------------------------------------ sidebar */}
        <aside className="space-y-6">
          {(isParty || isAdmin) && txs.length > 0 && (
            <section className="card">
              <h2 className="mb-2 font-semibold">{t("money")}</h2>
              <ul className="space-y-1 text-sm">
                {txs.map((x) => (
                  <li key={x.id} className="flex justify-between gap-2">
                    <span>
                      {t(`tx.${x.type}`)}
                      {x.status === "held" && <span className="text-xs text-wood-700"> · {t("heldUntilFinal")}</span>}
                      {x.status === "scheduled" && (
                        <span className="text-xs text-amber-700"> · {t("scheduled", { at: dateTime(x.scheduled_at, locale) })}</span>
                      )}
                    </span>
                    <span className="font-medium">{money(x.amount, locale)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card">
            <h2 className="mb-2 font-semibold">{t("chat")}</h2>
            <ul className="mb-3 max-h-80 space-y-2 overflow-y-auto text-sm">
              {messages.map((m) => (
                <li key={m.id} className={`rounded-xl p-2.5 ${m.sender_id === me.id ? "bg-brand-50" : "bg-paper"}`}>
                  <div className="text-xs text-muted">{nameOf(m.sender_id)} · {dateTime(m.created_at, locale)}</div>
                  {m.body && <div className="whitespace-pre-line">{m.body}</div>}
                  {m.attachment_path && urls.get(m.attachment_path) && (
                    m.attachment_kind === "audio" ? (
                      <audio controls preload="none" src={urls.get(m.attachment_path)!} className="mt-1 w-full" />
                    ) : /\.(jpe?g|png|webp|gif|heic|avif)$/i.test(m.attachment_path) ? (
                      <a href={urls.get(m.attachment_path)!} target="_blank" rel="noreferrer" className="mt-1 block">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={urls.get(m.attachment_path)!} alt="" className="max-h-48 rounded-lg object-cover" />
                      </a>
                    ) : (
                      <a href={urls.get(m.attachment_path)!} target="_blank" rel="noreferrer" className="link mt-1 block text-xs">
                        {m.attachment_path.split("/").pop()}
                      </a>
                    )
                  )}
                </li>
              ))}
              {messages.length === 0 && <li className="text-muted">{t("chatEmpty")}</li>}
            </ul>
            {deal.status !== "cancelled" && (
              <ChatComposer dealId={deal.id} sendText={sendChatText} sendMedia={sendChatMedia} />
            )}
            <p className="mt-2 text-xs text-muted">{t("chatNote")}</p>
          </section>

          <section className="card">
            <h2 className="mb-2 font-semibold">{t("history")}</h2>
            <ul className="space-y-2 text-sm">
              {events.map((e) => (
                <li key={e.id}>
                  <div>
                    <span className="font-medium">{t.has(`events.${e.event}`) ? t(`events.${e.event}`) : e.event}</span>
                    {" · "}
                    {stages.find((s) => s.id === e.stage_id)?.title}
                  </div>
                  <div className="text-xs text-muted">{nameOf(e.actor_id)} · {dateTime(e.created_at, locale)}</div>
                  {e.comment && <div className="text-xs text-ink">{e.comment}</div>}
                </li>
              ))}
              {events.length === 0 && <li className="text-muted">—</li>}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
