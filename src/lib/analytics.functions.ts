import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { type BookingInput } from "./bookings.functions";

function getPublicClient() {
  const url = import.meta.env?.VITE_SUPABASE_URL || process.env?.["SUPABASE_URL"];
  const key = import.meta.env?.VITE_SUPABASE_ANON_KEY || process.env?.["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) return null;
  return createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type DataScope = "all" | "real" | "demo";

export const INVALID_REVENUE_STATUSES = new Set([
  "cancelled",
  "no_show",
  "expired",
  "pending_payment",
]);

export function isValidOrderStatus(status?: string | null): boolean {
  return !INVALID_REVENUE_STATUSES.has((status || "confirmed").toLowerCase());
}

export type AnalyticsBookingRow = BookingInput & {
  isDemo?: boolean;
};

export type CafeAnalytics = {
  totalBookings: number;
  validOrders: number;
  cancelledCount: number;
  noShowCount: number;
  totalRevenue: number;
  avgOrderValue: number;
  repeatCustomersCount: number;
  uniqueCustomersCount: number;
  repeatRatePct: number;
  cancellationRatePct: number;
  noShowRatePct: number;
  mostOrderedItems: { name: string; count: number; revenue: number }[];
  peakHoursDistribution: { hour: string; count: number }[];
  paymentBreakdown: {
    onlineCount: number;
    qrCount: number;
    cashCount: number;
    paidCount: number;
    pendingCount: number;
    refundedCount: number;
  };
};

/** Pure calculation helper so dashboard KPIs & unit tests share the exact same formulas. */
export function computeCafeAnalytics(
  rows: AnalyticsBookingRow[],
  scope: DataScope = "all"
): CafeAnalytics {
  const scoped = rows.filter((b) => {
    if (scope === "real") return !b.isDemo;
    if (scope === "demo") return Boolean(b.isDemo);
    return true;
  });

  const totalBookings = scoped.length;
  const validRows = scoped.filter((b) => isValidOrderStatus(b.status));
  const cancelledCount = scoped.filter((b) => b.status === "cancelled").length;
  const noShowCount = scoped.filter((b) => b.status === "no_show").length;

  // Revenue counts ONLY valid orders (never cancelled, no-show, expired, or pending_payment)
  const totalRevenue = Math.round(validRows.reduce((sum, b) => sum + (b.total || 0), 0) * 100) / 100;
  const avgOrderValue = validRows.length > 0 ? Math.round((totalRevenue / validRows.length) * 100) / 100 : 0;

  // Customer repeat frequency (valid orders only, normalized to last 10 digits)
  const phoneCounts: Record<string, number> = {};
  validRows.forEach((b) => {
    const digits = (b.phone || "").replace(/\D/g, "");
    const key = digits.length >= 10 ? digits.slice(-10) : digits;
    if (key) phoneCounts[key] = (phoneCounts[key] || 0) + 1;
  });
  const uniqueCustomersCount = Object.keys(phoneCounts).length;
  const repeatCustomersCount = Object.values(phoneCounts).filter((c) => c > 1).length;
  const repeatRatePct =
    uniqueCustomersCount > 0 ? Math.round((repeatCustomersCount / uniqueCustomersCount) * 1000) / 10 : 0;

  const cancellationRatePct =
    totalBookings > 0 ? Math.round((cancelledCount / totalBookings) * 1000) / 10 : 0;
  const noShowRatePct =
    totalBookings > 0 ? Math.round((noShowCount / totalBookings) * 1000) / 10 : 0;

  // Item counts (valid orders and non-CANCELLED line items only)
  const itemMap: Record<string, { count: number; revenue: number }> = {};
  validRows.forEach((b) => {
    b.items?.forEach((it) => {
      if (!it || !it.name || it.status === "CANCELLED") return;
      if (!itemMap[it.name]) itemMap[it.name] = { count: 0, revenue: 0 };
      const qty = typeof it.qty === "number" && it.qty > 0 ? it.qty : 1;
      const price = typeof it.price === "number" ? it.price : 0;
      itemMap[it.name]!.count += qty;
      itemMap[it.name]!.revenue += price * qty;
    });
  });

  const mostOrderedItems = Object.entries(itemMap)
    .map(([name, data]) => ({ name, count: data.count, revenue: Math.round(data.revenue * 100) / 100 }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 10);

  // Peak hours (sorted 00:00..23:00, skips invalid empty times)
  const hourMap: Record<string, number> = {};
  scoped.forEach((b) => {
    const rawHour = b.time?.split(":")[0];
    if (!rawHour || !/^\d{1,2}$/.test(rawHour)) return;
    const hr = String(Math.min(23, Math.max(0, parseInt(rawHour, 10)))).padStart(2, "0");
    const label = `${hr}:00`;
    hourMap[label] = (hourMap[label] || 0) + 1;
  });

  const peakHoursDistribution = Object.entries(hourMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([hour, count]) => ({ hour, count }));

  // Payment breakdown (properly distinguishes Razorpay online, UPI QR, and Cash)
  let onlineCount = 0;
  let qrCount = 0;
  let cashCount = 0;
  let paidCount = 0;
  let pendingCount = 0;
  let refundedCount = 0;

  scoped.forEach((b) => {
    if (b.paymentMethod === "online_razorpay" || b.paymentMethod === "upi_razorpay") onlineCount++;
    else if (b.paymentMethod === "upi_prepay") qrCount++;
    else cashCount++;

    if (b.paymentStatus === "paid") paidCount++;
    else if (b.paymentStatus === "refunded") refundedCount++;
    else pendingCount++;
  });

  return {
    totalBookings,
    validOrders: validRows.length,
    cancelledCount,
    noShowCount,
    totalRevenue,
    avgOrderValue,
    repeatCustomersCount,
    uniqueCustomersCount,
    repeatRatePct,
    cancellationRatePct,
    noShowRatePct,
    mostOrderedItems,
    peakHoursDistribution,
    paymentBreakdown: { onlineCount, qrCount, cashCount, paidCount, pendingCount, refundedCount },
  };
}

export async function getCafeAnalytics(scope: DataScope = "all"): Promise<CafeAnalytics> {
  let allBookings: AnalyticsBookingRow[] = [];

  const supabase = getPublicClient();
  if (supabase) {
    const { data } = await supabase.from("bookings").select("*");
    const rows = (data ?? []) as Database["public"]["Tables"]["bookings"]["Row"][];
    if (rows.length > 0) {
      allBookings = rows.map((d) => ({
        code: d.code,
        date: d.date,
        time: d.time,
        party: d.party,
        seating: d.seating,
        tableType: d.table_type || "window",
        hasPreorder: d.has_preorder || false,
        estimatedPrepTime: d.estimated_prep_time || 0,
        isPeakHour: d.is_peak_hour || false,
        depositRequired: d.deposit_required || false,
        depositAmount: d.deposit_amount || 0,
        kitchenLoad: (d.kitchen_load as "normal" | "busy" | "high") || "normal",
        name: d.name,
        phone: d.phone,
        dietary: d.dietary || [],
        accessibility: d.accessibility || [],
        windowPriority: d.window_priority || false,
        items: (d.items as any) || [],
        total: d.total || 0,
        paymentMethod: (d.payment_method as any) || "pay_on_arrival",
        paymentStatus: (d.payment_status as any) || "pending_cash",
        status: (d.status as any) || "confirmed",
        kitchenStatus: (d.kitchen_status as any) || "new",
        orderType: (d.order_type as any) || "DINE_IN",
        deliveryFee: Number(d.delivery_fee ?? 0),
        packagingCharge: Number(d.packaging_charge ?? 0),
        isDemo: Boolean((d as any).is_demo || d.code?.startsWith("DEMO-")),
      }));
    }
  }

  if (allBookings.length === 0) {
    try {
      allBookings = JSON.parse(localStorage.getItem("cafeq_bookings") || "[]");
    } catch {
      allBookings = [];
    }
  }

  return computeCafeAnalytics(allBookings, scope);
}
