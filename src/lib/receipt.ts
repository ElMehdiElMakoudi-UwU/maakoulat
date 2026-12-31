import { fmtMoney, fmtNum } from "./format.ts";
import type { Lang } from "./i18n";
import { moveDate, round2, type RepClient, type RepMove } from "./rep.ts";

type T = (key: string) => string;
export interface ReceiptData {
  company: string;
  tel: string;
  head: string[];
  items: { name: string; detail: string; amount: string }[];
  totals: [label: string, amount: string][];
}

/** Contenu du reçu, commun à l'écran, au message WhatsApp et à l'image. */
export function receiptData(sale: RepMove, client: RepClient, seller: string, company: { name: string; tel: string }, t: T, lang: Lang): ReceiptData {
  const today = new Date().toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-FR");
  return {
    company: company.name, tel: company.tel,
    head: [
      `${t("rep_receipt")} : ${sale.id.slice(0, 8).toUpperCase()}`,
      `${t("date")} : ${moveDate(sale.made_at, lang)}`,
      `${t("trip_client")} : ${client.name}`,
      `${t("seller")} : ${seller}`,
    ],
    items: (sale.lines ?? []).map((l) => ({
      name: l.name, detail: `${fmtNum(l.quantity, lang)} × ${fmtMoney(l.unit_price, lang)}`, amount: fmtMoney(round2(l.quantity * l.unit_price), lang),
    })),
    totals: [
      [t("total"), fmtMoney(sale.total, lang)],
      [t("rep_received"), fmtMoney(sale.paid, lang)],
      [t("rep_rest"), fmtMoney(round2(sale.total - sale.paid), lang)],
      // Sans crédit de départ saisi, le total dû serait faux.
      ...(client.has_opening ? [[t("rep_credit_at").replace("{date}", today), fmtMoney(client.balance, lang)] as [string, string]] : []),
    ],
  };
}

export const receiptText = (r: ReceiptData) => [
  `*${r.company}*`, r.tel, "", ...r.head, "",
  ...r.items.map((i) => `${i.name}\n${i.detail} = ${i.amount}`), "",
  ...r.totals.map(([k, v]) => `${k} : *${v}*`),
].join("\n");

/** Reçu en image, dessiné sur le téléphone (marche sans internet, et avec les noms arabes). */
export async function receiptImage(r: ReceiptData, logoUrl: string, rtl: boolean): Promise<File> {
  const W = 720, M = 40;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = 330 + r.head.length * 36 + r.items.length * 84 + r.totals.length * 48;
  const c = canvas.getContext("2d")!;
  const family = getComputedStyle(document.body).fontFamily;
  const font = (px: number, weight = 400) => { c.font = `${weight} ${px}px ${family}`; };
  c.fillStyle = "#fff"; c.fillRect(0, 0, W, canvas.height);
  c.direction = rtl ? "rtl" : "ltr";
  const [start, end] = rtl ? [W - M, M] : [M, W - M];
  const put = (s: string, side: "start" | "end" | "center", y: number, max = W - 2 * M) => {
    c.textAlign = side;
    c.fillText(s, side === "start" ? start : side === "end" ? end : W / 2, y, max);
  };
  let y = M;
  const logo = new Image();
  logo.src = logoUrl;
  await logo.decode().then(() => {
    const w = (logo.naturalWidth / logo.naturalHeight) * 110;
    c.drawImage(logo, (W - w) / 2, y, w, 110);
  }).catch(() => {}); // reçu valable sans logo
  y += 150;
  c.fillStyle = "#111"; font(30, 700); put(r.company, "center", y); y += 34;
  c.fillStyle = "#555"; font(22); c.direction = "ltr"; put(r.tel, "center", y); c.direction = rtl ? "rtl" : "ltr"; y += 50;
  c.fillStyle = "#111"; font(24); for (const l of r.head) { put(l, "start", y); y += 36; }
  const rule = () => { c.fillStyle = "#ccc"; c.fillRect(M, y - 20, W - 2 * M, 2); y += 18; };
  rule();
  for (const i of r.items) {
    c.fillStyle = "#111"; font(26, 500); put(i.name, "start", y);
    c.fillStyle = "#555"; font(24); put(i.detail, "start", y + 34, 400);
    c.fillStyle = "#111"; font(26, 500); put(i.amount, "end", y + 34, 230);
    y += 84;
  }
  rule();
  c.fillStyle = "#111";
  r.totals.forEach(([k, v], i) => {
    font(i === 0 ? 32 : 26, i === 0 ? 700 : 500); put(k, "start", y + 10, 400); put(v, "end", y + 10, 230); y += 48;
  });
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("canvas");
  return new File([blob], "recu.png", { type: "image/png" });
}
