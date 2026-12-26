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
import { formatInr, type BiMetrics } from "@/lib/bi-dashboard";
import { BI_COLORS, BI_PALETTE, ChartCard, KpiCard } from "./BiPrimitives";

const DAYS = [
  { num: 1, label: "Mon" },
  { num: 2, label: "Tue" },
  { num: 3, label: "Wed" },
  { num: 4, label: "Thu" },
  { num: 5, label: "Fri" },
  { num: 6, label: "Sat" },
  { num: 7, label: "Sun" },
];
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];

export function BiBookingsTab({ metrics }: { metrics: BiMetrics }) {
  const { kpis } = metrics;
  const maxCell = Math.max(1, ...metrics.heatmap.map((h) => h.completedBookings));

  const cellLookup = new Map<string, { completed: number; revenue: number }>();
  for (const h of metrics.heatmap) {
    cellLookup.set(`${h.weekdayNum}-${h.hourIst}`, {
      completed: h.completedBookings,
      revenue: h.revenueInr,
    });
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiCard label="Total Bookings" value={kpis.totalBookings.toLocaleString("en-IN")} sublabel={`${kpis.dailyAvgBookings}/day avg`} />
        <KpiCard label="Completed / Billed" value={kpis.completedBookings.toLocaleString("en-IN")} tone="positive" />
        <KpiCard label="Cancellation Rate" value={`${kpis.cancellationRatePct}%`} sublabel={`${kpis.cancelledBookings} cancelled`} tone="warning" />
        <KpiCard label="No-Show Rate" value={`${kpis.noShowRatePct}%`} sublabel={`${kpis.noShowBookings} no-shows`} tone="warning" />
      </div>

      {/* Weekday × Hour Heatmap */}
      <ChartCard
        title="Weekday × Hour Demand Heatmap (Asia/Kolkata)"
        subtitle="Completed orders by day of week and slot hour — darker clay indicates higher rush"
      >
        <div className="overflow-x-auto pb-2">
          <div className="min-w-[680px]">
            <div className="grid grid-cols-[52px_repeat(13,1fr)] gap-1 text-[10px] font-semibold text-muted-foreground mb-1">
              <div />
              {HOURS.map((hr) => (
                <div key={hr} className="text-center">
                  {String(hr).padStart(2, "0")}h
                </div>
              ))}
            </div>
            {DAYS.map((day) => (
              <div key={day.num} className="grid grid-cols-[52px_repeat(13,1fr)] gap-1 mb-1">
                <div className="flex items-center text-xs font-semibold text-foreground">{day.label}</div>
                {HOURS.map((hr) => {
                  const data = cellLookup.get(`${day.num}-${hr}`);
                  const val = data?.completed ?? 0;
                  const ratio = val / maxCell;
                  const alpha = val === 0 ? 0.05 : 0.14 + ratio * 0.86;
                  return (
                    <div
                      key={hr}
                      title={`${day.label} ${String(hr).padStart(2, "0")}:00 IST — ${val} completed orders (${formatInr(data?.revenue ?? 0)})`}
                      className="flex h-9 items-center justify-center rounded-md text-[11px] font-semibold transition-transform hover:scale-105"
                      style={{
                        backgroundColor: `rgba(184, 107, 53, ${alpha.toFixed(2)})`,
                        color: ratio > 0.55 ? "#FFFFFF" : "#2D1C11",
                      }}
                    >
                      {val}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </ChartCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Status Donut */}
        <ChartCard title="Booking Status Mix" subtitle="All bookings matching active filters">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={metrics.statusBreakdown}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  innerRadius={48}
                  outerRadius={82}
                  paddingAngle={2}
                >
                  {metrics.statusBreakdown.map((_, idx) => (
                    <Cell key={idx} fill={BI_PALETTE[idx % BI_PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>

        {/* Funnel Conversion */}
        <ChartCard title="Booking Form Funnel" subtitle={kpis.funnelStarted > 0 ? `${kpis.conversionRatePct}% end-to-end conversion` : "No funnel events logged yet"}>
          {kpis.funnelStarted === 0 ? (
            <div className="flex h-64 items-center justify-center text-xs text-muted-foreground">
              Not enough funnel data yet.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.funnelSteps} layout="vertical" margin={{ left: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e5ddd3" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="step" width={88} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="sessions" name="Sessions" fill={BI_COLORS.sage} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>

        {/* Payment Method Risk */}
        <ChartCard title="Cancel & No-Show by Payment" subtitle="Dine-in correlation only (not proven cause)">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.paymentRisk}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5ddd3" />
                <XAxis dataKey="group" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                <Tooltip formatter={(value: number) => `${value}%`} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="cancelledPct" name="Cancelled %" fill={BI_COLORS.amber} radius={[4, 4, 0, 0]} />
                <Bar dataKey="noShowPct" name="No-Show %" fill={BI_COLORS.rust} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      </div>
    </div>
  );
}
