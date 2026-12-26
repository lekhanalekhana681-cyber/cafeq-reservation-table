import { useEffect, useMemo, useState } from "react";
import { Download, Lock, Save, Search, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  exportRowsToCsv,
  filterBookingHistory,
  formatInr,
  loadMenuCostRows,
  updateMenuItemCost,
  type BiDataset,
  type MenuCostRow,
} from "@/lib/bi-dashboard";
import { getRoleLabel, type BiPermissions } from "@/lib/bi-rbac";
import { ChartCard } from "./BiPrimitives";

export function BiDataManagerTab({
  dataset,
  permissions,
}: {
  dataset: BiDataset;
  permissions: BiPermissions;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [menuRows, setMenuRows] = useState<MenuCostRow[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState<string | null>(null);
  const [draftCosts, setDraftCosts] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    loadMenuCostRows().then(({ rows, error }) => {
      if (!active) return;
      setMenuRows(rows);
      setMenuError(error ?? null);
      const init: Record<string, string> = {};
      for (const r of rows) {
        init[r.menu_item_id] = r.current_cost_inr != null ? String(r.current_cost_inr) : "";
      }
      setDraftCosts(init);
      setMenuLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const filteredBookings = useMemo(
    () => filterBookingHistory(dataset.bookings, search, statusFilter),
    [dataset.bookings, search, statusFilter]
  );

  const uniqueStatuses = useMemo(
    () => Array.from(new Set(dataset.bookings.map((b) => b.booking_status))).sort(),
    [dataset.bookings]
  );

  const handleExportBookings = () => {
    exportRowsToCsv(
      "cafeq_booking_history.csv",
      ["Code", "Date (IST)", "Hour (IST)", "Order Type", "Status", "Payment Method", "Party", "Gross Value (INR)", "Realized Revenue (INR)", "Est. Profit (INR)", "Synthetic"],
      filteredBookings.map((b) => [
        b.booking_code, b.reservation_date_ist, b.slot_hour_ist, b.order_type,
        b.booking_status, b.payment_method, b.party_size, b.gross_order_value_inr,
        b.revenue_inr, b.gross_profit_inr, b.is_synthetic,
      ])
    );
    toast.success(`Exported ${filteredBookings.length} booking rows to CSV.`);
  };

  const handleExportItems = () => {
    exportRowsToCsv(
      "cafeq_order_items_history.csv",
      ["Code", "Date (IST)", "Status", "Category", "Item", "Qty", "Unit Price (INR)", "Unit Cost (INR)", "Line Revenue (INR)", "Line Profit (INR)", "Synthetic"],
      dataset.orderItems.map((it) => [
        it.booking_code, it.order_date_ist, it.order_status, it.category_name,
        it.item_name, it.quantity, it.unit_price_inr, it.unit_cost_inr ?? "",
        it.line_revenue_inr, it.line_profit_inr, it.is_synthetic,
      ])
    );
    toast.success(`Exported ${dataset.orderItems.length} order item rows to CSV.`);
  };

  const handleExportMenuCosts = () => {
    exportRowsToCsv(
      "cafeq_menu_costs.csv",
      ["Item", "Category", "Price (INR)", "Cost (INR)", "Unit Margin (INR)", "Margin %", "Cost Basis"],
      menuRows.map((m) => [
        m.item_name, m.category_name, m.current_price_inr, m.current_cost_inr ?? "",
        m.unit_margin_inr ?? "", m.gross_margin_pct ?? "", m.cost_basis,
      ])
    );
    toast.success("Exported menu cost sheet to CSV.");
  };

  const handleSaveCost = async (row: MenuCostRow) => {
    const raw = draftCosts[row.menu_item_id] ?? "";
    const parsed = Number(raw);
    if (!raw.trim() || !Number.isFinite(parsed) || parsed < 0) {
      toast.error("Enter a valid non-negative cost in INR.");
      return;
    }
    setSavingId(row.menu_item_id);
    const res = await updateMenuItemCost(row.menu_item_id, parsed);
    setSavingId(null);
    if (!res.success) {
      toast.error(res.error || "Failed to save cost.");
      return;
    }
    const margin = row.current_price_inr - parsed;
    const pct = row.current_price_inr > 0 ? Math.round((margin / row.current_price_inr) * 10000) / 100 : 0;
    setMenuRows((prev) =>
      prev.map((m) =>
        m.menu_item_id === row.menu_item_id
          ? {
              ...m,
              current_cost_inr: parsed,
              unit_margin_inr: Math.round(margin * 100) / 100,
              gross_margin_pct: pct,
              cost_basis: "actual",
            }
          : m
      )
    );
    toast.success(`Saved actual recipe cost for "${row.item_name}".`);
  };

  return (
    <div className="space-y-5">
      {/* Role banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-4 py-3 text-xs">
        <span>
          Active BI Role:{" "}
          <strong className="text-foreground">{getRoleLabel(permissions.normalizedRole)}</strong>
          {" — "}
          {permissions.canEditMenuPriceAndCost
            ? "Full access to search history, export CSV/Excel, and edit menu COGS."
            : "Read-only analytics access. CSV exports and menu cost edits require Manager or Owner role."}
        </span>
        {!permissions.canExportCsv && (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 font-semibold text-muted-foreground">
            <Lock className="size-3" /> Restricted by Role
          </span>
        )}
      </div>

      {/* History Search & CSV Exports */}
      <ChartCard
        title="Search Booking & Order History"
        subtitle={`Showing ${Math.min(filteredBookings.length, 30)} of ${filteredBookings.length.toLocaleString("en-IN")} matching rows`}
        action={
          permissions.canExportCsv ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={handleExportBookings} className="gap-1.5 text-xs">
                <Download className="size-3.5" /> Bookings CSV
              </Button>
              <Button variant="outline" size="sm" onClick={handleExportItems} className="gap-1.5 text-xs">
                <Download className="size-3.5" /> Order Items CSV
              </Button>
            </div>
          ) : undefined
        }
      >
        <div className="mb-3 flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search booking code, date (YYYY-MM-DD), order type, or payment…"
              className="h-9 pl-8 text-xs"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs sm:w-44"
          >
            <option value="all">All Statuses</option>
            {uniqueStatuses.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-2 pr-3">Code</th>
                <th className="py-2 pr-3">Date (IST)</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3 text-right">Realized Rev</th>
                <th className="py-2 text-right">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {filteredBookings.slice(0, 30).map((b) => (
                <tr key={b.booking_code} className="hover:bg-muted/30">
                  <td className="py-2 pr-3 font-mono font-medium">{b.booking_code}</td>
                  <td className="py-2 pr-3">{b.reservation_date_ist} {String(b.slot_hour_ist).padStart(2, "0")}:00</td>
                  <td className="py-2 pr-3">{b.order_type}</td>
                  <td className="py-2 pr-3">{b.booking_status}</td>
                  <td className="py-2 pr-3 text-right font-medium">{formatInr(b.revenue_inr, 2)}</td>
                  <td className="py-2 text-right">
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${b.is_synthetic ? "bg-amber-500/15 text-amber-700" : "bg-emerald-500/15 text-emerald-700"}`}>
                      {b.is_synthetic ? "demo" : "real"}
                    </span>
                  </td>
                </tr>
              ))}
              {filteredBookings.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-muted-foreground">
                    No matching bookings found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </ChartCard>

      {/* Editable Menu Cost Manager */}
      <ChartCard
        title="Menu Cost & Margin Manager (Editable COGS)"
        subtitle="Synthetic estimates are clearly labeled and can be replaced with actual recipe costs anytime"
        action={
          permissions.canExportCsv && menuRows.length > 0 ? (
            <Button variant="outline" size="sm" onClick={handleExportMenuCosts} className="gap-1.5 text-xs">
              <Download className="size-3.5" /> Menu Costs CSV
            </Button>
          ) : undefined
        }
      >
        {menuLoading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading menu cost view…
          </div>
        ) : menuError ? (
          <p className="py-6 text-center text-xs text-muted-foreground">{menuError}</p>
        ) : menuRows.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">No rows found in `vw_bi_dim_menu_costs`.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3">Item</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3 text-right">Price</th>
                  <th className="py-2 pr-3 text-right">Cost (₹)</th>
                  <th className="py-2 pr-3 text-right">Margin</th>
                  <th className="py-2 pr-3 text-center">Basis</th>
                  {permissions.canEditMenuPriceAndCost && <th className="py-2 text-right">Save</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {menuRows.map((row) => {
                  const draftVal = draftCosts[row.menu_item_id] ?? "";
                  const parsedDraft = Number(draftVal);
                  const liveMarginPct =
                    draftVal.trim() !== "" && Number.isFinite(parsedDraft) && row.current_price_inr > 0
                      ? Math.round(((row.current_price_inr - parsedDraft) / row.current_price_inr) * 1000) / 10
                      : row.gross_margin_pct;
                  return (
                    <tr key={row.menu_item_id} className="hover:bg-muted/30">
                      <td className="py-2 pr-3 font-medium">{row.item_name}</td>
                      <td className="py-2 pr-3 text-muted-foreground">{row.category_name}</td>
                      <td className="py-2 pr-3 text-right">{formatInr(row.current_price_inr, 2)}</td>
                      <td className="py-2 pr-3 text-right">
                        {permissions.canEditMenuPriceAndCost ? (
                          <Input
                            type="number"
                            min={0}
                            step="0.5"
                            value={draftVal}
                            onChange={(e) =>
                              setDraftCosts((prev) => ({ ...prev, [row.menu_item_id]: e.target.value }))
                            }
                            className="ml-auto h-7 w-24 text-right text-xs"
                          />
                        ) : (
                          <span>{row.current_cost_inr != null ? formatInr(row.current_cost_inr, 2) : "—"}</span>
                        )}
                      </td>
                      <td className="py-2 pr-3 text-right font-medium">
                        {liveMarginPct != null ? `${liveMarginPct}%` : "—"}
                      </td>
                      <td className="py-2 pr-3 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            row.cost_basis === "actual"
                              ? "bg-emerald-500/15 text-emerald-700"
                              : row.cost_basis === "synthetic_estimate"
                              ? "bg-amber-500/15 text-amber-700"
                              : "bg-muted text-muted-foreground"
                          }`}
                        >
                          {row.cost_basis === "synthetic_estimate" ? "est. (synthetic)" : row.cost_basis}
                        </span>
                      </td>
                      {permissions.canEditMenuPriceAndCost && (
                        <td className="py-2 text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={savingId === row.menu_item_id}
                            onClick={() => handleSaveCost(row)}
                            className="h-7 gap-1 px-2 text-[11px]"
                          >
                            <Save className="size-3" /> Save
                          </Button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </ChartCard>
    </div>
  );
}
