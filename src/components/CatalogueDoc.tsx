"use client";

// Catalogue produits imprimable pour les clients (HTML + window.print : gère l'arabe/RTL).
import { useState } from "react";
import { fmtMoney } from "@/lib/format";
import { useCompany } from "@/lib/settings";
import type { Product } from "@/lib/types";

type PriceMode = "sale" | "traiteur" | "none";

export default function CatalogueDoc({
  products,
  onBack,
  t,
  lang,
}: {
  products: Product[];
  onBack: () => void;
  t: (k: string) => string;
  lang: "fr" | "ar";
}) {
  const company = useCompany();
  const [mode, setMode] = useState<PriceMode>("sale");

  const groups = new Map<string, Product[]>();
  for (const p of products.filter((p) => p.active)) {
    const c = p.category?.trim() || t("cat_other");
    groups.set(c, [...(groups.get(c) ?? []), p]);
  }
  const priceOf = (p: Product) =>
    Number(mode === "traiteur" ? p.traiteur_price ?? p.sale_price : p.sale_price);

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack} className="rounded-lg border border-border px-4 py-2 text-sm">
          {t("back_to_list")}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as PriceMode)}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          >
            <option value="sale">{t("sale_price")}</option>
            <option value="traiteur">{t("traiteur_price")}</option>
            <option value="none">{t("cat_no_price")}</option>
          </select>
          <button
            onClick={() => window.print()}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-fg"
          >
            🖨️ {t("print_pdf")}
          </button>
        </div>
      </div>

      <div className="print-area card p-5">
        <div className="mb-4 flex items-center justify-between gap-4 border-b-2 border-primary pb-3">
          <div>
            <div className="text-lg font-bold tracking-wide text-primary">{company.name}</div>
            <div className="text-sm text-muted">
              {t("products_title")} — {new Date().toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-MA")}
            </div>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo-maakoulat.jpeg" alt="Maakoulatcom" className="h-16 w-auto" />
        </div>

        {[...groups.entries()].map(([cat, list]) => (
          <section key={cat} className="mb-5">
            <h2 className="mb-1 bg-primary/10 px-2 py-1 font-bold text-primary" style={{ breakAfter: "avoid" }}>
              {cat}
            </h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-muted">
                  <th className="px-2 py-1.5 text-start font-medium">{t("designation")}</th>
                  <th className="px-2 py-1.5 text-start font-medium">{t("unit")}</th>
                  {mode !== "none" && (
                    <>
                      <th className="px-2 py-1.5 text-end font-medium">{t("unit_price_ht")}</th>
                      <th className="px-2 py-1.5 text-end font-medium">{t("vat")}</th>
                      <th className="px-2 py-1.5 text-end font-medium">{t("pa_price_ttc")}</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {list.map((p) => (
                  <tr key={p.id} style={{ breakInside: "avoid" }}>
                    <td className="px-2 py-1.5">
                      <div dir="auto" className="font-medium">{p.name}</div>
                      {p.name_fr && <div dir="auto" className="text-xs text-muted">{p.name_fr}</div>}
                    </td>
                    <td className="px-2 py-1.5">{p.unit ?? ""}</td>
                    {mode !== "none" && (
                      <>
                        <td className="px-2 py-1.5 text-end">{fmtMoney(priceOf(p), lang)}</td>
                        <td className="px-2 py-1.5 text-end">{Number(p.vat_rate)}%</td>
                        <td className="px-2 py-1.5 text-end font-semibold">
                          {fmtMoney(priceOf(p) * (1 + Number(p.vat_rate) / 100), lang)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
        {groups.size === 0 && <p className="p-6 text-center text-muted">{t("no_data")}</p>}

        <div className="mt-6 border-t border-border pt-3 text-center text-[11px] text-muted">
          <div>
            {company.address} · {t("phone")} : {company.tel} · {company.email}
          </div>
          <div>
            RC : {company.rc} · Patente : {company.patente} · IF : {company.if} · ICE : {company.ice}
          </div>
        </div>
      </div>
    </div>
  );
}
