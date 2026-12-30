import { normHeader, num, splitCsvLine } from "./productImport.ts";
import { whatsappNumber } from "./rep.ts";

export const CLIENT_FIELDS = ["name", "phone", "address", "seller", "opening_debt", "active", "contact_name", "email", "ice"] as const;
export type ClientField = (typeof CLIENT_FIELDS)[number];
export type Mapping = Record<ClientField, number>; // position de la colonne, -1 = non importé

// En-têtes reconnus, passés par normHeader (« location_text » -> « locationtext »).
const ALIASES: Record<ClientField, string[]> = {
  name: ["name", "nom", "client", "customer", "customername", "clientname", "nomduclient", "raisonsociale"],
  phone: ["phone", "telephone", "tel", "gsm", "mobile", "phonenumber"],
  address: ["locationtext", "location", "address", "adresse", "ville"],
  seller: ["ownerrepname", "seller", "vendeur", "rep", "commercial"],
  opening_debt: ["outstandingbalance", "balance", "solde", "credit", "dette", "debt"],
  active: ["status", "statut", "active", "actif"],
  contact_name: ["contactname", "contact"],
  email: ["email", "mail"],
  ice: ["ice"],
};

export interface ClientRow {
  name: string;
  phone: string | null;
  address: string | null;
  seller: string; // nom tel qu'écrit dans le fichier
  opening_debt: number | null; // null = à saisir plus tard
  active: boolean;
  contact_name: string | null;
  email: string | null;
  ice: string | null;
}

export function readCsv(text: string): { header: string[]; cells: string[][] } {
  // Une adresse entre guillemets peut contenir un retour à la ligne.
  const lines: string[] = [];
  let open = false;
  for (const l of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (open) lines[lines.length - 1] += ` ${l}`;
    else if (l.trim()) lines.push(l);
    else continue;
    open = (lines[lines.length - 1].match(/"/g)?.length ?? 0) % 2 === 1;
  }
  const first = lines[0] ?? "";
  const sep = first.split(";").length > first.split(",").length ? ";" : ",";
  const [header = [], ...cells] = lines.map((l) => splitCsvLine(l, sep).map((c) => c.trim()));
  return { header, cells };
}

export function guessMapping(header: string[]): Mapping {
  const norm = header.map(normHeader);
  return Object.fromEntries(CLIENT_FIELDS.map((f) => {
    const hit = ALIASES[f].find((a) => norm.includes(a));
    return [f, hit ? norm.indexOf(hit) : -1];
  })) as Mapping;
}

export function toRows(cells: string[][], m: Mapping): ClientRow[] {
  return cells.map((c) => {
    const get = (f: ClientField) => (m[f] >= 0 ? c[m[f]] ?? "" : "").trim();
    const phone = get("phone");
    const debt = num(get("opening_debt"));
    return {
      name: get("name"),
      phone: (/^[5-7]\d{8}$/.test(phone) ? `0${phone}` : phone) || null, // zéro perdu par Excel
      address: get("address") || null,
      seller: get("seller"),
      opening_debt: debt > 0 ? debt : null,
      active: !/^(inacti(ve|f)|blocked|disabled|archived|deleted|false|0|non?)$/i.test(get("active")),
      contact_name: get("contact_name") || null,
      email: get("email") || null,
      ice: get("ice") || null,
    };
  }).filter((r) => r.name);
}

/** « HAMZA AHMADI » -> vendeur « Hamza » ; "" si aucun ou plusieurs correspondent. */
export function guessSeller(name: string, sellers: { id: string; name: string }[]): string {
  const words = name.toLowerCase().split(/\s+/);
  const hits = sellers.filter((s) => s.name.trim().toLowerCase().split(/\s+/).every((w) => words.includes(w)));
  return hits.length === 1 ? hits[0].id : "";
}

const phoneOk = (p: string | null) => /^212[5-7]\d{8}$/.test(whatsappNumber(p) ?? "");
const phoneKey = (p: string | null) => whatsappNumber(p) ?? p?.replace(/\D/g, "") ?? "";
const nameKey = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");

export type Check = { duplicate?: { by: "phone" | "name"; of: string }; phoneSuspect: boolean };

/** Compare chaque ligne aux clients existants et aux lignes précédentes du fichier. */
export function checkRows(rows: ClientRow[], existing: { name: string; phone: string | null }[]): Check[] {
  const phones = new Map<string, string>();
  const names = new Map<string, string>();
  const add = (c: { name: string; phone: string | null }) => {
    if (phoneKey(c.phone)) phones.set(phoneKey(c.phone), c.name);
    names.set(nameKey(c.name), c.name);
  };
  existing.forEach(add);
  return rows.map((r) => {
    const byPhone = phones.get(phoneKey(r.phone));
    const byName = names.get(nameKey(r.name));
    add(r);
    return {
      duplicate: byPhone !== undefined ? { by: "phone", of: byPhone } : byName !== undefined ? { by: "name", of: byName } : undefined,
      phoneSuspect: !!r.phone && !phoneOk(r.phone),
    };
  });
}
