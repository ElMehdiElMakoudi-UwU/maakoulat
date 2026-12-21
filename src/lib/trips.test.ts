// node --test --experimental-strip-types src/lib/trips.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { balances, cashAmount, colSign, departure, sold } from "./trips.ts";

test("stock départ et vendu (fiche Hamza 01/12, mozzarella 1 kg)", () => {
  // voiture 15 + commande 50 + commande 40 - Mohammed 25 = 80 ; retour 70 -> vendu 10
  const dep = departure(15, [{ sign: 1, qty: 50 }, { sign: 1, qty: 40 }, { sign: -1, qty: 25 }]);
  assert.equal(dep, 80);
  assert.equal(sold(dep, 70), 10);
  assert.equal(sold(dep, null), null);
});

test("signe des colonnes", () => {
  assert.equal(colSign({ trip_id: "h", kind: "in", target_trip_id: null }, "h"), 1);
  assert.equal(colSign({ trip_id: "h", kind: "out_client", target_trip_id: null }, "h"), -1);
  assert.equal(colSign({ trip_id: "h", kind: "out_seller", target_trip_id: "m" }, "h"), -1);
  assert.equal(colSign({ trip_id: "h", kind: "out_seller", target_trip_id: "m" }, "m"), 1);
});

test("remise Sindibad : 18 tortillas × 5 DH", () => {
  assert.equal(cashAmount({ kind: "discount", quantity: 18, unit_amount: 5, amount: 0 }), 90);
  assert.equal(cashAmount({ kind: "expense", quantity: null, unit_amount: null, amount: 440 }), 440);
});

test("reste reporté (Yassine 11/12 : 881,55 + 17 352,55 - 17 734 = 500,10)", () => {
  const b = balances([
    { id: "b", trip_date: "2026-12-11", sales_total: 17352.55, cash_total: 17734, credit_adjust: 0 },
    { id: "a", trip_date: "2026-12-01", sales_total: 0, cash_total: 0, credit_adjust: 881.55 },
  ]);
  assert.equal(b.get("b")!.before, 881.55);
  assert.equal(Math.round(b.get("b")!.after * 100) / 100, 500.1);
});
