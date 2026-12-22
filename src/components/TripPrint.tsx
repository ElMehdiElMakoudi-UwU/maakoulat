"use client";

import { COMPANY } from "@/lib/company";
import { useI18n } from "@/lib/i18n";
import { fmtMoney, fmtNum } from "@/lib/format";
import { cashAmount, type TripCash } from "@/lib/trips";

export interface PrintRow {
  id: string;
  name: string;
  category: string;
  price: number;
  inCar: number;
  moves: number[]; // une quantité signée par colonne
  dep: number;
  back: number | null;
  sold: number | null;
  total: number;
}

/**
 * Fiche imprimable d'une tournée (impression navigateur -> « Enregistrer en PDF »,
 * qui gère les noms arabes, contrairement à jsPDF sans police arabe).
 * - « sortie » : ce que le vendeur emporte (stock départ), avec des colonnes vides à remplir
 *   (complément pris au dépôt pendant la tournée, retour, vendu).
 * - « calcul » : la fiche complète, vendu, CA et caisse.
 */
export default function TripPrint(props: {
  mode: "sortie" | "calcul";
  seller: string;
  date: string;
  columns: { label: string; sign: number }[];
  rows: PrintRow[];
  cash: TripCash[];
  salesTotal: number;
  previousCredit: number;
  remaining: number;
}) {
  const { t, lang } = useI18n();
  const { mode, columns, cash } = props;
  const rows = props.rows.filter((r) => (mode === "sortie" ? r.dep !== 0 : r.dep !== 0 || r.back !== null || r.inCar !== 0));
  const byCat = new Map<string, PrintRow[]>();
  for (const r of rows) byCat.set(r.category, [...(byCat.get(r.category) ?? []), r]);
  const span = mode === "sortie" ? 7 : columns.length + 7;
  const n = (v: number | null) => (v ? fmtNum(v, lang) : "");
  const stockValue = rows.reduce((s, r) => s + r.dep * r.price, 0);
  const th = "border border-gray-400 px-1.5 py-1";
  const td = "border border-gray-300 px-1.5 py-0.5";

  return (
    <div className="hidden text-[11px] text-black print:block">
      <div className="mb-3 flex items-center justify-between border-b-2 border-black pb-2">
        <div>
          <div className="text-base font-bold">{COMPANY.name}</div>
          <div className="text-lg font-bold">{mode === "sortie" ? t("trip_sheet_out") : t("trip_sheet_calc")}</div>
        </div>
        <div className="text-end text-sm">
          <div>{t("seller")} : <b>{props.seller}</b></div>
          <div>{t("date")} : <b>{props.date}</b></div>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={COMPANY.logoPath} alt="" className="h-12 w-auto" />
      </div>

      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-gray-100">
            <th className={`${th} text-start`}>{t("product")}</th>
            <th className={th}>{t("trip_price")}</th>
            {mode === "sortie" ? (
              <>
                <th className={th}>{t("trip_departure")}</th>
                <th className={th}>{t("trip_value")}</th>
                <th className={th}>{t("trip_refill")}</th>
                <th className={th}>{t("trip_returned")}</th>
                <th className={th}>{t("trip_sold")}</th>
              </>
            ) : (
              <>
                <th className={th}>{t("trip_in_car")}</th>
                {columns.map((c, i) => <th key={i} className={th}>{c.sign < 0 ? "−" : "+"} {c.label}</th>)}
                <th className={th}>{t("trip_departure")}</th>
                <th className={th}>{t("trip_returned")}</th>
                <th className={th}>{t("trip_sold")}</th>
                <th className={th}>{t("total")}</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {Array.from(byCat.entries()).map(([cat, items]) => [
            <tr key={cat}><td colSpan={span} className={`${td} bg-gray-50 font-bold`}>{cat}</td></tr>,
            ...items.map((r) => (
              <tr key={r.id} className="break-inside-avoid">
                <td className={td}>{r.name}</td>
                <td className={`${td} text-center`}>{fmtNum(r.price, lang)}</td>
                {mode === "sortie" ? (
                  <>
                    <td className={`${td} text-center font-bold`}>{n(r.dep)}</td>
                    <td className={`${td} text-end`}>{fmtNum(r.dep * r.price, lang)}</td>
                    <td className={`${td} w-20`} />
                    <td className={`${td} w-16`} />
                    <td className={`${td} w-16`} />
                  </>
                ) : (
                  <>
                    <td className={`${td} text-center`}>{n(r.inCar)}</td>
                    {r.moves.map((m, i) => <td key={i} className={`${td} text-center`}>{n(m)}</td>)}
                    <td className={`${td} text-center font-bold`}>{n(r.dep)}</td>
                    <td className={`${td} text-center`}>{r.back === null ? "" : fmtNum(r.back, lang)}</td>
                    <td className={`${td} text-center font-bold`}>{n(r.sold)}</td>
                    <td className={`${td} text-end`}>{r.total ? fmtNum(r.total, lang) : ""}</td>
                  </>
                )}
              </tr>
            )),
          ])}
        </tbody>
      </table>

      {mode === "sortie" ? (
        <p className="mt-2 text-end text-sm font-bold">{t("trip_stock_value")} : {fmtMoney(stockValue, lang)}</p>
      ) : (
        <table className="ms-auto mt-3 w-80 border-collapse text-sm break-inside-avoid">
          <tbody>
            <tr><td className={td}>{t("trip_sales_total")}</td><td className={`${td} text-end font-bold`}>{fmtMoney(props.salesTotal, lang)}</td></tr>
            <tr><td className={td}>{t("trip_previous_credit")}</td><td className={`${td} text-end`}>{fmtMoney(props.previousCredit, lang)}</td></tr>
            {cash.map((c) => (
              <tr key={c.id}>
                <td className={td}>
                  {t(`trip_cash_${c.kind}`)}{c.label ? ` : ${c.label}` : ""}
                  {c.kind === "discount" && c.quantity != null ? ` (${fmtNum(Number(c.quantity), lang)} × ${fmtNum(Number(c.unit_amount), lang)})` : ""}
                </td>
                <td className={`${td} text-end`}>− {fmtMoney(cashAmount(c), lang)}</td>
              </tr>
            ))}
            <tr className="bg-gray-100"><td className={`${td} font-bold`}>{t("trip_remaining")}</td><td className={`${td} text-end font-bold`}>{fmtMoney(props.remaining, lang)}</td></tr>
          </tbody>
        </table>
      )}

      <div className="mt-10 flex justify-between text-sm break-inside-avoid">
        <div>{t("trip_sign_seller")} : ____________________</div>
        <div>{t("trip_sign_manager")} : ____________________</div>
      </div>
    </div>
  );
}
