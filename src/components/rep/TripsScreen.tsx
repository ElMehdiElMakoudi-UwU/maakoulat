"use client";

import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { sortProducts } from "@/lib/displayOrder";
import { fmtMoney, fmtNum } from "@/lib/format";
import { tripSheet, type RepSnapshot } from "@/lib/rep";
import { cashAmount } from "@/lib/trips";
import Icon from "@/components/Icon";
import { BackLink } from "@/components/rep/ClientScreen";

/** Tournées du vendeur, en lecture seule : liste, puis fiche de sortie et fiche de calcul. */
export default function TripsScreen({ snapshot, id }: { snapshot: RepSnapshot; id: string }) {
  const { t, lang } = useI18n();
  const { trips, seller } = snapshot;
  if (!trips) return <p className="card p-6 text-center text-muted">{t("rep_trips_missing")}</p>;

  const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-FR", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
  const sheet = id ? tripSheet(trips, id, !!seller.depot_manager) : null;
  if (sheet) return <Sheet sheet={sheet} title={t("rep_trip_of").replace("{date}", day(sheet.trip.trip_date))} categoryOrder={snapshot.category_order} />;

  const list = trips.flatMap((x) => tripSheet(trips, x.id, !!seller.depot_manager) ?? []);
  return (
    <>
      <h1 className="mb-3 text-xl font-medium">{t("rep_trips")}</h1>
      {list.length === 0 ? <p className="card p-6 text-center text-muted">{t("rep_trips_none")}</p> : (
        <ul className="card divide-y divide-border">
          {list.map(({ trip, salesTotal, remaining }) => (
            <li key={trip.id}>
              <a href={`#/tournees/${trip.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block font-medium first-letter:uppercase">{day(trip.trip_date)}</span>
                  <span className="flex items-center gap-1 text-sm text-muted">
                    <Icon name={trip.closed ? "check" : "schedule"} /> {t(trip.closed ? "rep_trip_closed" : "rep_trip_open")}
                  </span>
                </span>
                <span className="text-end">
                  <span className="block font-medium">{fmtMoney(salesTotal, lang)}</span>
                  <span className="block text-sm text-muted">{t("trip_remaining")} : {fmtMoney(remaining, lang)}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {trips.length > list.length && <p className="mt-2 px-1 text-sm text-muted">{t("rep_trips_recent")}</p>}
    </>
  );
}

function Sheet({ sheet, title, categoryOrder }: { sheet: NonNullable<ReturnType<typeof tripSheet>>; title: string; categoryOrder: string | null }) {
  const { t, lang } = useI18n();
  const [mode, setMode] = useState<"out" | "calc">(sheet.trip.closed ? "calc" : "out");
  const calc = mode === "calc";
  const rows = useMemo(() => {
    let order: string[] = [];
    try { order = JSON.parse(categoryOrder ?? "[]"); } catch {}
    return sortProducts(sheet.rows, order).filter((r) => calc || r.dep !== 0);
  }, [sheet, categoryOrder, calc]);

  return (
    <>
      <BackLink href="#/tournees">{title}</BackLink>
      <div className="segmented mb-3 w-full">
        {(["out", "calc"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className="segment min-h-11 flex-1 justify-center">{t(`trip_sheet_${m}`)}</button>
        ))}
      </div>
      {!sheet.trip.closed && <p className="mb-3 px-1 text-sm text-muted">{t("rep_trip_draft")}</p>}

      {rows.length === 0 ? <p className="card p-6 text-center text-muted">{t("rep_trip_empty")}</p> : (
        <ul className="card divide-y divide-border overflow-hidden">
          {rows.map((r, i) => (
            <li key={r.id}>
              {(i === 0 || r.category !== rows[i - 1].category) && (
                <h2 className="bg-background px-4 py-1.5 text-sm font-medium text-muted">{r.category || "—"}</h2>
              )}
              <div className="px-4 py-2">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 font-medium leading-snug"><bdi>{r.name}</bdi></span>
                  {calc ? <span className="shrink-0 text-sm text-muted">{fmtMoney(r.price, lang)}</span>
                    : <span className="shrink-0 text-xl font-medium">{fmtNum(r.dep, lang)}</span>}
                </div>
                {!calc && <div className="text-sm text-muted">{fmtMoney(r.price, lang)}</div>}
                {calc && r.moves.length > 0 && (
                  <div className="text-sm text-muted">
                    {t("trip_in_car")} {fmtNum(r.in_car, lang)}
                    {r.moves.map((m, j) => <span key={j}> · {m.sign < 0 ? "−" : "+"} <bdi>{m.label}</bdi> : {fmtNum(m.qty, lang)}</span>)}
                  </div>
                )}
                {calc && (
                  <dl className="mt-1 grid grid-cols-[1fr_1fr_1fr_1.6fr] gap-2">
                    {([["trip_departure", fmtNum(r.dep, lang)], ["trip_returned", r.returned === null ? "—" : fmtNum(r.returned, lang)],
                      ["trip_sold", r.sold === null ? "—" : fmtNum(r.sold, lang)], ["total", r.sold === null ? "—" : fmtMoney(r.total, lang)]] as const).map(([k, v]) => (
                      <div key={k} className="last:text-end">
                        <dt className="text-xs text-muted">{t(k)}</dt>
                        <dd className={k === "trip_sold" || k === "total" ? "font-medium" : ""}>{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <dl className="card mt-4 divide-y divide-border">
        {calc ? (
          <>
            <Line label={t("trip_sales_total")} value={fmtMoney(sheet.salesTotal, lang)} />
            <Line label={t("trip_previous_credit")} value={fmtMoney(sheet.previousCredit, lang)} />
            {sheet.cash.map((c) => (
              <Line key={c.id} value={`− ${fmtMoney(cashAmount(c), lang)}`}
                label={`${t(`trip_cash_${c.kind}`)}${c.label ? ` : ${c.label}` : ""}${c.kind === "discount" && c.quantity != null ? ` (${fmtNum(c.quantity, lang)} × ${fmtNum(c.unit_amount ?? 0, lang)})` : ""}`} />
            ))}
            <Line strong label={t("trip_remaining")} value={fmtMoney(sheet.remaining, lang)} />
          </>
        ) : <Line strong label={t("trip_stock_value")} value={fmtMoney(sheet.stockValue, lang)} />}
      </dl>
    </>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-4 py-3">
      <dt className={strong ? "font-medium" : "text-muted"}>{label}</dt>
      <dd className={`shrink-0 font-medium ${strong ? "text-xl" : ""}`}><bdi>{value}</bdi></dd>
    </div>
  );
}
