import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  XAxis,
  YAxis,
} from "recharts";

// The HIT Dashboard's "Shopping trend" line chart, split out
// of HitDashboard.tsx for Audit #29 lazy loading (2026-12-16):
// Recharts is the heaviest library on the household side, and
// it was statically imported by the Dashboard — the first HIT
// surface — so the chart library evaluated with the Dashboard
// (and with its doorway preview on the chooser) even when the
// trend section was never scrolled to, or there was no trend
// to draw. This module is now loaded behind a lazy seam plus
// an in-view gate in HitDashboard, so Recharts evaluates only
// when the trend actually approaches the screen on the real
// Dashboard. The Analytics surfaces keep their own Recharts
// imports behind their own lazy seams, unchanged.
export function HitDashboardTrendChart({
  trend,
}: {
  trend: { label: string; spentCents: number | null }[];
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart
        data={trend.map((x) => ({
          label: x.label,
          spent: x.spentCents != null ? x.spentCents / 100 : null,
        }))}
        margin={{ top: 8, right: 12, bottom: 0, left: 4 }}
      >
        <CartesianGrid
          stroke="var(--border)"
          strokeDasharray="3 3"
          vertical={false}
        />
        <XAxis
          dataKey="label"
          tick={{ fill: "var(--dim)", fontSize: 12, fontWeight: 600 }}
          axisLine={{ stroke: "var(--border)" }}
          tickLine={false}
        />
        <YAxis
          domain={[0, "auto"]}
          tick={{ fill: "var(--dim)", fontSize: 12, fontWeight: 600 }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(v: number) => `$${v}`}
          width={52}
        />
        <Line
          type="monotone"
          dataKey="spent"
          stroke="var(--accent)"
          strokeWidth={3}
          dot={{ r: 4, strokeWidth: 2 }}
          connectNulls={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
