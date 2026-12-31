"use client";

import { useI18n } from "@/lib/i18n";
import { fmtMoney, fmtNum } from "@/lib/format";
import { moveDate, type RepMove } from "@/lib/rep";
import Icon from "@/components/Icon";

/** Une vente (détail à l'ouverture) ou un paiement. */
export default function MoveRow({ move: m, clientName }: { move: RepMove; clientName?: string }) {
  const { t, lang } = useI18n();
  const head = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{clientName ?? t(m.type === "sale" ? "rep_sale" : "rep_payment")}</span>
        <span className="block text-sm text-muted">
          {clientName && `${t(m.type === "sale" ? "rep_sale" : "rep_payment")} · `}{moveDate(m.made_at, lang)}
          {m.pending && <> · <Icon name="schedule" /> {t("rep_pending")}</>}
        </span>
      </span>
      <span className="text-end">
        <span className={`block font-medium ${m.type === "payment" ? "text-success" : ""}`}>{m.type === "payment" ? "− " : ""}{fmtMoney(m.type === "sale" ? m.total : m.paid, lang)}</span>
        {m.type === "sale" && m.paid < m.total && <span className="block text-sm text-muted">{t("rep_rest")} {fmtMoney(m.total - m.paid, lang)}</span>}
      </span>
    </>
  );
  if (!m.lines) return <li className="flex items-center gap-3 px-4 py-3">{head}</li>;
  return (
    <li>
      <details>
        <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3">{head}</summary>
        <ul className="px-4 pb-3 text-sm text-muted">
          {m.lines.map((l, i) => (
            <li key={i} className="flex justify-between gap-3 py-0.5">
              <span>{l.name}</span>
              <span className="whitespace-nowrap">{fmtNum(l.quantity, lang)} × {fmtMoney(l.unit_price, lang)}</span>
            </li>
          ))}
          <li><a href={`#/recu/${m.id}`} className="btn btn-outline btn-sm mt-2"><Icon name="receipt_long" /> {t("rep_receipt")}</a></li>
        </ul>
      </details>
    </li>
  );
}
