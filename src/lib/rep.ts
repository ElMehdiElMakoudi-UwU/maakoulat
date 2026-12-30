import type { Lang } from "./i18n";
import { balances, cashAmount, colSign, departure, isReceivedCheckOnly, sold, type SellerTrip, type TripCash, type TripColumn } from "./trips.ts";

// Espace vendeur : données gardées sur le téléphone et opérations en attente
// (voir rep_sync dans supabase/migration_vendeurs.sql).

export interface RepProduct {
  id: string;
  name: string;
  name_fr: string | null;
  category: string | null;
  unit: string | null;
  sort_order: number;
  price: number; // TTC, avant remise du client
}

export interface RepClient {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  has_opening: boolean; // dette de départ déjà saisie
  balance: number; // ce que le client doit
}

export interface RepLine {
  product_id: string;
  name: string;
  quantity: number;
  unit_price: number;
}

export interface RepMove {
  id: string;
  type: "sale" | "payment";
  client_id: string;
  made_at: string;
  total: number;
  paid: number;
  lines: RepLine[] | null;
  pending?: boolean;
}

export interface RepTrip extends Omit<SellerTrip, "seller_id"> {
  // null pour les tournées trop anciennes : seuls les totaux servent, pour le reste dû.
  sheet: {
    columns: Omit<TripColumn, "sort_order">[];
    cash: Omit<TripCash, "trip_id">[];
    lines: { id: string; name: string; category: string | null; sort_order: number; price: number; in_car: number; returned: number | null; qty: Record<string, number> }[];
  } | null;
}

export interface RepSnapshot {
  seller: { id: string; name: string; depot_manager?: boolean };
  category_order: string | null;
  products: RepProduct[];
  discounts: { client_id: string; product_id: string; amount: number }[];
  clients: RepClient[];
  moves: RepMove[];
  // trips, performance : absents tant que la dernière version de migration_vendeurs.sql n'a pas été exécutée.
  trips?: RepTrip[];
  performance?: { month: string; ca: number; last_date: string | null; tiers: { threshold: number; bonus: number }[] };
}

export type RepOp = { id: string; client_id: string; made_at: string; error?: string } & (
  | { type: "client"; name: string; phone: string; address: string }
  | { type: "contact"; phone: string; address: string }
  | { type: "opening"; amount: number }
  | { type: "payment"; amount: number }
  | { type: "sale"; paid: number; lines: RepLine[] }
);

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const saleTotal = (lines: Pick<RepLine, "quantity" | "unit_price">[]) =>
  round2(lines.reduce((s, l) => s + round2(l.quantity * l.unit_price), 0));

/** Prix fixé par le propriétaire : TTC moins la remise en DH du client sur ce produit. */
export function clientPrice(s: Pick<RepSnapshot, "discounts">, clientId: string, p: Pick<RepProduct, "id" | "price">): number {
  const d = s.discounts.find((x) => x.client_id === clientId && x.product_id === p.id);
  return Math.max(0, round2(p.price - Number(d?.amount ?? 0)));
}

/** État affiché = dernière synchronisation + opérations encore sur le téléphone. */
export function applyQueue(s: RepSnapshot, queue: RepOp[]): { clients: RepClient[]; moves: RepMove[] } {
  const clients = new Map(s.clients.map((c) => [c.id, { ...c }]));
  const moves = [...s.moves];
  for (const op of queue) {
    if (op.type === "client" && !clients.has(op.client_id))
      clients.set(op.client_id, { id: op.client_id, name: op.name, phone: op.phone || null, address: op.address || null, has_opening: false, balance: 0 });
    const c = clients.get(op.client_id);
    if (!c) continue;
    if (op.type === "contact") {
      c.phone = op.phone || null;
      c.address = op.address || null;
    } else if (op.type === "opening" && !c.has_opening) {
      c.has_opening = true;
      c.balance = round2(c.balance + op.amount);
    } else if (op.type === "payment") {
      c.balance = round2(c.balance - op.amount);
      moves.push({ id: op.id, type: "payment", client_id: c.id, made_at: op.made_at, total: 0, paid: op.amount, lines: null, pending: true });
    } else if (op.type === "sale") {
      const total = saleTotal(op.lines);
      c.balance = round2(c.balance + total - op.paid);
      moves.push({ id: op.id, type: "sale", client_id: c.id, made_at: op.made_at, total, paid: op.paid, lines: op.lines, pending: true });
    }
  }
  return {
    clients: [...clients.values()].sort((a, b) => a.name.localeCompare(b.name)),
    moves: moves.sort((a, b) => Date.parse(b.made_at) - Date.parse(a.made_at)),
  };
}

export function totals(moves: Pick<RepMove, "type" | "total" | "paid">[]) {
  const sum = (f: (m: Pick<RepMove, "type" | "total" | "paid">) => number) => round2(moves.reduce((s, m) => s + f(m), 0));
  return {
    sold: sum((m) => m.total),
    cash: sum((m) => m.paid),
    newDebt: sum((m) => (m.type === "sale" ? m.total - m.paid : 0)),
  };
}

/** Fiche de sortie et fiche de calcul d'une tournée : mêmes chiffres que la page Tournées du propriétaire. */
export function tripSheet(trips: RepTrip[], id: string, depotManager: boolean) {
  const trip = trips.find((x) => x.id === id);
  if (!trip?.sheet) return null;
  const { columns, cash, lines } = trip.sheet;
  const checkOnly = isReceivedCheckOnly(columns, id, depotManager, (c) => lines.some((l) => Number(l.qty[c.id] ?? 0) !== 0));
  const signed = columns.map((c) => ({ ...c, sign: colSign(c, id, checkOnly) })).filter((c) => c.sign !== 0);
  const rows = lines.map((l) => {
    const moves = signed.map((c) => ({ label: c.label, sign: c.sign, qty: Number(l.qty[c.id] ?? 0) }));
    const dep = departure(Number(l.in_car), moves);
    const v = sold(dep, l.returned);
    return { ...l, moves: moves.filter((m) => m.qty !== 0), dep, sold: v, total: (v ?? 0) * l.price };
  }).filter((r) => r.dep !== 0 || r.returned !== null || r.in_car !== 0);
  const salesTotal = rows.reduce((s, r) => s + r.total, 0);
  const previousCredit = balances(trips).get(id)!.before;
  return {
    trip, rows, cash, salesTotal, previousCredit,
    remaining: previousCredit + salesTotal - cash.reduce((s, c) => s + cashAmount(c), 0),
    stockValue: rows.reduce((s, r) => s + r.dep * r.price, 0),
  };
}

/** 06 12 34 56 78 -> 212612345678 ; null si le numéro n'est pas exploitable. */
export function whatsappNumber(phone: string | null): string | null {
  const d = (phone ?? "").replace(/\D/g, "").replace(/^00/, "").replace(/^2120/, "212");
  if (/^0\d{9}$/.test(d)) return `212${d.slice(1)}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export function moveDate(iso: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
