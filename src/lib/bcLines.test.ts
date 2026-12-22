import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLines, emptyLine, isOrdered } from "./bcLines.ts";
import type { Product } from "./types.ts";

const product = (id: string, name: string, name_fr: string | null) =>
  ({ id, name, name_fr, unit: "KG", purchase_price: 10 }) as Product;
const products = [product("a", "زيتون", "Olives"), product("b", "Harissa", null)];

test("nouveau bon : tous les produits, aucun commandé", () => {
  const lines = buildLines(products);
  assert.deepEqual(lines.map((l) => [l.productId, l.designation, l.unit_price]), [["a", "Olives", "10"], ["b", "Harissa", "10"]]);
  assert.equal(lines.some(isOrdered), false);
});

test("bon enregistré : valeurs reprises, lignes inconnues et doublons conservés à la fin", () => {
  const saved = [
    { unit: null, designation: "Ancien produit", quantity: 2, unit_price: 5 },
    { unit: "U", designation: "Harissa", quantity: 3, unit_price: 12 },
    { unit: "U", designation: "Harissa", quantity: 1, unit_price: 9 },
  ];
  const lines = buildLines(products, saved);
  assert.deepEqual(lines.map((l) => [l.productId, l.quantity]), [["a", ""], ["b", "3"], [null, "2"], [null, "1"]]);
  assert.equal(lines[1].unit_price, "12");
  assert.deepEqual(lines.filter(isOrdered).map((l) => l.designation), ["Harissa", "Ancien produit", "Harissa"]);
});

test("isOrdered : il faut une désignation et une quantité non nulle", () => {
  assert.equal(isOrdered({ ...emptyLine(), quantity: "2" }), false);
  assert.equal(isOrdered({ ...emptyLine(), designation: "X", quantity: "0" }), false);
  assert.equal(isOrdered({ ...emptyLine(), designation: "X", quantity: "0.5" }), true);
});
