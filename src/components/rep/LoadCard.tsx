"use client";

import { useI18n } from "@/lib/i18n";
import { sortProducts } from "@/lib/displayOrder";
import { fmtNum } from "@/lib/format";
import { moveDate, type RepLoad } from "@/lib/rep";

/** Une demande ou un chargement : qui, quand, quoi. */
export default function LoadCard({ load, order, children }: { load: RepLoad; order: string[]; children?: React.ReactNode }) {
  const { t, lang } = useI18n();
  const direct = load.lines.every((l) => l.asked === null);
  return (
    <li className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium">{load.seller}</span>
        <span className="text-sm text-muted">{t(load.status === "approved" && direct ? "load_direct" : `load_${load.status}`)}</span>
      </div>
      <div className="text-sm text-muted">{moveDate(load.created_at, lang)}{load.unsent && ` · ${t("rep_pending")}`}</div>
      <ul className="mt-1">
        {sortProducts(load.lines, order).map((l) => (
          <li key={l.product_id} className="flex justify-between gap-3">
            <bdi className="min-w-0">{l.name}</bdi>
            <span className="shrink-0">
              {load.status === "approved" && l.asked !== null && !load.unsent && l.asked !== l.loaded && <span className="text-sm text-muted">{t("load_asked")} {fmtNum(l.asked, lang)} · </span>}
              <span className="font-medium">{fmtNum((load.status === "approved" && !load.unsent ? l.loaded : l.asked) ?? 0, lang)}</span>
            </span>
          </li>
        ))}
      </ul>
      {children && <div className="mt-3 flex flex-wrap gap-2">{children}</div>}
    </li>
  );
}
