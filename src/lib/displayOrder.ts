import type { SupabaseClient } from "@supabase/supabase-js";

// Ordre d'affichage des catégories et des produits, commun à toutes les pages.
// - catégories : liste de noms (JSON) dans app_settings, clé « category_order » ;
// - produits : products.sort_order, comparé à l'intérieur de la catégorie.

export const CATEGORY_ORDER_KEY = "category_order";

/** Clé de comparaison d'une catégorie (insensible à la casse et aux espaces). */
export const catKey = (c: string | null | undefined) => (c ?? "").trim().toLowerCase();

interface Orderable {
  category: string | null;
  sort_order: number;
}

export async function loadCategoryOrder(supabase: SupabaseClient): Promise<string[]> {
  const { data } = await supabase.from("app_settings").select("value").eq("key", CATEGORY_ORDER_KEY).maybeSingle();
  try {
    const v: unknown = JSON.parse((data as { value: string | null } | null)?.value ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/** Comparateur suivant une liste de référence ; les valeurs absentes vont à la fin. */
export function byRank(reference: string[]): (a: string, b: string) => number {
  const rank = new Map(reference.map((x, i) => [x, i]));
  const of = (x: string) => rank.get(x) ?? reference.length;
  return (a, b) => of(a) - of(b);
}

/**
 * Produits triés par catégorie puis par ordre dans la catégorie. Les catégories absentes de
 * `categoryOrder` suivent, dans l'ordre de leur premier produit ; sans catégorie en dernier.
 */
export function sortProducts<T extends Orderable>(products: T[], categoryOrder: string[]): T[] {
  const list = [...products].sort((a, b) => a.sort_order - b.sort_order);
  const keys = new Set(categoryOrder.map(catKey));
  for (const p of list) keys.add(catKey(p.category));
  keys.delete("");
  const cmp = byRank([...keys]);
  return list.sort((a, b) => cmp(catKey(a.category), catKey(b.category)));
}

/** Noms des catégories, dans l'ordre d'une liste déjà triée par `sortProducts`. */
export function categoriesOf(sorted: { category: string | null }[]): string[] {
  const m = new Map<string, string>();
  for (const p of sorted) if (catKey(p.category) && !m.has(catKey(p.category))) m.set(catKey(p.category), p.category!.trim());
  return [...m.values()];
}

/** Déplace l'élément `from` à la position `to` (index à partir de 0, borné à la liste). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const out = [...list];
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, x);
  return out;
}

/**
 * Nouveaux sort_order (seulement ceux qui changent) pour une catégorie dans l'ordre voulu.
 * Les valeurs existantes sont redistribuées, en écartant les doublons, pour que la catégorie
 * garde sa place tant que l'ordre des catégories n'est pas enregistré.
 */
export function renumber<T extends { id: string; sort_order: number }>(ordered: T[]): { id: string; sort_order: number }[] {
  const values = ordered.map((p) => p.sort_order).sort((a, b) => a - b);
  for (let i = 1; i < values.length; i++) values[i] = Math.max(values[i], values[i - 1] + 1);
  return ordered.map((p, i) => ({ id: p.id, sort_order: values[i] })).filter((x, i) => x.sort_order !== ordered[i].sort_order);
}
