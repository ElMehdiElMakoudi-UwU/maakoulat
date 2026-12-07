// Illustrations SVG (style plat) du catalogue client. Les produits n'ont pas de photo :
// on choisit un dessin d'après des mots du nom du produit.
// shortcut: choix par mots-clés, un produit inconnu reçoit le dessin générique de sa catégorie ; passer à une colonne image si on ajoute des photos.
import type { Product } from "./types";

const svg = (inner: string) => `<svg viewBox="0 0 200 160" xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
const SH = '<ellipse cx="100" cy="146" rx="70" ry="7" fill="#000" opacity=".08"/>';
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

function block(body = "#FFF6DC", edge = "#F2DFA8", band = "#E30613", txt = "MOZZARELLA") {
  return svg(`${SH}
<path d="M40 70 L120 50 L165 70 L85 92 Z" fill="${edge}"/>
<path d="M40 70 L85 92 L85 140 L40 118 Z" fill="${body}" stroke="${edge}" stroke-width="2"/>
<path d="M85 92 L165 70 L165 118 L85 140 Z" fill="${body}" stroke="${edge}" stroke-width="2"/>
<path d="M85 102 L165 80 L165 100 L85 122 Z" fill="${band}"/>
<text x="125" y="104" font-size="10" font-family="Cairo, sans-serif" font-weight="800" fill="#fff" text-anchor="middle" transform="rotate(-15 125 104)">${txt}</text>
<path d="M52 60 L132 40" stroke="#fff" stroke-width="3" opacity=".6"/>`);
}

function grated(bag = "#E30613", shred = "#FFE9A8") {
  const shreds = range(16)
    .map((i) => `<rect x="${78 + ((i * 13) % 46)}" y="${70 + ((i * 7) % 40)}" width="16" height="4" rx="2" fill="${shred}" transform="rotate(${((i * 37) % 180) - 90} ${86 + ((i * 13) % 46)} ${72 + ((i * 7) % 40)})"/>`)
    .join("");
  return svg(`${SH}
<path d="M55 30 Q100 22 145 30 L152 140 Q100 148 48 140 Z" fill="${bag}"/>
<path d="M55 30 Q100 22 145 30 L146 40 Q100 32 54 40 Z" fill="#000" opacity=".15"/>
<rect x="70" y="62" width="60" height="56" rx="10" fill="#fff"/>${shreds}
<path d="M62 50 L62 132" stroke="#fff" stroke-width="3" opacity=".35"/>`);
}

function ball(r = 26) {
  return svg(`${SH}<g transform="translate(100 95) scale(${(r / 26) * 1.6})">
<circle r="26" fill="#D7101A"/><path d="M0 0 L26 0 A26 26 0 0 1 0 26 Z" fill="#FFD25E"/>
<path d="M0 0 L26 0 M0 0 L0 26" stroke="#B90C14" stroke-width="1.5"/>
<circle cx="-9" cy="-10" r="6" fill="#fff" opacity=".35"/></g>`);
}

function slices(c = "#FFE7A0", c2 = "#F5D06A") {
  return svg(SH + range(5).map((i) =>
    `<path d="M${45 + i * 4} ${112 - i * 12} L${110 + i * 4} ${96 - i * 12} L${158 + i * 4} ${112 - i * 12} L${93 + i * 4} ${128 - i * 12} Z" fill="${i % 2 ? c : c2}" stroke="#E2B64C" stroke-width="1.5"/>`).join(""));
}

function bucket(color = "#E30613", lid = "#C70510", txt = "") {
  return svg(`${SH}
<path d="M58 44 L142 44 L134 140 L66 140 Z" fill="#fff" stroke="#E3E3E3" stroke-width="2"/>
<rect x="52" y="34" width="96" height="14" rx="4" fill="${lid}"/>
<path d="M61 72 L139 72 L136 112 L64 112 Z" fill="${color}"/>
<text x="100" y="97" font-size="12" font-family="Cairo, sans-serif" font-weight="800" fill="#fff" text-anchor="middle">${txt}</text>
<path d="M54 52 Q100 12 146 52" fill="none" stroke="#999" stroke-width="2.5"/>`);
}

function bottle(color = "#E30613") {
  return svg(`${SH}<rect x="90" y="18" width="20" height="16" rx="3" fill="#222"/>
<path d="M84 34 L116 34 L130 60 L130 138 Q130 144 124 144 L76 144 Q70 144 70 138 L70 60 Z" fill="${color}"/>
<rect x="76" y="78" width="48" height="36" rx="6" fill="#fff"/>
<rect x="84" y="88" width="32" height="6" rx="3" fill="${color}"/><rect x="88" y="99" width="24" height="5" rx="2.5" fill="#ccc"/>
<path d="M78 64 L78 136" stroke="#fff" stroke-width="4" opacity=".3"/>`);
}

function sachets(color = "#E30613") {
  return svg(SH + ([[52, 60, -14], [92, 52, 6], [70, 92, 10], [112, 90, -8]] as const).map(([x, y, r]) =>
    `<g transform="rotate(${r} ${x + 28} ${y + 18})"><rect x="${x}" y="${y}" width="56" height="36" rx="3" fill="${color}"/><rect x="${x + 3}" y="${y + 3}" width="50" height="30" rx="2" fill="none" stroke="#fff" stroke-dasharray="2 2" opacity=".7"/><circle cx="${x + 28}" cy="${y + 18}" r="8" fill="#fff" opacity=".9"/></g>`).join(""));
}

function pizzaBox(size: string) {
  return svg(`${SH}
<path d="M30 92 L100 64 L170 92 L100 120 Z" fill="#D9A866"/>
<path d="M30 92 L100 120 L100 136 L30 108 Z" fill="#B9874A"/>
<path d="M100 120 L170 92 L170 108 L100 136 Z" fill="#C8955A"/>
<ellipse cx="100" cy="92" rx="34" ry="13" fill="none" stroke="#E30613" stroke-width="3"/>
<text x="100" y="97" font-size="13" font-family="Cairo, sans-serif" font-weight="800" fill="#E30613" text-anchor="middle">PIZZA ${size}</text>`);
}

const sauceCup = () => svg(`${SH}
<path d="M60 70 L140 70 L130 130 L70 130 Z" fill="#F2F6FA" stroke="#C9D3DD" stroke-width="2"/>
<path d="M64 92 L136 92 L130 130 L70 130 Z" fill="#E30613" opacity=".85"/>
<ellipse cx="100" cy="68" rx="44" ry="10" fill="#fff" stroke="#C9D3DD" stroke-width="2"/>
<path d="M70 74 L76 124" stroke="#fff" stroke-width="4" opacity=".6"/>`);

const aluTray = (w = 1) => svg(`${SH}<g transform="translate(100 100) scale(${w}) translate(-100 -100)">
<path d="M34 72 L166 72 L150 128 L50 128 Z" fill="#C9CED6"/>
<path d="M28 66 L172 66 L166 74 L34 74 Z" fill="#E7EAEE"/>
<path d="M44 80 L156 80 L146 120 L54 120 Z" fill="#B3B9C2"/>
<path d="M60 84 L72 118 M84 84 L90 118 M110 84 L108 118 M136 84 L128 118" stroke="#D8DCE2" stroke-width="2"/></g>`);

const plasticTray = () => svg(`${SH}
<path d="M40 96 L160 96 L150 134 L50 134 Z" fill="#E8F4FB" stroke="#9CC9E2" stroke-width="2"/>
<path d="M40 96 Q100 40 160 96" fill="#F2F9FD" stroke="#9CC9E2" stroke-width="2" opacity=".9"/>
<path d="M62 84 Q100 58 138 84" fill="none" stroke="#fff" stroke-width="4"/>`);

const paperBag = (color = "#D9B07A", mark = "#E30613") => svg(`${SH}
<path d="M62 40 L138 40 L144 140 L56 140 Z" fill="${color}"/>
<path d="M62 40 L74 52 L126 52 L138 40" fill="#000" opacity=".08"/>
<path d="M66 40 L72 30 L80 40 L88 30 L96 40 L104 30 L112 40 L120 30 L128 40 L134 30 L138 40" fill="${color}"/>
<circle cx="100" cy="94" r="16" fill="${mark}" opacity=".85"/>`);

const paperSheets = () => svg(SH + range(6).map((i) =>
  `<rect x="${52 + i * 2}" y="${118 - i * 12}" width="96" height="16" rx="2" fill="${i % 2 ? "#fff" : "#F4EBDD"}" stroke="#D8C7AA"/>`).join("") +
  '<path d="M60 52 L140 52" stroke="#E30613" stroke-width="3" stroke-dasharray="6 4"/>');

function cup(color = "#7A4A2A", h = 1) {
  const t = 140 - 90 * h, a = t + (140 - t) * 0.35, b = t + (140 - t) * 0.7;
  return svg(`${SH}<path d="M66 ${t} L134 ${t} L124 140 L76 140 Z" fill="#fff" stroke="#DDD" stroke-width="2"/>
<rect x="62" y="${t - 6}" width="76" height="8" rx="3" fill="#EEE" stroke="#DDD"/>
<path d="M68 ${a} L132 ${a} L128 ${b} L72 ${b} Z" fill="${color}"/>`);
}

function spoon(big = true) {
  const s = big ? 1 : 0.75;
  const one = (tr: string) => `<g transform="${tr}"><ellipse cx="0" cy="-38" rx="18" ry="26" fill="#fff" stroke="#CCD3DA" stroke-width="2"/>
<rect x="-5" y="-14" width="10" height="80" rx="5" fill="#fff" stroke="#CCD3DA" stroke-width="2"/></g>`;
  return svg(SH + one(`translate(100 90) rotate(-30) scale(${s})`) + one(`translate(124 96) rotate(-12) scale(${s * 0.85})`));
}

const stirrers = () => svg(SH + range(7).map((i) =>
  `<rect x="${50 + i * 14}" y="${40 + (i % 2) * 8}" width="8" height="94" rx="4" fill="${i % 2 ? "#E2C08D" : "#D4AC72"}" transform="rotate(${-18 + i * 6} ${54 + i * 14} 90)"/>`).join(""));

const tortilla = () => svg(SH + range(5).map((i) =>
  `<ellipse cx="100" cy="${128 - i * 9}" rx="66" ry="18" fill="${i % 2 ? "#F3DDAA" : "#EBCB8B"}" stroke="#D9B36A"/>`).join("") +
  range(8).map((i) => `<circle cx="${70 + ((i * 23) % 60)}" cy="${88 + ((i * 7) % 14)}" r="3" fill="#C9963F" opacity=".6"/>`).join(""));

const calamari = () => svg(SH + ([[70, 80], [110, 74], [90, 108], [132, 106], [60, 114]] as const).map(([x, y]) =>
  `<circle cx="${x}" cy="${y}" r="20" fill="none" stroke="#F4E6D4" stroke-width="12"/><circle cx="${x}" cy="${y}" r="20" fill="none" stroke="#E7CFB1" stroke-width="2"/>`).join(""));

function shrimp(scale = 1) {
  const one = (x: number, y: number, r: number, s: number) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">
<path d="M-34 -6 Q-30 -34 0 -34 Q30 -34 34 -4 Q34 18 14 26 L10 14 Q22 8 20 -4 Q18 -18 0 -18 Q-18 -18 -20 -4 Z" fill="#F47B4A"/>
<path d="M-12 -32 L-8 -18 M2 -34 L2 -18 M16 -30 L12 -16" stroke="#FFB08A" stroke-width="3"/>
<path d="M14 26 L4 40 L22 36 Z" fill="#E85D2C"/><circle cx="-26" cy="-10" r="3" fill="#222"/></g>`;
  return svg(SH + one(78, 92, -10, scale) + one(124, 100, 20, scale * 0.9));
}

function breaded(shape: "nugget" | "croquette" | "burger" | "cordon", color = "#D9952F") {
  let body: string;
  if (shape === "nugget")
    body = ([[66, 92], [104, 84], [138, 98], [84, 120], [122, 124]] as const).map(([x, y]) =>
      `<path d="M${x - 20} ${y} Q${x - 22} ${y - 16} ${x - 4} ${y - 18} Q${x + 20} ${y - 20} ${x + 22} ${y - 2} Q${x + 22} ${y + 16} ${x + 2} ${y + 16} Q${x - 18} ${y + 18} ${x - 20} ${y} Z" fill="${color}"/>`).join("");
  else if (shape === "croquette")
    body = ([[50, 70, -10], [80, 96, 8], [46, 112, -4]] as const).map(([x, y, r]) =>
      `<rect x="${x}" y="${y}" width="64" height="22" rx="11" fill="${color}" transform="rotate(${r} ${x + 32} ${y + 11})"/>`).join("");
  else if (shape === "burger")
    body = '<ellipse cx="100" cy="120" rx="58" ry="14" fill="#9E5B2E"/><ellipse cx="100" cy="112" rx="58" ry="16" fill="#C07C46"/><ellipse cx="100" cy="88" rx="54" ry="13" fill="#9E5B2E"/><ellipse cx="100" cy="80" rx="54" ry="15" fill="#C88A55"/>';
  else
    body = `<path d="M40 110 Q46 66 100 64 Q154 66 160 110 Q100 134 40 110 Z" fill="${color}"/><path d="M84 104 Q100 92 116 104 L116 118 Q100 124 84 118 Z" fill="#F8E6C8"/><path d="M88 106 L112 106 L112 112 L88 112 Z" fill="#F2A9A0"/>`;
  const dots = range(22).map((i) => `<circle cx="${50 + ((i * 29) % 100)}" cy="${72 + ((i * 13) % 50)}" r="1.6" fill="#8A5A1A" opacity=".5"/>`).join("");
  return svg(SH + body + dots);
}

const surimi = () => svg(SH + range(5).map((i) => {
  const y = 70 + i * 13, x = 46 + (i % 2) * 10;
  return `<rect x="${x}" y="${y}" width="100" height="14" rx="7" fill="#fff" stroke="#EEE"/><rect x="${x}" y="${y}" width="100" height="7" rx="3.5" fill="#F26A4B"/>`;
}).join(""));

const fillet = (c = "#F5E6DA", c2 = "#EAD2C0") => svg(`${SH}
<path d="M30 104 Q60 60 120 66 Q160 72 172 96 Q150 124 100 126 Q50 128 30 104 Z" fill="${c}"/>
<path d="M60 92 Q80 100 70 116 M90 84 Q108 96 98 120 M120 80 Q136 94 126 118" stroke="${c2}" stroke-width="3" fill="none"/>`);

const fish = (c = "#9DB4C8", c2 = "#7F98AE") => svg(`${SH}
<path d="M30 96 Q80 50 140 88 L176 64 L168 96 L176 128 L140 104 Q80 142 30 96 Z" fill="${c}"/>
<path d="M60 96 Q90 84 130 96" stroke="${c2}" stroke-width="3" fill="none"/><circle cx="50" cy="90" r="4" fill="#222"/>
<path d="M80 78 Q100 64 118 80" fill="none" stroke="#fff" stroke-width="3" opacity=".5"/>`);

const lobster = () => svg(`${SH}<g fill="#D8432E"><ellipse cx="100" cy="96" rx="22" ry="34"/>
<path d="M88 126 L112 126 L118 146 L82 146 Z"/>
<path d="M84 70 Q50 50 46 24 Q62 38 70 30 Q72 52 90 66 Z"/><path d="M116 70 Q150 50 154 24 Q138 38 130 30 Q128 52 110 66 Z"/></g>
<path d="M80 90 L56 100 M80 104 L58 118 M120 90 L144 100 M120 104 L142 118" stroke="#B9301E" stroke-width="4"/>
<path d="M94 64 Q80 30 66 14 M106 64 Q120 30 134 14" stroke="#B9301E" stroke-width="2" fill="none"/>
<path d="M86 96 L114 96 M86 108 L114 108" stroke="#F08A70" stroke-width="3"/>`);

const mussels = () => svg(SH + ([[70, 96, -30], [110, 86, 20], [92, 118, 70], [136, 116, -10]] as const).map(([x, y, r]) =>
  `<g transform="rotate(${r} ${x} ${y})"><path d="M${x - 28} ${y} Q${x - 20} ${y - 20} ${x + 28} ${y - 6} Q${x + 20} ${y + 16} ${x - 28} ${y} Z" fill="#2E3446"/><path d="M${x - 20} ${y - 2} Q${x} ${y - 10} ${x + 18} ${y - 5}" stroke="#4E5A78" stroke-width="3" fill="none"/></g>`).join(""));

const meat = () => svg(`${SH}
<path d="M40 100 Q44 62 96 62 Q150 60 160 94 Q164 126 110 130 Q46 136 40 100 Z" fill="#8E2B2B"/>
<path d="M60 96 Q96 76 140 94" stroke="#B24444" stroke-width="8" fill="none" stroke-linecap="round"/>
<path d="M70 114 Q100 104 130 112" stroke="#B24444" stroke-width="5" fill="none" stroke-linecap="round" opacity=".7"/>`);

const trotters = () => svg(`${SH}<g fill="#E8C9A6" stroke="#CDA77E" stroke-width="2">
<path d="M50 60 L86 56 L92 128 Q76 140 60 128 Z"/><path d="M110 56 L146 62 L140 128 Q124 140 108 128 Z"/></g>
<path d="M66 128 L70 140 M80 128 L78 140 M118 128 L120 140 M132 128 L130 140" stroke="#8A6A48" stroke-width="3"/>`);

const cocktail = () => svg(`${SH}
<ellipse cx="100" cy="110" rx="66" ry="28" fill="#F4F6F8" stroke="#D5DBE1" stroke-width="2"/>
<circle cx="76" cy="104" r="12" fill="none" stroke="#F4E6D4" stroke-width="7"/>
<path d="M100 96 Q112 86 124 98 Q126 110 114 112" fill="none" stroke="#F47B4A" stroke-width="8" stroke-linecap="round"/>
<path d="M82 120 Q90 110 108 116 Q100 126 82 120 Z" fill="#2E3446"/>
<rect x="118" y="112" width="24" height="8" rx="4" fill="#F26A4B"/><circle cx="96" cy="108" r="5" fill="#F4E6D4"/>`);

function sausage(c = "#C9575B", big = false) {
  const body = big
    ? `<rect x="40" y="76" width="110" height="44" rx="22" fill="${c}"/><path d="M40 98 Q36 84 30 80 M150 98 Q156 84 162 80" stroke="#999" stroke-width="2"/>` +
      range(2).map((i) => `<ellipse cx="${140 + i * 6}" cy="${126 + i * 3}" rx="20" ry="8" fill="#F2B3B0" stroke="#D78F8B"/>`).join("")
    : range(4).map((i) => `<rect x="${50 + i * 14}" y="${60 + i * 6}" width="26" height="72" rx="13" fill="${c}" transform="rotate(${-15 + i * 10} ${63 + i * 14} 96)"/>`).join("");
  const dots = range(10).map((i) => `<circle cx="${58 + ((i * 17) % 80)}" cy="${86 + ((i * 11) % 26)}" r="2" fill="#fff" opacity=".55"/>`).join("");
  return svg(SH + body + dots);
}

const can = () => svg(`${SH}<rect x="62" y="44" width="76" height="96" rx="8" fill="#C9CED6"/>
<ellipse cx="100" cy="44" rx="38" ry="10" fill="#E7EAEE" stroke="#B3B9C2"/>
<rect x="62" y="66" width="76" height="52" fill="#E30613"/><ellipse cx="100" cy="92" rx="22" ry="14" fill="#F2B3B0"/>`);

const SAUCES: [string, string, string, string][] = [
  ["ketchup", "#E30613", "#B5040E", "KETCHUP"],
  ["mayo", "#F2C94C", "#D9A920", "MAYO"],
  ["moutarde", "#C9A100", "#A08000", "MOUTARDE"],
  ["piquant", "#F05A1A", "#C24510", "PIQUANTE"],
  ["pizza", "#B3261E", "#7E1A14", "PIZZA"],
  ["algerienne", "#F08C00", "#C46F00", "ALGÉRIENNE"],
  ["andalouse", "#E5532D", "#B83E1E", "ANDALOUSE"],
  ["samourai", "#E5532D", "#B83E1E", "SAMOURAÏ"],
  ["barbecue", "#6B2E1A", "#4A1F12", "BBQ"],
];

/** Dessin du produit, d'après son nom français (puis sa catégorie). */
export function artFor(p: Pick<Product, "name" | "name_fr" | "category">): string {
  // minuscules sans accents : « Râpée » -> « rapee »
  const n = `${p.name_fr ?? ""} ${p.name}`.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const c = (p.category ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const has = (...w: string[]) => w.some((x) => n.includes(x));
  const size = n.match(/\b(\d+)\s*(g|gr)\b/)?.[1];
  const brandColor = has("premium") ? "#1F1F1F" : has("edam") ? "#F08C00" : has("mami") ? "#2D7DD2" : has("mozarel ") ? "#0B7A43" : "#E30613";

  if (has("boule")) return ball(has("1,5", "1.5") ? 30 : size && +size <= 100 ? 16 : 24);
  if (has("rape", "rapee")) return grated(brandColor, has("edam") ? "#FFD25E" : "#FFE9A8");
  if (has("slice", "tranche")) return has("jaune", "jaubne") ? slices() : slices("#FFF3D0", "#FBE7AE");
  if (has("boite pizza", "boite a pizza")) return pizzaBox(n.match(/pizza\s*(\d+)/)?.[1] ?? "");
  if (has("sachet") && has("ketchup", "mayo")) return sachets(has("mayo") ? "#E8B931" : "#E30613");
  if (has("porte sauce", "pot sauce")) return sauceCup();
  if (has("aluminium")) return aluTray(has("420") ? 0.8 : 1);
  if (has("barquette")) return plasticTray();
  if (has("sachet")) return has("frite") ? paperBag("#F3E3C3", "#F6B233") : paperBag();
  if (has("papier")) return paperSheets();
  if (has("goblet", "gobelet")) return has("jus") ? cup("#F08C00", 1) : cup("#7A4A2A", has("4 oz") ? 0.6 : 0.85);
  if (has("cuillere", "fourchette")) return spoon(!has("petit"));
  if (has("agitateur")) return stirrers();
  if (has("tortilla", "pain")) return tortilla();
  if (has("calamar")) return calamari();
  if (has("crevette")) return shrimp(has("grand") ? 1.1 : 0.85);
  if (has("croquette")) return breaded("croquette");
  if (has("nugget")) return breaded("nugget");
  if (has("burger")) return breaded("burger");
  if (has("cordon")) return breaded("cordon");
  if (has("surimi")) return surimi();
  if (has("filet", "fillet")) return has("tilapia", "tillapia") ? fillet("#F8EDE6", "#E9D5C6") : fillet();
  if (has("langouste")) return lobster();
  if (has("moule")) return mussels();
  if (has("cocktail")) return cocktail();
  if (has("foie")) return meat();
  if (has("hergma")) return trotters();
  if (has("luncheon")) return can();
  if (has("cacher", "kachir", "saucisse")) return has("mini") ? sausage() : sausage(has("moyen") ? "#B5484C" : "#C9575B", true);
  const sauce = SAUCES.find(([k]) => n.includes(k));
  if (sauce && (has("950") || has("bouteille"))) return bottle(sauce[1]);
  if (sauce) return bucket(sauce[1], has("bnina") ? "#1F1F1F" : sauce[2], sauce[3]);
  if (has("bloc", "edam", "mozzarella", "fromage") || c.includes("fromage")) {
    const label = size ? `${size} g` : has("premium") ? "PREMIUM" : has("edam") ? "EDAM" : has("mozarel ") ? "MOZAREL" : "MOZZARELLA";
    return has("edam") ? block("#FFE08A", "#EFC75A", "#E30613", label) : block(undefined, undefined, has("premium") ? "#1F1F1F" : has("mozarel ") ? "#0B7A43" : "#E30613", label);
  }
  if (has("poisson", "roquin", "mijas", "sardine", "merlan") || c.includes("surgel")) return fish();
  if (c.includes("sauce")) return bucket();
  if (c.includes("emballage")) return paperBag();
  if (c.includes("charcut")) return sausage();
  if (c.includes("pain")) return tortilla();
  return block("#F4EFE8", "#E2D8CA", "#B9874A", "");
}
