"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { byRank, loadCategoryOrder, sortProducts } from "@/lib/displayOrder";
import { fmtNum } from "@/lib/format";
import type { Product } from "@/lib/types";
import Icon from "@/components/Icon";

type Row = { product_id: string; amount: number };

/** Remises en DH par unité d'un client, reprises dans la caisse des tournées. */
export default function ClientDiscounts({ clientId, clientName, onClose }: { clientId: string; clientName: string; onClose: () => void }) {
  const { t, lang } = useI18n();
  const supabase = useMemo(() => createClient(), []);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [product, setProduct] = useState("");
  const [amount, setAmount] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    (async () => {
      const [{ data: p }, { data: d }, catOrder] = await Promise.all([
        supabase.from("products").select("id,name,category,sort_order").eq("active", true).order("sort_order"),
        supabase.from("client_product_discounts").select("product_id,amount").eq("client_id", clientId),
        loadCategoryOrder(supabase),
      ]);
      setProducts(sortProducts((p as Pick<Product, "id" | "name" | "category" | "sort_order">[]) ?? [], catOrder));
      setRows((d as Row[]) ?? []);
    })();
  }, [supabase, clientId]);

  async function add() {
    const v = parseFloat(amount);
    if (!product || !(v >= 0)) return;
    const { error } = await supabase.from("client_product_discounts")
      .upsert({ client_id: clientId, product_id: product, amount: v }, { onConflict: "client_id,product_id" });
    if (error) { setMsg(error.message); return; }
    setRows((r) => [...r.filter((x) => x.product_id !== product), { product_id: product, amount: v }]);
    setProduct(""); setAmount(""); setMsg("");
  }

  async function remove(productId: string) {
    const { error } = await supabase.from("client_product_discounts").delete().eq("client_id", clientId).eq("product_id", productId);
    if (error) { setMsg(error.message); return; }
    setRows((r) => r.filter((x) => x.product_id !== productId));
  }

  const cmp = byRank(products.map((p) => p.id));
  const sortedRows = [...rows].sort((a, b) => cmp(a.product_id, b.product_id));
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? "—";

  return (
    <div className="card mb-4 p-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <div className="font-semibold">{t("cd_title")} · {clientName}</div>
        <button onClick={onClose} className="icon-btn" aria-label={t("cancel")}><Icon name="close" /></button>
      </div>
      <p className="mb-3 text-xs text-muted">{t("cd_hint")}</p>
      {rows.length === 0 ? (
        <p className="mb-3 text-sm text-muted">{t("cd_none")}</p>
      ) : (
        <table className="mb-3 w-full text-sm">
          <tbody className="divide-y divide-border">
            {sortedRows.map((r) => (
              <tr key={r.product_id}>
                <td className="py-1.5">{name(r.product_id)}</td>
                <td className="py-1.5 text-end">{fmtNum(Number(r.amount), lang)} {t("currency")}</td>
                <td className="w-10 text-end">
                  <button onClick={() => remove(r.product_id)} className="icon-btn text-danger" aria-label={t("delete")}><Icon name="delete" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <select value={product} onChange={(e) => setProduct(e.target.value)} aria-label={t("product")} className="input max-w-xs">
          <option value="">{t("product")}…</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <input type="number" inputMode="decimal" min={0} value={amount} onChange={(e) => setAmount(e.target.value)}
          placeholder={t("cd_amount")} aria-label={t("cd_amount")} className="input w-32" dir="ltr" />
        <button onClick={add} className="btn btn-primary btn-sm">{t("add")}</button>
      </div>
      {msg && <p className="mt-2 text-sm text-danger">{msg}</p>}
    </div>
  );
}
