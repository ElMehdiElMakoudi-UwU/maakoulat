"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { fetchAll } from "@/lib/demandData";
import { fmtMoney, fmtNum, today } from "@/lib/format";
import { moveDate, totals } from "@/lib/rep";
import type { Client, Seller } from "@/lib/types";
import Icon from "@/components/Icon";
import Loading from "@/components/Loading";
import { confirmDialog, notify } from "@/components/Feedback";

type Tab = "debts" | "moves" | "gap" | "accounts";
type Account = { user_id: string; email: string; access: string };
type RepSale = { id: string; client_id: string; made_at: string; total: number; paid: number; price_gap: boolean; cancelled_at: string | null };
type RepPayment = { id: string; client_id: string; made_at: string; amount: number; cancelled_at: string | null };
type Move = { id: string; type: "sale" | "payment"; client_id: string; made_at: string; total: number; paid: number; price_gap: boolean; cancelled_at: string | null };
type Gap = { product_id: string; name: string; sheet: number; entered: number };
type RepClientRow = Pick<Client, "id" | "name" | "phone" | "seller_id" | "opening_debt">;

const nextDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export default function VendeursPage() {
  const { t, lang } = useI18n();
  const supabase = useMemo(() => createClient(), []);
  const [tab, setTab] = useState<Tab>("debts");
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [sellerId, setSellerId] = useState("");
  const [clients, setClients] = useState<RepClientRow[]>([]);
  const [balances, setBalances] = useState<Map<string, number>>(new Map());
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [me, setMe] = useState("");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [moves, setMoves] = useState<Move[]>([]);
  const [gaps, setGaps] = useState<Gap[]>([]);
  const [open, setOpen] = useState<{ id: string; lines: { product_name: string; quantity: number; unit_price: number }[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [missing, setMissing] = useState(false);

  const loadBase = useCallback(async () => {
    try {
      const [{ data: s }, c, b, acc, { data: auth }] = await Promise.all([
        supabase.from("sellers").select("*").eq("active", true).order("sort_order"),
        fetchAll<RepClientRow>((a, z) => supabase.from("clients").select("id,name,phone,seller_id,opening_debt").order("name").order("id").range(a, z)),
        fetchAll<{ client_id: string; balance: number }>((a, z) => supabase.from("client_balances").select("client_id,balance").order("client_id").range(a, z)),
        supabase.rpc("list_accounts"),
        supabase.auth.getUser(),
      ]);
      if (acc.error) throw acc.error;
      const list = (s as Seller[]) ?? [];
      setSellers(list);
      setSellerId((cur) => cur || list[0]?.id || "");
      setClients(c);
      setBalances(new Map(b.map((x) => [x.client_id, Number(x.balance)])));
      setAccounts(acc.data as Account[]);
      setMe(auth.user?.id ?? "");
    } catch (e) {
      console.error("[vendeurs]", e);
      setMissing(true);
    }
    setLoading(false);
  }, [supabase]);

  useEffect(() => { loadBase(); }, [loadBase]);

  const loadPeriod = useCallback(async () => {
    if (!sellerId || !from || !to) return;
    // Bornes en heure locale du navigateur (Maroc)
    const start = new Date(`${from}T00:00:00`).toISOString();
    const end = new Date(`${nextDay(to, 1)}T00:00:00`).toISOString();
    const range = (table: string) => (a: number, z: number) =>
      supabase.from(table).select("*").eq("seller_id", sellerId).gte("made_at", start).lt("made_at", end).order("made_at").order("id").range(a, z);
    try {
      const [s, p, g] = await Promise.all([
        fetchAll<RepSale>(range("client_sales")), fetchAll<RepPayment>(range("client_payments")),
        supabase.rpc("rep_gap", { p_seller: sellerId, p_from: from, p_to: to }),
      ]);
      if (g.error) throw g.error;
      setMoves([
        ...s.map((x): Move => ({ ...x, type: "sale", total: Number(x.total), paid: Number(x.paid) })),
        ...p.map((x): Move => ({ ...x, type: "payment", total: 0, paid: Number(x.amount), price_gap: false })),
      ].sort((a, b) => Date.parse(b.made_at) - Date.parse(a.made_at)));
      setGaps((g.data as Gap[]) ?? []);
    } catch (e) {
      notify((e as Error).message);
    }
  }, [supabase, sellerId, from, to]);

  useEffect(() => { if (!missing) loadPeriod(); }, [loadPeriod, missing]);

  /** Écart : par défaut, depuis le lendemain de l'avant-dernière tournée clôturée jusqu'à la dernière. */
  async function openGap() {
    setTab("gap");
    const { data } = await supabase.from("seller_trips").select("trip_date").eq("seller_id", sellerId).eq("closed", true).order("trip_date", { ascending: false }).limit(2);
    if (!data?.length) return;
    setTo(data[0].trip_date);
    setFrom(data[1] ? nextDay(data[1].trip_date, 1) : data[0].trip_date);
  }

  async function setAccess(a: Account, access: string) {
    if (access === "owner" && !(await confirmDialog(t("reps_access_confirm").replace("{email}", a.email)))) return;
    const { error } = await supabase.rpc("set_account_access", { p_user: a.user_id, p_access: access });
    if (error) notify(error.message);
    await loadBase();
  }

  async function cancel(m: Move) {
    if (!(await confirmDialog(t("reps_cancel_confirm")))) return;
    const { error } = await supabase.from(m.type === "sale" ? "client_sales" : "client_payments").update({ cancelled_at: new Date().toISOString() }).eq("id", m.id);
    if (error) notify(error.message);
    await Promise.all([loadBase(), loadPeriod()]);
  }

  async function showLines(id: string) {
    if (open?.id === id) return setOpen(null);
    const { data, error } = await supabase.from("client_sale_lines").select("product_name,quantity,unit_price").eq("sale_id", id);
    if (error) return notify(error.message);
    setOpen({ id, lines: data });
  }

  async function saveOpening(c: RepClientRow, value: string) {
    const v = value.trim() === "" ? null : parseFloat(value);
    if (v === (c.opening_debt == null ? null : Number(c.opening_debt)) || (v !== null && !(v >= 0))) return;
    const { error } = await supabase.from("clients").update({ opening_debt: v }).eq("id", c.id);
    if (error) notify(error.message);
    await loadBase();
  }

  if (loading) return <Loading />;
  if (missing) return <><h1 className="page-title mb-4">{t("reps_title")}</h1><p className="card p-6">{t("reps_migration")}</p></>;

  const mine = clients.filter((c) => c.seller_id === sellerId).sort((a, b) => (balances.get(b.id) ?? 0) - (balances.get(a.id) ?? 0));
  const sum = totals(moves.filter((m) => !m.cancelled_at));
  const clientName = (id: string) => clients.find((c) => c.id === id)?.name ?? "—";

  return (
    <div>
      <h1 className="page-title">{t("reps_title")}</h1>
      <p className="mb-4 max-w-2xl text-sm text-muted">{t("reps_hint")}</p>

      <div className="segmented mb-4 flex-wrap">
        <button className="segment" aria-pressed={tab === "debts"} onClick={() => setTab("debts")}>{t("reps_tab_debts")}</button>
        <button className="segment" aria-pressed={tab === "moves"} onClick={() => setTab("moves")}>{t("reps_tab_moves")}</button>
        <button className="segment" aria-pressed={tab === "gap"} onClick={openGap}>{t("reps_tab_gap")}</button>
        <button className="segment" aria-pressed={tab === "accounts"} onClick={() => setTab("accounts")}>{t("reps_tab_accounts")}</button>
      </div>

      {tab !== "accounts" && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {sellers.map((s) => (
            <button key={s.id} className="chip" aria-pressed={s.id === sellerId} onClick={() => setSellerId(s.id)}>{s.name}</button>
          ))}
          {tab !== "debts" && (
            <span className="flex flex-wrap items-center gap-2 text-sm sm:ms-auto">
              <label className="flex items-center gap-2">{t("reps_from")} <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="input w-auto" /></label>
              <label className="flex items-center gap-2">{t("reps_to")} <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="input w-auto" /></label>
            </span>
          )}
        </div>
      )}

      {tab === "debts" && (mine.length === 0 ? <p className="card p-6 text-muted">{t("reps_no_debts")}</p> : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="px-3 py-2 text-start font-medium">{t("nav_clients")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("phone")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("rep_opening")}</th>
                <th className="px-3 py-2 text-end font-medium">{t("rep_owes")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {mine.map((c) => (
                <tr key={c.id}>
                  <td className="px-3 py-2 font-medium">{c.name}</td>
                  <td className="px-3 py-2"><bdi dir="ltr">{c.phone ?? "—"}</bdi></td>
                  <td className="px-3 py-2 text-end">
                    <input key={String(c.opening_debt)} type="number" step="any" min={0} defaultValue={c.opening_debt ?? ""} placeholder={t("reps_opening_missing")}
                      aria-label={`${t("rep_opening")} : ${c.name}`} onBlur={(e) => saveOpening(c, e.target.value)} className="input w-28 text-end!" />
                  </td>
                  <td className="px-3 py-2 text-end font-medium">{fmtMoney(balances.get(c.id) ?? 0, lang)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-border font-medium">
                <td className="px-3 py-3" colSpan={3}>{t("reps_total_debt")}</td>
                <td className="px-3 py-3 text-end">{fmtMoney(mine.reduce((s, c) => s + (balances.get(c.id) ?? 0), 0), lang)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      ))}

      {tab === "moves" && (
        <>
          <dl className="mb-4 grid grid-cols-3 gap-3">
            {([["rep_sold", sum.sold], ["rep_cash", sum.cash], ["rep_new_debt", sum.newDebt]] as const).map(([k, v]) => (
              <div key={k} className="card p-3">
                <dt className="text-xs text-muted">{t(k)}</dt>
                <dd className="text-lg font-medium">{fmtMoney(v, lang)}</dd>
              </div>
            ))}
          </dl>
          {moves.length === 0 ? <p className="card p-6 text-muted">{t("rep_no_moves")}</p> : (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-muted">
                    <th className="px-3 py-2 text-start font-medium">{t("date")}</th>
                    <th className="px-3 py-2 text-start font-medium">{t("nav_clients")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("rep_sold")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("rep_cash")}</th>
                    <th className="px-3 py-2"><span className="sr-only">{t("actions")}</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {moves.map((m) => (
                    <tr key={m.id} className={m.cancelled_at ? "opacity-50" : ""}>
                      <td className="whitespace-nowrap px-3 py-2">{moveDate(m.made_at, lang)}</td>
                      <td className="px-3 py-2">
                        {m.type === "sale" ? (
                          <button onClick={() => showLines(m.id)} aria-expanded={open?.id === m.id} className="text-start font-medium underline-offset-4 hover:underline">{clientName(m.client_id)}</button>
                        ) : <span className="font-medium">{clientName(m.client_id)}</span>}
                        {open?.id === m.id && (
                          <ul className="mt-1 text-muted">
                            {open.lines.map((l, i) => <li key={i}>{l.product_name} · {fmtNum(Number(l.quantity), lang)} × {fmtMoney(Number(l.unit_price), lang)}</li>)}
                          </ul>
                        )}
                        {m.price_gap && <span className="block text-xs text-accent"><Icon name="warning" /> {t("reps_price_gap")}</span>}
                      </td>
                      <td className="px-3 py-2 text-end">{m.type === "sale" ? fmtMoney(m.total, lang) : "—"}</td>
                      <td className="px-3 py-2 text-end">{fmtMoney(m.paid, lang)}</td>
                      <td className="px-3 py-2 text-end">
                        {m.cancelled_at ? t("reps_cancelled") : (
                          <button onClick={() => cancel(m)} title={t("reps_cancel")} aria-label={t("reps_cancel")} className="icon-btn text-danger"><Icon name="close" /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === "gap" && (
        <>
          <p className="mb-3 max-w-2xl text-sm text-muted">{t("reps_gap_hint")}</p>
          {gaps.length === 0 ? <p className="card p-6 text-muted">{t("reps_gap_none")}</p> : (
            <div className="card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-muted">
                    <th className="px-3 py-2 text-start font-medium">{t("product")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("reps_gap_sheet")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("reps_gap_entered")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("reps_gap_diff")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {gaps.map((g) => (
                    <tr key={g.product_id}>
                      <td className="px-3 py-2 font-medium">{g.name}</td>
                      <td className="px-3 py-2 text-end">{fmtNum(Number(g.sheet), lang)}</td>
                      <td className="px-3 py-2 text-end">{fmtNum(Number(g.entered), lang)}</td>
                      <td className="px-3 py-2 text-end font-medium"><bdi dir="ltr">{fmtNum(Number(g.entered) - Number(g.sheet), lang)}</bdi></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === "accounts" && (
        <>
          <p className="mb-3 max-w-2xl text-sm text-muted">{t("reps_accounts_hint")}</p>
          <ul className="card divide-y divide-border">
            {accounts.map((a) => (
              <li key={a.user_id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1 truncate" dir="ltr">{a.email}{a.user_id === me && ` (${t("reps_you")})`}</span>
                <select value={a.access} disabled={a.user_id === me} onChange={(e) => setAccess(a, e.target.value)} aria-label={a.email} className="input w-48">
                  <option value="none">{t("reps_access_none")}</option>
                  <option value="owner">{t("reps_access_owner")}</option>
                  {a.access !== "none" && a.access !== "owner" && !sellers.some((s) => s.id === a.access) && <option value={a.access}>—</option>}
                  {sellers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
