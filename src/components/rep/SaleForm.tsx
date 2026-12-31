"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { sortProducts } from "@/lib/displayOrder";
import { fmtMoney, fmtNum } from "@/lib/format";
import { applyLoads, clientPrice, round2, saleTotal, type RepClient, type RepOp, type RepSnapshot } from "@/lib/rep";
import { addOps } from "@/lib/repStore";
import { notify } from "@/components/Feedback";
import Icon from "@/components/Icon";
import { qtyNum as num } from "@/components/rep/QtyList";
import { BackLink } from "@/components/rep/ClientScreen";

export default function SaleForm({ client, snapshot, queue }: { client: RepClient; snapshot: RepSnapshot; queue: RepOp[] }) {
  const { t, lang } = useI18n();
  // Brouillon gardé : un appel téléphonique peut fermer l'application en pleine saisie.
  const draftKey = `rep:draft:${client.id}`;
  const [qty, setQty] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem(draftKey) ?? "{}"); } catch { return {}; }
  });
  const [paid, setPaid] = useState("");
  const [paying, setPaying] = useState(false);
  const [search, setSearch] = useState("");
  const stock = useMemo(() => snapshot.stock && new Map(applyLoads(snapshot, queue).stock.map((s) => [s.product_id, s.quantity])), [snapshot, queue]);

  useEffect(() => {
    try { localStorage.setItem(draftKey, JSON.stringify(qty)); } catch {}
  }, [draftKey, qty]);

  const products = useMemo(() => {
    let order: string[] = [];
    try { order = JSON.parse(snapshot.category_order ?? "[]"); } catch {}
    return sortProducts(snapshot.products, order).map((p) => ({ ...p, price: clientPrice(snapshot, client.id, p) }));
  }, [snapshot, client.id]);

  const lines = products.filter((p) => num(qty[p.id]) > 0)
    .map((p) => ({ product_id: p.id, name: p.name, quantity: num(qty[p.id]), unit_price: p.price }));
  const q = search.trim().toLowerCase();
  const visible = q ? products.filter((p) => p.name.toLowerCase().includes(q) || (p.name_fr ?? "").toLowerCase().includes(q)) : products;
  const total = saleTotal(lines);
  const paidNum = round2(parseFloat(paid));

  const rest = round2(total - paidNum);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!lines.length || !(paidNum >= 0)) return;
    if (paidNum > total) return notify(t("rep_paid_more"));
    let id: string;
    try {
      [id] = addOps({ type: "sale", client_id: client.id, paid: paidNum, lines });
    } catch { return notify(t("rep_not_saved")); }
    localStorage.removeItem(draftKey);
    notify(t("rep_sale_saved"));
    location.replace(`#/recu/${id}`);
  }

  if (paying)
    return (
      <form onSubmit={submit}>
        <div className="mb-3 flex items-center gap-2">
          <button type="button" onClick={() => setPaying(false)} aria-label={t("back")} className="icon-btn h-11 w-11 text-xl"><Icon name="arrow_back" className="rtl:rotate-180" /></button>
          <h1 className="min-w-0 flex-1 truncate text-xl font-medium">{client.name}</h1>
        </div>
        <div className="card mb-4 p-4">
          <div className="text-sm text-muted">{t("total")} · {lines.length} {t("load_products")}</div>
          <div className="text-3xl font-medium">{fmtMoney(total, lang)}</div>
          <label className="mt-4 block text-sm">{t("rep_amount")}
            <input autoFocus required type="number" inputMode="decimal" step="any" min={0} value={paid} onChange={(e) => setPaid(e.target.value)} className="input mt-1 min-h-12 text-lg" />
          </label>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => setPaid(String(total))} className="chip min-h-11">{t("rep_all_paid")}</button>
            <button type="button" onClick={() => setPaid("0")} className="chip min-h-11">{t("rep_all_credit")}</button>
          </div>
          <div className="mt-4 flex items-baseline justify-between" aria-live="polite">
            <span className="text-muted">{t("rep_rest")}</span>
            <span className="text-xl font-medium">{rest >= 0 ? fmtMoney(rest, lang) : "—"}</span>
          </div>
        </div>
        <button className="btn btn-primary min-h-12 w-full">{t("rep_validate")}</button>
      </form>
    );

  return (
    <div className="pb-28">
      <BackLink href={`#/c/${client.id}`}>{t("rep_new_sale")} · {client.name}</BackLink>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="input mb-3 min-h-11" />
      <table className="card w-full table-fixed overflow-clip text-sm">
        <thead className="text-xs text-muted">
          <tr>
            <th className="py-2 ps-3 text-start font-medium">{t("product")}</th>
            <th className="w-14 px-1 font-medium">{t("trip_price")}</th>
            <th className="w-18 px-1 font-medium">{t("trip_qty")}</th>
            <th className="w-20 py-2 pe-3 text-end font-medium">{t("total")}</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((p, i) => {
            const n = num(qty[p.id]);
            return (
              <Fragment key={p.id}>
                {(i === 0 || p.category !== visible[i - 1].category) && (
                  <tr><th colSpan={4} scope="colgroup" className="bg-background px-3 py-1.5 text-start font-medium text-muted">{p.category || "—"}</th></tr>
                )}
                <tr className={`border-t border-border ${n ? "bg-primary-container/40" : ""}`}>
                  <td className="py-1.5 ps-3">
                    <span className="block font-medium leading-snug"><bdi>{p.name}</bdi></span>
                    {stock && <span className="text-xs text-muted">{t("load_in_car")} : {fmtNum(stock.get(p.id) ?? 0, lang)}</span>}
                  </td>
                  <td className="px-1 text-center">{fmtNum(p.price, lang)}</td>
                  <td className="px-1">
                    <input type="number" inputMode="decimal" step="any" min={0} value={qty[p.id] ?? ""} onChange={(e) => setQty((old) => ({ ...old, [p.id]: e.target.value }))}
                      aria-label={`${t("quantity")} : ${p.name}`} placeholder="0" className="input min-h-11 px-1 text-center!" />
                  </td>
                  <td className="pe-3 text-end font-medium">{n ? fmtNum(round2(n * p.price), lang) : ""}</td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3 px-4 py-3">
          <span>
            <span className="block text-sm text-muted">{t("total")}</span>
            <span className="text-2xl font-medium">{fmtMoney(total, lang)}</span>
          </span>
          <button onClick={() => setPaying(true)} disabled={!lines.length} className="btn btn-primary min-h-12">{t("rep_to_pay")}</button>
        </div>
      </div>
    </div>
  );
}
