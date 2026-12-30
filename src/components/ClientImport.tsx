"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { CLIENT_FIELDS, checkRows, guessMapping, guessSeller, readCsv, toRows, type ClientField, type Mapping } from "@/lib/clientImport";
import { fmtMoney, fmtNum } from "@/lib/format";
import type { Client, Seller } from "@/lib/types";
import { notify } from "@/components/Feedback";
import Icon from "@/components/Icon";

const LABELS: Record<ClientField, string> = {
  name: "client_name", phone: "phone", address: "address", seller: "reps_client_seller", opening_debt: "rep_opening",
  active: "active", contact_name: "contact_name", email: "email", ice: "client_ice",
};

/** Import de clients depuis un CSV : colonnes et vendeurs reconnus d'avance, modifiables avant validation. */
export default function ClientImport({ clients, sellers, onClose, onDone }: {
  clients: Client[]; sellers: Pick<Seller, "id" | "name">[]; onClose: () => void; onDone: () => Promise<void>;
}) {
  const { t, lang } = useI18n();
  const [file, setFile] = useState<{ name: string; header: string[]; cells: string[][] } | null>(null);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [reps, setReps] = useState<Record<string, string>>({}); // nom du fichier -> vendeur choisi
  const [picked, setPicked] = useState<Record<number, boolean>>({}); // choix manuels ; par défaut, tout sauf les doublons
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => (file && mapping ? toRows(file.cells, mapping) : []), [file, mapping]);
  const checks = useMemo(() => checkRows(rows, clients), [rows, clients]);
  const repNames = [...new Set(rows.map((r) => r.seller).filter(Boolean))];
  const sellerOf = (name: string) => (name ? reps[name] ?? guessSeller(name, sellers) : "");
  const isPicked = (i: number) => picked[i] ?? !checks[i].duplicate;
  const selected = rows.filter((_, i) => isPicked(i));

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    const { header, cells } = readCsv(await f.text());
    if (!cells.length) return notify(t("ci_empty"));
    setFile({ name: f.name, header, cells });
    setMapping(guessMapping(header));
    setReps({});
    setPicked({});
  }

  async function confirm() {
    setBusy(true);
    let order = clients.reduce((m, c) => Math.max(m, c.sort_order), 0);
    const withDebt = selected.some((r) => r.opening_debt != null);
    const withSeller = selected.some((r) => sellerOf(r.seller));
    // Un seul envoi : tout est enregistré, ou rien.
    const { error } = await createClient().from("clients").insert(selected.map((r) => ({
      name: r.name, phone: r.phone, address: r.address, contact_name: r.contact_name, email: r.email, ice: r.ice, active: r.active,
      wants_invoice: false, sort_order: ++order,
      ...(withDebt && { opening_debt: r.opening_debt }), ...(withSeller && { seller_id: sellerOf(r.seller) || null }),
    })));
    setBusy(false);
    if (error) return notify(error.message);
    notify(`${fmtNum(selected.length, lang)} ${t("ci_done")}`);
    await onDone();
    onClose();
  }

  const ignored = file && mapping ? file.header.filter((_, i) => !Object.values(mapping).includes(i)) : [];

  return (
    <div className="card mb-4 p-4">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{t("ci_title")}</h2>
        <button onClick={onClose} className="icon-btn" aria-label={t("close")}><Icon name="close" /></button>
      </div>
      <p className="mb-3 text-sm text-muted">{t("ci_hint")}</p>
      <label className="btn btn-tonal cursor-pointer focus-within:outline-2 focus-within:outline-focus">
        <Icon name="upload" /> {file?.name ?? t("ci_choose")}
        <input type="file" accept=".csv,text/csv" onChange={onFile} className="sr-only" />
      </label>

      {file && mapping && (
        <>
          <h3 className="mb-2 mt-5 text-sm font-medium">{t("ci_columns")}</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {CLIENT_FIELDS.map((f) => (
              <label key={f} className="text-sm text-muted">{t(LABELS[f])}
                <select value={mapping[f]} onChange={(e) => { setMapping({ ...mapping, [f]: Number(e.target.value) }); setPicked({}); }} className="input mt-1 text-foreground">
                  <option value={-1}>{t("ci_none")}</option>
                  {file.header.map((h, i) => <option key={i} value={i}>{h}</option>)}
                </select>
              </label>
            ))}
          </div>
          {ignored.length > 0 && <p className="mt-2 text-xs text-muted">{t("ci_ignored")} <bdi dir="ltr">{ignored.join(", ")}</bdi></p>}
          {mapping.opening_debt >= 0 && <p className="mt-1 text-xs text-muted">{t("ci_debt_hint")}</p>}

          {repNames.length > 0 && (
            <>
              <h3 className="mb-2 mt-5 text-sm font-medium">{t("ci_reps")}</h3>
              {repNames.map((n) => (
                <label key={n} className="mb-2 flex flex-wrap items-center gap-2 text-sm">
                  <span className="min-w-40">{n}</span>
                  <select value={sellerOf(n)} onChange={(e) => setReps({ ...reps, [n]: e.target.value })} className="input w-48">
                    <option value="">{t("ci_no_rep")}</option>
                    {sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              ))}
            </>
          )}

          {rows.length > 0 && (
            <div className="mt-5 max-h-96 overflow-auto rounded-lg border border-border">
              <table className="w-full min-w-[680px] text-sm">
                <thead className="sticky top-0 bg-surface text-muted">
                  <tr className="border-b border-border">
                    <th className="px-3 py-2">
                      <input type="checkbox" aria-label={t("ci_all")} checked={selected.length === rows.length}
                        onChange={(e) => setPicked(Object.fromEntries(rows.map((_, i) => [i, e.target.checked])))} />
                    </th>
                    <th className="px-3 py-2 text-start font-medium">{t("client_name")}</th>
                    <th className="px-3 py-2 text-start font-medium">{t("phone")}</th>
                    <th className="px-3 py-2 text-start font-medium">{t("address")}</th>
                    <th className="px-3 py-2 text-start font-medium">{t("reps_client_seller")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("rep_opening")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r, i) => {
                    const { duplicate: d, phoneSuspect } = checks[i];
                    return (
                      <tr key={i} className={isPicked(i) ? "" : "text-muted"}>
                        <td className="px-3 py-1.5 text-center">
                          <input type="checkbox" checked={isPicked(i)} aria-label={`${t("ci_include")} : ${r.name}`} onChange={(e) => setPicked({ ...picked, [i]: e.target.checked })} />
                        </td>
                        <td className="px-3 py-1.5">
                          {r.name}
                          {d && <span className="block text-xs text-accent">{t(d.by === "phone" ? "ci_same_phone" : "ci_same_name")} « {d.of} »</span>}
                        </td>
                        <td className="px-3 py-1.5">
                          <bdi dir="ltr">{r.phone ?? "—"}</bdi>
                          {phoneSuspect && <span className="block text-xs text-accent">{t("ci_phone_check")}</span>}
                        </td>
                        <td className="px-3 py-1.5">{r.address ?? "—"}</td>
                        <td className="px-3 py-1.5">{sellers.find((s) => s.id === sellerOf(r.seller))?.name ?? "—"}</td>
                        <td className="px-3 py-1.5 text-end">{r.opening_debt == null ? t("reps_opening_missing") : fmtMoney(r.opening_debt, lang)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <button onClick={confirm} disabled={busy || !selected.length} className="btn btn-primary mt-4 disabled:opacity-40">
            {busy ? t("importing") : `${t("import_confirm")} (${fmtNum(selected.length, lang)})`}
          </button>
        </>
      )}
    </div>
  );
}
