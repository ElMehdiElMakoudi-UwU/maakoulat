"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CountUp from "@/components/CountUp";
import Icon from "@/components/Icon";
import { createClient } from "@/lib/supabase/client";
import { useI18n } from "@/lib/i18n";
import { fmtMoney, today } from "@/lib/format";
import { addDays } from "@/lib/supplierDues";
import { applyCalendar } from "@/lib/chequeCalendar";
import type { Supplier, SupplierCheque } from "@/lib/types";

/** Tableau de bord : chèques en circulation datés d'aujourd'hui à J+6, après lecture de Google Agenda. */
export default function ChequeWeek() {
  const { t, lang } = useI18n();
  const supabase = useMemo(() => createClient(), []);
  const [cheques, setCheques] = useState<SupplierCheque[] | null>(null);
  const [names, setNames] = useState(new Map<string, string>());
  const [incomplete, setIncomplete] = useState(false);

  useEffect(() => {
    const todayStr = today();
    const load = async () => {
      const { data } = await supabase.from("supplier_cheques").select("*").eq("status", "pending")
        .gte("due_date", todayStr).lte("due_date", addDays(todayStr, 6)).order("due_date");
      setCheques(data as SupplierCheque[] | null);
    };
    (async () => {
      const [{ data }] = await Promise.all([supabase.from("suppliers").select("*"), load()]);
      const suppliers = (data as Supplier[]) ?? [];
      setNames(new Map(suppliers.map((s) => [s.id, s.name])));
      try {
        const res = await fetch("/api/google-calendar");
        const body = await res.json();
        if (!res.ok) {
          setIncomplete(body.error !== "not_migrated"); // pas encore installé : rien à signaler
          return;
        }
        if (!body.connected) return;
        const plan = await applyCalendar(supabase, body, suppliers.filter((s) => s.active), todayStr);
        setIncomplete(plan.labels.some((l) => !l.target));
        await load();
      } catch {
        setIncomplete(true);
      }
    })();
  }, [supabase]);

  if (!cheques) return null;
  const day = new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-FR", { weekday: "short", day: "numeric", month: "short" });

  return (
    <Link href="/cheques" className="card col-span-2 flex flex-wrap items-center gap-x-8 gap-y-3 p-4 lg:col-span-4">
      <div>
        <div className="text-sm text-muted"><Icon name="checkbook" /> {t("chq_week")}</div>
        <div className="mt-2 whitespace-nowrap text-xl font-medium tabular-nums sm:text-2xl">
          <CountUp value={cheques.reduce((a, c) => a + Number(c.amount), 0)} format={(n) => fmtMoney(n, lang)} />
        </div>
        {incomplete && <div className="mt-1 text-xs text-danger"><Icon name="warning" /> {t("gcal_check")}</div>}
      </div>
      {cheques.length === 0 ? <span className="text-sm text-muted">{t("chq_week_none")}</span> : (
        <ul className="flex flex-1 flex-wrap gap-2 text-sm">
          {cheques.map((c) => (
            <li key={c.id} className="rounded-lg border border-border px-3 py-1.5">
              <div className="text-xs text-muted">{day.format(new Date(`${c.due_date}T00:00:00`))}</div>
              <span className="font-medium">{names.get(c.supplier_id) ?? "—"}</span>{" "}
              <span className="tabular-nums text-muted">{fmtMoney(Number(c.amount), lang)}</span>
            </li>
          ))}
        </ul>
      )}
    </Link>
  );
}
