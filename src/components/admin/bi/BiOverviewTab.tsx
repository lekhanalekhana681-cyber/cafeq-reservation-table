import {
  ResponsiveContainer,
  LineChart,
  Line,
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
import { formatInr, type BiMetrics } from "@/lib/bi-dashboard";
import { BI_COLORS, BI_PALETTE, ChartCard, KpiCard } from "./BiPrimitives";

export function BiOverviewTab({ metrics }: { metrics: BiMetrics }) {
  const { kpis } = metrics;

  return (
    <div className="space-y-5">
      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiCard
          label="Realized Revenue"
          value={formatInr(kpis.realizedRevenueInr)}
          sublabel="Completed & billed only"
          tone="accent"
        />
        <KpiCard
          label="Reservations"
          value={kpis.totalBookings.toLocaleString("en-IN")}
          sublabel={`${kpis.completedBookings} completed · ${kpis.dailyAvgBookings}/day`}
        />
        <KpiCard
          label="Avg Order Value"
          value={formatInr(kpis.aovInr, 0)}
          sublabel="Completed orders"
        />
        <KpiCard
          label="Est. Gross Margin"
          value={`${kpis.grossMarginPct}%`}
          sublabel={`${formatInr(kpis.grossProfitInr)} profit`}
          tone="positive"
        />
        <KpiCard
          label="Returning Customers"
          value={`${kpis.returningCustomerPct}%`}
          sublabel={`${kpis.returningCustomers} of ${kpis.uniqueCustomers} guests`}
          tone="positive"
        />
        <KpiCard
          label="MoM Growth"
          value={kpis.latestMonthGrowthPct !== null ? `${kpis.latestMonthGrowthPct > 0 ? "+" : ""}${kpis.latestMonthGrowthPct}%` : "N/A"}
          sublabel={kpis.latestMonthLabel ? `Full month: ${kpis.latestMonthLabel}` : "Needs 2+ months"}
          tone={kpis.latestMonthGrowthPct !== null && kpis.latestMonthGrowthPct >= 0 ? "positive" : "warning"}
        />
        <KpiCard
          label="Funnel Conversion"
          value={kpis.conversionRatePct !== null ? `${kpis.conversionRatePct}%` : "N/A"}
          sublabel={`${kpis.funnelSubmitted}/${kpis.funnelStarted} sessions`}
        />
        <KpiCard
          label="Cancellation Rate"
          value={`${kpis.cancellationRatePct}%`}
          sublabel={`${kpis.cancelledBookings} bookings`}
          tone={kpis.cancellationRatePct >= 10 ? "warning" : "default"}
        />
        <KpiCard
          label="No-Show Rate"
          value={`${kpis.noShowRatePct}%`}
          sublabel={`${kpis.noShowBookings} bookings`}
          tone={kpis.noShowRatePct >= 5 ? "warning" : "default"}
        />
        <KpiCard
          label="Unrealized Loss"
          value={formatInr(kpis.unrealizedLostInr)}
          sublabel="Cancelled + no-shows"
          tone="warning"
        />
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <ChartCard
          title="Daily Realized Revenue & Profit (IST)"
          subtitle="Excludes cancelled, no-show, pending & expired orders"
          className="lg:col-span-2"
        >
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={metrics.dailyTrend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ddd3" />
                <XAxis
                  dataKey="date"
                  tick={{ fontSize: 11 }}
                  tickFormatter={(v) => String(v).slice(5)}
                  minTickGap={24}
                />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`} />
                <Tooltip
                  formatter={(value: number, name: string) => [formatInr(value, 2), name]}
                  labelFormatter={(l) => `Date (IST): ${l}`}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="revenueInr" name="Revenue (₹)" stroke={BI_COLORS.clay} strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="profitInr" name="Est. Profit (₹)" stroke={BI_COLORS.sage} strokeWidth={1.8} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Revenue by Order Type" subtitle="Completed & billed orders">
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={metrics.orderTypeBreakdown}
                  dataKey="revenueInr"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={56}
                  outerRadius={90}
                  paddingAngle={3}
                >
                  {metrics.orderTypeBreakdown.map((_, idx) => (
                    <Cell key={idx} fill={BI_PALETTE[idx % BI_PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: number) => formatInr(value, 2)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <ChartCard title="Top Categories by Realized Revenue" subtitle="Top 8 menu categories">
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.categoryPerf.slice(0, 8)} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ddd3" />
                <XAxis type="number" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${Math.round(Number(v) / 1000)}k`} />
                <YAxis type="category" dataKey="category" width={125} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(value: number) => formatInr(value, 2)} />
                <Bar dataKey="revenueInr" name="Revenue (₹)" fill={BI_COLORS.espresso} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        <ChartCard title="Monthly Growth Summary (IST)" subtitle="Partial months (<25 days) are flagged explicitly">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Month</th>
                  <th className="py-2 pr-3 text-right">Orders</th>
                  <th className="py-2 pr-3 text-right">Revenue</th>
                  <th className="py-2 pr-3 text-right">AOV</th>
                  <th className="py-2 text-right">MoM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {metrics.monthlyTrend.map((m) => (
                  <tr key={m.yearMonth} className="hover:bg-muted/30">
                    <td className="py-2 pr-3 font-medium">
                      {m.yearMonth}
                      {m.isPartialMonth && (
                        <span className="ml-1.5 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                          partial
                        </span>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right">{m.completed}</td>
                    <td className="py-2 pr-3 text-right font-medium">{formatInr(m.revenueInr)}</td>
                    <td className="py-2 pr-3 text-right">{formatInr(m.aovInr)}</td>
                    <td
                      className={`py-2 text-right font-semibold ${
                        m.momGrowthPct === null
                          ? "text-muted-foreground"
                          : m.momGrowthPct >= 0
                          ? "text-emerald-700 dark:text-emerald-400"
                          : "text-amber-700 dark:text-amber-400"
                      }`}
                    >
                      {m.momGrowthPct === null ? "—" : `${m.momGrowthPct > 0 ? "+" : ""}${m.momGrowthPct}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
