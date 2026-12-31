// node --test --experimental-strip-types src/lib/chequeCalendar.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { IGNORED, parseTitle, planSync, type CalendarEvent } from "./chequeCalendar.ts";
import { isGoogleIcsUrl, parseIcs } from "./gcalFeed.ts";
import type { SupplierCheque } from "./types.ts";

test("titres de l'agenda", () => {
  const ok = (s: string, label: string, amount: number) => assert.deepEqual(parseTitle(s), { label, amount }, s);
  ok("FC - 20974,00", "FC", 20974);
  ok("FC- 19060,00", "FC", 19060);
  ok("RAFINY 10/26 - 6210,00", "RAFINY", 6210);
  ok("Ali - 7 526,50 DH", "Ali", 7526.5);
  ok("Ali - 7.526,50", "Ali", 7526.5);
  ok("Ali - 7,526.50", "Ali", 7526.5);
  ok("Ali - 25.565", "Ali", 25565);
  ok("Ben-Ali - 100", "Ben-Ali", 100);
  for (const s of ["Electrecité", "Traite", "RDV 10-12h", "- 500", ""]) assert.equal(parseTitle(s), null, s);
});

const ics = (...events: string[]) =>
  ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flatMap((e) => ["BEGIN:VEVENT", ...e.split("|"), "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");

test("lecture de l'agenda : jour entier, heure, répétition, occurrence déplacée ou supprimée", () => {
  const feed = ics(
    "UID:a|DTSTART;VALUE=DATE:20270104|SUMMARY:FC - 1\\,50",
    "UID:c|DTSTART;VALUE=DATE:20270106|RRULE:FREQ=WEEKLY;INTERVAL=2|EXDATE;VALUE=DATE:20270120|SUMMARY:Ali - 7526\\,00",
    "UID:c|RECURRENCE-ID;VALUE=DATE:20270203|DTSTART;VALUE=DATE:20270205|SUMMARY:Ali - 8000\\,00",
    "UID:d|DTSTART;VALUE=DATE:20270104|STATUS:CANCELLED|SUMMARY:X - 1",
  );
  assert.deepEqual(parseIcs(feed, "2027-01-01", "2027-02-20").map((e) => [e.key, e.date, e.title]), [
    ["a", "2027-01-04", "FC - 1,50"],
    ["c|2027-01-06", "2027-01-06", "Ali - 7526,00"],
    ["c|2027-02-03", "2027-02-05", "Ali - 8000,00"],
    ["c|2027-02-17", "2027-02-17", "Ali - 7526,00"],
  ]);
  // 23h30 UTC est déjà le lendemain au Maroc avant le retour à GMT du 20/09/2026
  assert.equal(parseIcs(ics("UID:b|DTSTART:20260701T233000Z|SUMMARY:Tard"), "2026-07-01", "2026-07-31")[0].date, "2026-07-02");
});

test("seules les adresses iCal de Google sont acceptées", () => {
  assert.ok(isGoogleIcsUrl("https://calendar.google.com/calendar/ical/x%40gmail.com/private-0a1b/basic.ics"));
  for (const u of ["https://evil.com/calendar/ical/x/private-0/basic.ics", "http://localhost/basic.ics",
    "https://calendar.google.com@evil.com/calendar/ical/x/public/basic.ics", "https://calendar.google.com/calendar/u/0/r"])
    assert.ok(!isGoogleIcsUrl(u), u);
});

const cheque = (o: Partial<SupplierCheque>): SupplierCheque => ({
  id: "1", supplier_id: "S", cheque_number: null, amount: 100, issue_date: "2026-12-01", due_date: "2027-01-10",
  status: "pending", payment_id: null, note: null, gcal_key: null, ...o,
});
const ev = (key: string, date: string, title: string): CalendarEvent => ({ key, date, title });
const settings = { since: "2027-01-01", labels: { fc: "S", awb: IGNORED, vieux: "supprimé" } };
const plan = (events: CalendarEvent[], cheques: SupplierCheque[] = []) =>
  planSync(events, cheques, settings, new Set(["S", "S2"]), "2027-01-05");

test("importe les fournisseurs connus, demande pour les autres, ignore le passé", () => {
  const p = plan([
    ev("old", "2026-12-30", "FC - 5"), ev("a", "2027-01-10", "FC - 100"), ev("b", "2027-01-11", "AWB - 3444"),
    ev("c", "2027-01-12", "Ali - 50"), ev("d", "2027-01-13", "Vieux - 50"), ev("e", "2027-01-14", "Traite"),
  ]);
  assert.deepEqual(p.inserts.map((i) => [i.gcal_key, i.supplier_id, i.amount, i.due_date]), [["a", "S", 100, "2027-01-10"]]);
  assert.deepEqual(p.labels.filter((l) => !l.target).map((l) => l.label), ["Ali", "Vieux"]);
  assert.deepEqual(p.noAmount.map((e) => e.key), ["e"]);
});

test("suit les changements de l'agenda, sauf sur un chèque débité ou annulé", () => {
  const moved = [ev("a", "2027-01-20", "FC - 120")];
  assert.deepEqual(plan(moved, [cheque({ gcal_key: "a" })]).updates, [{ id: "1", patch: { due_date: "2027-01-20", amount: 120 } }]);
  for (const status of ["cashed", "cancelled"] as const) {
    const p = plan(moved, [cheque({ gcal_key: "a", status })]);
    assert.deepEqual([p.updates, p.inserts, p.orphans], [[], [], []]);
  }
});

test("un chèque déjà saisi est rattaché une seule fois ; un événement supprimé est signalé", () => {
  const twins = [ev("a", "2027-01-10", "FC - 100"), ev("b", "2027-01-10", "FC - 100")];
  const p = plan(twins, [cheque({})]);
  assert.deepEqual(p.updates, [{ id: "1", patch: { gcal_key: "a" } }]);
  assert.deepEqual(p.inserts.map((i) => i.gcal_key), ["b"]);
  // Événement recréé : le chèque suit le nouveau
  assert.deepEqual(plan([twins[1]], [cheque({ gcal_key: "a" })]).updates, [{ id: "1", patch: { gcal_key: "b" } }]);
  assert.deepEqual(plan([], [cheque({ gcal_key: "a" })]).orphans, ["1"]);
});
