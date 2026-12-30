// node --test --experimental-strip-types src/lib/rep.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyQueue, clientPrice, saleTotal, totals, whatsappNumber, type RepOp, type RepSnapshot } from "./rep.ts";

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
