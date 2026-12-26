/**
 * Automated Test Suite for CafeQ Phase 4: RBAC Matrix, Expanded Rule-Based Insights,
 * Small-Sample Guards, Non-Causal Phrasing, and History Search.
 */
import { getBiPermissions } from "../src/lib/bi-rbac";
import {
  computeBiDashboard,
  filterBookingHistory,
  type BiBookingRow,
  type BiDataset,
  type BiOrderItemRow,
} from "../src/lib/bi-dashboard";

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string) {
  if (cond) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

console.log("\n==================================================");
console.log("  Running CafeQ Phase 4 RBAC & Insights Tests");
console.log("==================================================\n");

// Suite 1: RBAC Matrix
console.log("Suite 1: Role-Based Access Control (owner / manager / staff)");
const owner = getBiPermissions("owner");
const legacyAdmin = getBiPermissions("admin");
const manager = getBiPermissions("manager");
const staff = getBiPermissions("staff");
const legacyKitchen = getBiPermissions("kitchen");
const customer = getBiPermissions("user");
const anon = getBiPermissions(null);

assert(owner.canViewBi && owner.canExportCsv && owner.canEditMenuPriceAndCost && owner.canManageStaffRoles, "owner has full access");
assert(legacyAdmin.normalizedRole === "owner" && legacyAdmin.canManageStaffRoles, "legacy 'admin' maps to owner");
assert(manager.canViewBi && manager.canExportCsv && manager.canEditMenuPriceAndCost && !manager.canManageStaffRoles, "manager can edit menu/export CSV, not manage staff roles");
assert(staff.canViewBi && staff.canManageReservations && !staff.canEditMenuPriceAndCost && !staff.canExportCsv, "staff can manage ops/view BI, blocked from menu cost edits & CSV export");
assert(legacyKitchen.normalizedRole === "staff" && !legacyKitchen.canExportCsv, "legacy 'kitchen' maps to staff");
assert(!customer.canViewBi && !customer.canManageReservations && !customer.canExportCsv, "customer has zero BI/admin permissions");
assert(anon.normalizedRole === "none" && !anon.canViewBi, "null/anon has zero BI/admin permissions");

// Suite 2: Rule-Based Insights + Small Sample + Non-Causal Language
console.log("\nSuite 2: Rule-Based Insights & Sample Guards");
const mkBooking = (idx: number, status: string, pre: boolean, wd: number, pm = "pay_on_arrival"): BiBookingRow => ({
  booking_code: `CQ-T-${idx}`,
  customer_id: `cust-${idx % 12}`,
  reservation_date_ist: `2026-11-${String((idx % 28) + 1).padStart(2, "0")}`,
  year_month: "2026-11",
  weekday_num: wd,
  weekday_short: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][wd - 1]!,
  slot_hour_ist: wd >= 5 ? 19 : 13,
  order_type: "DINE_IN",
  booking_status: status,
  payment_method: pm,
  is_realized_revenue: status === "completed" || status === "billed",
  is_cancelled: status === "cancelled",
  is_no_show: status === "no_show",
  is_pending: status === "pending",
  has_preorder: pre,
  party_size: 2,
  gross_order_value_inr: pre ? 850 : 500,
  revenue_inr: status === "completed" || status === "billed" ? (pre ? 850 : 500) : 0,
  net_food_revenue_inr: status === "completed" || status === "billed" ? (pre ? 800 : 475) : 0,
  tax_inr: status === "completed" || status === "billed" ? (pre ? 50 : 25) : 0,
  cogs_inr: status === "completed" || status === "billed" ? (pre ? 240 : 160) : 0,
  gross_profit_inr: status === "completed" || status === "billed" ? (pre ? 560 : 315) : 0,
  is_synthetic: true,
});

const bookings: BiBookingRow[] = [];
const items: BiOrderItemRow[] = [];
for (let i = 0; i < 60; i++) {
  const pre = i < 28;
  const status = i % 10 === 0 ? "cancelled" : i % 15 === 0 ? "no_show" : "completed";
  const wd = i % 2 === 0 ? 6 : 2;
  const b = mkBooking(i, status, pre, wd, i % 3 === 0 ? "upi_razorpay" : "pay_on_arrival");
  bookings.push(b);
  items.push({
    booking_code: b.booking_code,
    order_date_ist: b.reservation_date_ist,
    year_month: b.year_month,
    order_type: "DINE_IN",
    order_status: b.booking_status,
    is_realized_revenue: b.is_realized_revenue,
    item_name: i % 4 === 0 ? "Cold Brew" : i % 4 === 1 ? "Cappuccino" : i % 4 === 2 ? "Veg Momos" : "Brownie",
    category_name: i % 2 === 0 ? "Cold Beverages" : i % 4 === 1 ? "Hot Beverages" : "Desserts",
    is_veg: true,
    quantity: 2,
    unit_price_inr: 200,
    unit_cost_inr: 60,
    line_revenue_inr: b.is_realized_revenue ? 400 : 0,
    line_cost_inr: b.is_realized_revenue ? 120 : 0,
    line_profit_inr: b.is_realized_revenue ? 280 : 0,
    is_synthetic: true,
  });
}

const fullDs: BiDataset = { source: "supabase_views", bookings, orderItems: items, funnel: [] };
const res = computeBiDashboard(fullDs, { dateFrom: "", dateTo: "", status: "all", category: "all", dataScope: "all" });

assert(res.insights.some((i) => i.id === "preorder-aov"), "Pre-order vs at-table AOV insight generated");
assert(res.insights.some((i) => i.id === "weekend-share"), "Weekend demand concentration insight generated");
assert(res.insights.some((i) => i.id === "category-concentration"), "Category concentration risk insight generated");
assert(res.insights.some((i) => i.id === "funnel-insufficient" && i.title.includes("Not enough data")), "Empty funnel shows 'Not enough data'");
assert(res.insights.every((i) => i.recommendation.trim().length > 10), "Every insight includes a concrete recommendation");

const joinedText = res.insights.map((i) => i.finding.toLowerCase()).join(" ");
assert(!joinedText.includes("causes ") && !joinedText.includes("caused by") && !joinedText.includes("proves that"), "No unproven causal claims inside generated insights");

// Suite 3: History Search
console.log("\nSuite 3: Booking History Search & Status Filter");
assert(filterBookingHistory(bookings, "CQ-T-59").length === 1, "Search by unique booking code returns 1 row");
assert(filterBookingHistory(bookings, "", "cancelled").length === bookings.filter((b) => b.booking_status === "cancelled").length, "Status filter matches cancelled rows exactly");
assert(filterBookingHistory(bookings, "upi_razorpay").length === 20, "Search by payment method matches 20 rows");

console.log("\n==================================================");
console.log(`  Tests Completed: ${passed + failed}`);
console.log(`  Passed: ${passed}`);
console.log(`  Failed: ${failed}`);
console.log("==================================================\n");

if (failed > 0) process.exit(1);
