"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { fmtMoney } from "@/lib/format";
import {
  GCAL_SETTINGS_KEY, IGNORED, labelKey, planSync, type CalendarEvent, type GcalSettings, type SyncPlan,
} from "@/lib/chequeCalendar";
import type { Supplier, SupplierCheque } from "@/lib/types";
import Icon from "@/components/Icon";
import { confirmDialog } from "@/components/Feedback";

const fmtDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
const ERRORS = ["not_migrated", "bad_url", "feed_failed"] as const;
type ErrorCode = (typeof ERRORS)[number] | "other";
const errorCode = (e: unknown): ErrorCode => ERRORS.find((c) => c === e) ?? "other";

type Feed = { settings: GcalSettings; events: CalendarEvent[] };

/** Synchronise les chèques fournisseurs avec Google Agenda, à l'ouverture de la page. */
export default function ChequeCalendar({ suppliers, todayStr, onSynced, onOrphans }: {
  suppliers: Supplier[];
  todayStr: string;
  onSynced: () => Promise<void>;
  onOrphans: (ids: Set<string> | null) => void;
}) {
  const { t, lang } = useI18n();
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState(true);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [feed, setFeed] = useState<Feed | null>(null);
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [url, setUrl] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);

  /** Applique l'agenda aux chèques enregistrés */
  const apply = useCallback(async (f: Feed) => {
    const { data, error: readError } = await supabase.from("supplier_cheques").select("*");
    if (readError) throw readError;
    const p = planSync(f.events, data as SupplierCheque[], f.settings, new Set(suppliers.map((s) => s.id)), todayStr);
    const results = await Promise.all([
      ...p.updates.map((u) => supabase.from("supplier_cheques").update(u.patch).eq("id", u.id)),
      ...(p.inserts.length
        ? [supabase.from("supplier_cheques").upsert(p.inserts, { onConflict: "gcal_key", ignoreDuplicates: true })]
        : []),
    ]);
    const failed = results.find((r) => r.error);
    if (failed) throw failed.error;
    setFeed(f);
    setPlan(p);
    onOrphans(new Set(p.orphans));
    await onSynced();
  }, [supabase, suppliers, todayStr, onSynced, onOrphans]);

  const sync = useCallback(async () => {
    try {
      const res = await fetch("/api/google-calendar");
      const body = await res.json();
      if (!res.ok) {
        // Agenda connecté mais illisible : les chèques importés restent liés à l'agenda
        setConnected(body.error === "feed_failed");
        onOrphans(body.error === "feed_failed" ? new Set() : null);
        setError(errorCode(body.error));
        return;
      }
      setConnected(body.connected);
      setError(null);
      if (body.connected) await apply(body as Feed);
      else onOrphans(null);
    } catch {
      setError("other");
    } finally {
      setBusy(false);
    }
  }, [apply, onOrphans]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lecture réseau, l'état change après la réponse
    sync();
  }, [sync]);

  function refresh() {
    setBusy(true);
    return sync();
  }

  async function connect(value: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/google-calendar", { method: "POST", body: JSON.stringify({ url: value }) });
      if (!res.ok) {
        setError(errorCode((await res.json()).error));
        setBusy(false);
        return;
      }
      setUrl("");
      setPlan(null);
      await sync();
    } catch {
      setError("other");
      setBusy(false);
    }
  }

  // Un nom identique à celui d'un fournisseur est proposé d'office
  const targetOf = (l: SyncPlan["labels"][number]) =>
    draft[l.key] ?? l.target ?? suppliers.find((s) => labelKey(s.name) === l.key)?.id ?? "";

  const rows = (plan?.labels ?? []).filter((l) => editing || !l.target);

  async function saveNames() {
    if (!feed) return;
    setBusy(true);
    const labels = { ...feed.settings.labels };
    for (const l of rows) {
      const target = targetOf(l);
      if (target) labels[l.key] = target;
      else delete labels[l.key];
    }
    const settings = { ...feed.settings, labels };
    try {
      const { error: saveError } = await supabase.from("app_settings")
        .upsert({ key: GCAL_SETTINGS_KEY, value: JSON.stringify(settings) }, { onConflict: "key" });
      if (saveError) throw saveError;
      await apply({ ...feed, settings });
      setDraft({});
      setEditing(false);
      setError(null);
    } catch {
      setError("other");
    }
    setBusy(false);
  }

  return (
    <div className="card mb-5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium"><Icon name="calendar_month" /> {t("gcal_title")}</h2>
        {connected && (
          <div className="flex flex-wrap items-center gap-1">
            <button onClick={refresh} disabled={busy} className="btn btn-outline btn-sm"><Icon name="sync" /> {t("gcal_refresh")}</button>
            {!!plan?.labels.some((l) => l.target) && !editing && (
              <button onClick={() => setEditing(true)} className="btn btn-text btn-sm">{t("gcal_edit_names")}</button>
            )}
            <button
              onClick={async () => { if (await confirmDialog(t("gcal_disconnect_confirm"))) await connect(""); }}
              disabled={busy} className="btn btn-text btn-sm text-muted"
            >
              {t("gcal_disconnect")}
            </button>
          </div>
        )}
      </div>

      <div aria-live="polite" className="text-sm">
        {busy ? <p className="mt-1 text-muted">{t("gcal_reading")}</p>
          : error ? <p className="mt-1 text-danger"><Icon name="warning" /> {t(`gcal_err_${error}`)}</p>
          : connected && feed ? (
            <p className="mt-1 text-muted">
              <Icon name="check" /> {t("gcal_ok")} <bdi dir="ltr">{fmtDate(feed.settings.since)}</bdi>
            </p>
          ) : null}
      </div>

      {!connected && !(busy && !url) && error !== "not_migrated" && (
        <form className="mt-2 text-sm" onSubmit={(e) => { e.preventDefault(); connect(url); }}>
          <p className="text-muted">{t("gcal_intro")}</p>
          <ol className="my-3 list-decimal space-y-1 ps-5">
            <li>
              <a href="https://calendar.google.com/calendar/u/0/r/settings" target="_blank" rel="noreferrer" className="underline">
                {t("gcal_help_1")}
              </a>
            </li>
            <li>{t("gcal_help_2")}</li>
            <li>{t("gcal_help_3")}</li>
          </ol>
          <label className="mb-1 block font-medium" htmlFor="gcal-url">{t("gcal_url")}</label>
          <div className="flex flex-wrap gap-2">
            <input id="gcal-url" type="password" autoComplete="off" dir="ltr" className="input min-w-0 flex-1"
              value={url} onChange={(e) => setUrl(e.target.value)} />
            <button disabled={busy || !url.trim()} className="btn btn-primary">{t("gcal_connect")}</button>
          </div>
          <p className="mt-1 text-xs text-muted"><Icon name="lock" /> {t("gcal_help_4")}</p>
        </form>
      )}

      {connected && rows.length > 0 && (
        <div className="mt-4 border-t border-border pt-3">
          <h3 className="text-sm font-medium">{t("gcal_choose")}</h3>
          <p className="mb-2 text-xs text-muted">{t("gcal_choose_hint")}</p>
          <div className="divide-y divide-border text-sm">
            {rows.map((l) => (
              <label key={l.key} className="grid items-center gap-x-3 gap-y-1 py-2 sm:grid-cols-[1fr_auto_16rem]">
                <span className="font-medium">{l.label}</span>
                <span className="text-muted">{l.count} × · {fmtMoney(l.total, lang)}</span>
                <select className="input" value={targetOf(l)} onChange={(e) => setDraft({ ...draft, [l.key]: e.target.value })}>
                  <option value="">{t("gcal_later")}</option>
                  <option value={IGNORED}>{t("gcal_ignore")}</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            ))}
          </div>
          <button onClick={saveNames} disabled={busy} className="btn btn-primary mt-3">{t("gcal_save_names")}</button>
        </div>
      )}

      {connected && !!plan?.noAmount.length && (
        <p className="mt-3 text-xs text-muted">
          {t("gcal_no_amount")}{" "}
          {plan.noAmount.slice(0, 8).map((e) => `${e.title || "—"} (${fmtDate(e.date)})`).join(", ")}
          {plan.noAmount.length > 8 && ` +${plan.noAmount.length - 8}`}
        </p>
      )}
    </div>
  );
}
