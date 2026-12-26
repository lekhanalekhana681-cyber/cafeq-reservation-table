/**
 * src/components/admin/AnalyticsPanel.tsx
 * Power BI-style interactive Business Intelligence dashboard inside /admin.
 * Uses Recharts (already installed) and CafeQ's dark-zinc + warm-amber theme.
 */

import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  BarChart3,
  Download,
  Info,
  Lightbulb,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  XCircle,
  CalendarCheck,
  Repeat,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  ALL_CLEAN_CATEGORIES,
  buildDashboardDataset,
  DAY_NAMES,
  exportBookingsCsv,
  exportMenuPerfCsv,
  exportOrderItemsCsv,
  exportRfmCsv,
  filterBookings,
  type AnalyticsBooking,
  type AnalyticsFilters,
  type DataScope,
  type DateRangePreset,
  type TrendGranularity,
} from "@/lib/analytics-engine";

const AMBER = "#f59e0b";
const EMERALD = "#10b981";
const BLUE = "#3b82f6";
const ROSE = "#f43f5e";
const VIOLET = "#8b5cf6";
const SLATE = "#64748b";
const TEAL = "#14b8a6";

const PIE_COLORS = [AMBER, EMERALD, BLUE, VIOLET, ROSE, TEAL, SLATE];

const formatInr = (n: number) =>
  `₹${Math.round(n).toLocaleString("en-IN")}`;

type SubTab = "overview" | "bookings" | "revenue" | "customers" | "insights";

export function AnalyticsPanel({
  bookings,
  loading,
  refreshing,
  error,
  onRefresh,
}: {
  bookings: AnalyticsBooking[];
  loading?: boolean;
  refreshing?: boolean;
  error?: string | null;
  onRefresh: () => void;
}) {
  const [subTab, setSubTab] = useState<SubTab>("overview");
  const [granularity, setGranularity] = useState<TrendGranularity>("daily");
  const [demoPreviewRows, setDemoPreviewRows] = useState<AnalyticsBooking[] | null>(null);
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [filters, setFilters] = useState<AnalyticsFilters>({
    dateRange: "all",
    orderType: "all",
    status: "all",
    category: "all",
    scope: "all",
  });

  const combinedBookings = useMemo(() => {
    if (!demoPreviewRows) return bookings;
    return [...bookings, ...demoPreviewRows];
  }, [bookings, demoPreviewRows]);

  const handleLoadDemoPreview = async () => {
    setLoadingDemo(true);
    try {
      const res = await fetch("/demo/demo_analytics.json");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AnalyticsBooking[];
      setDemoPreviewRows(data);
      toast.success(`Loaded ${data.length.toLocaleString("en-IN")} synthetic demo bookings for preview.`);
    } catch (err) {
      toast.error(err instanceof Error ? `Failed to load demo data: ${err.message}` : "Failed to load demo data.");
    } finally {
      setLoadingDemo(false);
    }
  };

  const dataset = useMemo(
    () => buildDashboardDataset(combinedBookings, filters),
    [combinedBookings, filters]
  );

  const filteredRawBookings = useMemo(
    () => filterBookings(combinedBookings, filters),
    [combinedBookings, filters]
  );

  const trendSeries =
    granularity === "daily"
      ? dataset.dailyTrend
      : granularity === "weekly"
      ? dataset.weeklyTrend
      : dataset.monthlyTrend;

  const updateFilter = <K extends keyof AnalyticsFilters>(
    key: K,
    value: AnalyticsFilters[K]
  ) => setFilters((prev) => ({ ...prev, [key]: value }));

  const handleExport = (kind: "bookings" | "items" | "menu" | "rfm") => {
    if (filteredRawBookings.length === 0) {
      toast.error("No rows to export for the current filters.");
      return;
    }
    if (kind === "bookings") {
      exportBookingsCsv(filteredRawBookings);
      toast.success(`Exported ${filteredRawBookings.length} bookings to CSV.`);
    } else if (kind === "items") {
      exportOrderItemsCsv(filteredRawBookings);
      toast.success("Exported flattened order items to CSV.");
    } else if (kind === "menu") {
      exportMenuPerfCsv(dataset.allMenuPerf);
      toast.success("Exported menu performance to CSV.");
    } else {
      exportRfmCsv(dataset.rfmCustomers);
      toast.success(`Exported ${dataset.rfmCustomers.length} customers (RFM) to CSV.`);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-2xl border border-neutral-800 bg-neutral-900/60 animate-pulse"
            />
          ))}
        </div>
        <div className="h-80 rounded-2xl border border-neutral-800 bg-neutral-900/60 animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-rose-900/50 bg-rose-950/20 p-10 text-center">
        <AlertTriangle className="size-8 text-rose-400 mx-auto mb-3" />
        <p className="text-sm font-semibold text-rose-200">Could not load analytics data</p>
        <p className="text-xs text-rose-300/70 mt-1">{error}</p>
        <Button size="sm" onClick={onRefresh} className="mt-4 bg-amber-600 text-neutral-950 hover:bg-amber-500">
          <RefreshCw className="size-3.5 mr-1.5" /> Retry
        </Button>
      </div>
    );
  }

  const { kpis } = dataset;

  return (
    <div className="space-y-5">
      {/* Synthetic Demo Data Label (honest provenance!) */}
      {kpis.demoCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/40 bg-amber-950/20 px-4 py-3 text-xs text-amber-200">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-amber-400 shrink-0" />
            <span>
              <strong>Synthetic Demo Data active:</strong> Showing{" "}
              <span className="font-mono">{kpis.demoCount}</span> demo booking(s)
              {kpis.realCount > 0 ? ` alongside ${kpis.realCount} real booking(s)` : ""}.
              Switch <em>Data Source</em> to <strong>Real Only</strong> to exclude demo rows.
            </span>
          </div>
          {kpis.dateStart && kpis.dateEnd && (
            <div className="flex items-center gap-2">
              <Badge className="bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono text-[10px]">
                {kpis.dateStart} → {kpis.dateEnd}
              </Badge>
              {demoPreviewRows && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDemoPreviewRows(null)}
                  className="h-7 px-2.5 bg-neutral-950 border-amber-500/40 text-amber-200 hover:text-white text-[10px]"
                >
                  Exit Demo Preview
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Filter Bar & CSV Export */}
      <section className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Date range"
              value={filters.dateRange}
              onChange={(e) => updateFilter("dateRange", e.target.value as DateRangePreset)}
              className="h-9 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-200 px-3 text-xs focus:border-amber-500 focus:outline-none"
            >
              <option value="all">All Time</option>
              <option value="7d">Last 7 Days</option>
              <option value="30d">Last 30 Days</option>
              <option value="90d">Last 90 Days</option>
              <option value="180d">Last 6 Months</option>
            </select>

            <select
              aria-label="Order type"
              value={filters.orderType}
              onChange={(e) => updateFilter("orderType", e.target.value)}
              className="h-9 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-200 px-3 text-xs focus:border-amber-500 focus:outline-none"
            >
              <option value="all">All Order Types</option>
              <option value="DINE_IN">Dine-in</option>
              <option value="TAKEAWAY">Takeaway</option>
              <option value="DELIVERY">Delivery</option>
            </select>

            <select
              aria-label="Booking status"
              value={filters.status}
              onChange={(e) => updateFilter("status", e.target.value)}
              className="h-9 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-200 px-3 text-xs focus:border-amber-500 focus:outline-none"
            >
              <option value="all">All Statuses</option>
              <option value="billed">Billed</option>
              <option value="completed">Completed</option>
              <option value="confirmed">Confirmed</option>
              <option value="pending">Pending</option>
              <option value="cancelled">Cancelled</option>
              <option value="no_show">No-show</option>
            </select>

            <select
              aria-label="Menu category"
              value={filters.category}
              onChange={(e) => updateFilter("category", e.target.value)}
              className="h-9 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-200 px-3 text-xs focus:border-amber-500 focus:outline-none"
            >
              <option value="all">All Categories</option>
              {ALL_CLEAN_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>

            <select
              aria-label="Data source"
              value={filters.scope}
              onChange={(e) => updateFilter("scope", e.target.value as DataScope)}
              className="h-9 rounded-xl bg-neutral-950 border border-neutral-800 text-neutral-200 px-3 text-xs focus:border-amber-500 focus:outline-none"
            >
              <option value="all">Real + Demo</option>
              <option value="real">Real Only</option>
              <option value="demo">Demo Only</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={onRefresh}
              disabled={refreshing}
              className="h-9 bg-neutral-950 border-neutral-800 text-neutral-200 hover:text-white text-xs"
            >
              <RefreshCw className={`size-3.5 mr-1.5 ${refreshing ? "animate-spin" : ""}`} />
              Refresh
            </Button>

            <Button
              size="sm"
              variant="outline"
              onClick={() => handleExport("bookings")}
              className="h-9 bg-neutral-950 border-neutral-800 text-emerald-300 hover:text-emerald-200 text-xs"
              title="Excel-ready UTF-8 CSV with formula-injection protection"
            >
              <Download className="size-3.5 mr-1.5" /> Bookings CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleExport("items")}
              className="h-9 bg-neutral-950 border-neutral-800 text-blue-300 hover:text-blue-200 text-xs"
            >
              <Download className="size-3.5 mr-1.5" /> Items CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleExport("menu")}
              className="h-9 bg-neutral-950 border-neutral-800 text-amber-300 hover:text-amber-200 text-xs"
            >
              <Download className="size-3.5 mr-1.5" /> Menu CSV
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleExport("rfm")}
              className="h-9 bg-neutral-950 border-neutral-800 text-violet-300 hover:text-violet-200 text-xs"
            >
              <Download className="size-3.5 mr-1.5" /> RFM CSV
            </Button>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-neutral-800/80">
          {(
            [
              { id: "overview", label: "Overview", icon: BarChart3 },
              { id: "bookings", label: "Bookings & Heatmap", icon: CalendarCheck },
              { id: "revenue", label: "Revenue & Menu", icon: ShoppingBag },
              { id: "customers", label: "Customers & RFM", icon: Users },
              { id: "insights", label: "Cancellations & Insights", icon: Lightbulb },
            ] as const
          ).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                subTab === id
                  ? "bg-amber-600 text-neutral-950 shadow-sm"
                  : "text-neutral-400 hover:text-white hover:bg-neutral-800/60"
              }`}
            >
              <Icon className="size-3.5" />
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* Empty State */}
      {kpis.totalBookings === 0 ? (
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/50 p-12 text-center">
          <BarChart3 className="size-10 text-neutral-600 mx-auto mb-3" />
          <p className="text-base font-semibold text-neutral-200">No bookings match these filters</p>
          <p className="text-xs text-neutral-400 mt-1.5 max-w-md mx-auto leading-relaxed">
            Every metric on this dashboard comes directly from your database. You can load the
            6-month synthetic demo dataset below to explore every chart locally, or run{" "}
            <code className="text-amber-400">supabase/seed_demo_analytics.sql</code> in Supabase.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            {!demoPreviewRows && (
              <Button
                size="sm"
                onClick={handleLoadDemoPreview}
                disabled={loadingDemo}
                className="bg-amber-600 text-neutral-950 hover:bg-amber-500 font-semibold text-xs"
              >
                <Sparkles className="size-3.5 mr-1.5" />
                {loadingDemo ? "Loading Demo Data…" : "Load 6-Month Demo Dataset"}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                setFilters({ dateRange: "all", orderType: "all", status: "all", category: "all", scope: "all" })
              }
              className="bg-neutral-950 border-neutral-700 text-neutral-200 text-xs"
            >
              Reset Filters
            </Button>
          </div>
        </div>
      ) : (
        <>
          {/* KPI Cards Row (Always visible on Overview, compact summary across tabs) */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <KpiCard
              label="Net Revenue"
              value={formatInr(kpis.netRevenue)}
              sub={
                kpis.momGrowthPct === null
                  ? "Valid orders only (incl. GST)"
                  : `${kpis.momGrowthPct >= 0 ? "+" : ""}${kpis.momGrowthPct}% MoM vs prev month`
              }
              formula="SUM(total) excluding cancelled, no_show, expired & pending_payment"
              icon={<Wallet className="size-4 text-emerald-400" />}
              accent="emerald"
              trend={kpis.momGrowthPct}
            />
            <KpiCard
              label="Total Bookings"
              value={kpis.totalBookings.toLocaleString("en-IN")}
              sub={`${kpis.validOrders.toLocaleString("en-IN")} valid · ${kpis.completionRatePct}% completion`}
              formula="COUNT(*) bookings in selected filters"
              icon={<CalendarCheck className="size-4 text-amber-400" />}
              accent="amber"
            />
            <KpiCard
              label="Avg Order Value"
              value={formatInr(kpis.avgOrderValue)}
              sub={`${kpis.uniqueCustomers.toLocaleString("en-IN")} unique customers`}
              formula="Net Revenue ÷ Valid Orders"
              icon={<ShoppingBag className="size-4 text-blue-400" />}
              accent="blue"
            />
            <KpiCard
              label="Repeat Rate"
              value={`${kpis.repeatRatePct}%`}
              sub={`${kpis.repeatCustomers} returning · ${kpis.cancellationRatePct}% cancel · ${kpis.noShowRatePct}% no-show`}
              formula="Customers with 2+ valid orders ÷ Total unique valid customers"
              icon={<Repeat className="size-4 text-violet-400" />}
              accent="violet"
            />
          </section>

          {/* ─── OVERVIEW ──────────────────────────────────────────────────────── */}
          {subTab === "overview" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Revenue &amp; Bookings Trend</h3>
                    <p className="text-[11px] text-neutral-400">Net revenue (₹) and valid orders over time (Asia/Kolkata)</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-xl bg-neutral-950 p-1 border border-neutral-800">
                    {(["daily", "weekly", "monthly"] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGranularity(g)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-medium capitalize cursor-pointer ${
                          granularity === g ? "bg-amber-600 text-neutral-950 font-bold" : "text-neutral-400 hover:text-white"
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={trendSeries}>
                      <defs>
                        <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={AMBER} stopOpacity={0.35} />
                          <stop offset="95%" stopColor={AMBER} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                      <XAxis dataKey="period" stroke="#737373" tick={{ fontSize: 11 }} minTickGap={24} />
                      <YAxis stroke="#737373" tick={{ fontSize: 11 }} tickFormatter={(v) => `₹${v}`} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                        formatter={(val: number, name: string) =>
                          name === "revenue" ? [formatInr(val), "Net Revenue"] : [val, name]
                        }
                      />
                      <Area type="monotone" dataKey="revenue" stroke={AMBER} strokeWidth={2} fill="url(#revGrad)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                  <h3 className="text-sm font-semibold text-white mb-1">Order Type Revenue Mix</h3>
                  <p className="text-[11px] text-neutral-400 mb-3">Dine-in vs Takeaway vs Delivery</p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={dataset.orderTypeMix}
                          dataKey="revenue"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={55}
                          outerRadius={88}
                          paddingAngle={3}
                        >
                          {dataset.orderTypeMix.map((_, idx) => (
                            <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                          formatter={(val: number) => formatInr(val)}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                  <h3 className="text-sm font-semibold text-white mb-1">Payment Method Mix</h3>
                  <p className="text-[11px] text-neutral-400 mb-3">Booking count by payment channel</p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={dataset.paymentMix}
                          dataKey="count"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={55}
                          outerRadius={88}
                          paddingAngle={3}
                        >
                          {dataset.paymentMix.map((_, idx) => (
                            <Cell key={idx} fill={PIE_COLORS[(idx + 1) % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ─── BOOKINGS & HEATMAP ───────────────────────────────────────────── */}
          {subTab === "bookings" && (
            <div className="space-y-5">
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <h3 className="text-sm font-semibold text-white">Bookings Volume (Valid vs Cancelled vs No-show)</h3>
                    <p className="text-[11px] text-neutral-400">Switch between daily, weekly, and monthly views</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-xl bg-neutral-950 p-1 border border-neutral-800">
                    {(["daily", "weekly", "monthly"] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGranularity(g)}
                        className={`px-3 py-1 rounded-lg text-[11px] font-medium capitalize cursor-pointer ${
                          granularity === g ? "bg-amber-600 text-neutral-950 font-bold" : "text-neutral-400 hover:text-white"
                        }`}
                      >
                        {g}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={trendSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                      <XAxis dataKey="period" stroke="#737373" tick={{ fontSize: 11 }} minTickGap={24} />
                      <YAxis stroke="#737373" tick={{ fontSize: 11 }} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="validOrders" name="Valid Orders" stackId="a" fill={EMERALD} />
                      <Bar dataKey="cancelled" name="Cancelled" stackId="a" fill={ROSE} />
                      <Bar dataKey="noShow" name="No-show" stackId="a" fill={AMBER} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Weekday × Hour Heatmap */}
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                <h3 className="text-sm font-semibold text-white mb-1">Peak Demand Heatmap (Weekday × Hour IST)</h3>
                <p className="text-[11px] text-neutral-400 mb-4">Brighter amber = higher booking density. Hover any cell for exact count &amp; revenue.</p>
                <div className="overflow-x-auto">
                  <div className="min-w-[680px] space-y-1.5">
                    <div className="grid grid-cols-[44px_repeat(16,1fr)] gap-1 text-[10px] text-neutral-500 font-mono">
                      <span />
                      {Array.from({ length: 16 }, (_, i) => i + 7).map((h) => (
                        <span key={h} className="text-center">{String(h).padStart(2, "0")}</span>
                      ))}
                    </div>
                    {DAY_NAMES.map((dayName, dow) => (
                      <div key={dayName} className="grid grid-cols-[44px_repeat(16,1fr)] gap-1 items-center">
                        <span className="text-[11px] text-neutral-400 font-medium">{dayName}</span>
                        {Array.from({ length: 16 }, (_, i) => i + 7).map((hour) => {
                          const cell = dataset.heatmap.find((c) => c.dow === dow && c.hour === hour);
                          const count = cell?.count ?? 0;
                          const intensity = dataset.maxHeatmapCount > 0 ? count / dataset.maxHeatmapCount : 0;
                          const bg =
                            count === 0
                              ? "rgba(38, 38, 38, 0.5)"
                              : `rgba(245, 158, 11, ${Math.max(0.18, intensity)})`;
                          return (
                            <div
                              key={hour}
                              title={`${dayName} ${String(hour).padStart(2, "0")}:00 IST — ${count} bookings (${formatInr(cell?.revenue ?? 0)})`}
                              className="h-8 rounded-md flex items-center justify-center text-[10px] font-mono border border-neutral-800/50 transition-transform hover:scale-105"
                              style={{
                                backgroundColor: bg,
                                color: intensity > 0.55 ? "#0a0a0a" : count > 0 ? "#fde68a" : "#525252",
                              }}
                            >
                              {count > 0 ? count : ""}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ─── REVENUE & MENU ───────────────────────────────────────────────── */}
          {subTab === "revenue" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                  <h3 className="text-sm font-semibold text-white mb-1">Top 10 Menu Items by Revenue</h3>
                  <p className="text-[11px] text-neutral-400 mb-3">Excludes cancelled orders &amp; cancelled line items</p>
                  <div className="h-80 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dataset.topItems} layout="vertical" margin={{ left: 12, right: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#262626" horizontal={false} />
                        <XAxis type="number" stroke="#737373" tick={{ fontSize: 10 }} tickFormatter={(v) => `₹${v}`} />
                        <YAxis type="category" dataKey="name" stroke="#a3a3a3" tick={{ fontSize: 11 }} width={130} />
                        <Tooltip
                          contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                          formatter={(val: number) => [formatInr(val), "Revenue"]}
                        />
                        <Bar dataKey="revenue" fill={AMBER} radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                  <h3 className="text-sm font-semibold text-white mb-1">Revenue by Clean Category</h3>
                  <p className="text-[11px] text-neutral-400 mb-3">14 raw categories grouped into 10 clean analytics groups</p>
                  <div className="h-80 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dataset.categories} layout="vertical" margin={{ left: 12, right: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#262626" horizontal={false} />
                        <XAxis type="number" stroke="#737373" tick={{ fontSize: 10 }} tickFormatter={(v) => `₹${v}`} />
                        <YAxis type="category" dataKey="category" stroke="#a3a3a3" tick={{ fontSize: 11 }} width={130} />
                        <Tooltip
                          contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                          formatter={(val: number) => [formatInr(val), "Revenue"]}
                        />
                        <Bar dataKey="revenue" fill={BLUE} radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                  <h3 className="text-sm font-semibold text-white mb-1">Veg vs Non-Veg Revenue</h3>
                  <div className="h-56 w-full mt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={dataset.vegSplit} dataKey="revenue" nameKey="name" cx="50%" cy="50%" innerRadius={48} outerRadius={78}>
                          <Cell fill={EMERALD} />
                          <Cell fill={ROSE} />
                        </Pie>
                        <Tooltip
                          contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                          formatter={(val: number) => formatInr(val)}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="lg:col-span-2 rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5 overflow-x-auto">
                  <h3 className="text-sm font-semibold text-white mb-3">Category Share Summary</h3>
                  <table className="w-full text-xs text-left">
                    <thead className="text-neutral-400 border-b border-neutral-800">
                      <tr>
                        <th className="py-2 pr-3">Category</th>
                        <th className="py-2 px-3 text-right">Units</th>
                        <th className="py-2 px-3 text-right">Revenue</th>
                        <th className="py-2 pl-3 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-800/60">
                      {dataset.categories.map((c) => (
                        <tr key={c.category} className="hover:bg-neutral-800/30">
                          <td className="py-2 pr-3 text-neutral-100 font-medium">{c.category}</td>
                          <td className="py-2 px-3 text-right font-mono text-neutral-300">{c.unitsSold}</td>
                          <td className="py-2 px-3 text-right font-mono text-amber-300">{formatInr(c.revenue)}</td>
                          <td className="py-2 pl-3 text-right font-mono text-neutral-400">{c.sharePct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ─── CUSTOMERS & RFM ──────────────────────────────────────────────── */}
          {subTab === "customers" && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                  <h3 className="text-sm font-semibold text-white mb-1">RFM Customer Segments (Revenue)</h3>
                  <p className="text-[11px] text-neutral-400 mb-3">Recency · Frequency · Monetary segmentation</p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dataset.rfmSummary}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                        <XAxis dataKey="segment" stroke="#737373" tick={{ fontSize: 10 }} />
                        <YAxis stroke="#737373" tick={{ fontSize: 10 }} tickFormatter={(v) => `₹${v}`} />
                        <Tooltip
                          contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                          formatter={(val: number) => [formatInr(val), "Segment Revenue"]}
                        />
                        <Bar dataKey="revenue" radius={[6, 6, 0, 0]}>
                          {dataset.rfmSummary.map((_, idx) => (
                            <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5 overflow-x-auto">
                  <h3 className="text-sm font-semibold text-white mb-3">Segment Breakdown</h3>
                  <table className="w-full text-xs text-left">
                    <thead className="text-neutral-400 border-b border-neutral-800">
                      <tr>
                        <th className="py-2 pr-3">Segment</th>
                        <th className="py-2 px-3 text-right">Guests</th>
                        <th className="py-2 px-3 text-right">Avg Orders</th>
                        <th className="py-2 px-3 text-right">Revenue</th>
                        <th className="py-2 pl-3 text-right">Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-800/60">
                      {dataset.rfmSummary.map((s) => (
                        <tr key={s.segment} className="hover:bg-neutral-800/30">
                          <td className="py-2 pr-3 font-medium text-neutral-100">{s.segment}</td>
                          <td className="py-2 px-3 text-right font-mono text-neutral-300">{s.customers}</td>
                          <td className="py-2 px-3 text-right font-mono text-neutral-400">{s.avgOrders}</td>
                          <td className="py-2 px-3 text-right font-mono text-amber-300">{formatInr(s.revenue)}</td>
                          <td className="py-2 pl-3 text-right font-mono text-neutral-400">{s.sharePct}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5 overflow-x-auto">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-white">Top 15 Customers by Lifetime Spend</h3>
                  <span className="text-[11px] text-neutral-400">Export RFM CSV for full customer list</span>
                </div>
                <table className="w-full text-xs text-left min-w-[600px]">
                  <thead className="text-neutral-400 border-b border-neutral-800">
                    <tr>
                      <th className="py-2 pr-3">Customer</th>
                      <th className="py-2 px-3">Segment</th>
                      <th className="py-2 px-3 text-right">Orders</th>
                      <th className="py-2 px-3 text-right">Recency</th>
                      <th className="py-2 px-3 text-right">AOV</th>
                      <th className="py-2 pl-3 text-right">Total Spend</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-800/60">
                    {dataset.rfmCustomers.slice(0, 15).map((c) => (
                      <tr key={c.customerKey} className="hover:bg-neutral-800/30">
                        <td className="py-2 pr-3">
                          <span className="font-medium text-neutral-100">{c.name}</span>
                          <span className="block text-[10px] font-mono text-neutral-500">{c.phone}</span>
                        </td>
                        <td className="py-2 px-3">
                          <Badge variant="outline" className="text-[10px] border-neutral-700 text-neutral-300">
                            {c.segment}
                          </Badge>
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-neutral-200">{c.frequency}</td>
                        <td className="py-2 px-3 text-right font-mono text-neutral-400">{c.recencyDays}d ago</td>
                        <td className="py-2 px-3 text-right font-mono text-neutral-300">{formatInr(c.aov)}</td>
                        <td className="py-2 pl-3 text-right font-mono text-amber-300 font-semibold">{formatInr(c.monetary)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ─── CANCELLATIONS & INSIGHTS ─────────────────────────────────────── */}
          {subTab === "insights" && (
            <div className="space-y-5">
              {/* Drop-off summary cards */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                <div className="rounded-2xl border border-rose-900/40 bg-rose-950/20 p-4">
                  <div className="flex items-center justify-between text-xs text-rose-300">
                    <span>Cancellation Rate</span>
                    <XCircle className="size-4 text-rose-400" />
                  </div>
                  <p className="mt-2 text-2xl font-display font-bold text-white">{kpis.cancellationRatePct}%</p>
                  <p className="text-[11px] text-rose-300/70 mt-1">{kpis.cancelledOrders} cancelled bookings</p>
                </div>
                <div className="rounded-2xl border border-amber-900/40 bg-amber-950/20 p-4">
                  <div className="flex items-center justify-between text-xs text-amber-300">
                    <span>No-Show Rate</span>
                    <AlertTriangle className="size-4 text-amber-400" />
                  </div>
                  <p className="mt-2 text-2xl font-display font-bold text-white">{kpis.noShowRatePct}%</p>
                  <p className="text-[11px] text-amber-300/70 mt-1">{kpis.noShowOrders} missed reservations</p>
                </div>
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-4">
                  <div className="flex items-center justify-between text-xs text-neutral-300">
                    <span>Est. Lost Revenue</span>
                    <TrendingDown className="size-4 text-rose-400" />
                  </div>
                  <p className="mt-2 text-2xl font-display font-bold text-rose-300">{formatInr(kpis.estLostRevenue)}</p>
                  <p className="text-[11px] text-neutral-500 mt-1">Gross value of cancelled + no-show orders</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                  <h3 className="text-sm font-semibold text-white mb-1">Prepaid vs Pay at Cafe Drop-Off</h3>
                  <p className="text-[11px] text-neutral-400 mb-3">Shows correlation only — not proven causation</p>
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dataset.prepaidVsCafe}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#262626" />
                        <XAxis dataKey="group" stroke="#a3a3a3" tick={{ fontSize: 11 }} />
                        <YAxis stroke="#737373" tick={{ fontSize: 11 }} unit="%" />
                        <Tooltip
                          contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="cancelPct" name="Cancel %" fill={ROSE} radius={[6, 6, 0, 0]} />
                        <Bar dataKey="noShowPct" name="No-show %" fill={AMBER} radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                  <h3 className="text-sm font-semibold text-white mb-1">Top Cancellation Reasons</h3>
                  <p className="text-[11px] text-neutral-400 mb-3">Breakdown of recorded reasons</p>
                  {dataset.cancelReasons.length === 0 ? (
                    <p className="text-xs text-neutral-500 py-10 text-center">No cancellations in this filter range.</p>
                  ) : (
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={dataset.cancelReasons} layout="vertical" margin={{ left: 12, right: 16 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#262626" horizontal={false} />
                          <XAxis type="number" stroke="#737373" tick={{ fontSize: 10 }} />
                          <YAxis type="category" dataKey="reason" stroke="#a3a3a3" tick={{ fontSize: 11 }} width={140} />
                          <Tooltip
                            contentStyle={{ backgroundColor: "#171717", border: "1px solid #404040", borderRadius: 12, fontSize: 12 }}
                          />
                          <Bar dataKey="count" name="Cancellations" fill={ROSE} radius={[0, 6, 6, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </div>

              {/* Rule-based insights */}
              <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5">
                <div className="flex items-center gap-2 mb-4">
                  <Lightbulb className="size-4 text-amber-400" />
                  <h3 className="text-sm font-semibold text-white">Actionable Rule-Based Insights</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {dataset.insights.map((ins) => (
                    <div
                      key={ins.id}
                      className={`rounded-xl border p-4 space-y-1.5 ${
                        ins.severity === "warning"
                          ? "border-amber-500/30 bg-amber-950/15"
                          : ins.severity === "positive"
                          ? "border-emerald-500/30 bg-emerald-950/15"
                          : "border-neutral-800 bg-neutral-950/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] uppercase tracking-wider font-semibold text-neutral-400">
                          {ins.category}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-white">{ins.title}</p>
                      <p className="text-xs text-neutral-300 leading-relaxed">{ins.finding}</p>
                      <p className="text-xs text-amber-300/90 pt-1">
                        <strong>Recommendation:</strong> {ins.recommendation}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  formula,
  icon,
  accent,
  trend,
}: {
  label: string;
  value: string;
  sub: string;
  formula: string;
  icon: React.ReactNode;
  accent: "emerald" | "amber" | "blue" | "violet";
  trend?: number | null;
}) {
  const borderMap = {
    emerald: "border-emerald-900/40 bg-emerald-950/15",
    amber: "border-amber-900/40 bg-amber-950/15",
    blue: "border-blue-900/40 bg-blue-950/15",
    violet: "border-violet-900/40 bg-violet-950/15",
  };
  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${borderMap[accent]}`} title={formula}>
      <div className="flex items-center justify-between text-xs font-medium text-neutral-400">
        <span className="flex items-center gap-1.5">
          {label}
          <Info className="size-3 text-neutral-600" />
        </span>
        {icon}
      </div>
      <div className="mt-2 flex items-baseline gap-2">
        <p className="text-2xl font-display font-bold text-white">{value}</p>
        {trend !== undefined && trend !== null && (
          <span
            className={`text-[11px] font-semibold flex items-center gap-0.5 ${
              trend >= 0 ? "text-emerald-400" : "text-rose-400"
            }`}
          >
            {trend >= 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
            {trend >= 0 ? "+" : ""}{trend}%
          </span>
        )}
      </div>
      <p className="mt-1 text-[11px] text-neutral-400 leading-snug">{sub}</p>
    </div>
  );
}
