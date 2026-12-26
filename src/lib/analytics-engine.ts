/**
 * src/lib/analytics-engine.ts
 * Pure Data Analytics engine for the CafeQ Admin BI Dashboard.
 *
 * Mirrors the exact PostgreSQL view formulas from:
 *   - supabase/migrations/20261224000000_analytics_foundation.sql
 *   - sql/01_revenue_and_sales.sql ... sql/06_kpi_verification.sql
 *
 * Also provides Excel-safe UTF-8 CSV exports (with formula-injection guard)
 * and rule-based insights with an honest "Not enough data" threshold.
 */

import type { BookingInput } from "@/lib/bookings.functions";

export type DataScope = "all" | "real" | "demo";
export type DateRangePreset = "7d" | "30d" | "90d" | "180d" | "all";
export type TrendGranularity = "daily" | "weekly" | "monthly";

export type AnalyticsFilters = {
  dateRange: DateRangePreset;
  orderType: string; // "all" | "DINE_IN" | "TAKEAWAY" | "DELIVERY"
  status: string; // "all" | BookingStatus
  category: string; // "all" | clean category name
  scope: DataScope;
};

export type AnalyticsBooking = BookingInput & {
  isDemo?: boolean;
};

export const INVALID_REVENUE_STATUSES = new Set([
  "cancelled",
  "no_show",
  "expired",
  "pending_payment",
]);

/** Mirrors public.menu_category_map in 20261224000000_analytics_foundation.sql */
export const MENU_CATEGORY_MAP: Record<string, string> = {
  "Hot Beverages": "Hot Beverages",
  "Coffee & Drinks": "Hot Beverages",
  "Cold Beverages": "Cold Beverages",
  Mocktails: "Mocktails",
  "Cocktails (18+)": "Cocktails (18+)",
  "Momos (6 pcs)": "Momos",
  "Starters & Snacks": "Starters & Snacks",
  "Bites & Sides": "Starters & Snacks",
  "Burgers & Sandwiches": "Burgers & Sandwiches",
  "Pizza & Pasta": "Pizza & Pasta",
  "Artisanal Mains": "Mains & Bowls",
  "Fresh & Bowls": "Mains & Bowls",
  Desserts: "Desserts & Bakery",
  "Bakery & Desserts": "Desserts & Bakery",
};

export function cleanCategoryName(raw?: string | null): string {
  if (!raw) return "Uncategorized";
  return MENU_CATEGORY_MAP[raw] ?? raw;
}

export const ALL_CLEAN_CATEGORIES = Array.from(
  new Set(Object.values(MENU_CATEGORY_MAP))
);

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export function isValidOrder(status?: string | null): boolean {
  return !INVALID_REVENUE_STATUSES.has((status || "confirmed").toLowerCase());
}

export function isDemoBooking(b: AnalyticsBooking): boolean {
  return Boolean(b.isDemo || b.code?.startsWith("DEMO-"));
}

export function normalizeCustomerKey(phone?: string | null): string | null {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return null;
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

function getHourFromTime(time?: string | null): number | null {
  if (!time) return null;
  const match = time.trim().match(/^(\d{1,2}):/);
  if (!match) return null;
  const h = parseInt(match[1]!, 10);
  return h >= 0 && h <= 23 ? h : null;
}

function getDowFromDate(dateStr: string): number {
  const d = new Date(`${dateStr}T12:00:00+05:30`);
  return Number.isNaN(d.getTime()) ? 0 : d.getDay();
}

function getWeekStart(dateStr: string): string {
  const d = new Date(`${dateStr}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return dateStr;
  const day = d.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day; // ISO week starts Monday
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function filterBookings(
  allBookings: AnalyticsBooking[],
  filters: AnalyticsFilters
): AnalyticsBooking[] {
  // Scope first so date-range anchor uses the selected dataset's latest date
  const scoped = allBookings.filter((b) => {
    const demo = isDemoBooking(b);
    if (filters.scope === "real" && demo) return false;
    if (filters.scope === "demo" && !demo) return false;
    return true;
  });

  // Compute anchor date from latest booking in scope (keeps demo snapshots accurate anytime)
  let cutoffDate: string | null = null;
  if (filters.dateRange !== "all" && scoped.length > 0) {
    const maxDate = scoped.reduce((max, b) => (b.date > max ? b.date : max), scoped[0]!.date);
    const days =
      filters.dateRange === "7d"
        ? 7
        : filters.dateRange === "30d"
        ? 30
        : filters.dateRange === "90d"
        ? 90
        : 180;
    const anchor = new Date(`${maxDate}T12:00:00+05:30`);
    anchor.setDate(anchor.getDate() - (days - 1));
    cutoffDate = anchor.toISOString().slice(0, 10);
  }

  return scoped.filter((b) => {
    if (cutoffDate && b.date < cutoffDate) return false;
    if (filters.orderType !== "all" && (b.orderType || "DINE_IN").toUpperCase() !== filters.orderType) {
      return false;
    }
    if (filters.status !== "all" && b.status !== filters.status) return false;
    if (filters.category !== "all") {
      const hasCat = (b.items || []).some((it) => cleanCategoryName(it.category) === filters.category);
      if (!hasCat) return false;
    }
    return true;
  });
}

export type TrendPoint = {
  period: string;
  bookings: number;
  validOrders: number;
  cancelled: number;
  noShow: number;
  revenue: number;
  aov: number;
};

export type HeatmapCell = {
  dow: number;
  dayName: string;
  hour: number;
  count: number;
  revenue: number;
};

export type MenuPerfRow = {
  name: string;
  category: string;
  isVeg: boolean;
  unitsSold: number;
  ordersCount: number;
  revenue: number;
  unitsCancelled: number;
};

export type CategoryPerfRow = {
  category: string;
  unitsSold: number;
  revenue: number;
  sharePct: number;
};

export type RfmSegment =
  | "Champions"
  | "Loyal"
  | "Potential Loyalist"
  | "New"
  | "At Risk"
  | "Hibernating"
  | "Lost";

export type CustomerRfmRow = {
  customerKey: string;
  name: string;
  phone: string;
  email: string;
  firstOrderDate: string;
  lastOrderDate: string;
  recencyDays: number;
  frequency: number;
  monetary: number;
  aov: number;
  isRepeat: boolean;
  segment: RfmSegment;
};

export type RfmSummaryRow = {
  segment: RfmSegment;
  customers: number;
  revenue: number;
  sharePct: number;
  avgOrders: number;
};

export type InsightCard = {
  id: string;
  category: "Peak Demand" | "Revenue" | "Menu" | "Customers" | "Operations" | "Data Quality";
  severity: "positive" | "warning" | "info";
  title: string;
  finding: string;
  recommendation: string;
};

export type DashboardDataset = {
  kpis: {
    totalBookings: number;
    validOrders: number;
    cancelledOrders: number;
    noShowOrders: number;
    netRevenue: number;
    avgOrderValue: number;
    completionRatePct: number;
    cancellationRatePct: number;
    noShowRatePct: number;
    uniqueCustomers: number;
    repeatCustomers: number;
    repeatRatePct: number;
    estLostRevenue: number;
    momGrowthPct: number | null;
    demoCount: number;
    realCount: number;
    dateStart: string | null;
    dateEnd: string | null;
  };
  dailyTrend: TrendPoint[];
  weeklyTrend: TrendPoint[];
  monthlyTrend: TrendPoint[];
  heatmap: HeatmapCell[];
  maxHeatmapCount: number;
  topItems: MenuPerfRow[];
  allMenuPerf: MenuPerfRow[];
  categories: CategoryPerfRow[];
  orderTypeMix: { name: string; count: number; revenue: number }[];
  paymentMix: { name: string; count: number; revenue: number; dropoffPct: number }[];
  prepaidVsCafe: {
    group: string;
    total: number;
    cancelled: number;
    noShow: number;
    cancelPct: number;
    noShowPct: number;
    lostRevenue: number;
  }[];
  cancelReasons: { reason: string; count: number; lostRevenue: number; sharePct: number }[];
  rfmCustomers: CustomerRfmRow[];
  rfmSummary: RfmSummaryRow[];
  vegSplit: { name: string; units: number; revenue: number }[];
  insights: InsightCard[];
};

function buildTrend(rows: AnalyticsBooking[], mode: TrendGranularity): TrendPoint[] {
  const buckets = new Map<string, TrendPoint>();
  for (const b of rows) {
    const key =
      mode === "daily" ? b.date : mode === "weekly" ? getWeekStart(b.date) : b.date.slice(0, 7);
    let p = buckets.get(key);
    if (!p) {
      p = { period: key, bookings: 0, validOrders: 0, cancelled: 0, noShow: 0, revenue: 0, aov: 0 };
      buckets.set(key, p);
    }
    p.bookings += 1;
    if (b.status === "cancelled") p.cancelled += 1;
    if (b.status === "no_show") p.noShow += 1;
    if (isValidOrder(b.status)) {
      p.validOrders += 1;
      p.revenue = round2(p.revenue + (Number(b.total) || 0));
    }
  }
  return Array.from(buckets.values())
    .sort((a, b) => a.period.localeCompare(b.period))
    .map((p) => ({
      ...p,
      aov: p.validOrders > 0 ? round2(p.revenue / p.validOrders) : 0,
    }));
}

export function buildDashboardDataset(
  allBookings: AnalyticsBooking[],
  filters: AnalyticsFilters
): DashboardDataset {
  const rows = filterBookings(allBookings, filters);
  const demoCount = rows.filter(isDemoBooking).length;
  const realCount = rows.length - demoCount;

  const validRows = rows.filter((b) => isValidOrder(b.status));
  const cancelledRows = rows.filter((b) => b.status === "cancelled");
  const noShowRows = rows.filter((b) => b.status === "no_show");

  const netRevenue = round2(validRows.reduce((s, b) => s + (Number(b.total) || 0), 0));
  const avgOrderValue = validRows.length > 0 ? round2(netRevenue / validRows.length) : 0;
  const estLostRevenue = round2(
    [...cancelledRows, ...noShowRows].reduce((s, b) => s + (Number(b.total) || 0), 0)
  );

  const dailyTrend = buildTrend(rows, "daily");
  const weeklyTrend = buildTrend(rows, "weekly");
  const monthlyTrend = buildTrend(rows, "monthly");

  let momGrowthPct: number | null = null;
  if (monthlyTrend.length >= 2) {
    const curr = monthlyTrend[monthlyTrend.length - 1]!.revenue;
    const prev = monthlyTrend[monthlyTrend.length - 2]!.revenue;
    if (prev > 0) momGrowthPct = round2(((curr - prev) / prev) * 100);
  }

  // Date span
  const dates = rows.map((b) => b.date).filter(Boolean).sort();
  const dateStart = dates.length > 0 ? dates[0]! : null;
  const dateEnd = dates.length > 0 ? dates[dates.length - 1]! : null;

  // Heatmap (7 weekdays × hours 07..22 IST)
  const heatmapMap = new Map<string, HeatmapCell>();
  for (let dow = 0; dow < 7; dow++) {
    for (let hour = 7; hour <= 22; hour++) {
      heatmapMap.set(`${dow}-${hour}`, {
        dow,
        dayName: DAY_NAMES[dow]!,
        hour,
        count: 0,
        revenue: 0,
      });
    }
  }
  let maxHeatmapCount = 0;
  for (const b of rows) {
    const hour = getHourFromTime(b.time);
    if (hour === null || hour < 7 || hour > 22) continue;
    const dow = getDowFromDate(b.date);
    const cell = heatmapMap.get(`${dow}-${hour}`);
    if (!cell) continue;
    cell.count += 1;
    if (isValidOrder(b.status)) cell.revenue = round2(cell.revenue + (Number(b.total) || 0));
    if (cell.count > maxHeatmapCount) maxHeatmapCount = cell.count;
  }
  const heatmap = Array.from(heatmapMap.values());

  // Menu & Category performance
  const menuMap = new Map<string, MenuPerfRow & { orderSet: Set<string> }>();
  const vegMap = { Veg: { units: 0, revenue: 0 }, "Non-Veg": { units: 0, revenue: 0 } };
  for (const b of rows) {
    const valid = isValidOrder(b.status);
    for (const it of b.items || []) {
      if (!it || !it.name) continue;
      const cat = cleanCategoryName(it.category);
      if (filters.category !== "all" && cat !== filters.category) continue;
      const qty = typeof it.qty === "number" && it.qty > 0 ? it.qty : 1;
      const price = typeof it.price === "number" ? it.price : 0;
      const itemKey = `${it.name}||${cat}`;
      let entry = menuMap.get(itemKey);
      if (!entry) {
        entry = {
          name: it.name,
          category: cat,
          isVeg: it.isVeg !== false,
          unitsSold: 0,
          ordersCount: 0,
          revenue: 0,
          unitsCancelled: 0,
          orderSet: new Set(),
        };
        menuMap.set(itemKey, entry);
      }
      if (it.status === "CANCELLED") {
        entry.unitsCancelled += qty;
      } else if (valid) {
        entry.unitsSold += qty;
        entry.revenue = round2(entry.revenue + qty * price);
        entry.orderSet.add(b.code);
        const vegKey = entry.isVeg ? "Veg" : "Non-Veg";
        vegMap[vegKey].units += qty;
        vegMap[vegKey].revenue = round2(vegMap[vegKey].revenue + qty * price);
      }
    }
  }
  const allMenuPerf: MenuPerfRow[] = Array.from(menuMap.values())
    .map(({ orderSet, ...rest }) => ({ ...rest, ordersCount: orderSet.size }))
    .filter((r) => r.unitsSold > 0 || r.unitsCancelled > 0)
    .sort((a, b) => b.revenue - a.revenue);
  const topItems = allMenuPerf.slice(0, 10);

  const catTotals = new Map<string, { unitsSold: number; revenue: number }>();
  let totalItemRev = 0;
  for (const r of allMenuPerf) {
    totalItemRev += r.revenue;
    const c = catTotals.get(r.category) ?? { unitsSold: 0, revenue: 0 };
    c.unitsSold += r.unitsSold;
    c.revenue = round2(c.revenue + r.revenue);
    catTotals.set(r.category, c);
  }
  const categories: CategoryPerfRow[] = Array.from(catTotals.entries())
    .map(([category, v]) => ({
      category,
      unitsSold: v.unitsSold,
      revenue: v.revenue,
      sharePct: totalItemRev > 0 ? round2((v.revenue / totalItemRev) * 100) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);

  // Order type mix
  const otMap = new Map<string, { count: number; revenue: number }>();
  for (const b of rows) {
    const label =
      b.orderType === "TAKEAWAY" ? "Takeaway" : b.orderType === "DELIVERY" ? "Delivery" : "Dine-in";
    const entry = otMap.get(label) ?? { count: 0, revenue: 0 };
    entry.count += 1;
    if (isValidOrder(b.status)) entry.revenue = round2(entry.revenue + (Number(b.total) || 0));
    otMap.set(label, entry);
  }
  const orderTypeMix = Array.from(otMap.entries())
    .map(([name, v]) => ({ name, ...v }))
    .sort((a, b) => b.revenue - a.revenue);

  // Payment mix & Prepaid vs Pay at Cafe drop-off
  const pmMap = new Map<string, { count: number; revenue: number; dropped: number }>();
  const commitMap = {
    "Pay at Cafe (Unpaid)": { total: 0, cancelled: 0, noShow: 0, lostRevenue: 0 },
    "Prepaid (Online / UPI)": { total: 0, cancelled: 0, noShow: 0, lostRevenue: 0 },
  };
  for (const b of rows) {
    const pm = b.paymentMethod || "pay_on_arrival";
    const pmLabel =
      pm === "online_razorpay" || pm === "upi_razorpay"
        ? "Online (Razorpay)"
        : pm === "upi_prepay"
        ? "UPI QR Direct"
        : "Pay at Cafe";
    const pEntry = pmMap.get(pmLabel) ?? { count: 0, revenue: 0, dropped: 0 };
    pEntry.count += 1;
    if (isValidOrder(b.status)) pEntry.revenue = round2(pEntry.revenue + (Number(b.total) || 0));
    if (b.status === "cancelled" || b.status === "no_show") pEntry.dropped += 1;
    pmMap.set(pmLabel, pEntry);

    const groupKey =
      pm === "pay_on_arrival" ? "Pay at Cafe (Unpaid)" : "Prepaid (Online / UPI)";
    const cg = commitMap[groupKey];
    cg.total += 1;
    if (b.status === "cancelled") {
      cg.cancelled += 1;
      cg.lostRevenue = round2(cg.lostRevenue + (Number(b.total) || 0));
    } else if (b.status === "no_show") {
      cg.noShow += 1;
      cg.lostRevenue = round2(cg.lostRevenue + (Number(b.total) || 0));
    }
  }
  const paymentMix = Array.from(pmMap.entries())
    .map(([name, v]) => ({
      name,
      count: v.count,
      revenue: v.revenue,
      dropoffPct: v.count > 0 ? round2((v.dropped / v.count) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  const prepaidVsCafe = Object.entries(commitMap).map(([group, v]) => ({
    group,
    total: v.total,
    cancelled: v.cancelled,
    noShow: v.noShow,
    cancelPct: v.total > 0 ? round2((v.cancelled / v.total) * 100) : 0,
    noShowPct: v.total > 0 ? round2((v.noShow / v.total) * 100) : 0,
    lostRevenue: v.lostRevenue,
  }));

  // Cancellation reasons
  const reasonMap = new Map<string, { count: number; lostRevenue: number }>();
  for (const b of cancelledRows) {
    const reason = b.cancellationReason?.trim() || "Not specified";
    const entry = reasonMap.get(reason) ?? { count: 0, lostRevenue: 0 };
    entry.count += 1;
    entry.lostRevenue = round2(entry.lostRevenue + (Number(b.total) || 0));
    reasonMap.set(reason, entry);
  }
  const cancelReasons = Array.from(reasonMap.entries())
    .map(([reason, v]) => ({
      reason,
      count: v.count,
      lostRevenue: v.lostRevenue,
      sharePct: cancelledRows.length > 0 ? round2((v.count / cancelledRows.length) * 100) : 0,
    }))
    .sort((a, b) => b.count - a.count);

  // Customer RFM (mirrors public.v_customer_rfm exactly!)
  const asOfMs = dateEnd ? new Date(`${dateEnd}T12:00:00+05:30`).getTime() : Date.now();
  const custMap = new Map<
    string,
    { name: string; phone: string; email: string; first: string; last: string; freq: number; monetary: number }
  >();
  for (const b of validRows) {
    const key = normalizeCustomerKey(b.phone);
    if (!key) continue;
    const prev = custMap.get(key);
    const total = Number(b.total) || 0;
    if (!prev) {
      custMap.set(key, {
        name: b.name,
        phone: b.phone,
        email: b.customerEmail || "",
        first: b.date,
        last: b.date,
        freq: 1,
        monetary: total,
      });
    } else {
      prev.freq += 1;
      prev.monetary = round2(prev.monetary + total);
      prev.name = b.name || prev.name;
      if (b.date < prev.first) prev.first = b.date;
      if (b.date > prev.last) prev.last = b.date;
    }
  }
  const rfmCustomers: CustomerRfmRow[] = Array.from(custMap.entries())
    .map(([customerKey, c]) => {
      const lastMs = new Date(`${c.last}T12:00:00+05:30`).getTime();
      const recencyDays = Math.max(0, Math.round((asOfMs - lastMs) / 86400000));
      let segment: RfmSegment;
      if (c.freq >= 5 && recencyDays <= 21) segment = "Champions";
      else if (c.freq >= 3 && recencyDays <= 45) segment = "Loyal";
      else if (c.freq === 2 && recencyDays <= 45) segment = "Potential Loyalist";
      else if (c.freq === 1 && recencyDays <= 30) segment = "New";
      else if (c.freq >= 2 && recencyDays > 45 && recencyDays <= 90) segment = "At Risk";
      else if (recencyDays > 90) segment = "Lost";
      else segment = "Hibernating";

      return {
        customerKey,
        name: c.name,
        phone: c.phone,
        email: c.email,
        firstOrderDate: c.first,
        lastOrderDate: c.last,
        recencyDays,
        frequency: c.freq,
        monetary: c.monetary,
        aov: round2(c.monetary / c.freq),
        isRepeat: c.freq >= 2,
        segment,
      };
    })
    .sort((a, b) => b.monetary - a.monetary);

  const segOrder: RfmSegment[] = [
    "Champions",
    "Loyal",
    "Potential Loyalist",
    "New",
    "At Risk",
    "Hibernating",
    "Lost",
  ];
  const segAgg = new Map<RfmSegment, { customers: number; revenue: number; totalOrders: number }>();
  for (const c of rfmCustomers) {
    const s = segAgg.get(c.segment) ?? { customers: 0, revenue: 0, totalOrders: 0 };
    s.customers += 1;
    s.revenue = round2(s.revenue + c.monetary);
    s.totalOrders += c.frequency;
    segAgg.set(c.segment, s);
  }
  const rfmSummary: RfmSummaryRow[] = segOrder
    .map((segment) => {
      const s = segAgg.get(segment) ?? { customers: 0, revenue: 0, totalOrders: 0 };
      return {
        segment,
        customers: s.customers,
        revenue: s.revenue,
        sharePct: netRevenue > 0 ? round2((s.revenue / netRevenue) * 100) : 0,
        avgOrders: s.customers > 0 ? round2(s.totalOrders / s.customers) : 0,
      };
    })
    .filter((s) => s.customers > 0);

  const uniqueCustomers = rfmCustomers.length;
  const repeatCustomers = rfmCustomers.filter((c) => c.isRepeat).length;

  const kpis = {
    totalBookings: rows.length,
    validOrders: validRows.length,
    cancelledOrders: cancelledRows.length,
    noShowOrders: noShowRows.length,
    netRevenue,
    avgOrderValue,
    completionRatePct: rows.length > 0 ? round2((validRows.length / rows.length) * 100) : 0,
    cancellationRatePct: rows.length > 0 ? round2((cancelledRows.length / rows.length) * 100) : 0,
    noShowRatePct: rows.length > 0 ? round2((noShowRows.length / rows.length) * 100) : 0,
    uniqueCustomers,
    repeatCustomers,
    repeatRatePct: uniqueCustomers > 0 ? round2((repeatCustomers / uniqueCustomers) * 100) : 0,
    estLostRevenue,
    momGrowthPct,
    demoCount,
    realCount,
    dateStart,
    dateEnd,
  };

  const insights = generateRuleBasedInsights({
    kpis,
    heatmap,
    categories,
    topItems,
    prepaidVsCafe,
    rfmSummary,
    monthlyTrend,
  });

  return {
    kpis,
    dailyTrend,
    weeklyTrend,
    monthlyTrend,
    heatmap,
    maxHeatmapCount,
    topItems,
    allMenuPerf,
    categories,
    orderTypeMix,
    paymentMix,
    prepaidVsCafe,
    cancelReasons,
    rfmCustomers,
    rfmSummary,
    vegSplit: [
      { name: "Vegetarian", ...vegMap.Veg },
      { name: "Non-Vegetarian", ...vegMap["Non-Veg"] },
    ],
    insights,
  };
}

/** Rule-based insights with strict small-sample honesty & non-causal wording. */
function generateRuleBasedInsights(input: {
  kpis: DashboardDataset["kpis"];
  heatmap: HeatmapCell[];
  categories: CategoryPerfRow[];
  topItems: MenuPerfRow[];
  prepaidVsCafe: DashboardDataset["prepaidVsCafe"];
  rfmSummary: RfmSummaryRow[];
  monthlyTrend: TrendPoint[];
}): InsightCard[] {
  const { kpis, heatmap, categories, topItems, prepaidVsCafe, rfmSummary } = input;
  if (kpis.totalBookings < 20) {
    return [
      {
        id: "not-enough-data",
        category: "Data Quality",
        severity: "info",
        title: "Not enough data for reliable insights",
        finding: `Only ${kpis.totalBookings} booking(s) match the current filters (minimum recommended: 20).`,
        recommendation:
          "Widen your date range, clear restrictive filters, or load the 6-month synthetic demo dataset to explore full patterns.",
      },
    ];
  }

  const out: InsightCard[] = [];

  // 1. Peak day & hour
  const topCell = [...heatmap].sort((a, b) => b.count - a.count)[0];
  if (topCell && topCell.count >= 5) {
    out.push({
      id: "peak-slot",
      category: "Peak Demand",
      severity: "info",
      title: `Peak demand window: ${topCell.dayName} at ${String(topCell.hour).padStart(2, "0")}:00 IST`,
      finding: `${topCell.count} bookings occurred in this single weekday-hour slot, generating ₹${topCell.revenue.toLocaleString("en-IN")}.`,
      recommendation:
        "Prioritize kitchen & barista staffing 30 minutes before this window, and consider encouraging off-peak combos to balance load.",
    });
  }

  // 2. Prepaid vs Pay at Cafe correlation
  const unpaid = prepaidVsCafe.find((g) => g.group.includes("Unpaid"));
  const prepaid = prepaidVsCafe.find((g) => g.group.includes("Prepaid"));
  if (unpaid && prepaid && unpaid.total >= 15 && prepaid.total >= 15) {
    if (unpaid.noShowPct >= prepaid.noShowPct + 2) {
      out.push({
        id: "noshow-payment",
        category: "Operations",
        severity: "warning",
        title: `Higher no-show rate observed on Pay at Cafe bookings`,
        finding: `Pay at Cafe bookings show a ${unpaid.noShowPct}% no-show rate vs ${prepaid.noShowPct}% on prepaid orders (correlation only — other factors like walk-in uncertainty may also contribute).`,
        recommendation:
          "Test sending automated WhatsApp/SMS reminders 1 hour before Pay at Cafe peak slots, or keep optional deposits on weekend evenings.",
      });
    }
  }

  // 3. Category concentration
  if (categories.length >= 2) {
    const top2 = categories.slice(0, 2);
    const top2Share = round2(top2.reduce((s, c) => s + c.sharePct, 0));
    out.push({
      id: "category-mix",
      category: "Menu",
      severity: "positive",
      title: `Top 2 categories contribute ${top2Share}% of item revenue`,
      finding: `${top2[0]!.category} (${top2[0]!.sharePct}%) and ${top2[1]!.category} (${top2[1]!.sharePct}%) lead menu sales.`,
      recommendation:
        "Feature these anchor categories prominently in the reservation pre-order picker and test pairing them with slower-moving add-ons.",
    });
  }

  // 4. At-Risk / Hibernating customer retention
  const atRisk = rfmSummary.find((s) => s.segment === "At Risk");
  const champions = rfmSummary.find((s) => s.segment === "Champions");
  if (atRisk && atRisk.customers >= 5) {
    out.push({
      id: "at-risk-winback",
      category: "Customers",
      severity: "warning",
      title: `${atRisk.customers} repeat customers are in "At Risk"`,
      finding: `These previously returning guests haven't ordered in 46–90 days and represent ₹${atRisk.revenue.toLocaleString("en-IN")} in past revenue.`,
      recommendation:
        "Export the RFM CSV and run a gentle win-back message or loyalty coffee offer for this segment.",
    });
  } else if (champions && champions.customers >= 5) {
    out.push({
      id: "champions-loyalty",
      category: "Customers",
      severity: "positive",
      title: `${champions.customers} Champion customers drive ${champions.sharePct}% of revenue`,
      finding: `Your most frequent recent guests average ${champions.avgOrders} orders each.`,
      recommendation:
        "Protect their experience with priority window seating and invite them to upcoming tasting events.",
    });
  }

  // 5. Top item spotlight
  if (topItems.length > 0) {
    const hero = topItems[0]!;
    out.push({
      id: "hero-item",
      category: "Revenue",
      severity: "positive",
      title: `Top revenue item: ${hero.name}`,
      finding: `Sold ${hero.unitsSold} units across ${hero.ordersCount} orders (₹${hero.revenue.toLocaleString("en-IN")}).`,
      recommendation:
        "Track ingredient stock closely to avoid 86'ing your top earner during peak hours.",
    });
  }

  return out;
}

// ─── Excel-Safe CSV Exports ──────────────────────────────────────────────────

export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? "" : String(value);
  // Mitigate Excel CSV formula injection (=, +, -, @) while keeping Indian +91 phones clean
  const needsGuard = /^[=+\-@\t\r]/.test(str) && !/^\+91\s?\d/.test(str);
  const safe = needsGuard ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildCsvString(headers: string[], rows: unknown[][]): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ];
  // UTF-8 BOM makes Excel display the ₹ symbol correctly!
  return "\uFEFF" + lines.join("\r\n");
}

function triggerCsvDownload(filename: string, csvContent: string): void {
  if (typeof window === "undefined") return;
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportBookingsCsv(bookings: AnalyticsBooking[], filename = "cafeq_bookings.csv"): void {
  const headers = [
    "code", "date", "time", "party", "order_type", "table_type", "status", "is_valid_order",
    "payment_method", "payment_status", "total_inr", "delivery_fee", "packaging_charge",
    "customer_name", "customer_phone", "customer_email", "cancellation_reason", "is_demo",
  ];
  const rows = bookings.map((b) => [
    b.code, b.date, b.time, b.party, b.orderType || "DINE_IN", b.tableType || "", b.status,
    isValidOrder(b.status), b.paymentMethod, b.paymentStatus, b.total, b.deliveryFee ?? 0,
    b.packagingCharge ?? 0, b.name, b.phone, b.customerEmail || "", b.cancellationReason || "",
    isDemoBooking(b),
  ]);
  triggerCsvDownload(filename, buildCsvString(headers, rows));
}

export function exportOrderItemsCsv(bookings: AnalyticsBooking[], filename = "cafeq_order_items.csv"): void {
  const headers = [
    "booking_code", "date", "time", "order_type", "booking_status", "item_name",
    "clean_category", "is_veg", "qty", "unit_price_at_sale", "line_revenue", "item_status", "is_demo",
  ];
  const rows: unknown[][] = [];
  for (const b of bookings) {
    const valid = isValidOrder(b.status);
    for (const it of b.items || []) {
      const qty = typeof it.qty === "number" && it.qty > 0 ? it.qty : 1;
      const price = typeof it.price === "number" ? it.price : 0;
      rows.push([
        b.code, b.date, b.time, b.orderType || "DINE_IN", b.status, it.name,
        cleanCategoryName(it.category), it.isVeg !== false, qty, price.toFixed(2),
        valid && it.status !== "CANCELLED" ? (qty * price).toFixed(2) : "0.00",
        it.status || "PENDING", isDemoBooking(b),
      ]);
    }
  }
  triggerCsvDownload(filename, buildCsvString(headers, rows));
}

export function exportMenuPerfCsv(items: MenuPerfRow[], filename = "cafeq_menu_performance.csv"): void {
  const headers = ["item_name", "clean_category", "is_veg", "units_sold", "orders_count", "revenue_inr", "units_cancelled"];
  const rows = items.map((r) => [r.name, r.category, r.isVeg, r.unitsSold, r.ordersCount, r.revenue.toFixed(2), r.unitsCancelled]);
  triggerCsvDownload(filename, buildCsvString(headers, rows));
}

export function exportRfmCsv(customers: CustomerRfmRow[], filename = "cafeq_customer_rfm.csv"): void {
  const headers = [
    "customer_name", "phone", "email", "segment", "recency_days", "frequency",
    "monetary_inr", "avg_order_value_inr", "is_repeat", "first_order_date", "last_order_date",
  ];
  const rows = customers.map((c) => [
    c.name, c.phone, c.email, c.segment, c.recencyDays, c.frequency,
    c.monetary.toFixed(2), c.aov.toFixed(2), c.isRepeat, c.firstOrderDate, c.lastOrderDate,
  ]);
  triggerCsvDownload(filename, buildCsvString(headers, rows));
}
