// node --test --experimental-strip-types src/lib/rep.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyCash, applyLoads, applyQueue, clientPrice, handoverGap, matchClient, saleTotal, totals, tripSheet, whatsappNumber, type RepOp, type RepSnapshot, type RepTrip } from "./rep.ts";
import { receiptData, receiptText } from "./receipt.ts";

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

test("client trouvé par nom ou par numéro, quelle que soit l'écriture", () => {
  const c = { name: "Café Central 2", phone: "+212 612-345678" };
  for (const q of ["", "central", "0612", "06 12 34 56 78", "+212612", "345"]) assert.ok(matchClient(c, q), q);
  for (const q of ["0699", "atlas", "café 0612"]) assert.ok(!matchClient(c, q), q);
  assert.ok(matchClient({ name: "X", phone: "0612345678" }, "+212 6 12"));
});

test("reçu : montants, et crédit total seulement si le crédit de départ est connu", () => {
  const sale = { id: "abcdef12-0", type: "sale" as const, client_id: "c", made_at: at, total: 70, paid: 20, lines: [{ product_id: "p", name: "Tortilla", quantity: 10, unit_price: 7 }] };
  const make = (has_opening: boolean) => receiptText(receiptData(sale, { ...snap.clients[0], has_opening, balance: 90 }, "Hamza", { name: "MAAKOULATCOM", tel: "06" }, (k) => k, "fr"));
  assert.match(make(true), /Tortilla\n10 × 7 DH = 70 DH[\s\S]*total : \*70 DH\*[\s\S]*rep_received : \*20 DH\*[\s\S]*rep_rest : \*50 DH\*[\s\S]*rep_credit_at : \*90 DH\*/);
  assert.doesNotMatch(make(false), /rep_credit_at/);
});

test("caisse hors ligne : encaissé, remise confirmée avec écart, versement de deux montants", () => {
  const trip = { trip_id: "t", trip_date: "2026-12-30", closed: false, collected: 1000, handed: 0, expenses: 0, balance: 1000 };
  const s: RepSnapshot = { ...snap, seller: { id: "h", name: "Hamza" }, cash: {
    sellers: [{ id: "h", name: "Hamza", depot_manager: true, held: 0, trips: [{ ...trip }] }, { id: "m", name: "Mohammed", depot_manager: false, held: 100, trips: [{ ...trip }] }],
    handovers: [{ id: "r", seller_id: "m", seller: "Mohammed", status: "pending", cash: 700, cheques: 200, got_cash: null, got_cheques: null, receiver: null, created_at: at }],
    deposits: [], expenses: [],
  } };
  const base = { client_id: "", made_at: at };
  const st = applyCash(s, [
    { ...base, type: "payment", id: "1", client_id: "c", amount: 50 },
    { ...base, type: "cash_confirm", id: "2", request_id: "r", cash: 650, cheques: 200 },
    { ...base, type: "cash_deposit", id: "3", day: "2026-12-31", parts: [{ seller_id: "h", amount: 300 }, { seller_id: "m", amount: 750 }] },
    { ...base, type: "cash_deposit", id: "4", day: "2026-12-31", parts: [{ seller_id: "h", amount: 1 }], error: "invalid" },
    { ...base, type: "cash_expense", id: "5", day: "2026-12-31", label: "Gasoil", amount: 200 },
    { ...base, type: "cash_expense", id: "6", day: "2026-12-31", label: "Repas", amount: 40 },
    { ...base, type: "cash_cancel", id: "7", request_id: "6" },
  ])!;
  assert.deepEqual(st.expenses.map((x) => x.status), ["cancelled", "pending"]); // et rien de soustrait ci-dessous
  assert.deepEqual(st.sellers.map((x) => [x.trips[0].balance, x.held]), [[750, 0], [150, 0]]);
  assert.equal(handoverGap(st.handovers[0]), -50);
  assert.equal(st.deposits.length, 1);
  assert.equal(s.cash!.sellers[0].trips[0].balance, 1000);
});
