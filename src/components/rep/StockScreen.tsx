"use client";

import { useMemo } from "react";
import { useI18n } from "@/lib/i18n";
import { sortProducts } from "@/lib/displayOrder";
import { fmtNum } from "@/lib/format";
import { applyLoads, type LoadLine, type RepLoad, type RepOp, type RepSnapshot } from "@/lib/rep";
import { addOps } from "@/lib/repStore";
import { confirmDialog, notify } from "@/components/Feedback";
import Icon from "@/components/Icon";
import { BackLink } from "@/components/rep/ClientScreen";
import LoadCard from "@/components/rep/LoadCard";
import LoadForm from "@/components/rep/LoadForm";

/** Stock de la voiture, demandes de chargement ; pour le responsable du dépôt, réponses et chargement direct. */
export default function StockScreen({ snapshot, queue, id }: { snapshot: RepSnapshot; queue: RepOp[]; id: string }) {
  const { t, lang } = useI18n();
  const { stock, loads } = useMemo(() => applyLoads(snapshot, queue), [snapshot, queue]);
  const order = useMemo((): string[] => { try { return JSON.parse(snapshot.category_order ?? "[]"); } catch { return []; } }, [snapshot.category_order]);
  if (!snapshot.stock) return <p className="card p-6 text-center text-muted">{t("rep_stock_missing")}</p>;

  const depot = !!snapshot.seller.depot_manager;
  const sellers = snapshot.load_sellers ?? [];
  const send = (op: Parameters<typeof addOps>[0], done: string) => {
    try { addOps(op); } catch { return notify(t("rep_not_saved")); }
    notify(t(done));
    if (id) location.replace("#/stock");
  };

  const request = loads.find((l) => l.id === id && l.status === "pending");
  if (depot ? id === "charger" || request : id === "demande")
    return (
      <>
        <BackLink href="#/stock">{request ? `${t("load_request")} · ${request.seller}` : t(depot ? "load_new" : "load_ask")}</BackLink>
        <LoadForm key={id} products={sortProducts(snapshot.products, order).filter((p) => p.category?.trim().toLowerCase() !== "traiteur")}
          stock={new Map(stock.map((s) => [s.product_id, s.quantity]))}
          sellers={depot ? (request ? [{ id: request.seller_id, name: request.seller }] : sellers) : undefined}
          initial={request && Object.fromEntries(request.lines.map((l) => [l.product_id, l.asked ?? 0]))}
          onSubmit={(lines: LoadLine[], seller_id: string) => depot
            ? send({ type: "load", client_id: "", request_id: request?.id, seller_id, lines }, "load_done")
            : send({ type: "load_request", client_id: "", lines }, "load_sent")} />
      </>
    );

  const drop = async (l: RepLoad) => {
    if (!(await confirmDialog(t(depot ? "load_refuse_confirm" : "load_cancel_confirm")))) return;
    send({ type: depot ? "load_refuse" : "load_cancel", client_id: "", request_id: l.id }, depot ? "load_refused" : "load_cancelled");
  };
  const pending = loads.filter((l) => l.status === "pending");
  const past = loads.filter((l) => l.status !== "pending");
  const rows = sortProducts(stock, order);

  return (
    <>
      <h1 className="mb-3 text-xl font-medium">{t(depot ? "rep_stock_depot" : "rep_stock_car")}</h1>
      {(!depot || sellers.length > 0) && (
        <a href={depot ? "#/stock/charger" : "#/stock/demande"} className="btn btn-primary mb-4 min-h-12 w-full">
          <Icon name="local_shipping" /> {t(depot ? "load_new" : "load_ask")}
        </a>
      )}
      {pending.length > 0 && (
        <section className="mb-4">
          <h2 className="mb-2 px-1 font-medium">{t("load_waiting")}</h2>
          <ul className="card divide-y divide-border">
            {pending.map((l) => (
              <LoadCard key={l.id} load={l} order={order}>
                {depot && <a href={`#/stock/${l.id}`} className="btn btn-primary min-h-11"><Icon name="check" /> {t("load_review")}</a>}
                <button onClick={() => drop(l)} className="btn btn-outline min-h-11">{t(depot ? "load_refuse" : "load_cancel")}</button>
              </LoadCard>
            ))}
          </ul>
        </section>
      )}
      {rows.length === 0 ? <p className="card p-6 text-center text-muted">{t("rep_stock_empty")}</p> : (
        <ul className="card divide-y divide-border overflow-hidden">
          {rows.map((r, i) => (
            <li key={r.product_id}>
              {(i === 0 || r.category !== rows[i - 1].category) && (
                <h2 className="bg-background px-4 py-1.5 text-sm font-medium text-muted">{r.category || "—"}</h2>
              )}
              <div className="flex items-center justify-between gap-3 px-4 py-2">
                <span className="min-w-0">
                  <span className="block font-medium leading-snug"><bdi>{r.name}</bdi></span>
                  {r.sold !== 0 && <span className="text-sm text-muted">{t("trip_departure")} {fmtNum(r.loaded, lang)} · {t("trip_sold")} {fmtNum(r.sold, lang)}</span>}
                </span>
                <span className={`shrink-0 text-xl font-medium ${r.quantity < 0 ? "text-danger" : ""}`}>{fmtNum(r.quantity, lang)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 px-1 text-sm text-muted">{t("rep_stock_rule")}</p>
      {past.length > 0 && (
        <section className="mt-4">
          <h2 className="mb-2 px-1 font-medium">{t("load_past")}</h2>
          <ul className="card divide-y divide-border">{past.map((l) => <LoadCard key={l.id} load={l} order={order} />)}</ul>
        </section>
      )}
    </>
  );
}
