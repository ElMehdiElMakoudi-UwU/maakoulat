// Calculs d'une fiche de tournée (cf. supabase/migration_trips.sql).

export type TripColumnKind = "in" | "out_seller" | "out_client";
export type TripCashKind = "expense" | "discount" | "deposit" | "cash";

export interface SellerTrip {
  id: string;
  seller_id: string;
  trip_date: string; // YYYY-MM-DD
  closed: boolean;
  sales_total: number;
  cash_total: number;
  credit_adjust: number;
}

export interface TripLine {
  product_id: string;
  unit_price: number; // TTC
  in_car: number;
  returned: number | null;
}

export interface TripColumn {
  id: string;
  trip_id: string;
  kind: TripColumnKind;
  label: string;
  target_trip_id: string | null;
  sort_order: number;
}

export interface TripCash {
  id: string;
  trip_id: string;
  kind: TripCashKind;
  label: string;
  quantity: number | null;
  unit_amount: number | null;
  amount: number;
  source_id?: string | null; // remise ou versement : s'annule sur la page Caisse vendeurs
}

export const CASH_KINDS: TripCashKind[] = ["expense", "discount", "deposit", "cash"];

type ColumnRef = Pick<TripColumn, "trip_id" | "kind" | "target_trip_id">;

/**
 * Signe d'une colonne vue depuis la tournée `tripId` : entrée +1, sortie -1,
 * 0 pour une colonne reçue d'un autre vendeur qui ne sert que de contrôle.
 */
export function colSign(c: ColumnRef, tripId: string, receivedIsCheck: boolean): number {
  if (c.trip_id === tripId) return c.kind === "in" ? 1 : -1;
  return c.target_trip_id === tripId && !receivedIsCheck ? 1 : 0;
}

/**
 * Le chargement saisi à la main sur la fiche du vendeur est la même marchandise que
 * ce que la fiche de Hamza lui remet : dès qu'il est saisi, lui seul compte.
 * Sans saisie, les quantités reçues comptent encore (anciennes tournées).
 * Le responsable du dépôt n'est pas concerné : ses entrées sont des commandes fournisseurs.
 */
export function isReceivedCheckOnly<C extends ColumnRef>(
  columns: C[], tripId: string, depotManager: boolean, hasQty: (c: C) => boolean,
): boolean {
  return !depotManager && columns.some((c) => c.trip_id === tripId && c.kind === "in" && hasQty(c));
}

/** Chargement saisi et quantité remise par l'autre vendeur, pour un produit. */
export function loadedVsReceived<C extends ColumnRef>(columns: C[], tripId: string, qty: (c: C) => number) {
  const sum = (cs: C[]) => Math.round(cs.reduce((s, c) => s + qty(c), 0) * 1000) / 1000;
  return {
    loaded: sum(columns.filter((c) => c.trip_id === tripId && c.kind === "in")),
    received: sum(columns.filter((c) => c.trip_id !== tripId && c.target_trip_id === tripId)),
  };
}

/** Stock départ = voiture + Σ (signe × quantité de chaque colonne). */
export function departure(inCar: number, cells: { sign: number; qty: number }[]): number {
  return cells.reduce((s, c) => s + c.sign * c.qty, inCar);
}

/** Vendu = départ - retour ; null tant que le retour n'est pas compté (comme la fiche Excel). */
export function sold(dep: number, returned: number | null): number | null {
  return returned === null ? null : dep - returned;
}

/** Montant d'une ligne de caisse : une remise = quantité × remise unitaire. */
export function cashAmount(c: Pick<TripCash, "kind" | "quantity" | "unit_amount" | "amount">): number {
  if (c.kind === "discount" && c.quantity != null && c.unit_amount != null) return c.quantity * c.unit_amount;
  return Number(c.amount) || 0;
}

/**
 * Reste dû par le vendeur après chaque tournée (« باقي الحساب »), calculé depuis
 * le début plutôt que recopié d'une fiche à l'autre : une tournée corrigée
 * met à jour toutes les suivantes.
 */
export function balances(trips: Pick<SellerTrip, "id" | "trip_date" | "sales_total" | "cash_total" | "credit_adjust">[]): Map<string, { before: number; after: number }> {
  const out = new Map<string, { before: number; after: number }>();
  let run = 0;
  for (const t of [...trips].sort((a, b) => a.trip_date.localeCompare(b.trip_date))) {
    const before = run + Number(t.credit_adjust);
    run = before + Number(t.sales_total) - Number(t.cash_total);
    out.set(t.id, { before, after: run });
  }
  return out;
}
