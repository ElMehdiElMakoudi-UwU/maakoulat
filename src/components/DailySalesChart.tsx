"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { INK } from "@/lib/chartColors";
import { fmtMoney, fmtNum } from "@/lib/format";
import type { Lang } from "@/lib/i18n";

/** CA TTC par jour du mois (tableau de bord). `days` : { date: YYYY-MM-DD, ca }. */
export default function DailySalesChart({ days, lang }: { days: { date: string; ca: number }[]; lang: Lang }) {
  const dayLabel = (iso: string) =>
    new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(
      new Date(iso + "T00:00:00")
    );
  return (
    <div dir="ltr">
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={days} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={INK.grid} vertical={false} />
          <XAxis dataKey="date" tickFormatter={(d: string) => String(Number(d.slice(8)))} tickLine={false}
            axisLine={{ stroke: INK.grid }} tick={{ fill: INK.secondary, fontSize: 12 }} />
          <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: INK.secondary, fontSize: 12 }}
            tickFormatter={(v: number) => fmtNum(v, lang)} />
          <Tooltip
            cursor={{ fill: INK.grid, opacity: 0.5 }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as { date: string; ca: number } | undefined;
              if (!active || !d) return null;
              return (
                <div dir={lang === "ar" ? "rtl" : "ltr"} className="rounded-lg bg-foreground px-3 py-2 text-xs text-background">
                  <div className="capitalize opacity-80">{dayLabel(d.date)}</div>
                  <div className="text-sm font-medium">{fmtMoney(d.ca, lang)}</div>
                </div>
              );
            }}
          />
          <Bar dataKey="ca" fill="var(--primary)" radius={[4, 4, 0, 0]} maxBarSize={24} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
