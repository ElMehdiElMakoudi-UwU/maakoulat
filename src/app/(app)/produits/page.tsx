"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { CATEGORY_ORDER_KEY, categoriesOf, catKey, loadCategoryOrder, moveItem, renumber, sortProducts } from "@/lib/displayOrder";
import { fmtNum, fmtPct } from "@/lib/format";
import { parseProductsCsv, buildTemplateCsv, type ParsedProductRow } from "@/lib/productImport";
import type { Product, Supplier } from "@/lib/types";
import CatalogueDoc from "@/components/CatalogueDoc";
import Icon from "@/components/Icon";
import Loading from "@/components/Loading";
import { confirmDialog, notify } from "@/components/Feedback";

export default function ProduitsPage() {
  const { t, lang } = useI18n();
  const supabase = useMemo(() => createClient(), []);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [rawProducts, setProducts] = useState<Product[]>([]);
  const [catOrder, setCatOrder] = useState<string[]>([]);
  const [showCatOrder, setShowCatOrder] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: "", designation: "", category: "", unit: "", pa: "", pv: "", pvTraiteur: "", vat: "", supplier: "" });
  const [addErr, setAddErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [importRows, setImportRows] = useState<ParsedProductRow[] | null>(null);
  const [importErr, setImportErr] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState("");
  const [showCatalogue, setShowCatalogue] = useState(false);
  const photoRef = useRef<HTMLInputElement>(null);
  const [photoFor, setPhotoFor] = useState<Product | null>(null);
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("suppliers").select("*").order("sort_order");
      setSuppliers((data as Supplier[]) ?? []);
    })();
  }, [supabase]);

  async function reload() {
    setLoading(true);
    const [{ data }, order] = await Promise.all([
      supabase.from("products").select("*").order("sort_order"),
      loadCategoryOrder(supabase),
    ]);
    setProducts((data as Product[]) ?? []);
    setCatOrder(order);
    setLoading(false);
  }
  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Ordre d'affichage : catégorie, puis position dans la catégorie
  const products = useMemo(() => sortProducts(rawProducts, catOrder), [rawProducts, catOrder]);
  const categories = useMemo(
    () => Array.from(new Set(products.flatMap((p) => p.category || []))),
    [products]
  );
  const orderedCategories = useMemo(() => categoriesOf(products), [products]);
  const positions = useMemo(() => {
    const count = new Map<string, number>();
    return new Map(products.map((p) => {
      const n = (count.get(catKey(p.category)) ?? 0) + 1;
      count.set(catKey(p.category), n);
      return [p.id, n];
    }));
  }, [products]);

  async function moveProduct(p: Product, position: number) {
    const list = products.filter((x) => catKey(x.category) === catKey(p.category));
    const changes = renumber(moveItem(list, list.findIndex((x) => x.id === p.id), position - 1));
    const next = new Map(changes.map((c) => [c.id, c.sort_order]));
    setProducts((old) => old.map((x) => ({ ...x, sort_order: next.get(x.id) ?? x.sort_order })));
    const results = await Promise.all(
      changes.map((c) => supabase.from("products").update({ sort_order: c.sort_order }).eq("id", c.id))
    );
    const failed = results.find((r) => r.error);
    if (failed) {
      notify(failed.error!.message);
      reload();
    }
  }

  async function moveCategory(name: string, position: number) {
    const order = moveItem(orderedCategories, orderedCategories.indexOf(name), position - 1);
    setCatOrder(order);
    const { error } = await supabase
      .from("app_settings")
      .upsert({ key: CATEGORY_ORDER_KEY, value: JSON.stringify(order) }, { onConflict: "key" });
    if (error) {
      notify(error.message);
      reload();
    }
  }

  // Réinitialise la catégorie si elle n'existe plus pour le vendeur choisi
  useEffect(() => {
    if (category !== "all" && !categories.includes(category)) setCategory("all");
  }, [categories, category]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return products.filter((p) => {
      if (category !== "all" && (p.category ?? "") !== category) return false;
      if (s && !(p.name.toLowerCase().includes(s) || (p.name_fr ?? "").toLowerCase().includes(s) || (p.category ?? "").toLowerCase().includes(s))) return false;
      return true;
    });
  }, [products, search, category]);

  async function updateField(
    p: Product,
    field: "purchase_price" | "sale_price" | "traiteur_price" | "vat_rate" | "name" | "name_fr" | "category" | "supplier_id",
    value: string
  ) {
    const numeric = field === "purchase_price" || field === "sale_price" || field === "vat_rate";
    const patch: Partial<Product> = field === "traiteur_price"
      ? { traiteur_price: value.trim() === "" ? null : parseFloat(value) || 0 }
      : numeric
      ? { [field]: parseFloat(value) || 0 }
      : field === "supplier_id"
      ? { supplier_id: value || null }
      : { [field]: value };
    setProducts((old) => old.map((x) => (x.id === p.id ? { ...x, ...patch } : x)));
    await supabase.from("products").update(patch).eq("id", p.id);
  }

  async function addProduct() {
    if (!form.name) {
      setAddErr(t("name") + " ?");
      return;
    }
    setAddErr("");
    const maxOrder = products.reduce((m, p) => Math.max(m, p.sort_order), 0);
    const { error } = await supabase.from("products").insert({
      supplier_id: form.supplier || null,
      name: form.name,
      name_fr: form.designation || null,
      category: form.category || null,
      unit: form.unit || null,
      purchase_price: parseFloat(form.pa) || 0,
      sale_price: parseFloat(form.pv) || 0,
      traiteur_price: form.pvTraiteur.trim() === "" ? null : parseFloat(form.pvTraiteur) || 0,
      vat_rate: parseFloat(form.vat) || 0,
      sort_order: maxOrder + 1,
    });
    if (error) {
      setAddErr(error.message);
      return;
    }
    setForm({ name: "", designation: "", category: "", unit: "", pa: "", pv: "", pvTraiteur: "", vat: "", supplier: "" });
    setAdding(false);
    reload();
  }

  // Chemin dans le bucket, déduit de l'URL publique (…/product-images/<chemin>)
  const photoPath = (url: string | null) => url?.split("/product-images/")[1] ?? null;

  async function onPhotoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const p = photoFor;
    if (!file || !p) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      notify(t("photo_invalid"));
      return;
    }
    setPhotoBusy(p.id);
    const path = `${p.id}/${Date.now()}.${file.type.split("/")[1]}`;
    const { error } = await supabase.storage.from("product-images").upload(path, file, { contentType: file.type });
    if (error) {
      setPhotoBusy(null);
      notify(error.message);
      return;
    }
    const url = supabase.storage.from("product-images").getPublicUrl(path).data.publicUrl;
    const { error: dbErr } = await supabase.from("products").update({ image_url: url }).eq("id", p.id);
    if (dbErr) {
      await supabase.storage.from("product-images").remove([path]);
      notify(dbErr.message);
    } else {
      const old = photoPath(p.image_url);
      if (old) await supabase.storage.from("product-images").remove([old]);
      setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, image_url: url } : x)));
    }
    setPhotoBusy(null);
  }

  async function removePhoto(p: Product) {
    if (!(await confirmDialog(t("photo_remove") + " ?"))) return;
    const { error } = await supabase.from("products").update({ image_url: null }).eq("id", p.id);
    if (error) return notify(error.message);
    const old = photoPath(p.image_url);
    if (old) await supabase.storage.from("product-images").remove([old]);
    setProducts((list) => list.map((x) => (x.id === p.id ? { ...x, image_url: null } : x)));
  }

  async function remove(p: Product) {
    if (!(await confirmDialog(t("confirm_delete")))) return;
    await supabase.from("products").delete().eq("id", p.id);
    const old = photoPath(p.image_url);
    if (old) await supabase.storage.from("product-images").remove([old]);
    setProducts((old) => old.filter((x) => x.id !== p.id));
  }

  function downloadTemplate() {
    const blob = new Blob([buildTemplateCsv()], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "modele-produits.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function onImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportMsg("");
    setImportErr(false);
    const reader = new FileReader();
    reader.onload = () => {
      const { rows, missingHeader } = parseProductsCsv(String(reader.result ?? ""));
      if (missingHeader) {
        setImportErr(true);
        setImportRows(null);
      } else {
        setImportRows(rows);
      }
    };
    reader.readAsText(file, "utf-8");
  }

  const existingNames = useMemo(
    () => new Set(products.map((p) => p.name.trim().toLowerCase())),
    [products]
  );
  const importNew = useMemo(
    () => (importRows ?? []).filter((r) => !existingNames.has(r.name.trim().toLowerCase())),
    [importRows, existingNames]
  );

  async function confirmImport() {
    if (!importNew.length) {
      setImportRows(null);
      return;
    }
    setImporting(true);
    const supplierByName = new Map(
      suppliers.map((s) => [s.name.trim().toLowerCase(), s.id])
    );
    let order = products.reduce((m, p) => Math.max(m, p.sort_order), 0);
    const payload = importNew.map((r) => ({
      supplier_id: r.supplier ? supplierByName.get(r.supplier.trim().toLowerCase()) ?? null : null,
      name: r.name,
      name_fr: r.name_fr,
      category: r.category,
      unit: r.unit,
      vat_rate: r.vat_rate,
      purchase_price: r.purchase_price,
      sale_price: r.sale_price,
      traiteur_price: r.traiteur_price,
      sort_order: ++order,
    }));
    for (let i = 0; i < payload.length; i += 100) {
      await supabase.from("products").insert(payload.slice(i, i + 100));
    }
    setImporting(false);
    setImportMsg(`${fmtNum(payload.length, lang)} ${t("import_done")}`);
    setImportRows(null);
    reload();
  }

  if (showCatalogue) return <CatalogueDoc products={filtered} onBack={() => setShowCatalogue(false)} t={t} />;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="page-title">{t("products_title")}</h1>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={onImportFile}
          />
          <input ref={photoRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onPhotoFile} />
          <button
            onClick={() => setShowCatalogue(true)}
            className="btn btn-outline"
          >
            <Icon name="description" /> {t("cat_pdf")}
          </button>
          <button
            onClick={() => setShowCatOrder((v) => !v)}
            aria-expanded={showCatOrder}
            className="btn btn-outline"
          >
            {t("category_order")}
          </button>
          <button
            onClick={downloadTemplate}
            className="btn btn-outline"
          >
            {t("download_template")}
          </button>
          <button
            onClick={() => fileRef.current?.click()}
            className="btn btn-outline"
          >
            {t("import_csv")}
          </button>
          <button
            onClick={() => setAdding((a) => !a)}
            className="btn btn-primary"
          >
            + {t("add_product")}
          </button>
        </div>
      </div>

      {showCatOrder && (
        <div className="card mb-4 p-4">
          <h2 className="font-medium">{t("category_order")}</h2>
          <p className="mb-3 text-xs text-muted">{t("display_order_hint")}</p>
          {orderedCategories.length === 0 ? (
            <p className="text-sm text-muted">{t("no_data")}</p>
          ) : (
            <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {orderedCategories.map((c, i) => (
                <li key={c} className="flex items-center gap-2 text-sm">
                  <PositionInput value={i + 1} label={`${t("display_order")} : ${c}`} onMove={(n) => moveCategory(c, n)} />
                  <span dir="auto">{c}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {importMsg && (
        <p className="mb-4 rounded-lg bg-primary-container px-4 py-2 text-sm text-on-primary-container">{importMsg}</p>
      )}

      {importErr && (
        <p className="mb-4 rounded-lg bg-danger/10 px-4 py-2 text-sm text-danger">
          {t("import_bad_header")}
        </p>
      )}

      {importRows && (
        <div className="card mb-4 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-medium">{t("import_preview")}</h2>
            <button onClick={() => setImportRows(null)} className="btn btn-text btn-sm text-muted">
              {t("cancel")}
            </button>
          </div>
          <p className="mb-3 text-xs text-muted">{t("import_hint")}</p>
          {importRows.length === 0 ? (
            <p className="text-sm text-danger">{t("import_empty")}</p>
          ) : (
            <>
              <div className="mb-3 text-sm text-muted">
                {fmtNum(importNew.length, lang)} {t("import_new_count")}
                {importRows.length - importNew.length > 0 &&
                  ` · ${fmtNum(importRows.length - importNew.length, lang)} ${t("import_dup_skipped")}`}
              </div>
              <div className="max-h-72 overflow-auto rounded border border-border">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="sticky top-0 bg-surface text-muted">
                    <tr className="border-b border-border">
                      <th className="px-3 py-1.5 text-start font-medium">{t("product")}</th>
                      <th className="px-3 py-1.5 text-start font-medium">{t("designation_fr")}</th>
                      <th className="px-3 py-1.5 text-start font-medium">{t("category")}</th>
                      <th className="px-3 py-1.5 text-start font-medium">{t("unit")}</th>
                      <th className="px-3 py-1.5 text-start font-medium">{t("supplier")}</th>
                      <th className="px-3 py-1.5 text-end font-medium">{t("purchase_price")}</th>
                      <th className="px-3 py-1.5 text-end font-medium">{t("sale_price")}</th>
                      <th className="px-3 py-1.5 text-end font-medium">{t("vat")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {importRows.map((r, i) => {
                      const dup = existingNames.has(r.name.trim().toLowerCase());
                      return (
                        <tr key={i} className={dup ? "text-muted line-through" : ""}>
                          <td className="px-3 py-1.5">{r.name}</td>
                          <td className="px-3 py-1.5">{r.name_fr ?? "—"}</td>
                          <td className="px-3 py-1.5">{r.category ?? "—"}</td>
                          <td className="px-3 py-1.5">{r.unit ?? "—"}</td>
                          <td className="px-3 py-1.5">{r.supplier ?? "—"}</td>
                          <td className="px-3 py-1.5 text-end">{fmtNum(r.purchase_price, lang)}</td>
                          <td className="px-3 py-1.5 text-end">{fmtNum(r.sale_price, lang)}</td>
                          <td className="px-3 py-1.5 text-end">{fmtNum(r.vat_rate, lang)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button
                onClick={confirmImport}
                disabled={importing || importNew.length === 0}
                className="btn btn-primary mt-3"
              >
                {importing ? t("importing") : `${t("import_confirm")} (${fmtNum(importNew.length, lang)})`}
              </button>
            </>
          )}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="ms-auto rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-focus"
        >
          <option value="all">{t("all_categories")}</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("search")}
          className="w-48 rounded-lg border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-focus"
        />
      </div>

      {adding && (
        <div className="card mb-4 grid gap-2 p-4 sm:grid-cols-4">
          <input className="input sm:col-span-2" placeholder={t("name")} value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input className="input sm:col-span-2" placeholder={t("designation_fr")} value={form.designation}
            onChange={(e) => setForm({ ...form, designation: e.target.value })} />
          <input className="input" placeholder={t("category")} value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })} />
          <input className="input" placeholder={t("unit")} value={form.unit}
            onChange={(e) => setForm({ ...form, unit: e.target.value })} />
          <input className="input" type="number" placeholder={t("purchase_price")} value={form.pa}
            onChange={(e) => setForm({ ...form, pa: e.target.value })} />
          <input className="input" type="number" placeholder={t("sale_price")} value={form.pv}
            onChange={(e) => setForm({ ...form, pv: e.target.value })} />
          <input className="input" type="number" placeholder={t("traiteur_price")} value={form.pvTraiteur}
            onChange={(e) => setForm({ ...form, pvTraiteur: e.target.value })} />
          <input className="input" type="number" placeholder={t("vat")} value={form.vat}
            onChange={(e) => setForm({ ...form, vat: e.target.value })} />
          <select className="input sm:col-span-2" value={form.supplier}
            onChange={(e) => setForm({ ...form, supplier: e.target.value })}>
            <option value="">{t("no_supplier")}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          {addErr && (
            <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger sm:col-span-4">{addErr}</p>
          )}
          <div className="flex gap-2 sm:col-span-4">
            <button onClick={addProduct} className="btn btn-primary">
              {t("save")}
            </button>
            <button onClick={() => { setAdding(false); setAddErr(""); }} className="btn btn-outline">
              {t("cancel")}
            </button>
          </div>
        </div>
      )}

      <div className="card overflow-x-auto">
        {loading ? (
          <Loading />
        ) : (
          <table className="w-full min-w-[1200px] text-sm xl:min-w-0 [&_tr>:first-child]:ps-3 [&_tr>:last-child]:pe-2">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="px-1 py-2 2xl:px-3 text-start font-medium" title={t("display_order_hint")}>{t("display_order_short")}</th>
                <th className="px-1 py-2 2xl:px-3 text-start font-medium">{t("photo")}</th>
                <th className="px-1 py-2 2xl:px-3 text-start font-medium">{t("product")}</th>
                <th className="px-1 py-2 2xl:px-3 text-start font-medium">{t("designation_fr")}</th>
                <th className="px-1 py-2 2xl:px-3 text-start font-medium">{t("category")}</th>
                <th className="px-1 py-2 2xl:px-3 text-start font-medium">{t("supplier")}</th>
                <th className="px-1 py-2 2xl:px-3 text-end font-medium">{t("purchase_price")}</th>
                <th className="px-1 py-2 2xl:px-3 text-end font-medium">{t("sale_price")}</th>
                <th className="px-1 py-2 2xl:px-3 text-end font-medium">{t("traiteur_price")}</th>
                <th className="px-1 py-2 2xl:px-3 text-end font-medium">{t("vat")}</th>
                <th className="px-1 py-2 2xl:px-3 text-end font-medium">{t("margin")}</th>
                <th className="px-1 py-2 2xl:px-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((p) => {
                const margin = p.sale_price ? (p.sale_price - p.purchase_price) / p.sale_price : 0;
                return (
                  <tr key={p.id}>
                    <td className="px-1 py-2 2xl:px-3">
                      <PositionInput value={positions.get(p.id) ?? 1} label={`${t("display_order")} : ${p.name}`} onMove={(n) => moveProduct(p, n)} />
                    </td>
                    <td className="px-1 py-2 2xl:px-3">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => { setPhotoFor(p); photoRef.current?.click(); }}
                          disabled={photoBusy === p.id}
                          title={p.image_url ? t("photo_change") : t("photo_add")}
                          aria-label={p.image_url ? t("photo_change") : t("photo_add")}
                          className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-surface text-lg text-muted hover:border-primary"
                        >
                          {photoBusy === p.id ? "…" : p.image_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.image_url} alt="" className="h-full w-full object-cover" />
                          ) : <Icon name="photo_camera" />}
                        </button>
                        {p.image_url && (
                          <button onClick={() => removePhoto(p)} title={t("photo_remove")} aria-label={t("photo_remove")}
                            className="icon-btn text-danger"><Icon name="close" /></button>
                        )}
                      </div>
                    </td>
                    <td className="px-1 py-2 2xl:px-3">
                      <NameCell value={p.name} label={t("product")} onSave={(v) => updateField(p, "name", v)} />
                    </td>
                    <td className="px-1 py-2 2xl:px-3">
                      <NameCell value={p.name_fr ?? ""} label={t("designation_fr")} dir="ltr" placeholder="—" onSave={(v) => updateField(p, "name_fr", v)} />
                    </td>
                    <td className="px-1 py-2 2xl:px-3">
                      <NameCell value={p.category ?? ""} label={t("category")} onSave={(v) => updateField(p, "category", v)} />
                    </td>
                    <td className="px-1 py-2 2xl:px-3">
                      <select value={p.supplier_id ?? ""} onChange={(e) => updateField(p, "supplier_id", e.target.value)}
                        className="max-w-40 min-[1360px]:max-w-44 field-sizing-content 2xl:max-w-none rounded border border-transparent bg-transparent px-1 py-1 hover:border-border focus:border-focus focus:outline-none">
                        <option value="">{t("no_supplier")}</option>
                        {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </td>
                    <td className="px-1 py-2 2xl:px-3 text-end">
                      <input type="number" defaultValue={p.purchase_price} onBlur={(e) => updateField(p, "purchase_price", e.target.value)}
                        className="field-sizing-content rounded border border-transparent bg-transparent px-1 py-1 text-end hover:border-border focus:border-focus focus:outline-none" />
                    </td>
                    <td className="px-1 py-2 2xl:px-3 text-end">
                      <input type="number" defaultValue={p.sale_price} onBlur={(e) => updateField(p, "sale_price", e.target.value)}
                        className="field-sizing-content rounded border border-transparent bg-transparent px-1 py-1 text-end hover:border-border focus:border-focus focus:outline-none" />
                    </td>
                    <td className="px-1 py-2 2xl:px-3 text-end">
                      <input type="number" defaultValue={p.traiteur_price ?? ""} placeholder={t("same_as_sale_price")}
                        onBlur={(e) => updateField(p, "traiteur_price", e.target.value)}
                        className="field-sizing-content rounded border border-transparent bg-transparent px-1 py-1 text-end hover:border-border focus:border-focus focus:outline-none" />
                    </td>
                    <td className="px-1 py-2 2xl:px-3 text-end">
                      <input type="number" defaultValue={p.vat_rate} onBlur={(e) => updateField(p, "vat_rate", e.target.value)}
                        className="field-sizing-content rounded border border-transparent bg-transparent px-1 py-1 text-end hover:border-border focus:border-focus focus:outline-none" />
                    </td>
                    <td className="px-1 py-2 2xl:px-3 text-end text-muted">{fmtPct(margin, lang)}</td>
                    <td className="px-1 py-2 2xl:px-3 text-end">
                      <button onClick={() => remove(p)} className="icon-btn text-danger" aria-label={t("delete")}><Icon name="delete" /></button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr><td colSpan={12} className="p-6 text-center text-muted">{t("no_data")}</td></tr>
              )}
            </tbody>
          </table>
        )}
      </div>
      <p className="mt-2 text-xs text-muted">{fmtNum(filtered.length, lang)} {t("nav_products")}</p>
    </div>
  );
}

// La valeur n'est appliquée qu'à la sortie du champ (ou Entrée) ; `key` réaffiche la position réelle après un déplacement.
function PositionInput({ value, label, onMove }: { value: number; label: string; onMove: (n: number) => void }) {
  return (
    <input
      key={value}
      type="number"
      min={1}
      aria-label={label}
      defaultValue={value}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      onBlur={(e) => {
        const n = parseInt(e.target.value, 10);
        e.target.value = String(value);
        if (n >= 1 && n !== value) onMove(n);
      }}
      className="w-12 rounded border border-border bg-transparent px-1 py-1 text-center focus:border-focus focus:outline-none"
    />
  );
}

// <textarea> et non <input> : un nom trop long passe à la ligne au lieu d'être coupé.
function NameCell({ value, label, onSave, ...rest }: {
  value: string; label: string; onSave: (v: string) => void; dir?: "ltr"; placeholder?: string;
}) {
  return (
    <textarea
      {...rest}
      rows={1}
      aria-label={label}
      defaultValue={value}
      onKeyDown={(e) => { if (e.key === "Enter") e.preventDefault(); }}
      onChange={(e) => { e.target.value = e.target.value.replace(/[\r\n]+/g, " "); }}
      onBlur={(e) => onSave(e.target.value)}
      className="block min-w-24 max-w-full rtl:text-right resize-none field-sizing-content rounded border border-transparent bg-transparent px-1 py-1 hover:border-border focus:border-focus focus:outline-none"
    />
  );
}
