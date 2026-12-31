// node --test --experimental-strip-types src/lib/rep.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyLoads, applyQueue, clientPrice, saleTotal, totals, tripSheet, whatsappNumber, type RepOp, type RepSnapshot, type RepTrip } from "./rep.ts";

const snap: RepSnapshot = {
  seller: { id: "s", name: "Hamza" }, category_order: null,
  products: [{ id: "p", name: "Tortilla", name_fr: null, category: null, unit: null, sort_order: 0, price: 12 }],
  discounts: [{ client_id: "c", product_id: "p", amount: 5 }],
  clients: [{ id: "c", name: "Sindibad", phone: null, address: null, has_opening: false, balance: 40 }],
  moves: [],
};
const at = "2026-12-30T10:00:00Z";

test("la remise du client s'applique à lui seul", () => {
  assert.equal(clientPrice(snap, "c", snap.products[0]), 7);
  assert.equal(clientPrice(snap, "autre", snap.products[0]), 12);
});

test("les opérations hors ligne s'ajoutent au dernier solde connu", () => {
  const line = { product_id: "p", name: "Tortilla", quantity: 10, unit_price: 7 };
  const queue: RepOp[] = [
    { type: "sale", id: "1", client_id: "c", made_at: at, paid: 20, lines: [line] },
    { type: "payment", id: "2", client_id: "c", made_at: at, amount: 30 },
    { type: "opening", id: "3", client_id: "c", made_at: at, amount: 100 },
    { type: "opening", id: "4", client_id: "c", made_at: at, amount: 999 },
    { type: "client", id: "5", client_id: "n", made_at: at, name: "Nouveau", phone: "", address: "" },
    { type: "sale", id: "6", client_id: "n", made_at: at, paid: 0, lines: [line] },
  ];
  const { clients, moves } = applyQueue(snap, queue);
  assert.deepEqual(clients.map((c) => [c.name, c.balance]), [["Nouveau", 70], ["Sindibad", 160]]);
  assert.deepEqual(totals(moves), { sold: 140, cash: 50, newDebt: 120 });
  assert.equal(snap.clients[0].balance, 40);
});

test("arrondis au centime", () => {
  assert.equal(saleTotal([{ quantity: 3, unit_price: 0.1 }, { quantity: 0.335, unit_price: 10 }]), 3.65);
});

test("numéros WhatsApp", () => {
  assert.equal(whatsappNumber("06 12-34 56 78"), "212612345678");
  assert.equal(whatsappNumber("+212 (0)612345678"), "212612345678");
  assert.equal(whatsappNumber("00212612345678"), "212612345678");
  assert.equal(whatsappNumber("123"), null);
  assert.equal(whatsappNumber(null), null);
});

test("fiche de tournée : départ, vendu, reste dû, et colonne reçue ignorée si le chargement est saisi", () => {
  const head = { closed: true, sales_total: 0, cash_total: 0, credit_adjust: 0 };
  const trips: RepTrip[] = [
    { ...head, id: "old", trip_date: "2026-12-10", sales_total: 1000, cash_total: 900, credit_adjust: 50, sheet: null },
    { ...head, id: "t", trip_date: "2026-12-17", sheet: {
      columns: [
        { id: "in", trip_id: "t", kind: "in", label: "Chargement", target_trip_id: null },
        { id: "out", trip_id: "t", kind: "out_client", label: "Client", target_trip_id: null },
        { id: "rec", trip_id: "hamza", kind: "out_seller", label: "Hamza", target_trip_id: "t" },
      ],
      cash: [{ id: "k", kind: "discount", label: "", quantity: 2, unit_amount: 5, amount: 0 }],
      lines: [
        { id: "p", name: "Tortilla", category: null, sort_order: 0, price: 10, in_car: 5, returned: 8, qty: { in: 20, out: 3, rec: 19 } },
        { id: "q", name: "Vide", category: null, sort_order: 1, price: 10, in_car: 0, returned: null, qty: {} },
      ],
    } },
  ];
  const s = tripSheet(trips, "t", false)!;
  assert.equal(s.rows.length, 1);
  assert.deepEqual([s.rows[0].dep, s.rows[0].sold, s.salesTotal, s.stockValue], [22, 14, 140, 220]);
  assert.deepEqual([s.previousCredit, s.remaining], [150, 280]);
  assert.equal(tripSheet(trips, "t", true)!.rows[0].dep, 41); // responsable du dépôt : la colonne reçue compte
  assert.equal(tripSheet(trips, "old", false), null);
});

test("stock et demandes : ce qui n'est pas encore envoyé compte, ce qui est refusé non", () => {
  const load = { id: "r", seller_id: "m", seller: "Mohammed", status: "pending" as const, created_at: at, lines: [] };
  const s: RepSnapshot = { ...snap, loads: [load], stock: [{ product_id: "p", name: "Tortilla", category: null, sort_order: 0, loaded: 20, sold: 2, quantity: 18 }] };
  const base = { client_id: "", made_at: at };
  const lines = [{ product_id: "p", quantity: 5 }];
  const r = applyLoads(s, [
    { ...base, type: "sale", id: "1", paid: 0, lines: [{ product_id: "p", name: "Tortilla", quantity: 3, unit_price: 7 }] },
    { ...base, type: "load", id: "2", request_id: "r", seller_id: "m", lines },
    { ...base, type: "load", id: "3", seller_id: "m", lines, error: "invalid" },
    { ...base, type: "load_request", id: "4", lines },
    { ...base, type: "load_cancel", id: "5", request_id: "4" },
  ]);
  assert.deepEqual(r.stock.map((x) => [x.loaded, x.sold, x.quantity]), [[15, 5, 10]]);
  assert.deepEqual(r.loads.map((x) => x.status), ["cancelled", "approved"]);
  assert.equal(s.stock![0].quantity, 18);
});
