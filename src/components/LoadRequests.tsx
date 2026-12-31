"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import type { LoadLine, RepLoad } from "@/lib/rep";
import type { Product, Seller } from "@/lib/types";
import { confirmDialog, notify } from "@/components/Feedback";
import Icon from "@/components/Icon";
import LoadCard from "@/components/rep/LoadCard";
import LoadForm from "@/components/rep/LoadForm";

/** Page Tournées : demandes de chargement des vendeurs et chargement direct depuis le dépôt. */
export default function LoadRequests({ sellers, products, onLoaded }: {
  sellers: (Seller & { depot_manager?: boolean })[];
  products: Product[]; // déjà triés
  onLoaded: () => void;
}) {
  const { t } = useI18n();
  const supabase = useMemo(() => createClient(), []);
  const [loads, setLoads] = useState<RepLoad[] | null>(null);
  const [form, setForm] = useState<{ request?: RepLoad; id: string; stock: Map<string, number> } | null>(null);
  const depot = sellers.find((s) => s.depot_manager);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("load_requests").select("*").eq("status", "pending").order("created_at");
    if (error) return; // migration pas encore exécutée : rien à afficher
    const list = data as { id: string; seller_id: string; created_at: string }[];
    const { data: lines } = list.length
      ? await supabase.from("load_request_lines").select("*").in("request_id", list.map((r) => r.id)) : { data: [] };
    const byId = new Map(products.map((p) => [p.id, p]));
    setLoads(list.map((r) => ({
      ...r, status: "pending", seller: sellers.find((s) => s.id === r.seller_id)?.name ?? "—",
      lines: ((lines as { request_id: string; product_id: string; quantity: number }[]) ?? []).filter((l) => l.request_id === r.id).map((l) => {
        const p = byId.get(l.product_id);
        return { product_id: l.product_id, name: p?.name ?? "—", category: p?.category ?? null, sort_order: products.indexOf(p!), asked: Number(l.quantity), loaded: null };
      }),
    })));
  }, [supabase, products, sellers]);

  useEffect(() => {
    void load();
    addEventListener("focus", load); // une demande a pu arriver entre-temps
    return () => removeEventListener("focus", load);
  }, [load]);

  if (!loads || !depot) return null;
  const targets = sellers.filter((s) => !s.depot_manager && s.kind === "retail");
  const fail = (code: string) => notify(["already_decided", "no_depot", "unauthorized"].includes(code) ? t(`rep_err_${code}`) : code);

  async function open(request?: RepLoad) {
    const { data, error } = await supabase.rpc("seller_stock", { p_seller: depot!.id });
    if (error) return fail(error.message);
    // Même identifiant si l'envoi est refait : jamais deux chargements pour un seul.
    setForm({ request, id: request?.id ?? crypto.randomUUID(), stock: new Map((data as { product_id: string; quantity: number }[]).map((s) => [s.product_id, Number(s.quantity)])) });
  }

  async function submit(lines: LoadLine[], sellerId: string) {
    const { error } = await supabase.rpc("record_load", { p_id: form!.id, p_seller: sellerId, p_lines: lines });
    if (error) fail(error.message);
    else { setForm(null); notify(t("load_done")); onLoaded(); }
    await load();
  }

  async function refuse(id: string) {
    if (!(await confirmDialog(t("load_refuse_confirm")))) return;
    const { error } = await supabase.rpc("refuse_load", { p_id: id });
    if (error) fail(error.message);
    await load();
  }

  return (
    <section className="mb-3">
      {form ? (
        <div className="card max-h-[70dvh] overflow-auto p-4 pb-0">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="font-medium">{form.request ? `${t("load_request")} · ${form.request.seller}` : t("load_new")}</h2>
            <button onClick={() => setForm(null)} className="btn btn-outline btn-sm">{t("cancel")}</button>
          </div>
          <LoadForm key={form.id} products={products.filter((p) => p.active || form.request?.lines.some((l) => l.product_id === p.id))} stock={form.stock}
            sellers={form.request ? [{ id: form.request.seller_id, name: form.request.seller }] : targets}
            initial={form.request && Object.fromEntries(form.request.lines.map((l) => [l.product_id, l.asked ?? 0]))} onSubmit={submit} />
        </div>
      ) : (
        <>
          {loads.length > 0 && (
            <>
              <h2 className="mb-2 px-1 font-medium">{t("load_waiting")}</h2>
              <ul className="card mb-3 divide-y divide-border">
                {loads.map((l) => (
                  <LoadCard key={l.id} load={l} order={products.map((p) => p.category ?? "")}>
                    <button onClick={() => open(l)} className="btn btn-primary btn-sm"><Icon name="check" /> {t("load_review")}</button>
                    <button onClick={() => refuse(l.id)} className="btn btn-outline btn-sm">{t("load_refuse")}</button>
                  </LoadCard>
                ))}
              </ul>
            </>
          )}
          {targets.length > 0 && <button onClick={() => open()} className="btn btn-tonal"><Icon name="local_shipping" /> {t("load_new")}</button>}
        </>
      )}
    </section>
  );
}
