import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { Download } from "lucide-react";
import { exportRowsToCsv, formatInr, type BiMetrics } from "@/lib/bi-dashboard";
import { Button } from "@/components/ui/button";
import { BI_COLORS, ChartCard, KpiCard } from "./BiPrimitives";

const QUADRANT_BADGE: Record<string, string> = {
  Star: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  Plowhorse: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
  Puzzle: "bg-sky-500/15 text-sky-700 dark:text-sky-400",
  Dog: "bg-rose-500/15 text-rose-700 dark:text-rose-400",
};

export function BiRevenueTab({ metrics }: { metrics: BiMetrics }) {
  const { kpis } = metrics;

  const handleExportMenu = () => {
    exportRowsToCsv(
      "cafeq_menu_engineering.csv",
      ["Item", "Category", "Units Sold", "Revenue (INR)", "Est. Cost (INR)", "Est. Profit (INR)", "Margin %", "Quadrant", "Cost Basis"],
      metrics.menuEngineering.map((m) => [
        m.item, m.category, m.units, m.revenueInr, m.costInr, m.profitInr, m.marginPct, m.quadrant, "synthetic_estimate_or_db",
      ])
    );
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Realized Revenue" value={formatInr(kpis.realizedRevenueInr)} sublabel="Incl. GST & fees" tone="accent" />
        <KpiCard label="Net Food Revenue" value={formatInr(kpis.netFoodRevenueInr)} sublabel="Before tax/fees" />
        <KpiCard label="Est. Gross Profit" value={formatInr(kpis.grossProfitInr)} sublabel={`COGS: ${formatInr(kpis.cogsInr)}`} tone="positive" />
        <KpiCard label="Est. Gross Margin" value={`${kpis.grossMarginPct}%`} sublabel="Based on editable COGS" tone="positive" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Monthly Revenue & Est. Profit (IST)" subtitle="Bar = realized revenue, Line = estimated gross profit">
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={metrics.monthlyTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ddd3" />
                <XAxis dataKey="yearMonth" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`} />
                <Tooltip formatter={(value: number, name: string) => [formatInr(value, 2), name]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenueInr" name="Revenue (₹)" fill={BI_COLORS.clay} radius={[4, 4, 0, 0]} />
                <Line type="monotone" dataKey="profitInr" name="Est. Profit (₹)" stroke={BI_COLORS.espresso} strokeWidth={2.5} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Category Revenue vs. Est. Profit" subtitle="Top 10 categories (completed & billed only)">
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.categoryPerf.slice(0, 10)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ddd3" />
                <XAxis dataKey="category" tick={{ fontSize: 10 }} angle={-20} textAnchor="end" height={58} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`} />
                <Tooltip formatter={(value: number, name: string) => [formatInr(value, 2), name]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="revenueInr" name="Revenue (₹)" fill={BI_COLORS.clay} radius={[3, 3, 0, 0]} />
                <Bar dataKey="profitInr" name="Est. Profit (₹)" fill={BI_COLORS.sage} radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      {/* Menu Engineering Table */}
      <ChartCard
        title="Menu Engineering Matrix (Top 25 Items)"
        subtitle="COGS values are synthetic estimates until actual recipe costs are entered in Menu Management"
        action={
          <Button variant="outline" size="sm" onClick={handleExportMenu} className="text-xs gap-1.5">
            <Download className="size-3.5" /> Export Excel/CSV
          </Button>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">Dish</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2 pr-3 text-right">Units</th>
                <th className="py-2 pr-3 text-right">Revenue</th>
                <th className="py-2 pr-3 text-right">Est. Profit</th>
                <th className="py-2 pr-3 text-right">Margin</th>
                <th className="py-2 text-right">Quadrant</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {metrics.menuEngineering.slice(0, 25).map((item) => (
                <tr key={`${item.category}-${item.item}`} className="hover:bg-muted/30">
                  <td className="py-2 pr-3 font-medium">{item.item}</td>
                  <td className="py-2 pr-3 text-muted-foreground">{item.category}</td>
                  <td className="py-2 pr-3 text-right">{item.units}</td>
                  <td className="py-2 pr-3 text-right">{formatInr(item.revenueInr)}</td>
                  <td className="py-2 pr-3 text-right font-medium">{formatInr(item.profitInr)}</td>
                  <td className="py-2 pr-3 text-right">{item.marginPct}%</td>
                  <td className="py-2 text-right">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${QUADRANT_BADGE[item.quadrant] ?? ""}`}>
                      {item.quadrant}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}
