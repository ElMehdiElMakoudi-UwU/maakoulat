"use client";

import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { today } from "@/lib/format";
import { applyCash, round2, type RepOp, type RepSnapshot } from "@/lib/rep";
import { addOps } from "@/lib/repStore";
import { confirmDialog, notify } from "@/components/Feedback";
import { BackLink } from "@/components/rep/ClientScreen";
import { CashList, ExpenseItem, MoneyInput } from "@/components/rep/CashParts";

/** Dépenses du vendeur : soustraites de sa caisse une fois validées par le propriétaire. */
export default function ExpensesScreen({ snapshot, queue }: { snapshot: RepSnapshot; queue: RepOp[] }) {
  const { t } = useI18n();
  const cash = useMemo(() => applyCash(snapshot, queue), [snapshot, queue]);
  const [day, setDay] = useState(today());
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  if (!cash) return <><BackLink href="#/caisse">{t("expense_title")}</BackLink><p className="card p-6 text-center text-muted">{t("cash_unavailable")}</p></>;

  const send = (op: Parameters<typeof addOps>[0], done: string) => {
    try { addOps(op); } catch { notify(t("rep_not_saved")); return false; }
    notify(t(done));
    return true;
  };
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = round2(parseFloat(amount));
    if (!(v > 0) || !label.trim()) return;
    if (send({ type: "cash_expense", client_id: "", day, label: label.trim(), amount: v }, "expense_saved")) { setLabel(""); setAmount(""); }
  }

  return (
    <>
      <BackLink href="#/caisse">{t("expense_title")}</BackLink>
      <form onSubmit={submit} className="card mb-4 space-y-3 p-4">
        <label className="block text-sm">{t("expense_label")}
          <input required value={label} onChange={(e) => setLabel(e.target.value)} className="input mt-1 min-h-12" />
        </label>
        <div className="flex flex-wrap gap-2">
          {["expense_fuel", "expense_toll", "expense_meal", "expense_repair"].map((k) => (
            <button key={k} type="button" onClick={() => setLabel(t(k))} aria-pressed={label === t(k)} className="chip min-h-11">{t(k)}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <MoneyInput required label={t("expense_amount")} value={amount} onChange={setAmount} />
          <label className="block text-sm">{t("date")}
            <input required type="date" max={today()} value={day} onChange={(e) => setDay(e.target.value)} className="input mt-1 min-h-12" />
          </label>
        </div>
        <button className="btn btn-primary min-h-12 w-full">{t("save")}</button>
        <p className="text-sm text-muted">{t("expense_rule")}</p>
      </form>
      <CashList title={t("expense_list")}>
        {cash.expenses.map((x) => (
          <ExpenseItem key={x.id} e={x}>
            {x.status === "pending" && (
              <button className="btn btn-outline min-h-11" onClick={async () => { if (await confirmDialog(t("expense_cancel_confirm"))) send({ type: "cash_cancel", client_id: "", request_id: x.id }, "load_cancelled"); }}>{t("cancel")}</button>
            )}
          </ExpenseItem>
        ))}
      </CashList>
    </>
  );
}
