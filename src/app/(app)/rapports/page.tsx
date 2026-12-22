"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fetchAll } from "@/lib/demandData";
import { useI18n } from "@/lib/i18n";
import { byRank, loadCategoryOrder, sortProducts } from "@/lib/displayOrder";
import { currentMonth, fmtMoney, fmtNum, fmtPct, monthLabel, monthRange, ttc } from "@/lib/format";
import type { Charge, CommissionRate, Seller } from "@/lib/types";
import { chargeAppliesTo } from "@/lib/charges";
import { rateMap, totalCommission } from "@/lib/commissions";
import { totalBonuses, type BonusTier } from "@/lib/bonuses";
import Icon from "@/components/Icon";
import Loading from "@/components/Loading";

interface Prod { id: string; name: string; category: string | null; vat_rate: number; sort_order: number }
interface Sale { product_id: string; seller_id: string; sale_date: string; quantity: number; purchase_price: number; sale_price: number }

export default function RapportsPage() {
  const { t, lang } = useI18n();
  const supabase = useMemo(() => createClient(), []);
  const [month, setMonth] = useState(currentMonth());
  const [sellerId, setSellerId] = useState<string>("all");
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [products, setProducts] = useState<Prod[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [rates, setRates] = useState<CommissionRate[]>([]);
  const [tiers, setTiers] = useState<BonusTier[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const { start, end } = monthRange(month);
    (async () => {
      const [selRes, prods, salesRows, chargeRes, rateRes, tierRes, catOrder] = await Promise.all([
        supabase.from("sellers").select("*").order("sort_order"),
        fetchAll<Prod>((a, b) => supabase.from("products").select("id,name,category,vat_rate,sort_order").order("id").range(a, b)),
        fetchAll<Sale>((a, b) =>
          supabase.from("sales").select("product_id,seller_id,sale_date,quantity,purchase_price,sale_price")
            .gte("sale_date", start).lt("sale_date", end).order("id").range(a, b)),
        supabase.from("charges").select("*").order("sort_order"),
        supabase.from("commission_rates").select("category,rate"),
        supabase.from("seller_bonus_tiers").select("*").eq("month", month),
        loadCategoryOrder(supabase),
      ]);
      setCharges(((chargeRes.data as Charge[]) ?? []).filter((c) => chargeAppliesTo(c, month)));
      setRates((rateRes.data as CommissionRate[]) ?? []);
      setTiers((tierRes.data as BonusTier[]) ?? []);
      setSellers((selRes.data as Seller[]) ?? []);
      setProducts(sortProducts(prods, catOrder));
      setSales(salesRows);
      setLoading(false);
    })();
  }, [supabase, month]);

  const vatOf = (id: string) => products.find((p) => p.id === id)?.vat_rate ?? 0;
  const prodName = (id: string) => products.find((p) => p.id === id)?.name ?? "—";
  const prodCat = (id: string) => products.find((p) => p.id === id)?.category ?? "—";
  const sellerName = (id: string) => sellers.find((s) => s.id === id)?.name ?? "—";

  const scoped = useMemo(
    () => (sellerId === "all" ? sales : sales.filter((s) => s.seller_id === sellerId)),
    [sales, sellerId]
  );

  // Agrégat par vendeur (pour la vue "Tous")
  const perSeller = useMemo(() => {
    const m = new Map<string, { ca: number; profit: number; qty: number }>();
    for (const s of sales) {
      const cur = m.get(s.seller_id) ?? { ca: 0, profit: 0, qty: 0 };
      cur.ca += s.quantity * ttc(s.sale_price, vatOf(s.product_id));
      cur.profit += s.quantity * (s.sale_price - s.purchase_price);
      cur.qty += s.quantity;
      m.set(s.seller_id, cur);
    }
    return sellers.map((s) => ({ seller: s, ...(m.get(s.id) ?? { ca: 0, profit: 0, qty: 0 }) }));
  }, [sales, sellers, products]);

  // Agrégat produits (scope courant)
  const perProduct = useMemo(() => {
    const m = new Map<string, { ca: number; profit: number; qty: number; cost: number }>();
    for (const s of scoped) {
      const cur = m.get(s.product_id) ?? { ca: 0, profit: 0, qty: 0, cost: 0 };
      cur.ca += s.quantity * ttc(s.sale_price, vatOf(s.product_id));
      cur.profit += s.quantity * (s.sale_price - s.purchase_price);
      cur.cost += s.quantity * s.purchase_price;
      cur.qty += s.quantity;
      m.set(s.product_id, cur);
    }
    return Array.from(m.entries()).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.ca - a.ca);
  }, [scoped, products]);

  // Agrégat par jour (scope courant)
  const perDay = useMemo(() => {
    const m = new Map<string, { ca: number; profit: number; qty: number }>();
    for (const s of scoped) {
      const cur = m.get(s.sale_date) ?? { ca: 0, profit: 0, qty: 0 };
      cur.ca += s.quantity * ttc(s.sale_price, vatOf(s.product_id));
      cur.profit += s.quantity * (s.sale_price - s.purchase_price);
      cur.qty += s.quantity;
      m.set(s.sale_date, cur);
    }
    return Array.from(m.entries()).map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date));
  }, [scoped, products]);

  const tot = useMemo(() => {
    let ca = 0, profit = 0, qty = 0;
    for (const s of scoped) {
      ca += s.quantity * ttc(s.sale_price, vatOf(s.product_id));
      profit += s.quantity * (s.sale_price - s.purchase_price);
      qty += s.quantity;
    }
    return { ca, profit, qty, margin: ca ? profit / ca : 0 };
  }, [scoped, products]);

  // Bénéfice net du mois (toute l'entreprise) : même calcul que le tableau de bord
  const net = useMemo(() => {
    let profit = 0, ca = 0;
    for (const s of sales) {
      ca += s.quantity * ttc(s.sale_price, vatOf(s.product_id));
      profit += s.quantity * (s.sale_price - s.purchase_price);
    }
    const chargesTotal = charges.reduce((sum, c) => sum + Number(c.amount), 0);
    const commissions = totalCommission(sales, sellers, prodCat, rateMap(rates));
    const bonuses = totalBonuses(sales, tiers);
    const result = profit - chargesTotal - commissions - bonuses;
    return { ca, profit, chargesTotal, commissions, bonuses, result, margin: ca ? result / ca : 0 };
  }, [sales, sellers, products, charges, rates, tiers]);

  function exportCsv() {
    const sep = ";";
    const head = ["Vendeur", "Catégorie", "Produit", "Quantité", "PU achat", "PU vente", "CA", "Bénéfice"];
    const cmp = byRank(products.map((p) => p.id));
    const lines = [...perProduct].sort((a, b) => cmp(a.id, b.id)).map((p) => {
      const sid = sellerId !== "all" ? sellerId : scoped.find((s) => s.product_id === p.id)?.seller_id ?? "";
      const pu = p.qty ? (p.ca / p.qty) : 0;
      const pa = p.qty ? (p.cost / p.qty) : 0;
      return [sellerName(sid), prodCat(p.id), prodName(p.id), p.qty, pa.toFixed(2), pu.toFixed(2), p.ca.toFixed(2), p.profit.toFixed(2)]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`).join(sep);
    });
    const totalLine = ["", "", "TOTAL", tot.qty, "", "", tot.ca.toFixed(2), tot.profit.toFixed(2)]
      .map((c) => `"${c}"`).join(sep);
    const netLines = sellerId === "all"
      ? [
          "",
          ...[
            ["Bénéfice brut", net.profit],
            ...charges.map((c) => [`Charge : ${c.label}`, -Number(c.amount)] as [string, number]),
            ["Commissions vendeurs", -net.commissions],
            ["Primes sur CA", -net.bonuses],
            ["RÉSULTAT NET", net.result],
          ].map(([l, v]) => [`"${String(l).replace(/"/g, '""')}"`, `"${Number(v).toFixed(2)}"`].join(sep)),
        ]
      : [];
    const csv = "﻿" + [head.map((h) => `"${h}"`).join(sep), ...lines, totalLine, ...netLines].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const who = sellerId === "all" ? "tous" : sellerName(sellerId).replace(/\s+/g, "-");
    a.download = `rapport-${who}-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const fmtDate = (d: string) =>
    new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-FR", { day: "2-digit", month: "short" }).format(new Date(d + "T00:00:00"));
  const genDate = new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-FR", { dateStyle: "long" }).format(new Date());

  return (
    <div>
      {/* Barre d'outils (non imprimée) */}
      <div className="no-print mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="page-title">{t("reports_title")}</h1>
          <p className="text-sm text-muted">{t("reports_hint")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={sellerId} onChange={(e) => setSellerId(e.target.value)}
            className="input w-auto">
            <option value="all">{t("all_sellers")}</option>
            {sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)}
            className="input w-auto" />
          <button onClick={exportCsv} className="btn btn-outline">
            <Icon name="download" /> {t("export_csv")}
          </button>
          <button onClick={() => window.print()} className="btn btn-primary">
            <Icon name="print" /> {t("print_pdf")}
          </button>
        </div>
      </div>
      <p className="no-print mb-4 text-xs text-muted">{t("share_hint")}</p>

      {loading ? (
        <Loading />
      ) : (
        <div className="print-area space-y-5">
          {/* En-tête du rapport */}
          <div className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-xl font-medium">{t("report_title")}</h2>
                <p className="text-sm text-muted">
                  {t("period")} : <span className="capitalize">{monthLabel(month, lang)}</span>
                  {" · "}
                  {sellerId === "all" ? t("all_sellers") : sellerName(sellerId)}
                </p>
              </div>
              <div className="text-end text-xs text-muted">
                <div className="font-bold text-primary">Maakoulat</div>
                <div>{t("generated_on")} {genDate}</div>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat label={t("ca")} value={fmtMoney(tot.ca, lang)} color="text-foreground" />
              <Stat label={t("profit")} value={fmtMoney(tot.profit, lang)} color="text-success" />
              <Stat label={t("margin_rate")} value={fmtPct(tot.margin, lang)} />
              <Stat label={t("items_sold")} value={fmtNum(tot.qty, lang)} />
            </div>
          </div>

          {/* Bénéfice net du mois (toute l'entreprise) */}
          {sellerId === "all" && (
            <div className="card p-5">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium">{t("month_profit")}</h3>
                <span className="text-xs capitalize text-muted">{monthLabel(month, lang)}</span>
              </div>
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="text-sm">
                  <NetLine label={t("gross_profit")} value={fmtMoney(net.profit, lang)} strong />
                  {charges.map((c) => (
                    <NetLine key={c.id} label={c.label} value={`− ${fmtMoney(Number(c.amount), lang)}`} indent />
                  ))}
                  <NetLine label={t("fixed_charges")} value={`− ${fmtMoney(net.chargesTotal, lang)}`} />
                  <NetLine label={t("commissions")} value={`− ${fmtMoney(net.commissions, lang)}`} />
                  <NetLine label={t("bonuses")} value={`− ${fmtMoney(net.bonuses, lang)}`} />
                  <div className="mt-2 flex items-center justify-between border-t-2 border-border pt-2.5">
                    <span className="font-bold">{t("net_result")}</span>
                    <span className={`text-lg font-bold ${net.result >= 0 ? "text-success" : "text-danger"}`}>
                      {fmtMoney(net.result, lang)}
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-2 content-start gap-3">
                  <Stat label={t("net_result")} value={fmtMoney(net.result, lang)} color={net.result >= 0 ? "text-success" : "text-danger"} />
                  <Stat label={t("net_margin")} value={fmtPct(net.margin, lang)} />
                  <Stat label={t("gross_profit")} value={fmtMoney(net.profit, lang)} />
                  <Stat label={t("total_costs")} value={fmtMoney(net.chargesTotal + net.commissions + net.bonuses, lang)} />
                </div>
              </div>
              <p className="mt-3 text-xs text-muted">
                {t("net_result")} = {t("gross_profit")} − {t("fixed_charges")} − {t("commissions")} − {t("bonuses")}
              </p>
            </div>
          )}

          {/* Vue "Tous" : comparaison vendeurs */}
          {sellerId === "all" && (
            <div className="card overflow-x-auto">
              <div className="border-b border-border px-4 py-2.5 font-bold">{t("seller_comparison")}</div>
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="border-b border-border text-muted">
                    <th className="px-4 py-2 text-start font-medium">{t("seller")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("ca")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("profit")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("margin_rate")}</th>
                    <th className="px-4 py-2 text-end font-medium">{t("items_sold")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {perSeller.map((r) => (
                    <tr key={r.seller.id}>
                      <td className="px-4 py-2.5 font-medium">{r.seller.name}</td>
                      <td className="px-4 py-2.5 text-end font-semibold">{fmtMoney(r.ca, lang)}</td>
                      <td className="px-4 py-2.5 text-end text-success">{fmtMoney(r.profit, lang)}</td>
                      <td className="px-4 py-2.5 text-end">{fmtPct(r.ca ? r.profit / r.ca : 0, lang)}</td>
                      <td className="px-4 py-2.5 text-end">{fmtNum(r.qty, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Meilleurs produits */}
          <div className="card overflow-x-auto">
            <div className="border-b border-border px-4 py-2.5 font-bold">{t("top_products")}</div>
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th className="px-4 py-2 text-start font-medium">{t("rank")}</th>
                  <th className="px-4 py-2 text-start font-medium">{t("product")}</th>
                  <th className="px-4 py-2 text-end font-medium">{t("quantity")}</th>
                  <th className="px-4 py-2 text-end font-medium">{t("ca")}</th>
                  <th className="px-4 py-2 text-end font-medium">{t("profit")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {perProduct.slice(0, 15).map((p, i) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5 text-muted">{i + 1}</td>
                    <td className="px-4 py-2.5 font-medium">{prodName(p.id)}</td>
                    <td className="px-4 py-2.5 text-end">{fmtNum(p.qty, lang)}</td>
                    <td className="px-4 py-2.5 text-end font-semibold">{fmtMoney(p.ca, lang)}</td>
                    <td className="px-4 py-2.5 text-end text-success">{fmtMoney(p.profit, lang)}</td>
                  </tr>
                ))}
                {perProduct.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">{t("no_data")}</td></tr>}
              </tbody>
            </table>
          </div>

          {/* Détail par jour */}
          <div className="card overflow-x-auto">
            <div className="border-b border-border px-4 py-2.5 font-bold">{t("daily_detail")}</div>
            <table className="w-full min-w-[480px] text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th className="px-4 py-2 text-start font-medium">{t("date")}</th>
                  <th className="px-4 py-2 text-end font-medium">{t("items_sold")}</th>
                  <th className="px-4 py-2 text-end font-medium">{t("ca")}</th>
                  <th className="px-4 py-2 text-end font-medium">{t("profit")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {perDay.map((d) => (
                  <tr key={d.date}>
                    <td className="px-4 py-2.5 font-medium capitalize">{fmtDate(d.date)}</td>
                    <td className="px-4 py-2.5 text-end">{fmtNum(d.qty, lang)}</td>
                    <td className="px-4 py-2.5 text-end font-semibold">{fmtMoney(d.ca, lang)}</td>
                    <td className="px-4 py-2.5 text-end text-success">{fmtMoney(d.profit, lang)}</td>
                  </tr>
                ))}
                {perDay.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-muted">{t("no_data")}</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-lg border border-border bg-background p-3">
      <div className="text-xs font-medium text-muted">{label}</div>
      <div className={`mt-0.5 text-lg font-bold ${color ?? "text-foreground"}`}>{value}</div>
    </div>
  );
}

function NetLine({ label, value, strong, indent }: { label: string; value: string; strong?: boolean; indent?: boolean }) {
  return (
    <div className={`flex items-center justify-between py-1 ${indent ? "ps-4 text-xs text-muted" : ""}`}>
      <span className={strong ? "font-medium" : ""}>{label}</span>
      <span className={strong ? "font-semibold text-success" : indent ? "" : "font-semibold"}>{value}</span>
    </div>
  );
}
