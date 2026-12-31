"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { useI18n } from "@/lib/i18n";
import Icon from "@/components/Icon";

export const qtyNum = (s: string | undefined) => Math.max(0, Math.round((parseFloat(s ?? "") || 0) * 1000) / 1000);

/** Saisie des quantités par produit (déjà triés par `sortProducts`), avec recherche. */
export default function QtyList<P extends { id: string; name: string; name_fr?: string | null; category: string | null }>(props: {
  products: P[];
  qty: Record<string, string>;
  onChange: Dispatch<SetStateAction<Record<string, string>>>;
  info: (p: P) => string;
}) {
  const { t } = useI18n();
  const { products, qty, onChange, info } = props;
  const [search, setSearch] = useState("");
  const q = search.trim().toLowerCase();
  const visible = q ? products.filter((p) => p.name.toLowerCase().includes(q) || (p.name_fr ?? "").toLowerCase().includes(q)) : products;
  const change = (id: string, v: string) => onChange((old) => ({ ...old, [id]: v }));
  const step = (id: string, d: number) => change(id, String(Math.max(0, qtyNum(qty[id]) + d) || ""));

  return (
    <>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search")} aria-label={t("search")} className="input mb-3 min-h-11" />
      <ul className="card divide-y divide-border overflow-hidden">
        {visible.map((p, i) => (
          <li key={p.id}>
            {p.category && p.category !== visible[i - 1]?.category && (
              <h2 className="bg-background px-4 py-1.5 text-sm font-medium text-muted">{p.category}</h2>
            )}
            <div className={`flex items-center gap-2 px-4 py-2 ${qtyNum(qty[p.id]) ? "bg-primary-container/40" : ""}`}>
              <span className="min-w-0 flex-1">
                <span className="block font-medium leading-snug">{p.name}</span>
                <span className="text-sm text-muted">{info(p)}</span>
              </span>
              <button type="button" onClick={() => step(p.id, -1)} aria-label={`${t("rep_less")} : ${p.name}`} className="icon-btn h-11 w-11 border border-border text-xl">−</button>
              <input type="number" inputMode="decimal" step="any" min={0} value={qty[p.id] ?? ""} onChange={(e) => change(p.id, e.target.value)}
                aria-label={`${t("quantity")} : ${p.name}`} placeholder="0" className="input min-h-11 w-16 px-1 text-center!" />
              <button type="button" onClick={() => step(p.id, 1)} aria-label={`${t("rep_more")} : ${p.name}`} className="icon-btn h-11 w-11 border border-border"><Icon name="add" /></button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
