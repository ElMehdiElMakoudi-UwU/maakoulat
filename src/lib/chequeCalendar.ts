import type { SupabaseClient } from "@supabase/supabase-js";
import type { SupplierCheque } from "./types";

// Chèques fournisseurs notés dans Google Agenda : « FC - 20974,00 » le jour du chèque.
// L'agenda fait foi, l'application ne fait que le lire.

export interface CalendarEvent {
  key: string; // identifiant stable, même si l'événement change de date ou de titre
  date: string; // YYYY-MM-DD
  title: string;
}

export const GCAL_SETTINGS_KEY = "gcal_cheques";
export const IGNORED = "ignore";

export interface GcalSettings {
  /** Date de connexion : les événements d'avant ne sont pas importés (sinon ils compteraient comme dus aujourd'hui) */
  since: string;
  /** Nom écrit dans l'agenda (labelKey) → id du fournisseur, ou IGNORED */
  labels: Record<string, string>;
}

/** Réponse de /api/google-calendar quand l'agenda est connecté */
export interface CalendarFeed {
  settings: GcalSettings;
  events: CalendarEvent[];
}

export const labelKey = (label: string) =>
  label.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** « RAFINY 10/26 - 6 210,00 » → { label: "RAFINY", amount: 6210 } ; null si pas de montant */
export function parseTitle(title: string): { label: string; amount: number } | null {
  const m = title.match(/^(.*\S)\s*[-–—:]\s*(\d[\d\s.,]*?)\s*(?:dhs?|mad)?\s*$/i);
  if (!m) return null;
  // Le mois en fin de nom change à chaque chèque : on l'enlève pour ne pas redemander le fournisseur
  const label = m[1].replace(/\s+\d{1,2}\/\d{2,4}$/, "").trim();
  const digits = m[2].replace(/\s/g, "");
  // Dernier séparateur suivi d'un ou deux chiffres = décimales, les autres = milliers
  const dec = digits.match(/^(.*)[.,](\d{1,2})$/);
  const amount = Number(`${(dec ? dec[1] : digits).replace(/[.,]/g, "")}.${dec?.[2] ?? "0"}`);
  return label && amount > 0 ? { label, amount } : null;
}

export interface CalendarLabel {
  key: string;
  label: string;
  count: number;
  total: number;
  target: string | null; // fournisseur, IGNORED, ou null = à choisir
}

export type ChequeInsert = Pick<SupplierCheque, "supplier_id" | "amount" | "issue_date" | "due_date" | "note"> & { gcal_key: string };

export interface SyncPlan {
  inserts: ChequeInsert[];
  updates: { id: string; patch: Partial<SupplierCheque> }[];
  labels: CalendarLabel[];
  noAmount: CalendarEvent[]; // à venir, sans montant lisible
  orphans: string[]; // chèques en circulation dont l'événement n'est plus suivi
}

/** Compare l'agenda aux chèques enregistrés. Ne touche jamais un chèque débité ou annulé. */
export function planSync(
  events: CalendarEvent[],
  cheques: SupplierCheque[],
  settings: GcalSettings,
  supplierIds: Set<string>,
  today: string
): SyncPlan {
  const plan: SyncPlan = { inserts: [], updates: [], labels: [], noAmount: [], orphans: [] };
  const byKey = new Map(cheques.filter((c) => c.gcal_key).map((c) => [c.gcal_key!, c]));
  const eventKeys = new Set(events.map((e) => e.key));
  const labels = new Map<string, CalendarLabel>();
  const tracked = new Set<string>(); // ids de chèques toujours présents dans l'agenda
  const fresh: ChequeInsert[] = [];

  for (const e of events) {
    const parsed = parseTitle(e.title);
    if (!parsed) {
      if (e.date >= today) plan.noAmount.push(e);
      continue;
    }
    const linked = byKey.get(e.key);
    if (!linked && e.date < settings.since) continue;

    const key = labelKey(parsed.label);
    const saved = settings.labels[key];
    const target = saved === IGNORED || supplierIds.has(saved) ? saved : null;
    const l = labels.get(key) ?? { key, label: parsed.label, count: 0, total: 0, target };
    l.count++;
    l.total += parsed.amount;
    labels.set(key, l);
    if (target === IGNORED) continue;

    if (linked) {
      tracked.add(linked.id);
      if (linked.status !== "pending") continue;
      const patch: Partial<SupplierCheque> = {};
      if (linked.due_date !== e.date) patch.due_date = e.date;
      if (Number(linked.amount) !== parsed.amount) patch.amount = parsed.amount;
      if (target && linked.supplier_id !== target) patch.supplier_id = target;
      if (Object.keys(patch).length) plan.updates.push({ id: linked.id, patch });
    } else if (target) {
      fresh.push({
        supplier_id: target, amount: parsed.amount, issue_date: today, due_date: e.date, note: e.title, gcal_key: e.key,
      });
    }
  }

  // Un chèque identique déjà saisi à la main (ou dont l'événement a été recréé) est rattaché, pas doublé
  for (const n of fresh) {
    const same = cheques.find((c) =>
      !tracked.has(c.id) && !(c.gcal_key && eventKeys.has(c.gcal_key)) &&
      c.supplier_id === n.supplier_id && Number(c.amount) === n.amount && c.due_date === n.due_date);
    if (same) {
      tracked.add(same.id);
      plan.updates.push({ id: same.id, patch: { gcal_key: n.gcal_key } });
    } else plan.inserts.push(n);
  }

  plan.labels = [...labels.values()].sort((a, b) => a.label.localeCompare(b.label));
  plan.orphans = cheques
    .filter((c) => c.status === "pending" && c.gcal_key && c.due_date >= today && !tracked.has(c.id))
    .map((c) => c.id);
  return plan;
}

/** Enregistre l'état de l'agenda dans supplier_cheques */
export async function applyCalendar(
  supabase: SupabaseClient, feed: CalendarFeed, suppliers: { id: string }[], today: string
): Promise<SyncPlan> {
  const { data, error } = await supabase.from("supplier_cheques").select("*");
  if (error) throw error;
  const plan = planSync(feed.events, data as SupplierCheque[], feed.settings, new Set(suppliers.map((s) => s.id)), today);
  const results = await Promise.all([
    ...plan.updates.map((u) => supabase.from("supplier_cheques").update(u.patch).eq("id", u.id)),
    ...(plan.inserts.length
      ? [supabase.from("supplier_cheques").upsert(plan.inserts, { onConflict: "gcal_key", ignoreDuplicates: true })]
      : []),
  ]);
  const failed = results.find((r) => r.error);
  if (failed) throw failed.error;
  return plan;
}
