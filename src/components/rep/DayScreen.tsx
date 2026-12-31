"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fmtMoney, today } from "@/lib/format";
import { moveDate, saleTotal, totals, type RepClient, type RepMove, type RepOp } from "@/lib/rep";
import { discardOp } from "@/lib/repStore";
import { confirmDialog } from "@/components/Feedback";
import Icon from "@/components/Icon";
import MoveRow from "@/components/rep/MoveRow";

const localDay = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function DayScreen({ moves, clients, queue, cash }: { moves: RepMove[]; clients: RepClient[]; queue: RepOp[]; cash?: number }) {
  const { t, lang } = useI18n();
  const [day, setDay] = useState(today());
  const list = moves.filter((m) => localDay(m.made_at) === day);
  const sum = totals(list);
  const refused = queue.filter((o) => o.error);
  const name = (id: string) => clients.find((c) => c.id === id)?.name ?? "—";

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-3">
        <h1 className="text-xl font-medium">{t("rep_day")}</h1>
        <input type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value || today())} aria-label={t("date")} className="input min-h-11 w-auto" />
      </div>
      <a href="#/caisse" className="card mb-4 flex min-h-16 items-center gap-3 px-4 py-3">
        <Icon name="payments" className="text-xl" />
        <span className="flex-1"><span className="block font-medium">{t("cash_title")}</span><span className="text-sm text-muted">{t("cash_in_hand")}</span></span>
        <span className="text-xl font-medium">{cash === undefined ? "—" : fmtMoney(cash, lang)}</span>
        <Icon name="chevron_right" className="rtl:rotate-180" />
      </a>
      <dl className="card mb-4 divide-y divide-border">
        {([["rep_sold", sum.sold], ["rep_cash", sum.cash], ["rep_new_debt", sum.newDebt]] as const).map(([k, v]) => (
          <div key={k} className="flex items-baseline justify-between px-4 py-3">
            <dt className="text-muted">{t(k)}</dt>
            <dd className="text-xl font-medium">{fmtMoney(v, lang)}</dd>
          </div>
        ))}
      </dl>
      {refused.length > 0 && (
        <section className="card mb-4 p-4">
          <h2 className="font-medium text-danger">{t("rep_refused")}</h2>
          <p className="mb-2 text-sm text-muted">{t("rep_refused_hint")}</p>
          <ul className="divide-y divide-border">
            {refused.map((o) => (
              <li key={o.id} className="flex items-center gap-2 py-2">
                <span className="flex-1 text-sm">
                  <span className="block font-medium">
                    {o.type.startsWith("cash") ? t("cash_title") : o.type.startsWith("load") ? t("load_request") : <>{name(o.client_id)} · {t(o.type === "sale" ? "rep_sale" : o.type === "payment" ? "rep_payment" : o.type === "opening" ? "rep_opening" : "nav_clients")}</>}
                    {o.type === "sale" && ` ${fmtMoney(saleTotal(o.lines), lang)}`}{"amount" in o && ` ${fmtMoney(o.amount, lang)}`}
                  </span>
                  <span className="text-muted">{moveDate(o.made_at, lang)} · {t(`rep_err_${o.error}`)}</span>
                </span>
                <button onClick={async () => { if (await confirmDialog(t("rep_discard_confirm"))) discardOp(o.id); }} aria-label={t("delete")} className="icon-btn h-11 w-11 text-danger"><Icon name="delete" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {list.length === 0 ? <p className="card p-6 text-center text-muted">{t("rep_no_moves")}</p>
        : <ul className="card divide-y divide-border">{list.map((m) => <MoveRow key={m.id} move={m} clientName={name(m.client_id)} />)}</ul>}
    </>
  );
}
