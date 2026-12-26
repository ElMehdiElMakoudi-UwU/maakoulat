// node --test --experimental-strip-types src/lib/trips.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { balances, cashAmount, colSign, departure, isReceivedCheckOnly, loadedVsReceived, sold } from "./trips.ts";

test("stock départ et vendu (fiche Hamza 01/12, mozzarella 1 kg)", () => {
  // voiture 15 + commande 50 + commande 40 - Mohammed 25 = 80 ; retour 70 -> vendu 10
  const dep = departure(15, [{ sign: 1, qty: 50 }, { sign: 1, qty: 40 }, { sign: -1, qty: 25 }]);
  assert.equal(dep, 80);
  assert.equal(sold(dep, 70), 10);
  assert.equal(sold(dep, null), null);
});

test("signe des colonnes", () => {
  assert.equal(colSign({ trip_id: "h", kind: "in", target_trip_id: null }, "h", false), 1);
  assert.equal(colSign({ trip_id: "h", kind: "out_client", target_trip_id: null }, "h", false), -1);
  assert.equal(colSign({ trip_id: "h", kind: "out_seller", target_trip_id: "m" }, "h", false), -1);
  assert.equal(colSign({ trip_id: "h", kind: "out_seller", target_trip_id: "m" }, "m", false), 1);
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

test("chargement saisi : seul compté, la colonne de Hamza sert de contrôle (Mohamed 01/12, mozzarella 1 kg)", () => {
  const load = { trip_id: "m", kind: "in" as const, target_trip_id: null, qty: 25 };
  const hamza = { trip_id: "h", kind: "out_seller" as const, target_trip_id: "m", qty: 25 };
  const dep = (cols: typeof load[] | typeof hamza[], trip: string, depot: boolean) => {
    const check = isReceivedCheckOnly<typeof load | typeof hamza>(cols, trip, depot, (c) => c.qty !== 0);
    return departure(15, cols.map((c) => ({ sign: colSign(c, trip, check), qty: c.qty })));
  };
  const both = [load, hamza] as typeof load[];
  assert.equal(dep(both, "m", false), 40); // et non 65
  assert.equal(dep([hamza], "m", false), 40); // ancienne tournée sans saisie : rien n'est perdu
  assert.equal(dep([{ ...load, qty: 0 }, hamza] as typeof load[], "m", false), 40); // colonne encore vide
  assert.equal(dep([hamza], "h", true), -10); // la déduction de Hamza ne change pas
  assert.equal(dep(both, "m", true), 65); // responsable du dépôt : commande + reçu
  assert.deepEqual(loadedVsReceived(both, "m", (c) => c.qty), { loaded: 25, received: 25 });
  assert.deepEqual(loadedVsReceived([load, { ...hamza, qty: 20 }] as typeof load[], "m", (c) => c.qty), { loaded: 25, received: 20 });
});
