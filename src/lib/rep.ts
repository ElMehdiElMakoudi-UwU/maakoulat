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

export interface RepStock {
  product_id: string;
  name: string;
  category: string | null;
  sort_order: number;
  loaded: number; // départ de la tournée
  sold: number;
  quantity: number; // ce qui reste
}

export interface RepLoad {
  id: string;
  seller_id: string;
  seller: string;
  status: "pending" | "approved" | "refused" | "cancelled";
  created_at: string;
  lines: { product_id: string; name: string; category: string | null; sort_order: number; asked: number | null; loaded: number | null }[];
  unsent?: boolean;
}

export interface CashTrip {
  trip_id: string;
  trip_date: string;
  closed: boolean;
  collected: number; // encaissé chez les clients
  handed: number; // remis ou versé
  expenses: number;
  balance: number; // devrait être en main à la fin de la tournée, reports compris
}

export interface CashSeller {
  id: string;
  name: string;
  depot_manager: boolean;
  held: number; // ses espèces chez le responsable du dépôt, pas encore à la banque
  trips: CashTrip[]; // la plus récente d'abord
}

export interface Handover {
  id: string;
  seller_id: string;
  seller: string;
  status: "pending" | "confirmed" | "cancelled";
  cash: number;
  cheques: number;
  got_cash: number | null;
  got_cheques: number | null;
  receiver: string | null; // null = le propriétaire
  created_at: string;
  unsent?: boolean;
}

export interface BankDeposit {
  id: string;
  day: string;
  cancelled: boolean;
  parts: { seller_id: string; seller: string; amount: number }[];
  unsent?: boolean;
}

export interface SellerExpense {
  id: string;
  seller_id: string;
  seller: string;
  status: "pending" | "approved" | "refused" | "cancelled";
  day: string;
  label: string;
  amount: number;
  unsent?: boolean;
}

/** Réponse de cash_state() : le sien pour un vendeur, tout pour le responsable du dépôt et le propriétaire. */
export interface CashState {
  sellers: CashSeller[];
  handovers: Handover[];
  deposits: BankDeposit[];
  expenses: SellerExpense[];
}

export interface LoadLine {
  product_id: string;
  quantity: number;
}

export interface RepSnapshot {
  seller: { id: string; name: string; depot_manager?: boolean };
  category_order: string | null;
  products: RepProduct[];
  discounts: { client_id: string; product_id: string; amount: number }[];
  clients: RepClient[];
  moves: RepMove[];
  // trips, performance, stock, loads, cash : absents tant que la dernière version de migration_vendeurs.sql n'a pas été exécutée.
  trips?: RepTrip[];
  stock?: RepStock[];
  loads?: RepLoad[];
  cash?: CashState;
  load_sellers?: { id: string; name: string }[] | null; // responsable du dépôt seulement
  performance?: { month: string; ca: number; last_date: string | null; tiers: { threshold: number; bonus: number }[] };
}

export type RepOp = { id: string; client_id: string; made_at: string; error?: string } & (
  | { type: "client"; name: string; phone: string; address: string }
  | { type: "contact"; phone: string; address: string }
  | { type: "opening"; amount: number }
  | { type: "payment"; amount: number }
  | { type: "sale"; paid: number; lines: RepLine[] }
  // client_id vide pour les chargements et la caisse
  | { type: "load_request"; lines: LoadLine[] }
  | { type: "load_cancel" | "load_refuse"; request_id: string }
  | { type: "load"; request_id?: string; seller_id: string; lines: LoadLine[] }
  | { type: "cash_handover"; cash: number; cheques: number }
  | { type: "cash_cancel"; request_id: string } // remise ou dépense
  | { type: "cash_expense"; day: string; label: string; amount: number }
  | { type: "cash_confirm"; request_id: string; cash: number; cheques: number }
  | { type: "cash_deposit"; day: string; parts: { seller_id: string; amount: number }[] }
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

/** Stock et demandes, avec ce qui n'est pas encore envoyé. Un envoi refusé ne compte plus. */
export function applyLoads(s: RepSnapshot, queue: RepOp[]): { stock: RepStock[]; loads: RepLoad[] } {
  const stock = new Map((s.stock ?? []).map((x) => [x.product_id, { ...x }]));
  const loads = (s.loads ?? []).map((l) => ({ ...l }));
  for (const op of queue) {
    if (op.error) continue;
    if (op.type === "sale" || op.type === "load") {
      for (const l of op.lines) {
        const x = stock.get(l.product_id);
        if (!x) continue;
        x.quantity -= l.quantity;
        if (op.type === "sale") x.sold += l.quantity;
        else x.loaded -= l.quantity;
      }
    }
    if (op.type === "load_request") {
      const byId = new Map(s.products.map((p) => [p.id, p]));
      loads.unshift({
        id: op.id, seller_id: s.seller.id, seller: s.seller.name, status: "pending", created_at: op.made_at, unsent: true,
        lines: op.lines.map((l) => {
          const p = byId.get(l.product_id);
          return { product_id: l.product_id, name: p?.name ?? "—", category: p?.category ?? null, sort_order: p?.sort_order ?? 0, asked: l.quantity, loaded: null };
        }),
      });
    } else if (op.type === "load" || op.type === "load_cancel" || op.type === "load_refuse") {
      const load = loads.find((x) => x.id === op.request_id);
      if (load) Object.assign(load, { unsent: true, status: op.type === "load" ? "approved" : op.type === "load_cancel" ? "cancelled" : "refused" });
    }
  }
  return { stock: [...stock.values()], loads };
}

/** Écart d'une remise confirmée : reçu moins déclaré. */
export const handoverGap = (h: Pick<Handover, "cash" | "cheques" | "got_cash" | "got_cheques">) =>
  round2(Number(h.got_cash ?? 0) + Number(h.got_cheques ?? 0) - Number(h.cash) - Number(h.cheques));

/** Caisse avec ce qui n'est pas encore envoyé. Un envoi refusé ne compte plus. */
export function applyCash(s: RepSnapshot, queue: RepOp[]): CashState | null {
  if (!s.cash) return null;
  const st: CashState = structuredClone(s.cash);
  // Une remise confirmée ou un versement compte dans la tournée la plus récente (exact après l'envoi).
  const move = (sellerId: string, field: "collected" | "handed", amount: number) => {
    const trip = st.sellers.find((x) => x.id === sellerId)?.trips[0];
    if (!trip) return;
    trip[field] = round2(trip[field] + amount);
    trip.balance = round2(trip.balance + (field === "collected" ? amount : -amount));
  };
  for (const op of queue) {
    if (op.error) continue;
    if (op.type === "sale") move(s.seller.id, "collected", op.paid);
    else if (op.type === "payment") move(s.seller.id, "collected", op.amount);
    else if (op.type === "cash_handover")
      st.handovers.unshift({ id: op.id, seller_id: s.seller.id, seller: s.seller.name, status: "pending", cash: op.cash, cheques: op.cheques, got_cash: null, got_cheques: null, receiver: null, created_at: op.made_at, unsent: true });
    else if (op.type === "cash_expense")
      st.expenses.unshift({ id: op.id, seller_id: s.seller.id, seller: s.seller.name, status: "pending", day: op.day, label: op.label, amount: op.amount, unsent: true });
    else if (op.type === "cash_cancel" || op.type === "cash_confirm") {
      const expense = st.expenses.find((x) => x.id === op.request_id);
      if (expense) Object.assign(expense, { status: "cancelled", unsent: true });
      const h = st.handovers.find((x) => x.id === op.request_id);
      if (!h) continue;
      h.unsent = true;
      if (op.type === "cash_cancel") { h.status = "cancelled"; continue; }
      Object.assign(h, { status: "confirmed", got_cash: op.cash, got_cheques: op.cheques, receiver: s.seller.name });
      move(h.seller_id, "handed", op.cash + op.cheques);
      const from = st.sellers.find((x) => x.id === h.seller_id);
      if (from) from.held = round2(from.held + op.cash);
    } else if (op.type === "cash_deposit") {
      st.deposits.unshift({ id: op.id, day: op.day, cancelled: false, unsent: true, parts: op.parts.map((p) => ({ ...p, seller: st.sellers.find((x) => x.id === p.seller_id)?.name ?? "—" })) });
      for (const p of op.parts) {
        const from = st.sellers.find((x) => x.id === p.seller_id);
        if (p.seller_id === s.seller.id) move(p.seller_id, "handed", p.amount);
        else if (from) from.held = round2(from.held - p.amount);
      }
    }
  }
  return st;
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

/** Recherche par nom ou par numéro, quelle que soit l'écriture du numéro (06 12…, +212 6 12…). */
export function matchClient(c: Pick<RepClient, "name" | "phone">, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q || c.name.toLowerCase().includes(q)) return true;
  const digits = (s: string) => s.replace(/\D/g, "").replace(/^(00)?212/, "").replace(/^0/, "");
  return /^[\d\s+().-]+$/.test(q) && digits(c.phone ?? "").includes(digits(q));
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
