"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import LoadRequests from "@/components/LoadRequests";
import TripPrint from "@/components/TripPrint";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { loadCategoryOrder, sortProducts } from "@/lib/displayOrder";
import { fmtMoney, fmtNum, sellerSalePrice, today, ttc } from "@/lib/format";
import type { Client, Product, Seller } from "@/lib/types";
import {
  CASH_KINDS, balances, cashAmount, colSign, departure, isReceivedCheckOnly, loadedVsReceived, sold,
  type SellerTrip, type TripCash, type TripCashKind, type TripColumn, type TripColumnKind, type TripLine,
} from "@/lib/trips";
import Icon from "@/components/Icon";
import Loading from "@/components/Loading";
import { confirmDialog } from "@/components/Feedback";

type DepotSeller = Seller & { depot_manager?: boolean };
type Grid = Record<string, string>; // product_id -> saisie
const num = (s: string | undefined) => parseFloat(s ?? "") || 0;
const isStockProduct = (p: Product) => p.category?.trim().toLowerCase() !== "traiteur";
const priceTtc = (p: Product, s?: Seller) => ttc(sellerSalePrice(p, s?.kind ?? "retail"), p.vat_rate);

/** Recalcule le CA et la caisse d'une tournée depuis la base (appelé aussi pour les tournées liées). */
async function recomputeTotals(supabase: SupabaseClient, tripId: string) {
  const [{ data: lines }, { data: cols }, { data: cash }, { data: owner, error: ownerError }] = await Promise.all([
    supabase.from("seller_trip_lines").select("product_id,unit_price,in_car,returned").eq("trip_id", tripId),
    supabase.from("seller_trip_columns").select("*").or(`trip_id.eq.${tripId},target_trip_id.eq.${tripId}`),
    supabase.from("seller_trip_cash").select("kind,quantity,unit_amount,amount").eq("trip_id", tripId),
    supabase.from("seller_trips").select("sellers(depot_manager)").eq("id", tripId).single(),
  ]);
  if (ownerError) return { error: ownerError };
  const columns = (cols as TripColumn[]) ?? [];
  const { data: cells } = columns.length
    ? await supabase.from("seller_trip_cells").select("column_id,product_id,quantity").in("column_id", columns.map((c) => c.id))
    : { data: [] };
  const depotManager = !!(owner as unknown as { sellers: { depot_manager: boolean } | null }).sellers?.depot_manager;
  const withQty = new Set(((cells as { column_id: string; quantity: number }[]) ?? []).filter((c) => Number(c.quantity)).map((c) => c.column_id));
  const checkOnly = isReceivedCheckOnly(columns, tripId, depotManager, (c) => withQty.has(c.id));
  const sign = new Map(columns.map((c) => [c.id, colSign(c, tripId, checkOnly)]));
  const moves = new Map<string, number>();
  for (const c of (cells as { column_id: string; product_id: string; quantity: number }[]) ?? [])
    moves.set(c.product_id, (moves.get(c.product_id) ?? 0) + (sign.get(c.column_id) ?? 0) * Number(c.quantity));
  let sales = 0;
  for (const l of (lines as TripLine[]) ?? []) {
    const v = sold(Number(l.in_car) + (moves.get(l.product_id) ?? 0), l.returned === null ? null : Number(l.returned));
    if (v) sales += v * Number(l.unit_price);
  }
  const cashTotal = ((cash as TripCash[]) ?? []).reduce((s, c) => s + cashAmount(c), 0);
  return supabase.from("seller_trips")
    .update({ sales_total: Math.round(sales * 100) / 100, cash_total: Math.round(cashTotal * 100) / 100 })
    .eq("id", tripId);
}

export default function TourneesPage() {
  const { t, lang } = useI18n();
  const supabase = useMemo(() => createClient(), []);

  const [sellers, setSellers] = useState<DepotSeller[]>([]);
  const [sellerId, setSellerId] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [trips, setTrips] = useState<SellerTrip[]>([]);
  const [tripId, setTripId] = useState("");
  const [newDate, setNewDate] = useState(today());

  const [prices, setPrices] = useState<Record<string, number>>({}); // prix TTC figés (tournée clôturée)
  const [inCar, setInCar] = useState<Grid>({});
  const [ret, setRet] = useState<Grid>({});
  const [columns, setColumns] = useState<TripColumn[]>([]);
  const [cells, setCells] = useState<Record<string, Grid>>({});
  const [cash, setCash] = useState<TripCash[]>([]);
  const [adjust, setAdjust] = useState("");

  const [colForm, setColForm] = useState<{ open: boolean; kind: TripColumnKind; label: string; target: string }>(
    { open: false, kind: "in", label: "", target: "" });
  const [cashForm, setCashForm] = useState<{ kind: TripCashKind; label: string; quantity: string; unit: string; amount: string; client: string; product: string }>(
    { kind: "expense", label: "", quantity: "", unit: "", amount: "", client: "", product: "" });
  const [clients, setClients] = useState<Pick<Client, "id" | "name">[]>([]);
  const [discounts, setDiscounts] = useState<{ client_id: string; product_id: string; amount: number }[]>([]);
  const [search, setSearch] = useState("");
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [printMode, setPrintMode] = useState<"sortie" | "calcul">("sortie");

  const seller = sellers.find((s) => s.id === sellerId);
  const trip = trips.find((x) => x.id === tripId);
  const readOnly = !!trip?.closed;
  const sellerName = useCallback((id: string) => sellers.find((s) => s.id === id)?.name ?? "", [sellers]);

  useEffect(() => {
    (async () => {
      const [{ data: s }, { data: p }, { data: c }, { data: d }, catOrder] = await Promise.all([
        supabase.from("sellers").select("*").eq("active", true).order("sort_order"),
        supabase.from("products").select("*").order("sort_order"),
        supabase.from("clients").select("id,name").eq("active", true).order("name"),
        supabase.from("client_product_discounts").select("client_id,product_id,amount"),
        loadCategoryOrder(supabase),
      ]);
      setClients((c as Pick<Client, "id" | "name">[]) ?? []);
      setDiscounts((d as { client_id: string; product_id: string; amount: number }[]) ?? []);
      const list = (s as DepotSeller[]) ?? [];
      setSellers(list);
      setSellerId((cur) => cur || list[0]?.id || "");
      setProducts(sortProducts((p as Product[]) ?? [], catOrder).filter(isStockProduct));
    })();
  }, [supabase]);

  const loadTrips = useCallback(async (keep?: string) => {
    if (!sellerId) return;
    const { data } = await supabase.from("seller_trips").select("*").eq("seller_id", sellerId).order("trip_date", { ascending: false });
    const list = (data as SellerTrip[]) ?? [];
    setTrips(list);
    setTripId(keep && list.some((x) => x.id === keep) ? keep : list[0]?.id ?? "");
  }, [supabase, sellerId]);

  useEffect(() => { loadTrips(); }, [loadTrips]);

  const loadTrip = useCallback(async () => {
    setDirty(false);
    if (!tripId) { setInCar({}); setRet({}); setColumns([]); setCells({}); setCash([]); return; }
    setLoading(true);
    const [{ data: lines }, { data: cols }, { data: cashRows }] = await Promise.all([
      supabase.from("seller_trip_lines").select("*").eq("trip_id", tripId),
      supabase.from("seller_trip_columns").select("*").or(`trip_id.eq.${tripId},target_trip_id.eq.${tripId}`)
        .order("sort_order").order("created_at"),
      supabase.from("seller_trip_cash").select("*").eq("trip_id", tripId).order("created_at"),
    ]);
    const colList = (cols as TripColumn[]) ?? [];
    const { data: cellRows } = colList.length
      ? await supabase.from("seller_trip_cells").select("*").in("column_id", colList.map((c) => c.id))
      : { data: [] };
    const car: Grid = {}, back: Grid = {}, pr: Record<string, number> = {};
    for (const l of (lines as TripLine[]) ?? []) {
      if (Number(l.in_car)) car[l.product_id] = String(Number(l.in_car));
      if (l.returned !== null) back[l.product_id] = String(Number(l.returned));
      pr[l.product_id] = Number(l.unit_price);
    }
    const grid: Record<string, Grid> = Object.fromEntries(colList.map((c) => [c.id, {}]));
    for (const c of (cellRows as { column_id: string; product_id: string; quantity: number }[]) ?? [])
      grid[c.column_id][c.product_id] = String(Number(c.quantity));
    setInCar(car); setRet(back); setPrices(pr); setColumns(colList); setCells(grid);
    setCash((cashRows as TripCash[]) ?? []);
    setAdjust(trip?.credit_adjust ? String(trip.credit_adjust) : "");
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, tripId]);

  useEffect(() => { loadTrip(); }, [loadTrip]);

  /** Tournée du vendeur à cette date ; créée si besoin, avec « Voiture » = retour de sa tournée précédente. */
  async function ensureTrip(forSeller: string, date: string): Promise<string | null> {
    const { data: found } = await supabase.from("seller_trips").select("id").eq("seller_id", forSeller).eq("trip_date", date).maybeSingle();
    if (found) return (found as { id: string }).id;
    const { data: created, error } = await supabase.from("seller_trips").insert({ seller_id: forSeller, trip_date: date }).select("id").single();
    if (error || !created) { setMsg(error?.message ?? "Erreur"); return null; }
    const id = (created as { id: string }).id;
    const { data: prev } = await supabase.from("seller_trips").select("id").eq("seller_id", forSeller)
      .lt("trip_date", date).order("trip_date", { ascending: false }).limit(1).maybeSingle();
    if (prev) {
      const { data: prevLines } = await supabase.from("seller_trip_lines").select("product_id,returned")
        .eq("trip_id", (prev as { id: string }).id).gt("returned", 0);
      const s = sellers.find((x) => x.id === forSeller);
      const byId = new Map(products.map((p) => [p.id, p]));
      const rows = ((prevLines as { product_id: string; returned: number }[]) ?? [])
        .filter((l) => byId.has(l.product_id))
        .map((l) => ({ trip_id: id, product_id: l.product_id, in_car: l.returned, unit_price: priceTtc(byId.get(l.product_id)!, s) }));
      if (rows.length) await supabase.from("seller_trip_lines").insert(rows);
    }
    return id;
  }

  async function createTrip() {
    if (!sellerId || !newDate) return;
    if (dirty && !(await confirmDialog(t("trip_unsaved")))) return;
    setBusy(true);
    const id = await ensureTrip(sellerId, newDate);
    setBusy(false);
    if (id) await loadTrips(id);
  }

  async function deleteTrip() {
    if (!trip || !(await confirmDialog(t("trip_confirm_delete")))) return;
    setBusy(true);
    const { error } = await supabase.from("seller_trips").delete().eq("id", trip.id);
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    await loadTrips();
  }

  async function addColumn() {
    if (!trip) return;
    let label = colForm.label.trim();
    let target: string | null = null;
    if (colForm.kind === "out_seller") {
      if (!colForm.target) return;
      target = await ensureTrip(colForm.target, trip.trip_date);
      if (!target) return;
      label = `${seller?.name ?? ""} → ${sellerName(colForm.target)}`;
    }
    if (!label) return;
    const { data, error } = await supabase.from("seller_trip_columns")
      .insert({ trip_id: trip.id, kind: colForm.kind, label, target_trip_id: target, sort_order: columns.length })
      .select("*").single();
    if (error) { setMsg(error.message); return; }
    setColumns((c) => [...c, data as TripColumn]);
    setCells((c) => ({ ...c, [(data as TripColumn).id]: {} }));
    setColForm({ open: false, kind: "in", label: "", target: "" });
  }

  async function removeColumn(c: TripColumn) {
    if (!(await confirmDialog(t("trip_confirm_delete_col").replace("{col}", c.label)))) return;
    const { error } = await supabase.from("seller_trip_columns").delete().eq("id", c.id);
    if (error) { setMsg(error.message); return; }
    setColumns((cs) => cs.filter((x) => x.id !== c.id));
    for (const id of [c.trip_id, c.target_trip_id]) if (id) await recomputeTotals(supabase, id);
    await loadTrips(tripId);
  }

  async function addCash() {
    if (!trip) return;
    const f = cashForm;
    const isDiscount = f.kind === "discount";
    const label = isDiscount
      ? [clients.find((c) => c.id === f.client)?.name, products.find((p) => p.id === f.product)?.name].filter(Boolean).join(" · ")
      : f.label.trim();
    const row = {
      trip_id: trip.id, kind: f.kind, label,
      client_id: isDiscount && f.client ? f.client : null,
      product_id: isDiscount && f.product ? f.product : null,
      quantity: f.kind === "discount" ? num(f.quantity) : null,
      unit_amount: f.kind === "discount" ? num(f.unit) : null,
      amount: f.kind === "discount" ? num(f.quantity) * num(f.unit) : num(f.amount),
    };
    if (!row.amount) return;
    const { data, error } = await supabase.from("seller_trip_cash").insert(row).select("*").single();
    if (error) { setMsg(error.message); return; }
    setCash((c) => [...c, data as TripCash]);
    setCashForm({ kind: f.kind, label: "", quantity: "", unit: "", amount: "", client: f.client, product: "" });
    await recomputeTotals(supabase, trip.id);
    await loadTrips(trip.id);
  }

  async function removeCash(id: string) {
    if (!trip || !(await confirmDialog(t("confirm_delete")))) return;
    await supabase.from("seller_trip_cash").delete().eq("id", id);
    setCash((c) => c.filter((x) => x.id !== id));
    await recomputeTotals(supabase, trip.id);
    await loadTrips(trip.id);
  }

  // ---- Calculs de la grille ----
  const shown = useMemo(() => {
    const used = new Set([...Object.keys(inCar), ...Object.keys(ret), ...Object.values(cells).flatMap((g) => Object.keys(g))]);
    return products.filter((p) => p.active || used.has(p.id));
  }, [products, inCar, ret, cells]);

  const checkOnly = useMemo(
    () => isReceivedCheckOnly(columns, tripId, !!seller?.depot_manager, (c) => Object.values(cells[c.id] ?? {}).some((v) => num(v) !== 0)),
    [columns, cells, tripId, seller]);

  const rows = useMemo(() => shown.map((p) => {
    const dep = departure(num(inCar[p.id]), columns.map((c) => ({ sign: colSign(c, tripId, checkOnly), qty: num(cells[c.id]?.[p.id]) })));
    const back = ret[p.id] === undefined || ret[p.id] === "" ? null : num(ret[p.id]);
    const v = sold(dep, back);
    const price = readOnly && prices[p.id] !== undefined ? prices[p.id] : priceTtc(p, seller);
    const filled = !!(inCar[p.id] || back !== null || columns.some((c) => cells[c.id]?.[p.id]));
    return { p, dep, back, sold: v, price, total: (v ?? 0) * price, filled };
  }), [shown, inCar, ret, columns, cells, tripId, checkOnly, readOnly, prices, seller]);

  // Contrôle : chargement saisi ici contre quantités déduites sur la fiche de l'autre vendeur
  const received = columns.filter((c) => c.trip_id !== tripId);
  const gaps = useMemo(() => new Map(checkOnly
    ? shown.map((p) => ({ p, ...loadedVsReceived(columns, tripId, (c) => num(cells[c.id]?.[p.id])) }))
      .filter((g) => g.loaded !== g.received).map((g) => [g.p.id, g] as const)
    : []), [checkOnly, shown, columns, cells, tripId]);

  const salesTotal = rows.reduce((s, r) => s + r.total, 0);
  const cashTotal = cash.reduce((s, c) => s + cashAmount(c), 0);
  const balance = useMemo(() => {
    const list = trips.map((x) => (x.id === tripId ? { ...x, credit_adjust: num(adjust) } : x));
    return balances(list).get(tripId);
  }, [trips, tripId, adjust]);
  const previousCredit = balance?.before ?? 0;
  const remaining = previousCredit + salesTotal - cashTotal;

  const grouped = useMemo(() => {
    const s = search.trim().toLowerCase();
    const map = new Map<string, typeof rows>();
    for (const r of rows) {
      if (onlyFilled && !r.filled) continue;
      if (s && !(r.p.name.toLowerCase().includes(s) || (r.p.category ?? "").toLowerCase().includes(s))) continue;
      const cat = r.p.category || "—";
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(r);
    }
    return Array.from(map.entries());
  }, [rows, search, onlyFilled]);

  /** Retour vide = 0 pour les produits emportés (après avoir saisi les restants). */
  function fillZeroReturns() {
    const empty = rows.filter((r) => r.dep !== 0 && r.back === null).map((r) => r.p.id);
    if (!empty.length) return;
    setRet((g) => ({ ...g, ...Object.fromEntries(empty.map((id) => [id, "0"])) }));
    setDirty(true);
  }

  function edit(setter: (fn: (g: Grid) => Grid) => void, pid: string, v: string) {
    setDirty(true);
    setter((g) => { const c = { ...g }; if (v === "") delete c[pid]; else c[pid] = v; return c; });
  }

  async function save(): Promise<boolean> {
    if (!trip) return false;
    setBusy(true);
    // Chargement ajouté depuis l'ouverture de la page (demande acceptée) : sans lui, vendu et CA seraient faux
    const { data: now, error: nowError } = await supabase.from("seller_trip_columns").select("*")
      .or(`trip_id.eq.${trip.id},target_trip_id.eq.${trip.id}`).order("sort_order").order("created_at");
    const added = ((now as TripColumn[]) ?? []).filter((c) => !columns.some((x) => x.id === c.id));
    if (nowError || added.length) {
      const { data: newCells, error: cellsError } = added.length
        ? await supabase.from("seller_trip_cells").select("*").in("column_id", added.map((c) => c.id)) : { data: [], error: null };
      setBusy(false);
      if (nowError || cellsError) { setMsg((nowError ?? cellsError)!.message); return false; }
      const grid: Record<string, Grid> = Object.fromEntries(added.map((c) => [c.id, {}]));
      for (const c of newCells as { column_id: string; product_id: string; quantity: number }[]) grid[c.column_id][c.product_id] = String(Number(c.quantity));
      setColumns((cs) => [...cs, ...added]);
      setCells((g) => ({ ...g, ...grid }));
      setMsg(t("trip_new_load"));
      return false;
    }
    const lines = rows.filter((r) => r.filled).map((r) => ({
      trip_id: trip.id, product_id: r.p.id, unit_price: Math.round(r.price * 100) / 100,
      in_car: num(inCar[r.p.id]), returned: r.back,
    }));
    // Une colonne de contrôle appartient à la fiche de l'autre vendeur : ne pas la réécrire d'ici
    const editable = columns.filter((c) => c.trip_id === trip.id || !checkOnly);
    const cellRows = editable.flatMap((c) => Object.entries(cells[c.id] ?? {})
      .filter(([, v]) => num(v) !== 0).map(([product_id, v]) => ({ column_id: c.id, product_id, quantity: num(v) })));
    let error = (await supabase.from("seller_trip_lines").delete().eq("trip_id", trip.id)).error;
    if (!error && lines.length) error = (await supabase.from("seller_trip_lines").insert(lines)).error;
    if (!error && editable.length) error = (await supabase.from("seller_trip_cells").delete().in("column_id", editable.map((c) => c.id))).error;
    if (!error && cellRows.length) error = (await supabase.from("seller_trip_cells").insert(cellRows)).error;
    if (!error) error = (await supabase.from("seller_trips").update({ credit_adjust: num(adjust) }).eq("id", trip.id)).error;
    if (!error) {
      // Les colonnes partagées changent aussi le stock de l'autre vendeur
      const related = new Set([trip.id, ...columns.flatMap((c) => [c.trip_id, c.target_trip_id ?? ""]).filter(Boolean)]);
      for (const id of related) error ||= (await recomputeTotals(supabase, id)).error;
    }
    setBusy(false);
    if (error) { setMsg(error.message); return false; }
    setDirty(false);
    setMsg(t("saved"));
    await loadTrips(trip.id);
    return true;
  }

  /** Clôture : quantités vendues -> ventes ; pour le responsable du dépôt, retour -> inventaire. */
  async function closeTrip() {
    if (!trip || !seller) return;
    if (rows.some((r) => r.dep !== 0 && r.back === null) && !(await confirmDialog(t("trip_missing_returns")))) return;
    if (!(await save())) return;
    setBusy(true);
    const soldRows = rows.filter((r) => (r.sold ?? 0) > 0);
    const sales = soldRows.map((r) => ({
      product_id: r.p.id, seller_id: seller.id, sale_date: trip.trip_date, quantity: r.sold!,
      purchase_price: r.p.purchase_price, sale_price: sellerSalePrice(r.p, seller.kind),
    }));
    const keep = soldRows.map((r) => r.p.id);
    let error = sales.length
      ? (await supabase.from("sales").upsert(sales, { onConflict: "product_id,seller_id,sale_date" })).error : null;
    if (!error) {
      let del = supabase.from("sales").delete().eq("seller_id", seller.id).eq("sale_date", trip.trip_date);
      if (keep.length) del = del.not("product_id", "in", `(${keep.join(",")})`);
      error = (await del).error;
    }
    if (!error && seller.depot_manager) {
      const counts = rows.filter((r) => r.back !== null).map((r) => ({
        count_date: trip.trip_date, product_id: r.p.id, quantity: r.back!, unit_cost: r.p.purchase_price,
      }));
      if (counts.length) error = (await supabase.from("inventory_counts").upsert(counts, { onConflict: "count_date,product_id" })).error;
    }
    if (!error) error = (await supabase.from("seller_trips").update({ closed: true }).eq("id", trip.id)).error;
    setBusy(false);
    if (error) { setMsg(error.message); return; }
    setMsg(seller.depot_manager ? t("trip_closed_depot") : t("trip_closed"));
    await loadTrips(trip.id);
  }

  async function reopenTrip() {
    if (!trip) return;
    await supabase.from("seller_trips").update({ closed: false }).eq("id", trip.id);
    await loadTrips(trip.id);
  }

  // Produits ayant une remise pour le client choisi (sinon tout le catalogue)
  const discountProducts = products.filter((p) => discounts.some((d) => d.client_id === cashForm.client && d.product_id === p.id));
  const otherSellers = sellers.filter((s) => s.id !== sellerId);
  const inputCls = "w-16 rounded border border-border bg-surface px-1 py-1 text-center outline-none focus:border-focus disabled:bg-transparent disabled:border-transparent";
  const cashLabel = (k: TripCashKind) => t(`trip_cash_${k}`);

  function print(mode: "sortie" | "calcul") {
    flushSync(() => setPrintMode(mode));
    window.print();
  }

  const printColumns = columns.filter((c) => colSign(c, tripId, checkOnly) !== 0); // pas les colonnes de contrôle

  return (
    <>
    {trip && (
      <TripPrint mode={printMode} seller={seller?.name ?? ""} date={trip.trip_date}
        columns={printColumns.map((c) => ({ label: c.label, sign: colSign(c, tripId, checkOnly) }))}
        rows={rows.map((r) => ({
          id: r.p.id, name: r.p.name, category: r.p.category || "—", price: r.price, inCar: num(inCar[r.p.id]),
          moves: printColumns.map((c) => colSign(c, tripId, checkOnly) * num(cells[c.id]?.[r.p.id])),
          dep: r.dep, back: r.back, sold: r.sold, total: r.total,
        }))}
        cash={cash} salesTotal={salesTotal} previousCredit={previousCredit} remaining={remaining} />
    )}
    <div className="no-print pb-28">
      <div className="mb-4">
        <h1 className="page-title">{t("trip_title")}</h1>
        <p className="text-sm text-muted">{t("trip_hint")}</p>
      </div>

      <LoadRequests sellers={sellers} products={products} onLoaded={() => { if (!dirty) void loadTrips(tripId).then(loadTrip); }} />

      {/* Vendeur + tournée */}
      <div className="card mb-3 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[140px]">
          <label className="mb-1 block text-xs font-medium text-muted">{t("seller")}</label>
          <div className="flex flex-wrap gap-1.5">
            {sellers.map((s) => (
              <button key={s.id} onClick={async () => { if (!dirty || (await confirmDialog(t("trip_unsaved")))) setSellerId(s.id); }}
                aria-pressed={sellerId === s.id} className="chip">
                {s.name}{s.depot_manager ? " · " + t("trip_depot") : ""}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted">{t("trip_pick")}</label>
          <select value={tripId} onChange={async (e) => {
              const next = e.target.value; // lu avant l'attente : React remet le select à sa valeur
              if (!dirty || (await confirmDialog(t("trip_unsaved")))) setTripId(next);
            }}
            className="rounded-lg border border-border bg-surface px-3 py-2">
            {trips.length === 0 && <option value="">—</option>}
            {trips.map((x) => (
              <option key={x.id} value={x.id}>{x.trip_date}{x.closed ? " ✓" : ""}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted">{t("trip_new")}</label>
          <div className="flex gap-1.5">
            <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)}
              className="rounded-lg border border-border bg-surface px-3 py-2" />
            <button onClick={createTrip} disabled={busy || !newDate}
              className="btn btn-primary">
              + {t("trip_create")}
            </button>
          </div>
        </div>
        {trip && (
          <div className="ms-auto flex gap-2">
            {readOnly ? (
              <button onClick={reopenTrip} disabled={busy} className="btn btn-outline">
                <Icon name="lock_open" /> {t("trip_reopen")}
              </button>
            ) : (
              <button onClick={deleteTrip} disabled={busy}
                className="btn btn-outline text-danger">
                <Icon name="delete" /> {t("trip_delete")}
              </button>
            )}
          </div>
        )}
      </div>

      {msg && <p className="mb-3 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent">{msg}</p>}

      {!trip ? (
        <p className="p-8 text-center text-muted">{t("trip_none")}</p>
      ) : loading ? (
        <Loading />
      ) : (
        <>
          {readOnly && <p className="mb-3 rounded-lg bg-success/10 px-3 py-2 text-sm text-success"><Icon name="check" /> {t("trip_is_closed")}</p>}

          {/* Barre d'outils */}
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="segmented">
              <button onClick={() => setOnlyFilled(false)}
                aria-pressed={!onlyFilled} className="segment">{t("filter_all")}</button>
              <button onClick={() => setOnlyFilled(true)}
                aria-pressed={onlyFilled} className="segment">{t("trip_filled")}</button>
            </div>
            {!readOnly && (
              <button onClick={() => setColForm((f) => ({ ...f, open: !f.open }))}
                className="btn btn-outline btn-sm">
                + {t("trip_add_column")}
              </button>
            )}
            {!readOnly && (
              <button onClick={fillZeroReturns} className="btn btn-outline btn-sm">
                <Icon name="fact_check" /> {t("trip_fill_zero")}
              </button>
            )}
            <button onClick={() => print("sortie")}
              className="btn btn-outline btn-sm">
              <Icon name="print" /> {t("trip_sheet_out")}
            </button>
            <button onClick={() => print("calcul")}
              className="btn btn-outline btn-sm">
              <Icon name="print" /> {t("trip_sheet_calc")}
            </button>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search")}
              className="ms-auto w-40 rounded-lg border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:border-focus sm:w-56" />
          </div>

          {colForm.open && (
            <div className="card mb-3 flex flex-wrap items-center gap-2 p-3 text-sm">
              <select value={colForm.kind} onChange={(e) => setColForm((f) => ({ ...f, kind: e.target.value as TripColumnKind }))}
                className="rounded-lg border border-border bg-surface px-3 py-1.5">
                <option value="in">{t("trip_col_in")}</option>
                <option value="out_seller">{t("trip_col_out_seller")}</option>
                <option value="out_client">{t("trip_col_out_client")}</option>
              </select>
              {colForm.kind === "out_seller" ? (
                <select value={colForm.target} onChange={(e) => setColForm((f) => ({ ...f, target: e.target.value }))}
                  className="rounded-lg border border-border bg-surface px-3 py-1.5">
                  <option value="">{t("seller")}…</option>
                  {otherSellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              ) : (
                <input value={colForm.label} onChange={(e) => setColForm((f) => ({ ...f, label: e.target.value }))}
                  placeholder={colForm.kind === "in" ? t("trip_col_in_ph") : t("trip_col_client_ph")}
                  className="rounded-lg border border-border bg-surface px-3 py-1.5" />
              )}
              <button onClick={addColumn} className="btn btn-primary btn-sm">{t("add")}</button>
            </div>
          )}

          {/* Contrôle du chargement avec la fiche de l'autre vendeur */}
          {checkOnly && received.length === 0 && (
            <p className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger"><Icon name="warning" /> {t("trip_check_missing")}</p>
          )}
          {checkOnly && received.length > 0 && gaps.size === 0 && (
            <p className="mb-3 rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
              <Icon name="check" /> {t("trip_check_ok").replace("{col}", received.map((c) => c.label).join(", "))}
            </p>
          )}
          {checkOnly && received.length > 0 && gaps.size > 0 && (
            <div className="mb-3 rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
              <p className="font-medium">
                <Icon name="warning" /> {t("trip_check_gaps").replace("{n}", String(gaps.size)).replace("{col}", received.map((c) => c.label).join(", "))}
              </p>
              <ul className="mt-1 list-disc ps-6">
                {[...gaps.values()].map((g) => (
                  <li key={g.p.id}>
                    <bdi>{g.p.name}</bdi> : {t("trip_check_line").replace("{a}", fmtNum(g.loaded, lang)).replace("{b}", fmtNum(g.received, lang))}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!checkOnly && !seller?.depot_manager && received.length > 0 && (
            <p className="mb-3 rounded-lg bg-accent/10 px-3 py-2 text-sm text-accent">{t("trip_check_fallback")}</p>
          )}

          {/* Grille produits */}
          <div className="card max-h-[calc(100dvh-11rem)] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 z-10 bg-surface text-xs text-muted shadow-[0_1px_0_var(--border)]">
                <tr>
                  <th className="px-2 py-2 text-start">{t("product")}</th>
                  <th className="px-2 py-2">{t("trip_price")}</th>
                  <th className="px-2 py-2">{t("trip_in_car")}</th>
                  {columns.map((c) => {
                    const sign = colSign(c, tripId, checkOnly);
                    return (
                      <th key={c.id} className={`px-2 py-2 ${sign < 0 ? "text-danger" : sign > 0 ? "text-success" : ""}`}>
                        {sign < 0 ? "−" : sign > 0 ? "+" : `${t("trip_check_col")} :`} {c.label}
                        {!readOnly && c.trip_id === tripId && (
                          <button onClick={() => removeColumn(c)} className="ms-1 text-muted hover:text-danger" aria-label={t("delete")}>×</button>
                        )}
                      </th>
                    );
                  })}
                  <th className="px-2 py-2">{t("trip_departure")}</th>
                  <th className="px-2 py-2">{t("trip_returned")}</th>
                  <th className="px-2 py-2">{t("trip_sold")}</th>
                  <th className="px-2 py-2 text-end">{t("total")}</th>
                </tr>
              </thead>
              <tbody>
                {grouped.map(([cat, items]) => (
                  <FragmentRows key={cat} cat={cat} span={columns.length + 7}>
                    {items.map((r) => (
                      <tr key={r.p.id} className={`border-t border-border ${r.filled ? "bg-primary-container/30" : ""}`}>
                        <td className="max-w-[220px] truncate px-2 py-1 font-medium" title={r.p.name}>{r.p.name}</td>
                        <td className="px-2 py-1 text-center text-muted">{fmtNum(r.price, lang)}</td>
                        <td className="px-1 py-1 text-center">
                          <input type="number" inputMode="decimal" disabled={readOnly} value={inCar[r.p.id] ?? ""}
                            onChange={(e) => edit(setInCar, r.p.id, e.target.value)} className={inputCls} />
                        </td>
                        {columns.map((c) => (
                          <td key={c.id} className={`px-1 py-1 text-center ${gaps.has(r.p.id) && c.trip_id !== tripId ? "bg-danger/10 text-danger" : ""}`}>
                            <input type="number" inputMode="decimal" disabled={readOnly || (checkOnly && c.trip_id !== tripId)} value={cells[c.id]?.[r.p.id] ?? ""}
                              onChange={(e) => { const v = e.target.value; edit((fn) => setCells((g) => ({ ...g, [c.id]: fn(g[c.id] ?? {}) })), r.p.id, v); }}
                              className={inputCls} />
                          </td>
                        ))}
                        <td className="px-2 py-1 text-center font-semibold">{r.dep ? fmtNum(r.dep, lang) : ""}</td>
                        <td className="px-1 py-1 text-center">
                          <input type="number" inputMode="decimal" disabled={readOnly} value={ret[r.p.id] ?? ""}
                            onChange={(e) => edit(setRet, r.p.id, e.target.value)} className={inputCls} />
                        </td>
                        <td className={`px-2 py-1 text-center font-semibold ${(r.sold ?? 0) < 0 ? "text-danger" : ""}`}>
                          {r.sold ? fmtNum(r.sold, lang) : ""}
                        </td>
                        <td className="px-2 py-1 text-end">{r.total ? fmtMoney(r.total, lang) : ""}</td>
                      </tr>
                    ))}
                  </FragmentRows>
                ))}
              </tbody>
            </table>
          </div>

          {/* Caisse */}
          <div className="card mt-5 p-4">
            <h2 className="mb-3 font-medium">{t("trip_cash_title")}</h2>
            <table className="mb-3 w-full text-sm">
              <tbody>
                <tr className="border-b border-border">
                  <td className="py-1.5">{t("trip_sales_total")}</td>
                  <td className="py-1.5 text-end font-semibold">{fmtMoney(salesTotal, lang)}</td><td />
                </tr>
                <tr className="border-b border-border">
                  <td className="py-1.5">{t("trip_previous_credit")}</td>
                  <td className="py-1.5 text-end">{fmtMoney(previousCredit, lang)}</td><td />
                </tr>
                {cash.map((c) => (
                  <tr key={c.id} className="border-b border-border">
                    <td className="py-1.5">
                      <span className="me-2 rounded bg-background px-1.5 py-0.5 text-xs text-muted">{cashLabel(c.kind)}</span>
                      {c.label}
                      {c.kind === "discount" && c.quantity != null && (
                        <span className="text-muted"> · {fmtNum(Number(c.quantity), lang)} × {fmtNum(Number(c.unit_amount), lang)}</span>
                      )}
                    </td>
                    <td className="py-1.5 text-end text-danger">− {fmtMoney(cashAmount(c), lang)}</td>
                    <td className="w-8 text-end">
                      {!readOnly && !c.source_id && <button onClick={() => removeCash(c.id)} className="text-muted hover:text-danger" aria-label={t("delete")}>×</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {!readOnly && (
              <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                <select value={cashForm.kind} onChange={(e) => setCashForm((f) => ({ ...f, kind: e.target.value as TripCashKind }))}
                  className="rounded-lg border border-border bg-surface px-2 py-1.5">
                  {CASH_KINDS.map((k) => <option key={k} value={k}>{cashLabel(k)}</option>)}
                </select>
                {cashForm.kind !== "discount" && (
                  <input value={cashForm.label} onChange={(e) => setCashForm((f) => ({ ...f, label: e.target.value }))}
                    placeholder={t("trip_label_ph")}
                    className="min-w-[160px] flex-1 rounded-lg border border-border bg-surface px-3 py-1.5" />
                )}
                {cashForm.kind === "discount" ? (
                  <>
                    <select value={cashForm.client} aria-label={t("trip_client")}
                      onChange={(e) => setCashForm((f) => ({ ...f, client: e.target.value, product: "", unit: "" }))}
                      className="rounded-lg border border-border bg-surface px-2 py-1.5">
                      <option value="">{t("trip_client")}…</option>
                      {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <select value={cashForm.product} aria-label={t("product")}
                      onChange={(e) => {
                        const product = e.target.value;
                        const d = discounts.find((x) => x.client_id === cashForm.client && x.product_id === product);
                        setCashForm((f) => ({ ...f, product, unit: d ? String(Number(d.amount)) : f.unit }));
                      }}
                      className="max-w-[260px] rounded-lg border border-border bg-surface px-2 py-1.5">
                      <option value="">{t("product")}…</option>
                      {(discountProducts.length ? discountProducts : products).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <input type="number" inputMode="decimal" value={cashForm.quantity} placeholder={t("trip_qty")}
                      onChange={(e) => setCashForm((f) => ({ ...f, quantity: e.target.value }))}
                      className="w-20 rounded-lg border border-border bg-surface px-2 py-1.5" />
                    <span>×</span>
                    <input type="number" inputMode="decimal" value={cashForm.unit} placeholder={t("trip_unit_discount")}
                      onChange={(e) => setCashForm((f) => ({ ...f, unit: e.target.value }))}
                      className="w-24 rounded-lg border border-border bg-surface px-2 py-1.5" />
                    <span className="text-muted">= {fmtMoney(num(cashForm.quantity) * num(cashForm.unit), lang)}</span>
                  </>
                ) : (
                  <input type="number" inputMode="decimal" value={cashForm.amount} placeholder={t("amount")}
                    onChange={(e) => setCashForm((f) => ({ ...f, amount: e.target.value }))}
                    className="w-28 rounded-lg border border-border bg-surface px-2 py-1.5" />
                )}
                <button onClick={addCash} className="btn btn-primary btn-sm">+ {t("trip_add_line")}</button>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs text-muted">
              {t("trip_adjust")}
              <input type="number" inputMode="decimal" disabled={readOnly} value={adjust}
                onChange={(e) => { setAdjust(e.target.value); setDirty(true); }}
                className="w-28 rounded border border-border bg-surface px-2 py-1" />
            </label>
          </div>

          {/* Barre fixe */}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface md:ms-64">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 p-3 md:px-6">
              <div>
                <div className="text-xs text-muted">{t("trip_sales_total")}</div>
                <div className="text-lg font-bold">{fmtMoney(salesTotal, lang)}</div>
              </div>
              <div>
                <div className="text-xs text-muted">{t("trip_remaining")}</div>
                <div className={`text-lg font-bold ${remaining > 0.005 ? "text-danger" : "text-success"}`}>{fmtMoney(remaining, lang)}</div>
              </div>
              {!readOnly && (
                <div className="ms-auto flex gap-2">
                  <button onClick={save} disabled={busy}
                    className="btn btn-outline">
                    {busy ? t("saving") : t("save")}{dirty ? " •" : ""}
                  </button>
                  <button onClick={closeTrip} disabled={busy}
                    className="btn btn-primary">
                    <Icon name="check" /> {t("trip_close")}
                  </button>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
    </>
  );
}

function FragmentRows({ cat, span, children }: { cat: string; span: number; children: ReactNode }) {
  return (
    <>
      <tr className="bg-primary-container text-on-primary-container">
        <td colSpan={span} className="border-y-2 border-primary/40 px-3 py-2 text-sm font-bold uppercase tracking-wide">{cat}</td>
      </tr>
      {children}
    </>
  );
}
