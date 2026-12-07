"use client";

// Catalogue client imprimable (livret A4 : couverture, pages par catégorie, 4e de couverture).
// HTML + window.print : gère l'arabe/RTL. Les styles sont préfixés « ct- » pour ne pas toucher l'app.
import { useState } from "react";
import { Playfair_Display } from "next/font/google";
import { useCompany } from "@/lib/settings";
import { artFor } from "@/lib/catalogueArt";
import type { Product } from "@/lib/types";

const playfair = Playfair_Display({ subsets: ["latin"], weight: ["700", "800"] });

type PriceMode = "sale" | "traiteur" | "none";

// Couleur, nom arabe et accroche des catégories connues ; les autres prennent une couleur de PALETTE.
const CAT_META: Record<string, { color: string; ar: string; tag: string; label?: string }> = {
  fromages: { color: "#F6B233", ar: "الأجبان", tag: "Le goût qui fait la différence" },
  sauces: { color: "#E30613", ar: "الصلصات", tag: "Des sauces généreuses pour vos recettes" },
  emballage: { color: "#B9874A", ar: "التغليف", tag: "Tout pour servir et emporter" },
  pain: { color: "#D9A441", ar: "الخبز", tag: "Tortillas souples et savoureuses" },
  surgeles: { label: "Surgelés", color: "#2D7DD2", ar: "المجمدات", tag: "La fraîcheur préservée" },
  charcuterie: { color: "#C9575B", ar: "اللحوم المصنعة", tag: "Pour vos sandwichs et pizzas" },
};
const PALETTE = ["#0B7A43", "#7B4FA0", "#E07A1F", "#3A8FA6"];
const FIRST_PAGE = 9; // la 1re page d'une catégorie porte le grand bandeau
const PER_PAGE = 12;

const key = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
const unitLabel = (u: string | null) => (!u ? "" : /^(1\s*u|u|unite)$/.test(key(u)) ? "Unité" : u);
const num = (raw: number) => {
  const v = Math.round(raw * 100) / 100; // 45,83 × 1,2 = 54,996 -> 55
  return v.toLocaleString("fr-FR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
};

export default function CatalogueDoc({
  products,
  onBack,
  t,
}: {
  products: Product[];
  onBack: () => void;
  t: (k: string) => string;
}) {
  const company = useCompany();
  const [mode, setMode] = useState<PriceMode>("sale");

  const groups = new Map<string, Product[]>();
  for (const p of products.filter((p) => p.active)) {
    const c = p.category?.trim() || t("cat_other");
    groups.set(c, [...(groups.get(c) ?? []), p]);
  }
  const cats = [...groups.entries()].map(([cat, list], i) => {
    const meta = CAT_META[key(cat)] ?? { color: PALETTE[i % PALETTE.length], ar: "", tag: "" };
    return { ...meta, name: meta.label ?? cat, list };
  });
  const total = cats.reduce((s, c) => s + c.list.length, 0);
  const price = (p: Product) => Number(mode === "traiteur" ? p.traiteur_price ?? p.sale_price : p.sale_price);

  let pageNo = 1;
  const footer = (n: number) => (
    <div className="ct-foot">
      <span>{company.name}</span>
      <span>☎ {company.tel}</span>
      <span className="ct-pn">{String(n).padStart(2, "0")}</span>
    </div>
  );

  return (
    <div>
      <style>{CSS}</style>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3">
        <button onClick={onBack} className="rounded-lg border border-border px-4 py-2 text-sm">
          {t("back_to_list")}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as PriceMode)}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm"
          >
            <option value="sale">{t("sale_price")}</option>
            <option value="traiteur">{t("traiteur_price")}</option>
            <option value="none">{t("cat_no_price")}</option>
          </select>
          <button
            onClick={() => window.print()}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-fg"
          >
            🖨️ {t("print_pdf")}
          </button>
        </div>
      </div>

      <div className="ct-book">
        {/* Couverture */}
        <section className="ct-page ct-cover">
          <div className="ct-stripes" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="ct-logo" src="/logo-maakoulat.jpeg" alt="Maakoulatcom" />
          <div className="ct-ctitle">
            <div className="ct-kicker">Catalogue professionnel {new Date().getFullYear()}</div>
            <h1 className={playfair.className}>Nos Produits</h1>
            <div className="ct-arbig" dir="rtl">كتالوج المنتجات</div>
            <p>Distribution agroalimentaire pour restaurants, snacks, pizzerias &amp; traiteurs</p>
          </div>
          <ul className="ct-toc">
            {cats.map((c) => (
              <li key={c.name}>
                <span className="ct-dot" style={{ background: c.color }} />
                {c.name}
                <span className="ct-tar" dir="rtl">{c.ar}</span>
              </li>
            ))}
          </ul>
          <div className="ct-cfoot">
            <b>{company.name}</b>
            <br />
            {company.address}
            <br />☎ {company.tel} · {company.email}
          </div>
        </section>

        {/* Pages produits */}
        {cats.flatMap((c) => {
          const chunks = [c.list.slice(0, FIRST_PAGE)];
          for (let i = FIRST_PAGE; i < c.list.length; i += PER_PAGE) chunks.push(c.list.slice(i, i + PER_PAGE));
          const style = { "--c": c.color } as React.CSSProperties;
          return chunks.map((chunk, ci) => (
            <section key={`${c.name}-${ci}`} className="ct-page" style={style}>
              {ci === 0 ? (
                <div className="ct-cathead">
                  <div>
                    <div className="ct-kicker">Catégorie</div>
                    <h1 className={playfair.className}>{c.name}</h1>
                    {c.tag && <p>{c.tag}</p>}
                  </div>
                  <div className="ct-catar" dir="rtl">{c.ar}</div>
                  <div className="ct-count">{c.list.length} produits</div>
                </div>
              ) : (
                <div className="ct-cathead ct-small">
                  <h2>
                    {c.name} {c.ar && <span dir="rtl">· {c.ar}</span>}
                  </h2>
                  <span className="ct-suite">suite</span>
                </div>
              )}
              <div className="ct-grid">
                {chunk.map((p) => (
                  <div key={p.id} className="ct-card">
                    {p.image_url ? (
                      <div className="ct-pic ct-photo">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={p.image_url} alt={p.name_fr ?? p.name} />
                      </div>
                    ) : (
                      <div className="ct-pic" dangerouslySetInnerHTML={{ __html: artFor(p) }} />
                    )}
                    <div className="ct-ar" dir="auto">{p.name}</div>
                    {p.name_fr && <div className="ct-fr" dir="auto">{p.name_fr}</div>}
                    <div className="ct-row">
                      <span className="ct-unit">{unitLabel(p.unit)}</span>
                      {mode !== "none" && (
                        <span className="ct-price">
                          <b>{num(price(p) * (1 + Number(p.vat_rate) / 100))}</b> DH <small>TTC</small>
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {footer(++pageNo)}
            </section>
          ));
        })}

        {/* 4e de couverture */}
        <section className="ct-page ct-back">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="ct-logo" src="/logo-maakoulat.jpeg" alt="Maakoulatcom" />
          <h1 className={playfair.className}>Commandez dès aujourd&apos;hui</h1>
          <div className="ct-arbig" dir="rtl">اطلبوا الآن</div>
          <div className="ct-contact">
            <div><span>Téléphone · الهاتف</span><b>{company.tel}</b></div>
            <div><span>Email</span><b>{company.email}</b></div>
            <div><span>Adresse · العنوان</span><b>{company.address}</b></div>
          </div>
          <ul className="ct-perks">
            <li>✔ Livraison rapide</li>
            <li>✔ Prix professionnels</li>
            <li>✔ Qualité garantie</li>
          </ul>
          {mode !== "none" && (
            <p className="ct-note">
              Prix indiqués en dirhams TTC, valables au {new Date().toLocaleDateString("fr-FR")} ({total} références) et
              susceptibles de modification sans préavis.
            </p>
          )}
          <div className="ct-legal">
            RC {company.rc} · Patente {company.patente} · IF {company.if} · ICE {company.ice}
          </div>
        </section>
      </div>
    </div>
  );
}

const CSS = `
@page { size: A4; margin: 0; }
.ct-book { --red:#E30613; --gold:#F6B233; --ink:#1E1B18; --cream:#FBF6EE; color:var(--ink); font-family:var(--font-cairo),Cairo,sans-serif;
  display:flex; flex-direction:column; align-items:center; gap:8mm; overflow-x:auto; padding-bottom:8mm;
  -webkit-print-color-adjust:exact; print-color-adjust:exact; }
.ct-book * { box-sizing:border-box; margin:0; padding:0; }
.ct-page { width:210mm; height:297mm; flex:none; position:relative; overflow:hidden; padding:14mm 13mm 20mm; background:#fff; box-shadow:0 4px 24px rgba(0,0,0,.15); }
@media print {
  .ct-book { display:block; gap:0; padding:0; overflow:visible; }
  .ct-page { box-shadow:none; break-after:page; }
  .ct-page:last-child { break-after:auto; }
}
.ct-kicker { font-size:9pt; letter-spacing:.25em; text-transform:uppercase; font-weight:700; color:var(--red); }
.ct-arbig { text-align:center; font-size:24pt; font-weight:800; color:var(--red); line-height:1.4; }
.ct-cover { background:var(--cream); padding:0; }
.ct-stripes { position:absolute; inset:0 0 auto 0; height:118mm; background:linear-gradient(160deg,var(--red) 0 62%,#B9040F 62% 100%); clip-path:polygon(0 0,100% 0,100% 78%,0 100%); }
.ct-cover .ct-logo { position:absolute; top:72mm; left:50%; transform:translateX(-50%); width:92mm; background:#fff; border-radius:50%; padding:6mm 5mm; box-shadow:0 6px 22px rgba(0,0,0,.15); }
.ct-ctitle { position:absolute; top:152mm; width:100%; text-align:center; }
.ct-ctitle h1 { font-size:46pt; line-height:1.05; margin-top:2mm; }
.ct-ctitle p { font-size:11pt; color:#6b625a; margin-top:2mm; }
.ct-toc { list-style:none; position:absolute; top:216mm; left:22mm; right:22mm; display:grid; grid-template-columns:1fr 1fr 1fr; gap:3mm 5mm; }
.ct-toc li { background:#fff; border-radius:3mm; padding:2.5mm 3.5mm; font-weight:700; font-size:10.5pt; display:flex; align-items:center; gap:2mm; box-shadow:0 1px 4px rgba(0,0,0,.06); }
.ct-dot { width:3mm; height:3mm; border-radius:50%; flex:none; }
.ct-tar { margin-left:auto; color:#8a8078; font-weight:600; }
.ct-cfoot { position:absolute; bottom:12mm; width:100%; text-align:center; font-size:9pt; color:#5c544d; line-height:1.6; }
.ct-cathead { position:relative; border-radius:5mm; padding:8mm 9mm; margin-bottom:6mm; color:#fff; height:46mm; display:flex; align-items:center; overflow:hidden;
  background:linear-gradient(120deg,var(--c),color-mix(in srgb,var(--c) 70%,#000)); }
.ct-cathead::before { content:""; position:absolute; right:-18mm; top:-22mm; width:80mm; height:80mm; border-radius:50%; background:rgba(255,255,255,.12); }
.ct-cathead .ct-kicker { color:rgba(255,255,255,.8); }
.ct-cathead h1 { font-size:34pt; line-height:1.1; }
.ct-cathead p { font-size:10.5pt; opacity:.9; }
.ct-catar { margin-left:auto; font-size:30pt; font-weight:800; position:relative; }
.ct-count { position:absolute; right:9mm; bottom:4mm; font-size:9pt; font-weight:700; opacity:.85; }
.ct-cathead.ct-small { height:auto; padding:4mm 7mm; border-radius:3.5mm; justify-content:space-between; }
.ct-small h2 { font-size:15pt; }
.ct-small h2 span { font-weight:600; opacity:.85; }
.ct-suite { font-size:8.5pt; text-transform:uppercase; letter-spacing:.2em; opacity:.8; }
.ct-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:5mm; }
.ct-card { border:.3mm solid #EFE8DE; border-radius:4mm; overflow:hidden; background:#fff; display:flex; flex-direction:column; height:66mm; }
.ct-pic { height:35mm; background:color-mix(in srgb,var(--c) 13%,#fff); display:flex; align-items:center; justify-content:center; }
.ct-pic svg { height:31mm; width:auto; }
.ct-small + .ct-grid .ct-card { height:57mm; }
.ct-small + .ct-grid .ct-pic { height:29mm; }
.ct-small + .ct-grid .ct-pic svg { height:26mm; }
.ct-photo { background:#fff; padding:2mm; }
.ct-photo img { width:100%; height:100%; object-fit:contain; }
.ct-ar { font-size:10.5pt; font-weight:700; padding:2mm 3.5mm 0; line-height:1.35; text-align:start; }
.ct-fr { font-size:8.5pt; color:#6b625a; padding:0 3.5mm; line-height:1.3; }
.ct-row { margin-top:auto; display:flex; justify-content:space-between; align-items:center; padding:2.2mm 3.5mm; border-top:.3mm dashed #EFE8DE; }
.ct-unit { font-size:7.5pt; font-weight:700; background:#F4EFE8; border-radius:10mm; padding:.6mm 2.4mm; color:#5c544d; }
.ct-price { color:var(--red); font-size:9pt; }
.ct-price b { font-size:15pt; font-weight:800; }
.ct-price small { font-size:6.5pt; color:#8a8078; }
.ct-foot { position:absolute; left:13mm; right:13mm; bottom:8mm; display:flex; justify-content:space-between; font-size:8pt; color:#8a8078; border-top:.3mm solid #EFE8DE; padding-top:2.5mm; }
.ct-pn { font-weight:800; color:var(--red); }
.ct-back { background:var(--red); color:#fff; text-align:center; padding-top:34mm; }
.ct-back .ct-logo { width:70mm; background:#fff; border-radius:50%; padding:5mm 4mm; }
.ct-back h1 { font-size:32pt; margin-top:12mm; }
.ct-back .ct-arbig { color:var(--gold); }
.ct-contact { margin:10mm auto 0; width:140mm; display:grid; gap:4mm; }
.ct-contact div { background:rgba(255,255,255,.12); border-radius:4mm; padding:4mm; }
.ct-contact span { display:block; font-size:8.5pt; opacity:.8; letter-spacing:.1em; text-transform:uppercase; }
.ct-contact b { font-size:15pt; }
.ct-perks { list-style:none; display:flex; justify-content:center; gap:8mm; margin-top:9mm; font-weight:700; color:var(--gold); }
.ct-note { position:absolute; bottom:22mm; left:20mm; right:20mm; font-size:8pt; opacity:.85; }
.ct-legal { position:absolute; bottom:12mm; width:100%; left:0; font-size:8pt; opacity:.75; }
`;
