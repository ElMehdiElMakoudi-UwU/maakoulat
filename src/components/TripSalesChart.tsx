"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { INK, SELLER_HUES } from "@/lib/chartColors";
import { fmtMoney, fmtNum } from "@/lib/format";
import type { Lang } from "@/lib/i18n";
import type { Seller } from "@/lib/types";

export interface TripSales {
  key: string; // unique : deux vendeurs peuvent partir le même jour
  date: string; // YYYY-MM-DD
  sellerId: string;
  ca: number;
}

/** CA TTC de chaque tournée du mois (tableau de bord), une couleur par vendeur. */
export default function TripSalesChart({ trips, sellers, lang }: { trips: TripSales[]; sellers: Seller[]; lang: Lang }) {
  const dateOf = new Map(trips.map((r) => [r.key, r.date]));
  const dayLabel = (iso: string) =>
    new Intl.DateTimeFormat(lang === "ar" ? "ar-MA" : "fr-FR", { weekday: "long", day: "numeric", month: "long" }).format(
      new Date(iso + "T00:00:00")
    );
  return (
    <div dir="ltr">
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={trips} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid stroke={INK.grid} vertical={false} />
          <XAxis dataKey="key" tickFormatter={(k: string) => (dateOf.get(k) ?? "").slice(5).split("-").reverse().join("/")}
            tickLine={false} axisLine={{ stroke: INK.grid }} tick={{ fill: INK.secondary, fontSize: 12 }} />
          <YAxis width={56} tickLine={false} axisLine={false} tick={{ fill: INK.secondary, fontSize: 12 }}
            tickFormatter={(v: number) => fmtNum(v, lang)} />
          <Tooltip
            cursor={{ fill: INK.grid, opacity: 0.5 }}
            content={({ active, payload }) => {
              const r = payload?.[0]?.payload as TripSales | undefined;
              if (!active || !r) return null;
              return (
                <div dir={lang === "ar" ? "rtl" : "ltr"} className="rounded-lg bg-foreground px-3 py-2 text-xs text-background">
                  <div className="opacity-80">
                    {sellers.find((s) => s.id === r.sellerId)?.name} · {dayLabel(r.date)}
                  </div>
                  <div className="text-sm font-medium">{fmtMoney(r.ca, lang)}</div>
                </div>
              );
            }}
          />
          <Legend />
          {sellers.map((s, i) =>
            trips.some((r) => r.sellerId === s.id) ? (
              <Bar key={s.id} name={s.name} stackId="ca" fill={SELLER_HUES[i % SELLER_HUES.length]}
                dataKey={(r: TripSales) => (r.sellerId === s.id ? r.ca : null)} radius={[4, 4, 0, 0]} maxBarSize={40} />
            ) : null
          )}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
