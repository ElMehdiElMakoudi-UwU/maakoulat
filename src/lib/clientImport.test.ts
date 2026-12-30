// node --test --experimental-strip-types src/lib/clientImport.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRows, guessMapping, guessSeller, readCsv, toRows } from "./clientImport.ts";

// Mêmes en-têtes que l'export de l'autre plateforme, données inventées
const CSV = `\uFEFFid,name,phone,location_text,owner_rep_id,owner_rep_name,created_by_id,created_by_name,allowed_payment_mode,credit_limit,status,outstanding_balance,sales_count,payments_count,created_at,updated_at
a1,Snack Un,0600000001,"Rue A; Gr/D, Rue 12",x,HAMZA TEST,x,AUTRE NOM,CASH_ONLY,1000,ACTIVE,0,3,2,2026-05-04,2026-05-04
a2,Snack Deux,600000002,"ligne 1
ligne 2",x,HAMZA TEST,x,HAMZA TEST,CASH_ONLY,0,BLOCKED,150.5,0,0,2026-05-04,2026-05-04
a3,snack  un,06000000031,,x,HAMZA TEST,x,HAMZA TEST,CASH_ONLY,0,ACTIVE,0,0,0,2026-05-04,2026-05-04
`;

test("les colonnes de l'export sont reconnues", () => {
  const { header, cells } = readCsv(CSV);
  const m = guessMapping(header);
  assert.deepEqual([m.name, m.phone, m.address, m.seller, m.opening_debt, m.active], [1, 2, 3, 5, 11, 10]);
  assert.deepEqual([m.contact_name, m.email, m.ice], [-1, -1, -1]);
  const rows = toRows(cells, m);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].address, "Rue A; Gr/D, Rue 12");
  assert.deepEqual([rows[0].opening_debt, rows[0].active, rows[0].seller], [null, true, "HAMZA TEST"]);
  assert.deepEqual([rows[1].phone, rows[1].address, rows[1].opening_debt, rows[1].active], ["0600000002", "ligne 1 ligne 2", 150.5, false]);

  const checks = checkRows(rows, [{ name: "Déjà là", phone: "+212 600-000002" }]);
  assert.deepEqual(checks[0], { duplicate: undefined, phoneSuspect: false });
  assert.deepEqual(checks[1].duplicate, { by: "phone", of: "Déjà là" });
  assert.deepEqual(checks[2], { duplicate: { by: "name", of: "Snack Un" }, phoneSuspect: true });
});

test("fichier Excel français, séparé par des points-virgules", () => {
  const { header, cells } = readCsv("Nom;Téléphone;Adresse\nEpicerie;0600000009;Rue 1, Larache\n");
  assert.deepEqual(toRows(cells, guessMapping(header)).map((r) => [r.name, r.phone, r.address]), [["Epicerie", "0600000009", "Rue 1, Larache"]]);
});

test("nom du vendeur", () => {
  const s = [{ id: "h", name: "Hamza" }, { id: "m", name: "Mohammed" }];
  assert.equal(guessSeller("HAMZA AHMADI", s), "h");
  assert.equal(guessSeller("Yassine", s), "");
});
