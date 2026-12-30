"use client";

import { bonusFor } from "@/lib/bonuses";
import { fmtMoney, fmtPct, monthLabel } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { RepSnapshot } from "@/lib/rep";
import Icon from "@/components/Icon";

/** CA, prime et objectifs du mois : mêmes règles que la page Paie du propriétaire. */
export default function GoalsScreen({ perf }: { perf: RepSnapshot["performance"] }) {
  const { t, lang } = useI18n();
  if (!perf) return <p className="card p-6 text-center text-muted">{t("rep_goals_missing")}</p>;

  const { bonus, reached, next } = bonusFor(perf.ca, perf.tiers);
  const pct = next ? Math.min(1, Math.max(0, perf.ca / next.threshold)) : 1;
  const until = perf.last_date && new Date(`${perf.last_date}T00:00:00`).toLocaleDateString(lang === "ar" ? "ar-MA" : "fr-FR", { day: "2-digit", month: "2-digit" });

  return (
    <>
      <h1 className="mb-3 text-xl font-medium first-letter:uppercase">{monthLabel(perf.month, lang)}</h1>
      <div className="card mb-4 p-4">
        <div className="text-sm text-muted">{t("rep_ca")}</div>
        <div className="text-3xl font-medium">{fmtMoney(perf.ca, lang)}</div>
        <p className="mt-1 text-sm text-muted">{until ? t("rep_ca_until").replace("{date}", until) : t("rep_ca_none")}</p>
        {next && (
          <div className="mt-4">
            <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.floor(pct * 100)} aria-label={t("rep_goal")} className="h-3 overflow-hidden rounded-full bg-background">
              <div className="bar-grow h-full rounded-full bg-gold" style={{ width: `${pct * 100}%` }} />
            </div>
            <p className="mt-2">{t("rep_next_goal").replace("{amount}", fmtMoney(next.threshold - perf.ca, lang)).replace("{bonus}", fmtMoney(next.bonus, lang))}</p>
          </div>
        )}
        {reached && !next && <p className="mt-3">{t("rep_top_goal")}</p>}
      </div>

      {perf.tiers.length === 0 ? <p className="card p-6 text-center text-muted">{t("rep_no_goals")}</p> : (
        <>
          <div className="card mb-4 flex items-baseline justify-between p-4">
            <span className="text-muted">{t("rep_bonus")}</span>
            <span className="text-2xl font-medium">{fmtMoney(bonus, lang)}</span>
          </div>
          <ul className="card divide-y divide-border overflow-hidden">
            {perf.tiers.map((x) => {
              const ok = perf.ca >= x.threshold;
              return (
                <li key={x.threshold} className={`flex items-center gap-3 px-4 py-3 ${x === reached ? "bg-primary-container/40" : ""}`}>
                  <Icon name={ok ? "check_circle" : "lock"} className={`text-xl ${ok ? "text-success" : "text-muted"}`} />
                  <span className="flex-1">
                    <span className="block font-medium">{fmtMoney(x.threshold, lang)}</span>
                    <span className="text-sm text-muted">{ok ? t("rep_goal_reached") : fmtPct(perf.ca / x.threshold, lang)}</span>
                  </span>
                  <span className="font-medium">{fmtMoney(x.bonus, lang)}</span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 px-1 text-sm text-muted">{t("rep_goals_rule")}</p>
        </>
      )}
    </>
  );
}
