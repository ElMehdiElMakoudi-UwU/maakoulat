"use client";

import { useEffect, useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { sortProducts } from "@/lib/displayOrder";
import { fmtMoney } from "@/lib/format";
import { clientPrice, round2, saleTotal, type RepClient, type RepSnapshot } from "@/lib/rep";
import { addOps } from "@/lib/repStore";
import { confirmDialog, notify } from "@/components/Feedback";
import QtyList, { qtyNum as num } from "@/components/rep/QtyList";
import { BackLink } from "@/components/rep/ClientScreen";

export default function SaleForm({ client, snapshot }: { client: RepClient; snapshot: RepSnapshot }) {
  const { t, lang } = useI18n();
  // Brouillon gardé : un appel téléphonique peut fermer l'application en pleine saisie.
  const draftKey = `rep:draft:${client.id}`;
  const [qty, setQty] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem(draftKey) ?? "{}"); } catch { return {}; }
  });
  const [paid, setPaid] = useState("");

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
      <QtyList products={products} qty={qty} onChange={setQty} info={(p) => `${fmtMoney(p.price, lang)}${p.unit ? ` · ${p.unit}` : ""}`} />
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
