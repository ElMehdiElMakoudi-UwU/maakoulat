"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { today } from "@/lib/format";
import { useCompany } from "@/lib/settings";
import { fetchLogoDataUrl, pdfToBase64 } from "@/lib/bcPdf";
import { buildQuotePdf, DEFAULT_QUOTE_INTRO, DEFAULT_QUOTE_CLOSING } from "@/lib/quotePdf";
import type { Supplier } from "@/lib/types";

type QuoteRequest = {
  id: string;
  request_date: string;
  supplier_name: string | null;
  supplier_email: string | null;
  intro: string | null;
  closing: string | null;
  status: "draft" | "sent";
};
type QuoteItem = {
  id: string;
  request_id: string;
  reference: string | null;
  designation: string;
  image_url: string | null;
  sort_order: number;
};
type EditLine = { reference: string; designation: string; image_url: string | null };

const emptyLine = (): EditLine => ({ reference: "", designation: "", image_url: null });
const BUCKET = "product-images";
const storagePath = (url: string | null) => url?.split(`/${BUCKET}/`)[1] ?? null;

export default function DemandesDevisPage() {
  const { t } = useI18n();
  const company = useCompany();
  const supabase = useMemo(() => createClient(), []);

  const [requests, setRequests] = useState<QuoteRequest[]>([]);
  const [items, setItems] = useState<QuoteItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);

  // null = liste ; "" = création ; sinon id en édition.
  const [editId, setEditId] = useState<string | null>(null);
  const [header, setHeader] = useState({
    request_date: today(),
    supplier_name: "",
    supplier_email: "",
    intro: DEFAULT_QUOTE_INTRO,
    closing: DEFAULT_QUOTE_CLOSING,
    status: "draft" as QuoteRequest["status"],
  });
  const [lines, setLines] = useState<EditLine[]>([emptyLine()]);
  const [busy, setBusy] = useState<"" | "save" | "send" | "pdf">("");
  const [uploading, setUploading] = useState<number | null>(null);
  const [flash, setFlash] = useState("");

  function queryAll() {
    return Promise.all([
      supabase.from("quote_requests").select("*").order("request_date", { ascending: false }),
      supabase.from("quote_request_items").select("*").order("sort_order"),
      supabase.from("suppliers").select("*").order("sort_order"),
    ]);
  }
  function applyAll([rRes, iRes, sRes]: Awaited<ReturnType<typeof queryAll>>) {
    if (rRes.error) alert(rRes.error.message);
    setRequests((rRes.data as QuoteRequest[]) ?? []);
    setItems((iRes.data as QuoteItem[]) ?? []);
    setSuppliers((sRes.data as Supplier[]) ?? []);
    setLoading(false);
  }
  async function loadAll() {
    applyAll(await queryAll());
  }
  useEffect(() => {
    queryAll().then(applyAll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const itemsOf = (id: string) => items.filter((i) => i.request_id === id);
  const showFlash = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(""), 2500);
  };

  function openNew() {
    setEditId("");
    setHeader({
      request_date: today(),
      supplier_name: "",
      supplier_email: "",
      intro: DEFAULT_QUOTE_INTRO,
      closing: DEFAULT_QUOTE_CLOSING,
      status: "draft",
    });
    setLines([emptyLine()]);
  }
  function openEdit(r: QuoteRequest) {
    setEditId(r.id);
    setHeader({
      request_date: r.request_date,
      supplier_name: r.supplier_name ?? "",
      supplier_email: r.supplier_email ?? "",
      intro: r.intro ?? DEFAULT_QUOTE_INTRO,
      closing: r.closing ?? DEFAULT_QUOTE_CLOSING,
      status: r.status,
    });
    const ls = itemsOf(r.id).map((i) => ({ reference: i.reference ?? "", designation: i.designation, image_url: i.image_url }));
    setLines(ls.length ? ls : [emptyLine()]);
  }
  function duplicate(r: QuoteRequest) {
    openEdit(r);
    setEditId("");
    setHeader((h) => ({ ...h, request_date: today(), status: "draft" }));
  }

  function updateLine(idx: number, patch: Partial<EditLine>) {
    setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }
  function pickSupplier(id: string) {
    const s = suppliers.find((x) => x.id === id);
    if (s) setHeader((h) => ({ ...h, supplier_name: s.name, supplier_email: s.email ?? "" }));
  }

  async function onImageFile(idx: number, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) {
      alert(t("photo_invalid"));
      return;
    }
    setUploading(idx);
    const path = `quotes/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${file.type.split("/")[1]}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type });
    setUploading(null);
    if (error) return alert(error.message);
    updateLine(idx, { image_url: supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl });
  }

  const validLines = () => lines.filter((l) => l.designation.trim() || l.reference.trim());

  async function persist(status = header.status): Promise<string> {
    const payload = {
      request_date: header.request_date,
      supplier_name: header.supplier_name.trim() || null,
      supplier_email: header.supplier_email.trim() || null,
      intro: header.intro,
      closing: header.closing,
      status,
    };
    let id = editId;
    if (id) {
      const { error } = await supabase.from("quote_requests").update(payload).eq("id", id);
      if (error) throw error;
    } else {
      const { data, error } = await supabase.from("quote_requests").insert(payload).select("id").single();
      if (error) throw error;
      id = (data as { id: string }).id;
    }

    const rows = validLines().map((l, i) => ({
      request_id: id,
      reference: l.reference.trim() || null,
      designation: l.designation.trim() || l.reference.trim(),
      image_url: l.image_url,
      sort_order: i,
    }));
    // On n'efface les anciennes lignes qu'une fois sûr de pouvoir écrire les nouvelles.
    const oldUrls = itemsOf(id).map((i) => i.image_url).filter(Boolean) as string[];
    const { error: delErr } = await supabase.from("quote_request_items").delete().eq("request_id", id);
    if (delErr) throw delErr;
    if (rows.length) {
      const { error } = await supabase.from("quote_request_items").insert(rows);
      if (error) throw error;
    }
    // Images retirées : supprimées du stockage si plus aucune demande ne les utilise.
    const kept = new Set(rows.map((r) => r.image_url));
    const others = new Set(items.filter((i) => i.request_id !== id).map((i) => i.image_url));
    const gone = oldUrls.filter((u) => !kept.has(u) && !others.has(u)).map(storagePath).filter(Boolean) as string[];
    if (gone.length) await supabase.storage.from(BUCKET).remove(gone);
    return id;
  }

  async function save() {
    setBusy("save");
    try {
      const id = await persist();
      await loadAll();
      setEditId(id);
      showFlash(t("qr_saved"));
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy("");
    }
  }

  async function makeDoc() {
    return buildQuotePdf(
      {
        date: header.request_date,
        supplierName: header.supplier_name.trim(),
        intro: header.intro,
        closing: header.closing,
        lines: validLines().map((l) => ({
          reference: l.reference.trim(),
          designation: l.designation.trim(),
          imageUrl: l.image_url,
        })),
      },
      await fetchLogoDataUrl(),
      company
    );
  }
  const filename = () =>
    `Demande_de_devis${header.supplier_name.trim() ? "_" + header.supplier_name.trim().replace(/[^\w-]+/g, "_") : ""}_${header.request_date}.pdf`;

  async function downloadPdf() {
    if (!validLines().length) return alert(t("no_data"));
    setBusy("pdf");
    try {
      (await makeDoc()).save(filename());
    } finally {
      setBusy("");
    }
  }

  async function sendEmail() {
    const to = header.supplier_email.trim();
    if (!to) return alert(t("qr_no_email"));
    if (!validLines().length) return alert(t("no_data"));
    if (!confirm(`${t("qr_confirm_send")} ${to} ?`)) return;
    setBusy("send");
    try {
      const doc = await makeDoc();
      const res = await fetch("/api/send-bc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          to,
          subject: `Demande de devis — ${company.name}`,
          text: `Bonjour,\n\nVeuillez trouver ci-joint notre demande de devis du ${header.request_date}.\n\nCordialement,\n${company.name}\nTél : ${company.tel}`,
          pdfBase64: pdfToBase64(doc),
          filename: filename(),
        }),
      });
      if (res.ok) {
        const id = await persist("sent");
        await loadAll();
        setEditId(id);
        setHeader((h) => ({ ...h, status: "sent" }));
        showFlash(t("email_sent"));
      } else {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        alert(
          err.error === "not_configured" ? t("email_not_configured")
          : err.error === "auth_failed" ? t("test_email_auth_failed")
          : err.error === "smtp_blocked" ? t("test_email_smtp_blocked")
          : t("email_error")
        );
      }
    } catch {
      alert(t("email_error"));
    } finally {
      setBusy("");
    }
  }

  async function removeRequest(r: QuoteRequest) {
    if (!confirm(t("qr_confirm_delete"))) return;
    const urls = itemsOf(r.id).map((i) => i.image_url);
    const { error } = await supabase.from("quote_requests").delete().eq("id", r.id);
    if (error) return alert(error.message);
    const others = new Set(items.filter((i) => i.request_id !== r.id).map((i) => i.image_url));
    const paths = urls.filter((u) => u && !others.has(u)).map(storagePath).filter(Boolean) as string[];
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
    loadAll();
  }

  const statusLabel = (s: QuoteRequest["status"]) => (s === "sent" ? t("status_sent") : t("status_draft"));

  if (loading) return <p className="p-8 text-center text-muted">{t("loading")}</p>;

  // =================== LISTE ===================
  if (editId === null) {
    return (
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-bold">{t("qr_title")}</h1>
          <button onClick={openNew} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-fg">
            + {t("qr_new")}
          </button>
        </div>
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="px-4 py-2 text-start font-medium">{t("qr_date")}</th>
                <th className="px-4 py-2 text-start font-medium">{t("qr_recipient")}</th>
                <th className="px-4 py-2 text-start font-medium">{t("qr_lines_count")}</th>
                <th className="px-4 py-2 text-start font-medium">{t("status")}</th>
                <th className="px-4 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {requests.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-background" onClick={() => openEdit(r)}>
                  <td className="px-4 py-2.5">{r.request_date}</td>
                  <td className="px-4 py-2.5 font-semibold">{r.supplier_name || "—"}</td>
                  <td className="px-4 py-2.5">{itemsOf(r.id).length}</td>
                  <td className="px-4 py-2.5">
                    <span className="rounded-full bg-background px-2 py-0.5 text-xs">{statusLabel(r.status)}</span>
                  </td>
                  <td className="px-4 py-2.5 text-end whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                    <button onClick={() => duplicate(r)} className="mx-1 text-muted hover:underline" title={t("duplicate")}>⧉</button>
                    <button onClick={() => removeRequest(r)} className="mx-1 text-danger hover:underline">✕</button>
                  </td>
                </tr>
              ))}
              {requests.length === 0 && (
                <tr><td colSpan={5} className="p-6 text-center text-muted">{t("qr_empty")}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // =================== ÉDITEUR ===================
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <button onClick={() => { setEditId(null); loadAll(); }} className="text-sm text-muted hover:underline">
          {t("back_to_list")}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {flash && <span className="text-sm font-medium text-success">{flash}</span>}
          <button onClick={downloadPdf} disabled={!!busy}
            className="rounded-lg border border-border bg-surface px-4 py-2 text-sm font-semibold disabled:opacity-60">
            ⬇️ {t("download_pdf")}
          </button>
          <button onClick={sendEmail} disabled={!!busy}
            className="rounded-lg border border-primary bg-surface px-4 py-2 text-sm font-semibold text-primary disabled:opacity-60">
            {busy === "send" ? t("sending_email") : `✉️ ${t("send_email_btn")}`}
          </button>
          <button onClick={save} disabled={!!busy}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-fg disabled:opacity-60">
            {busy === "save" ? t("saving") : t("save")}
          </button>
        </div>
      </div>

      <div className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm">
          <span className="mb-1 block text-muted">{t("qr_date")}</span>
          <input className="input" type="date" value={header.request_date}
            onChange={(e) => setHeader({ ...header, request_date: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted">{t("qr_recipient")}</span>
          <select className="input mb-1" value="" onChange={(e) => pickSupplier(e.target.value)}>
            <option value="">{t("qr_pick_supplier")}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <input className="input" value={header.supplier_name}
            onChange={(e) => setHeader({ ...header, supplier_name: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted">{t("qr_email")}</span>
          <input className="input" type="email" value={header.supplier_email}
            onChange={(e) => setHeader({ ...header, supplier_email: e.target.value })} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-muted">{t("status")}</span>
          <select className="input" value={header.status}
            onChange={(e) => setHeader({ ...header, status: e.target.value as QuoteRequest["status"] })}>
            <option value="draft">{t("status_draft")}</option>
            <option value="sent">{t("status_sent")}</option>
          </select>
        </label>
      </div>

      <div className="card p-5">
        <div className="mb-4 flex items-center justify-between gap-4 border-b-2 border-primary pb-3">
          <div className="text-lg font-bold tracking-wide text-primary">{company.name}</div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={company.logoPath} alt={company.name} className="h-16 w-auto" />
        </div>
        <h2 className="mb-3 text-lg font-bold">{t("qr_doc_title")}</h2>

        <label className="mb-4 block text-sm">
          <span className="mb-1 block text-muted">{t("qr_intro")}</span>
          <textarea className="input min-h-24" value={header.intro}
            onChange={(e) => setHeader({ ...header, intro: e.target.value })} />
        </label>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="w-44 px-2 py-2 text-start font-medium">{t("qr_reference")}</th>
                <th className="px-2 py-2 text-start font-medium">{t("designation")}</th>
                <th className="w-32 px-2 py-2 text-start font-medium">{t("qr_image")}</th>
                <th className="px-2 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {lines.map((l, idx) => (
                <tr key={idx}>
                  <td className="px-2 py-1.5 align-top">
                    <input className="input" value={l.reference} placeholder="MC500BHP"
                      onChange={(e) => updateLine(idx, { reference: e.target.value })} />
                  </td>
                  <td className="px-2 py-1.5 align-top">
                    <input className="input" value={l.designation}
                      onChange={(e) => updateLine(idx, { designation: e.target.value })} />
                  </td>
                  <td className="px-2 py-1.5 align-top">
                    {l.image_url ? (
                      <div className="flex items-center gap-2">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={l.image_url} alt={l.designation || l.reference} className="h-14 w-14 rounded border border-border object-contain" />
                        <button onClick={() => updateLine(idx, { image_url: null })} className="text-danger hover:underline"
                          title={t("photo_remove")} aria-label={t("photo_remove")}>✕</button>
                      </div>
                    ) : (
                      <label className="cursor-pointer text-sm font-medium text-primary hover:underline">
                        {uploading === idx ? "…" : t("qr_add_image")}
                        <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                          disabled={uploading !== null} onChange={(e) => onImageFile(idx, e)} />
                      </label>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-end align-top">
                    <button
                      onClick={() => setLines((ls) => (ls.length === 1 ? [emptyLine()] : ls.filter((_, i) => i !== idx)))}
                      className="text-danger hover:underline">✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button onClick={() => setLines((ls) => [...ls, emptyLine()])}
          className="mt-3 text-sm font-medium text-primary hover:underline">
          {t("add_line")}
        </button>

        <label className="mt-5 block text-sm">
          <span className="mb-1 block text-muted">{t("qr_closing")}</span>
          <textarea className="input min-h-28" value={header.closing}
            onChange={(e) => setHeader({ ...header, closing: e.target.value })} />
        </label>
      </div>
    </div>
  );
}
