"use client";

import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { sortProducts } from "@/lib/displayOrder";
import { fmtMoney } from "@/lib/format";
import { clientPrice, round2, saleTotal, type RepClient, type RepSnapshot } from "@/lib/rep";
import { addOps } from "@/lib/repStore";
import { confirmDialog, notify } from "@/components/Feedback";
import Icon from "@/components/Icon";
import { BackLink } from "@/components/rep/ClientScreen";

const num = (s: string | undefined) => Math.max(0, Math.round((parseFloat(s ?? "") || 0) * 1000) / 1000);

export default function SaleForm({ client, snapshot }: { client: RepClient; snapshot: RepSnapshot }) {
  const { t, lang } = useI18n();
  // Brouillon gardé : un appel téléphonique peut fermer l'application en pleine saisie.
  const draftKey = `rep:draft:${client.id}`;
  const [qty, setQty] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem(draftKey) ?? "{}"); } catch { return {}; }
  });
  const [paid, setPaid] = useState("");
  const [search, setSearch] = useState("");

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
  const total = saleTotal(lines);
  const paidNum = round2(parseFloat(paid));
  const q = search.trim().toLowerCase();
  const visible = q ? products.filter((p) => p.name.toLowerCase().includes(q) || (p.name_fr ?? "").toLowerCase().includes(q)) : products;

  const change = (id: string, v: string) => setQty((old) => ({ ...old, [id]: v }));
  const step = (id: string, d: number) => change(id, String(Math.max(0, num(qty[id]) + d) || ""));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!lines.length || !(paidNum >= 0)) return;
    if (paidNum > total) return notify(t("rep_paid_more"));
    const ok = await confirmDialog(t("rep_sale_confirm").replace("{name}", client.name).replace("{total}", fmtMoney(total, lang))
      .replace("{paid}", fmtMoney(paidNum, lang)).replace("{rest}", fmtMoney(round2(total - paidNum), lang)));
    if (!ok) return;
    try {
      addOps({ type: "sale", client_id: client.id, paid: paidNum, lines });
    } catch { return notify(t("rep_not_saved")); }
    localStorage.removeItem(draftKey);
    notify(t("rep_sale_saved"));
    location.replace(`#/c/${client.id}`);
  }

  return (
    <form onSubmit={submit} className="pb-44">
      <BackLink href={`#/c/${client.id}`}>{t("rep_new_sale")} · {client.name}</BackLink>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="input mb-3 min-h-11" />
      <ul className="card divide-y divide-border overflow-hidden">
        {visible.map((p, i) => (
          <li key={p.id}>
            {p.category && p.category !== visible[i - 1]?.category && (
              <h2 className="bg-background px-4 py-1.5 text-sm font-medium text-muted">{p.category}</h2>
            )}
            <div className={`flex items-center gap-2 px-4 py-2 ${num(qty[p.id]) ? "bg-primary-container/40" : ""}`}>
              <span className="min-w-0 flex-1">
                <span className="block font-medium leading-snug">{p.name}</span>
                <span className="text-sm text-muted">{fmtMoney(p.price, lang)}{p.unit && ` · ${p.unit}`}</span>
              </span>
              <button type="button" onClick={() => step(p.id, -1)} aria-label={`${t("rep_less")} : ${p.name}`} className="icon-btn h-11 w-11 border border-border text-xl">−</button>
              <input type="number" inputMode="decimal" step="any" min={0} value={qty[p.id] ?? ""} onChange={(e) => change(p.id, e.target.value)}
                aria-label={`${t("quantity")} : ${p.name}`} placeholder="0" className="input min-h-11 w-16 px-1 text-center!" />
              <button type="button" onClick={() => step(p.id, 1)} aria-label={`${t("rep_more")} : ${p.name}`} className="icon-btn h-11 w-11 border border-border"><Icon name="add" /></button>
            </div>
          </li>
        ))}
      </ul>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto max-w-xl space-y-2 px-4 py-3">
          <div className="flex items-baseline justify-between">
            <span className="text-muted">{t("total")}</span>
            <span className="text-2xl font-medium">{fmtMoney(total, lang)}</span>
          </div>
          <div className="flex items-end gap-2">
            <label className="min-w-0 flex-1 text-sm">{t("rep_paid_now")}
              <input required type="number" inputMode="decimal" step="any" min={0} value={paid} onChange={(e) => setPaid(e.target.value)} className="input mt-1 min-h-11" />
            </label>
            <button type="button" onClick={() => setPaid(String(total))} className="chip min-h-11">{t("rep_all_paid")}</button>
            <button type="button" onClick={() => setPaid("0")} className="chip min-h-11">{t("rep_all_credit")}</button>
          </div>
          <button disabled={!lines.length} className="btn btn-primary min-h-12 w-full disabled:opacity-40">
            {t("rep_validate")}{paidNum >= 0 && paidNum < total && ` · ${t("rep_rest")} ${fmtMoney(round2(total - paidNum), lang)}`}
          </button>
        </div>
      </div>
    </form>
  );
}
