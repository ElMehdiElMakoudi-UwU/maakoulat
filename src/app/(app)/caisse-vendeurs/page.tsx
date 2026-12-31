"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import type { CashState } from "@/lib/rep";
import Icon from "@/components/Icon";
import Loading from "@/components/Loading";
import { confirmDialog, notify } from "@/components/Feedback";
import { CashList, DepositItem, ExpenseItem, HandoverItem, SellerCash } from "@/components/rep/CashParts";

/** Argent des vendeurs par tournée : en main, remises, versements à la banque et écarts. */
export default function CaisseVendeursPage() {
  const { t } = useI18n();
  const supabase = useMemo(() => createClient(), []);
  const [state, setState] = useState<CashState | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("cash_state");
    if (error) return setError(error.code === "PGRST202" ? t("cash_run_migration") : error.message);
    setError("");
    setState(data as CashState);
  }, [supabase, t]);

  useEffect(() => {
    void load();
    addEventListener("focus", load); // une remise a pu être déclarée entre-temps
    return () => removeEventListener("focus", load);
  }, [load]);

  async function run(fn: string, args: Record<string, unknown>, done: string) {
    const { error } = await supabase.rpc(fn, args);
    notify(error ? (error.message === "already_decided" ? t("rep_err_already_decided") : error.message) : t(done));
    await load();
  }
  const cancel = async (id: string) => { if (await confirmDialog(t("cash_undo_confirm"))) await run("cancel_cash", { p_id: id }, "load_cancelled"); };
  const undo = (id: string) => <button onClick={() => cancel(id)} className="btn btn-outline btn-sm">{t("cash_undo")}</button>;

  return (
    <>
      <div className="mb-4">
        <h1 className="page-title">{t("nav_seller_cash")}</h1>
        <p className="text-sm text-muted">{t("cash_page_hint")}</p>
      </div>
      {error && <p className="card mb-4 p-4">{error}</p>}
      {!state ? !error && <Loading /> : (
        <>
          <CashList title={t("cash_to_confirm")}>
            {state.handovers.filter((h) => h.status === "pending").map((h) => (
              <HandoverItem key={h.id} h={h} expected={state.sellers.find((s) => s.id === h.seller_id)?.trips[0]?.balance}
                onConfirm={(cash, cheques) => run("confirm_handover", { p_id: h.id, p_cash: cash, p_cheques: cheques }, "cash_confirmed")} />
            ))}
          </CashList>
          <CashList title={t("expense_to_approve")}>
            {state.expenses.filter((x) => x.status === "pending").map((x) => (
              <ExpenseItem key={x.id} e={x}>
                <button onClick={() => run("decide_expense", { p_id: x.id, p_ok: true }, "expense_approved")} className="btn btn-primary btn-sm"><Icon name="check" /> {t("expense_approve")}</button>
                <button onClick={() => run("decide_expense", { p_id: x.id, p_ok: false }, "expense_refused")} className="btn btn-outline btn-sm">{t("load_refuse")}</button>
              </ExpenseItem>
            ))}
          </CashList>
          <div className="grid items-start gap-x-4 md:grid-cols-2">
            {state.sellers.map((s) => <SellerCash key={s.id} s={s} pending={state.handovers.filter((h) => h.status === "pending" && h.seller_id === s.id).reduce((x, h) => x + h.cash + h.cheques, 0)}
              spent={state.expenses.filter((x) => x.status === "pending" && x.seller_id === s.id).reduce((n, x) => n + x.amount, 0)} />)}
            <CashList title={t("cash_handovers")}>
              {state.handovers.filter((h) => h.status !== "pending").map((h) => <HandoverItem key={h.id} h={h}>{h.status === "confirmed" && undo(h.id)}</HandoverItem>)}
            </CashList>
            <CashList title={t("expense_list")}>
              {state.expenses.filter((x) => x.status !== "pending").map((x) => <ExpenseItem key={x.id} e={x}>{x.status === "approved" && undo(x.id)}</ExpenseItem>)}
            </CashList>
            <CashList title={t("cash_deposits")}>
              {state.deposits.map((d) => <DepositItem key={d.id} d={d}>{!d.cancelled && undo(d.id)}</DepositItem>)}
            </CashList>
          </div>
        </>
      )}
    </>
  );
}
