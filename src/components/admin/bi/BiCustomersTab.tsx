import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Download } from "lucide-react";
import { exportRowsToCsv, formatInr, type BiMetrics } from "@/lib/bi-dashboard";
import { Button } from "@/components/ui/button";
import { BI_COLORS, BI_PALETTE, ChartCard, KpiCard } from "./BiPrimitives";

export function BiCustomersTab({ metrics }: { metrics: BiMetrics }) {
  const { kpis } = metrics;

  const handleExportAtRisk = () => {
    exportRowsToCsv(
      "cafeq_at_risk_customers.csv",
      ["Customer ID", "Segment", "Recency (Days)", "Completed Visits", "Lifetime Spend (INR)"],
      metrics.atRiskCustomers.map((c) => [
        c.customerId, c.segment, c.recencyDays, c.frequency, c.monetaryInr,
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Unique Customers" value={kpis.uniqueCustomers.toLocaleString("en-IN")} sublabel="With completed orders" />
        <KpiCard label="Returning Customers" value={kpis.returningCustomers.toLocaleString("en-IN")} sublabel="2+ completed visits" tone="positive" />
        <KpiCard label="Returning Share" value={`${kpis.returningCustomerPct}%`} tone="positive" />
        <KpiCard
          label="At-Risk VIPs"
          value={String(metrics.rfmSegments.find((s) => s.segment === "At Risk")?.customers ?? 0)}
          sublabel="Priority win-back"
          tone="warning"
        />
      </div>

      {/* RFM Segments + Acquisition/Retention */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Revenue by RFM Segment" subtitle="Recency, Frequency & Monetary quintiles (1–5)">
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.rfmSegments} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ddd3" />
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`} />
                <YAxis type="category" dataKey="segment" width={115} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(value: number) => formatInr(value, 2)} />
                <Bar dataKey="revenueInr" name="Revenue (₹)" fill={BI_COLORS.espresso} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Customer Acquisition vs. Retention" subtitle="Monthly new vs. returning guests (IST)">
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.monthlyTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ddd3" />
                <XAxis dataKey="yearMonth" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="newCustomers" name="New Guests" stackId="a" fill={BI_COLORS.sage} />
                <Bar dataKey="returningCustomers" name="Returning Guests" stackId="a" fill={BI_COLORS.clay} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* RFM Count Donut */}
        <ChartCard title="Customer Share by Segment" subtitle="Headcount distribution">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={metrics.rfmSegments} dataKey="customers" nameKey="segment" cx="50%" cy="50%" innerRadius={48} outerRadius={80} paddingAngle={2}>
                  {metrics.rfmSegments.map((_, idx) => (
                    <Cell key={idx} fill={BI_PALETTE[idx % BI_PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Cohort Retention Matrix */}
        <ChartCard
          title="Monthly Cohort Retention (%)"
          subtitle="Percentage of first-time guests returning in subsequent months"
          className="lg:col-span-2"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-center text-xs">
              <thead className="border-b border-border text-[11px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2 text-left">Cohort</th>
                  <th className="py-2">Size</th>
                  {["M0", "M1", "M2", "M3", "M4", "M5"].map((m) => (
                    <th key={m} className="py-2">{m}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {metrics.cohorts.map((row) => (
                  <tr key={row.cohort}>
                    <td className="py-1.5 text-left font-medium">{row.cohort}</td>
                    <td className="py-1.5 text-muted-foreground">{row.cohortSize}</td>
                    {row.retention.map((pct, i) => {
                      const alpha = pct === null ? 0 : Math.min(0.92, 0.1 + (pct / 100) * 0.82);
                      return (
                        <td
                          key={i}
                          className="py-1.5 font-semibold"
                          style={
                            pct !== null
                              ? {
                                  backgroundColor: `rgba(110, 133, 101, ${alpha.toFixed(2)})`,
                                  color: pct >= 55 ? "#FFFFFF" : "#1F2A1C",
                                }
                              : undefined
                          }
                        >
                          {pct === null ? "—" : `${Math.round(pct)}%`}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      </div>

      {/* At-Risk Customer Export Table */}
      <ChartCard
        title="Priority Win-Back List (At-Risk Repeat Customers)"
        subtitle="Previously frequent visitors whose recency has dropped — sorted by lifetime spend"
        action={
          <Button variant="outline" size="sm" onClick={handleExportAtRisk} className="text-xs gap-1.5" disabled={metrics.atRiskCustomers.length === 0}>
            <Download className="size-3.5" /> Export Excel/CSV
          </Button>
        }
      >
        {metrics.atRiskCustomers.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">No At-Risk repeat customers in the current filtered view.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Customer ID</th>
                  <th className="py-2 pr-3 text-right">Recency (Days)</th>
                  <th className="py-2 pr-3 text-right">Completed Visits</th>
                  <th className="py-2 text-right">Lifetime Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {metrics.atRiskCustomers.slice(0, 15).map((c) => (
                  <tr key={c.customerId} className="hover:bg-muted/30">
                    <td className="py-2 pr-3 font-mono text-[11px]">{c.customerId.slice(0, 8)}…</td>
                    <td className="py-2 pr-3 text-right">{c.recencyDays} days</td>
                    <td className="py-2 pr-3 text-right">{c.frequency}</td>
                    <td className="py-2 text-right font-semibold">{formatInr(c.monetaryInr)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
