import { useEffect, useMemo, useState } from "react";
import {
  BarChart3,
  CalendarRange,
  Download,
  FlaskConical,
  Lightbulb,
  Loader2,
  RefreshCw,
  RotateCcw,
  TrendingUp,
  Users,
  AlertCircle,
  Database,
  SlidersHorizontal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  computeBiDashboard,
  exportRowsToCsv,
  loadBiDataset,
  type BiDataset,
  type BiFilters,
  type BiTabId,
  type DataScope,
} from "@/lib/bi-dashboard";
import { BiOverviewTab } from "./BiOverviewTab";
import { BiBookingsTab } from "./BiBookingsTab";
import { BiRevenueTab } from "./BiRevenueTab";
import { BiCustomersTab } from "./BiCustomersTab";
import { BiInsightsTab } from "./BiInsightsTab";
import { BiDataManagerTab } from "./BiDataManagerTab";
import { getBiPermissions } from "@/lib/bi-rbac";

const BI_TABS: Array<{ id: BiTabId; label: string; Icon: typeof BarChart3 }> = [
  { id: "overview", label: "Overview", Icon: BarChart3 },
  { id: "bookings", label: "Bookings", Icon: CalendarRange },
  { id: "revenue", label: "Revenue", Icon: TrendingUp },
  { id: "customers", label: "Customers", Icon: Users },
  { id: "insights", label: "Insights", Icon: Lightbulb },
  { id: "manage", label: "Manage & Export", Icon: SlidersHorizontal },
];

const DEFAULT_FILTERS: BiFilters = {
  dateFrom: "",
  dateTo: "",
  status: "all",
  category: "all",
  dataScope: "all",
};

export function BiDashboard({ userRole = "owner" }: { userRole?: string | null }) {
  const permissions = useMemo(() => getBiPermissions(userRole), [userRole]);
  const [activeTab, setActiveTab] = useState<BiTabId>("overview");
  const [dataset, setDataset] = useState<BiDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<BiFilters>(DEFAULT_FILTERS);

  const fetchData = async () => {
    setLoading(true);
    try {
      const data = await loadBiDataset();
      setDataset(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const metrics = useMemo(() => {
    if (!dataset) return null;
    return computeBiDashboard(dataset, filters);
  }, [dataset, filters]);

  const handleExportSummary = () => {
    if (!metrics) return;
    exportRowsToCsv(
      "cafeq_daily_kpis.csv",
      ["Date (IST)", "Total Bookings", "Completed", "Realized Revenue (INR)", "Est. Gross Profit (INR)", "Includes Synthetic"],
      metrics.dailyTrend.map((d) => [
        d.date, d.bookings, d.completed, d.revenueInr, d.profitInr, metrics.includesSynthetic,
      ])
    );
  };

  if (loading) {
    return (
      <div className="flex min-h-[360px] flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card p-8 text-muted-foreground">
        <Loader2 className="size-8 animate-spin text-accent" />
        <p className="text-sm font-medium">Loading analytics from database views…</p>
      </div>
    );
  }

  if (!dataset || dataset.bookings.length === 0) {
    const isError = Boolean(dataset?.error);
    return (
      <div
        className={`flex min-h-[360px] flex-col items-center justify-center gap-4 rounded-2xl border border-dashed bg-card p-8 text-center ${
          isError ? "border-destructive/40" : "border-border"
        }`}
      >
        <div
          className={`flex size-12 items-center justify-center rounded-full ${
            isError ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"
          }`}
        >
          {isError ? <AlertCircle className="size-6" /> : <Database className="size-6" />}
        </div>
        <div className="max-w-md space-y-1.5">
          <h2 className="font-display text-xl font-semibold text-foreground">
            {isError ? "Unable to load analytics data" : "No analytics rows in database yet"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {isError
              ? dataset?.error
              : "Every number on this dashboard comes strictly from Supabase PostgreSQL views (zero hardcoded data). Connect a staging Supabase project and run Phases 1–2 migrations + optional synthetic seed to populate live charts."}
          </p>
        </div>
        <Button onClick={fetchData} variant="outline" size="sm" className="gap-1.5 text-xs">
          <RefreshCw className="size-3.5" /> Retry Connection
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Banner + Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="eyebrow">CafeQ Business Intelligence · Asia/Kolkata (IST)</p>
            <h2 className="font-display text-2xl font-bold text-foreground">Analytics Dashboard</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {permissions.canExportCsv && (
              <Button variant="outline" size="sm" onClick={handleExportSummary} className="gap-1.5 text-xs">
                <Download className="size-3.5" /> Export Daily CSV
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={fetchData} className="gap-1.5 text-xs">
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          </div>
        </div>

        {/* Synthetic data & fallback warnings */}
        {metrics?.includesSynthetic && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <FlaskConical className="size-4 shrink-0" />
            <span>
              <strong>Includes Synthetic Demo Data:</strong>{" "}
              {metrics.syntheticCount.toLocaleString("en-IN")} synthetic rows &amp;{" "}
              {metrics.realCount.toLocaleString("en-IN")} real rows in view. Menu COGS values marked estimated are synthetic estimates. Use the Data Scope filter to isolate real orders.
            </span>
          </div>
        )}

        {dataset.source === "supabase_fallback" && (
          <div className="flex items-center gap-2 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-800 dark:text-sky-300">
            <AlertCircle className="size-4 shrink-0" />
            <span>{dataset.error}</span>
          </div>
        )}

        {/* Global Filters Row */}
        <div className="grid grid-cols-1 gap-2.5 pt-2 border-t border-border/60 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              From (IST)
            </label>
            <Input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              To (IST)
            </label>
            <Input
              type="date"
              value={filters.dateTo}
              onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
              className="h-9 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Booking Status
            </label>
            <select
              value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
            >
              <option value="all">All Statuses</option>
              {metrics?.availableStatuses.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Menu Category
            </label>
            <select
              value={filters.category}
              onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
            >
              <option value="all">All Categories</option>
              {metrics?.availableCategories.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Data Scope
            </label>
            <select
              value={filters.dataScope}
              onChange={(e) => setFilters((f) => ({ ...f, dataScope: e.target.value as DataScope }))}
              className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
            >
              <option value="all">All (Real + Demo)</option>
              <option value="real">Real Data Only</option>
              <option value="synthetic">Synthetic Demo Only</option>
            </select>
          </div>
          <div className="flex items-end">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setFilters(DEFAULT_FILTERS)}
              className="h-9 w-full gap-1.5 text-xs text-muted-foreground"
            >
              <RotateCcw className="size-3.5" /> Reset Filters
            </Button>
          </div>
        </div>

        {/* 5-Tab Power BI Sub-Navigation */}
        <div className="flex flex-wrap gap-1.5 border-t border-border/60 pt-3">
          {BI_TABS.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                <Icon className="size-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Page (with filtered empty state guard for analytics tabs) */}
      {metrics && activeTab !== "manage" && metrics.kpis.totalBookings === 0 ? (
        <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <Database className="size-8 text-muted-foreground/60" />
          <h3 className="font-display text-lg font-semibold text-foreground">No bookings match your active filters</h3>
          <p className="max-w-md text-xs text-muted-foreground">
            Try widening the IST date range, switching Data Scope to &quot;All&quot;, or clearing status/category filters.
          </p>
          <Button variant="outline" size="sm" onClick={() => setFilters(DEFAULT_FILTERS)} className="gap-1.5 text-xs">
            <RotateCcw className="size-3.5" /> Reset Filters
          </Button>
        </div>
      ) : (
        metrics && (
          <>
            {activeTab === "overview" && <BiOverviewTab metrics={metrics} />}
            {activeTab === "bookings" && <BiBookingsTab metrics={metrics} />}
            {activeTab === "revenue" && <BiRevenueTab metrics={metrics} />}
            {activeTab === "customers" && <BiCustomersTab metrics={metrics} />}
            {activeTab === "insights" && <BiInsightsTab insights={metrics.insights} canExport={permissions.canExportCsv} />}
            {activeTab === "manage" && <BiDataManagerTab dataset={dataset} permissions={permissions} />}
          </>
        )
      )}
    </div>
  );
}
