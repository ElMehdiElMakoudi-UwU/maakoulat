"use client";

import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fmtMoney, today } from "@/lib/format";
import { applyCash, round2, type CashSeller, type RepOp, type RepSnapshot } from "@/lib/rep";
import { addOps } from "@/lib/repStore";
import { confirmDialog, notify } from "@/components/Feedback";
import Icon from "@/components/Icon";
import { BackLink } from "@/components/rep/ClientScreen";
import { CashList, DepositItem, HandoverItem, MoneyInput, SellerCash } from "@/components/rep/CashParts";

/** Caisse de la tournée : remettre son argent ; pour le responsable du dépôt, confirmer et verser à la banque. */
export default function CashScreen({ snapshot, queue }: { snapshot: RepSnapshot; queue: RepOp[] }) {
  const { t } = useI18n();
  const cash = useMemo(() => applyCash(snapshot, queue), [snapshot, queue]);
  const [form, setForm] = useState(false);
  const me = cash?.sellers.find((s) => s.id === snapshot.seller.id);
  if (!cash || !me) return <><BackLink href="#/jour">{t("cash_title")}</BackLink><p className="card p-6 text-center text-muted">{t("cash_unavailable")}</p></>;

  const send = (op: Parameters<typeof addOps>[0], done: string) => {
    try { addOps(op); } catch { return notify(t("rep_not_saved")); }
    notify(t(done));
    setForm(false);
  };
  const pending = cash.handovers.filter((h) => h.status === "pending");
  const waiting = (id: string) => round2(pending.filter((h) => h.seller_id === id).reduce((s, h) => s + h.cash + h.cheques, 0));

  return (
    <>
      <BackLink href="#/jour">{t("cash_title")}</BackLink>
      <SellerCash s={me} pending={waiting(me.id)} spent={cash.expenses.filter((x) => x.status === "pending").reduce((s, x) => s + x.amount, 0)} />
      {form ? (me.depot_manager
        ? <DepositForm sellers={cash.sellers} onCancel={() => setForm(false)} onSubmit={(day, parts) => send({ type: "cash_deposit", client_id: "", day, parts }, "cash_deposit_saved")} />
        : <HandoverForm onCancel={() => setForm(false)} onSubmit={(c, q) => send({ type: "cash_handover", client_id: "", cash: c, cheques: q }, "cash_handover_saved")} />
      ) : (
        <div className="mb-4 grid gap-2">
          <button onClick={() => setForm(true)} className="btn btn-primary min-h-12">
            <Icon name={me.depot_manager ? "account_balance" : "payments"} /> {t(me.depot_manager ? "cash_deposit" : "cash_hand_over")}
          </button>
          <a href="#/depenses" className="btn btn-tonal min-h-12"><Icon name="receipt_long" /> {t("expense_title")}</a>
        </div>
      )}
      <CashList title={t("cash_to_confirm")}>
        {pending.map((h) => me.depot_manager ? (
          <HandoverItem key={h.id} h={h} expected={cash.sellers.find((s) => s.id === h.seller_id)?.trips[0]?.balance}
            onConfirm={(c, q) => send({ type: "cash_confirm", client_id: "", request_id: h.id, cash: c, cheques: q }, "cash_confirmed")} />
        ) : (
          <HandoverItem key={h.id} h={h}>
            <button className="btn btn-outline min-h-11" onClick={async () => { if (await confirmDialog(t("cash_cancel_confirm"))) send({ type: "cash_cancel", client_id: "", request_id: h.id }, "load_cancelled"); }}>{t("cancel")}</button>
          </HandoverItem>
        ))}
      </CashList>
      {cash.sellers.filter((s) => s !== me).map((s) => <SellerCash key={s.id} s={s} pending={waiting(s.id)} />)}
      <CashList title={t("cash_deposits")}>{cash.deposits.map((d) => <DepositItem key={d.id} d={d} />)}</CashList>
      <CashList title={t("cash_handovers")}>{cash.handovers.filter((h) => h.status !== "pending").map((h) => <HandoverItem key={h.id} h={h} />)}</CashList>
    </>
  );
}

function HandoverForm({ onSubmit, onCancel }: { onSubmit: (cash: number, cheques: number) => void; onCancel: () => void }) {
  const { t, lang } = useI18n();
  const [cash, setCash] = useState("");
  const [cheques, setCheques] = useState("");
  const c = round2(parseFloat(cash) || 0), q = round2(parseFloat(cheques) || 0);
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (c + q > 0) onSubmit(c, q); }} className="card mb-4 space-y-3 p-4">
      <h2 className="font-medium">{t("cash_hand_over")}</h2>
      <MoneyInput label={t("cash_cash_dh")} value={cash} onChange={setCash} />
      <MoneyInput label={t("cash_cheques_dh")} value={cheques} onChange={setCheques} />
      <Actions label={`${t("cash_declare")} · ${fmtMoney(round2(c + q), lang)}`} disabled={!(c + q > 0)} onCancel={onCancel} />
    </form>
  );
}

function DepositForm({ sellers, onSubmit, onCancel }: { sellers: CashSeller[]; onSubmit: (day: string, parts: { seller_id: string; amount: number }[]) => void; onCancel: () => void }) {
  const { t, lang } = useI18n();
  const [day, setDay] = useState(today());
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const rows = sellers.map((s) => ({ s, amount: round2(parseFloat(amounts[s.id] ?? "") || 0), has: s.depot_manager ? s.trips[0]?.balance ?? 0 : s.held }));
  const total = round2(rows.reduce((x, r) => x + r.amount, 0));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const over = rows.filter((r) => r.amount > r.has);
    if (over.length && !(await confirmDialog(t("cash_over").replace("{list}", over.map((r) => `${r.s.name} (${fmtMoney(r.has, lang)})`).join(", "))))) return;
    onSubmit(day, rows.filter((r) => r.amount > 0).map((r) => ({ seller_id: r.s.id, amount: r.amount })));
  }

  return (
    <form onSubmit={submit} className="card mb-4 space-y-3 p-4">
      <h2 className="font-medium">{t("cash_deposit")}</h2>
      <label className="block text-sm">{t("date")}
        <input required type="date" max={today()} value={day} onChange={(e) => setDay(e.target.value)} className="input mt-1 min-h-12" />
      </label>
      {rows.map(({ s, has }) => (
        <div key={s.id}>
          <MoneyInput label={t(s.depot_manager ? "cash_mine" : "cash_of").replace("{name}", s.name)} value={amounts[s.id] ?? ""} onChange={(v) => setAmounts((a) => ({ ...a, [s.id]: v }))} />
          <p className="mt-1 text-sm text-muted">{t("cash_available")} : {fmtMoney(has, lang)}</p>
        </div>
      ))}
      <Actions label={`${t("save")} · ${fmtMoney(total, lang)}`} disabled={!(total > 0)} onCancel={onCancel} />
    </form>
  );
}

function Actions({ label, disabled, onCancel }: { label: string; disabled: boolean; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex gap-2">
      <button disabled={disabled} className="btn btn-primary min-h-12 flex-1">{label}</button>
      <button type="button" onClick={onCancel} className="btn btn-text min-h-12">{t("cancel")}</button>
    </div>
  );
}
