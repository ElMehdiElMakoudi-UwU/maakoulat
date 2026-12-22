// node --test --experimental-strip-types src/lib/displayOrder.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { byRank, categoriesOf, moveItem, renumber, sortProducts } from "./displayOrder.ts";

const p = (id: string, category: string | null, sort_order: number) => ({ id, category, sort_order });
const list = [p("a", "Fromages", 1), p("x", null, 2), p("b", "Beurre", 3), p("c", "fromages ", 4), p("d", "Olives", 5)];
const ids = (l: { id: string }[]) => l.map((x) => x.id).join("");

test("sans ordre enregistré : ordre du premier produit, sans catégorie à la fin", () => {
  assert.equal(ids(sortProducts(list, [])), "acbdx");
});

test("ordre des catégories enregistré, les nouvelles à la suite", () => {
  const s = sortProducts(list, ["Olives", "FROMAGES"]);
  assert.equal(ids(s), "dacbx");
  assert.deepEqual(categoriesOf(s), ["Olives", "Fromages", "Beurre"]);
});

test("déplacer un produit : seuls les ordres modifiés, doublons écartés", () => {
  const cat = [p("a", "F", 0), p("b", "F", 0), p("c", "F", 7)];
  const moved = moveItem(cat, 2, 0);
  assert.equal(ids(moved), "cab");
  assert.deepEqual(renumber(moved), [{ id: "c", sort_order: 0 }, { id: "a", sort_order: 1 }, { id: "b", sort_order: 7 }]);
  assert.deepEqual(renumber([p("a", "F", 3), p("b", "F", 9)]), []);
  assert.equal(ids(moveItem(cat, 0, 99)), "bca");
});

test("byRank : valeurs inconnues à la fin", () => {
  assert.deepEqual(["z", "b", "a"].sort(byRank(["a", "b"])), ["a", "b", "z"]);
});
