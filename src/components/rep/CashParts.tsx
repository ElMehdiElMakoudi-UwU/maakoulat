"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fmtMoney } from "@/lib/format";
import { handoverGap, moveDate, round2, type BankDeposit, type CashSeller, type Handover, type SellerExpense } from "@/lib/rep";

const dayLabel = (d: string, lang: string) => new Date(`${d}T00:00:00`).toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });

export function MoneyInput({ label, value, onChange, required }: { label: string; value: string; onChange: (v: string) => void; required?: boolean }) {
  return (
    <label className="block text-sm">{label}
      <input required={required} type="number" inputMode="decimal" step="any" min={0} value={value} onChange={(e) => onChange(e.target.value)} className="input mt-1 min-h-12 text-lg" />
    </label>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return <div className="flex items-baseline justify-between gap-3"><dt className="text-muted">{label}</dt><dd className={`shrink-0 font-medium ${tone ?? ""}`}>{value}</dd></div>;
}

/** Caisse d'un vendeur : en main, détail de la tournée, écarts des tournées clôturées. */
export function SellerCash({ s, pending = 0, spent = 0 }: { s: CashSeller; pending?: number; spent?: number }) {
  const { t, lang } = useI18n();
  const [trip, ...older] = s.trips;
  const past = (trip?.closed ? s.trips : older).filter((x) => x.closed);
  return (
    <section className="card mb-4 p-4">
      <h2 className="font-medium">{s.name}</h2>
      <div className="mt-1 text-sm text-muted">{t("cash_in_hand")}</div>
      <div className="text-3xl font-medium">{fmtMoney(trip?.balance ?? 0, lang)}</div>
      {(trip?.balance ?? 0) < 0 && <p className="text-sm text-muted">{t("cash_negative")}</p>}
      {pending > 0 && <p className="text-sm text-muted">{t("cash_incl_pending").replace("{amount}", fmtMoney(pending, lang))}</p>}
      {spent > 0 && <p className="text-sm text-muted">{t("cash_spent_pending").replace("{amount}", fmtMoney(spent, lang))}</p>}
      {trip ? (
        <dl className="mt-3 space-y-1 text-sm">
          <div className="text-muted">{t("rep_trip_of").replace("{date}", dayLabel(trip.trip_date, lang))}</div>
          {round2(trip.balance - trip.collected + trip.handed + trip.expenses) !== 0 && (
            <Row label={t("cash_carried")} value={fmtMoney(round2(trip.balance - trip.collected + trip.handed + trip.expenses), lang)} />
          )}
          <Row label={t("cash_collected")} value={fmtMoney(trip.collected, lang)} />
          <Row label={t("cash_handed")} value={`− ${fmtMoney(trip.handed, lang)}`} />
          {trip.expenses !== 0 && <Row label={t("cash_expenses")} value={`− ${fmtMoney(trip.expenses, lang)}`} />}
        </dl>
      ) : <p className="mt-2 text-sm text-muted">{t("cash_none")}</p>}
      {s.held !== 0 && <dl className="mt-3 border-t border-border pt-3 text-sm"><Row label={t("cash_held")} value={fmtMoney(s.held, lang)} tone={s.held < 0 ? "text-danger" : ""} /></dl>}
      {past.length > 0 && (
        <details className="mt-3 border-t border-border pt-3 text-sm">
          <summary className="cursor-pointer font-medium">{t("cash_past_trips")}</summary>
          <dl className="mt-2 space-y-1">
            {past.map((x) => (
              <Row key={x.trip_id} label={dayLabel(x.trip_date, lang)} tone={x.balance > 0 ? "text-danger" : ""}
                value={x.balance === 0 ? t("cash_no_gap") : x.balance > 0 ? t("cash_missing").replace("{amount}", fmtMoney(x.balance, lang)) : t("cash_extra").replace("{amount}", fmtMoney(-x.balance, lang))} />
            ))}
          </dl>
        </details>
      )}
    </section>
  );
}

/** Une remise ; avec `onConfirm`, saisie des montants comptés et écart en direct. */
export function HandoverItem({ h, expected, onConfirm, children }: {
  h: Handover;
  expected?: number;
  onConfirm?: (cash: number, cheques: number) => void | Promise<void>;
  children?: React.ReactNode;
}) {
  const { t, lang } = useI18n();
  const [cash, setCash] = useState("");
  const [cheques, setCheques] = useState("");
  const [busy, setBusy] = useState(false);
  const c = round2(parseFloat(cash)), q = h.cheques || cheques ? round2(parseFloat(cheques)) : 0;
  const done = h.status === "confirmed";
  const gap = done ? handoverGap(h) : c >= 0 && q >= 0 ? handoverGap({ ...h, got_cash: c, got_cheques: q }) : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(c >= 0 && q >= 0)) return;
    setBusy(true);
    try { await onConfirm!(c, q); } finally { setBusy(false); }
  }

  return (
    <li className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{h.seller}</span>
        <span className="text-sm text-muted">{done ? `${t("cash_received_by")} ${h.receiver ?? t("cash_owner")}` : t(`load_${h.status}`)}</span>
      </div>
      <div className="mb-1 text-sm text-muted">{moveDate(h.created_at, lang)}{h.unsent && ` · ${t("rep_pending")}`}</div>
      <dl className="space-y-1 text-sm">
        <Row label={`${t("cash_declared")} · ${t("cash_cash")}`} value={fmtMoney(h.cash, lang)} />
        {h.cheques > 0 && <Row label={`${t("cash_declared")} · ${t("cash_cheques")}`} value={fmtMoney(h.cheques, lang)} />}
        {done && <Row label={`${t("cash_counted")} · ${t("cash_cash")}`} value={fmtMoney(h.got_cash ?? 0, lang)} />}
        {done && (h.cheques > 0 || !!h.got_cheques) && <Row label={`${t("cash_counted")} · ${t("cash_cheques")}`} value={fmtMoney(h.got_cheques ?? 0, lang)} />}
        {!done && expected !== undefined && <Row label={t("cash_expected")} value={fmtMoney(expected, lang)} />}
      </dl>
      {onConfirm && h.status === "pending" && (
        <form onSubmit={submit} className="mt-3 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <MoneyInput required label={t("cash_counted_cash")} value={cash} onChange={setCash} />
            <MoneyInput required={h.cheques > 0} label={t("cash_counted_cheques")} value={cheques} onChange={setCheques} />
          </div>
          <GapLine gap={gap} />
          <button disabled={busy} className="btn btn-primary min-h-12 w-full">{t("cash_confirm")}</button>
        </form>
      )}
      {done && <GapLine gap={gap} />}
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </li>
  );
}

function GapLine({ gap }: { gap: number | null }) {
  const { t, lang } = useI18n();
  if (gap === null) return null;
  return (
    <p aria-live="polite" className={`mt-1 text-sm font-medium ${gap < 0 ? "text-danger" : ""}`}>
      {gap === 0 ? t("cash_no_gap") : `${t("cash_gap")} : ${gap > 0 ? "+" : "−"} ${fmtMoney(Math.abs(gap), lang)}`}
    </p>
  );
}

export function DepositItem({ d, children }: { d: BankDeposit; children?: React.ReactNode }) {
  const { t, lang } = useI18n();
  return (
    <li className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{dayLabel(d.day, lang)}</span>
        <span className={`font-medium ${d.cancelled ? "line-through" : ""}`}>{fmtMoney(d.parts.reduce((s, p) => s + p.amount, 0), lang)}</span>
      </div>
      {(d.cancelled || d.unsent) && <div className="text-sm text-muted">{t(d.cancelled ? "load_cancelled" : "rep_pending")}</div>}
      <dl className="mt-1 space-y-1 text-sm">{d.parts.map((p) => <Row key={p.seller_id} label={p.seller} value={fmtMoney(p.amount, lang)} />)}</dl>
      {children && <div className="mt-3">{children}</div>}
    </li>
  );
}

export function ExpenseItem({ e, children }: { e: SellerExpense; children?: React.ReactNode }) {
  const { t, lang } = useI18n();
  return (
    <li className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <bdi className="min-w-0 font-medium">{e.label}</bdi>
        <span className={`shrink-0 font-medium ${e.status === "refused" || e.status === "cancelled" ? "line-through" : ""}`}>{fmtMoney(e.amount, lang)}</span>
      </div>
      <div className="flex justify-between gap-3 text-sm text-muted">
        <span><bdi>{e.seller}</bdi> · <bdi>{dayLabel(e.day, lang)}</bdi>{e.unsent && ` · ${t("rep_pending")}`}</span>
        <span>{t(`expense_${e.status}`)}</span>
      </div>
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </li>
  );
}

export function CashList({ title, children }: { title: string; children: React.ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <section className="mb-4">
      <h2 className="mb-2 px-1 font-medium">{title}</h2>
      <ul className="card divide-y divide-border">{children}</ul>
    </section>
  );
}
