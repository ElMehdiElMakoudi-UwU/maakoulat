"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { fmtNum } from "@/lib/format";
import type { LoadLine } from "@/lib/rep";
import { confirmDialog } from "@/components/Feedback";
import QtyList, { qtyNum } from "@/components/rep/QtyList";

/** Quantités à demander (sellers absent) ou à charger dans la voiture d'un vendeur. */
export default function LoadForm<P extends { id: string; name: string; category: string | null }>(props: {
  products: P[];
  initial?: Record<string, number>;
  sellers?: { id: string; name: string }[];
  /** Stock affiché sous chaque produit : le sien pour une demande, celui du dépôt pour un chargement. */
  stock: Map<string, number>;
  onSubmit: (lines: LoadLine[], sellerId: string) => void | Promise<void>;
}) {
  const { t, lang } = useI18n();
  const { products, sellers, stock } = props;
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(props.initial ?? {}).map(([k, v]) => [k, String(v)])));
  const [sellerId, setSellerId] = useState(sellers?.length === 1 ? sellers[0].id : "");
  const [busy, setBusy] = useState(false);
  const seller = sellers?.find((s) => s.id === sellerId);
  const chosen = products.filter((p) => qtyNum(qty[p.id]) > 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const short = sellers ? chosen.filter((p) => qtyNum(qty[p.id]) > (stock.get(p.id) ?? 0)) : [];
    const list = chosen.map((p) => `${fmtNum(qtyNum(qty[p.id]), lang)} × ${p.name}`).join("\n");
    const ok = await confirmDialog([
      sellers ? t("load_confirm").replace("{name}", seller!.name) : t("load_ask_confirm"), list,
      ...(short.length ? [t("load_short").replace("{list}", short.map((p) => p.name).join(", "))] : []),
    ].join("\n"));
    if (!ok) return;
    setBusy(true);
    try {
      await props.onSubmit(chosen.map((p) => ({ product_id: p.id, quantity: qtyNum(qty[p.id]) })), sellerId);
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit}>
      {sellers && sellers.length > 1 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {sellers.map((s) => <button key={s.id} type="button" onClick={() => setSellerId(s.id)} aria-pressed={s.id === sellerId} className="chip min-h-11">{s.name}</button>)}
        </div>
      )}
      <QtyList products={products} qty={qty} onChange={setQty}
        info={(p) => `${t(sellers ? "load_in_depot" : "load_in_car")} : ${fmtNum(stock.get(p.id) ?? 0, lang)}`} />
      <div className="sticky bottom-0 z-10 bg-background py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <button disabled={busy || !chosen.length || (sellers && !seller)} className="btn btn-primary min-h-12 w-full">
          {sellers ? (seller ? t("load_do").replace("{name}", seller.name) : t("load_pick_seller")) : t("load_send")}
          {chosen.length > 0 && ` · ${chosen.length} ${t("load_products")}`}
        </button>
      </div>
    </form>
  );
}
