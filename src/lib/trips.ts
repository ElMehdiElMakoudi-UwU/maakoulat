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
}

export const CASH_KINDS: TripCashKind[] = ["expense", "discount", "deposit", "cash"];

/** Signe d'une colonne vue depuis la tournée `tripId` : entrée +1, sortie -1. */
export function colSign(c: Pick<TripColumn, "trip_id" | "kind" | "target_trip_id">, tripId: string): number {
  if (c.trip_id === tripId) return c.kind === "in" ? 1 : -1;
  return c.target_trip_id === tripId ? 1 : 0; // reçu d'un autre vendeur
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
