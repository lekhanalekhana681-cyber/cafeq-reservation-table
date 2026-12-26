/**
 * Automated KPI Parity Test: BI Dashboard Engine vs. PostgreSQL Views (PGlite)
 * Proves every headline number shown in the React Power BI-style dashboard
 * matches our PostgreSQL analytics views exactly on the exact same dataset.
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { computeBiDashboard, type BiDataset } from "../src/lib/bi-dashboard";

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

const PRE_MIGRATIONS = [
  "20261026120000_add_order_type_and_delivery_fields.sql",
  "20261028000000_enforce_order_type_rules.sql",
  "20261029000000_per_item_kitchen_status.sql",
  "20261030000000_preorder_payments.sql",
  "20261031000000_order_status_flow.sql",
  "20261101000000_billed_status.sql",
  "20261102000000_online_payment_methods.sql",
  "20261104000000_upi_qr_backup.sql",
  "20261105000000_parcel_charge_and_upi_verify.sql",
  "20261107000000_pay_at_cafe_and_gst.sql",
];

async function runTests() {
  console.log("\n==================================================");
  console.log("  CafeQ Dashboard ↔ PostgreSQL KPI Parity Test");
  console.log("==================================================\n");

  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text NOT NULL UNIQUE, phone text NOT NULL, password_hash text NOT NULL, role text NOT NULL DEFAULT 'user', is_disabled boolean DEFAULT false, created_at timestamptz DEFAULT now());
    CREATE TABLE public.customers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text NOT NULL UNIQUE, name text NOT NULL, email text, visit_count integer NOT NULL DEFAULT 1, total_spent integer NOT NULL DEFAULT 0, favorite_items jsonb DEFAULT '[]'::jsonb, first_visited_at timestamptz DEFAULT now(), last_visited_at timestamptz DEFAULT now());
    CREATE TABLE public.tables (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type varchar NOT NULL, min_capacity integer NOT NULL, max_capacity integer NOT NULL, total_count integer NOT NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    CREATE TABLE public.menu_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar NOT NULL UNIQUE, category varchar NOT NULL, price numeric(10,2) NOT NULL, is_veg boolean DEFAULT true, is_alcoholic boolean DEFAULT false, is_available boolean DEFAULT true, prep_time_minutes integer DEFAULT 5);
    CREATE TABLE public.bookings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, date date NOT NULL, time text NOT NULL, party integer NOT NULL, seating text NOT NULL, name text NOT NULL, phone text NOT NULL, notes text, dietary text[] DEFAULT '{}', occasion text, accessibility text[] DEFAULT '{}', window_priority boolean DEFAULT false, items jsonb DEFAULT '[]'::jsonb NOT NULL, total numeric(10,2) NOT NULL DEFAULT 0, paid_amount integer DEFAULT 0, payment_method text DEFAULT 'pay_on_arrival', status text DEFAULT 'confirmed', created_at timestamptz DEFAULT now(), table_type text DEFAULT 'window', has_preorder boolean DEFAULT false, estimated_prep_time integer DEFAULT 0, food_ready_time text, is_peak_hour boolean DEFAULT false, deposit_required boolean DEFAULT false, deposit_amount integer DEFAULT 0, kitchen_load text DEFAULT 'normal', customer_email text, payment_status text DEFAULT 'pending_cash', payment_reference text, user_id uuid);
    CREATE TABLE public.booking_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE, menu_item_id uuid REFERENCES public.menu_items(id), quantity integer NOT NULL, notes text);
    CREATE TABLE public.events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, active boolean DEFAULT true);
    CREATE TABLE public.cafe_settings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text NOT NULL UNIQUE, value text NOT NULL);
    CREATE TABLE public.receipts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_code text NOT NULL, receipt_number text NOT NULL UNIQUE, amount numeric(10,2) NOT NULL, tax_amount numeric(10,2) NOT NULL DEFAULT 0, items jsonb DEFAULT '[]'::jsonb NOT NULL, customer_name text NOT NULL, customer_phone text NOT NULL, created_at timestamptz DEFAULT now());
    GRANT SELECT, INSERT, UPDATE ON public.bookings, public.receipts TO anon, authenticated;
    GRANT SELECT ON public.cafe_settings, public.menu_items, public.tables TO anon, authenticated;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  `);

  for (const m of PRE_MIGRATIONS) {
    await pg.exec(fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", m), "utf8"));
  }
  await pg.exec(fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", "20261223000000_bi_data_foundation.sql"), "utf8"));
  await pg.exec(fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", "20261224000000_bi_analytics_views.sql"), "utf8"));
  await pg.exec(fs.readFileSync(path.join(process.cwd(), "supabase", "seed_synthetic_bi.sql"), "utf8"));

  // Pull raw rows from SQL views exactly like loadBiDataset() does
  const bookingsRes = await pg.query<any>("SELECT * FROM public.vw_bi_bookings_fact");
  const itemsRes = await pg.query<any>("SELECT * FROM public.vw_bi_order_items_fact");
  const funnelRes = await pg.query<any>("SELECT * FROM public.vw_bi_funnel_conversion");

  const dataset: BiDataset = {
    source: "supabase_views",
    bookings: bookingsRes.rows.map((r) => ({
      ...r,
      reservation_date_ist: r.reservation_date_ist instanceof Date ? r.reservation_date_ist.toISOString().slice(0, 10) : String(r.reservation_date_ist).slice(0, 10),
      weekday_num: Number(r.weekday_num),
      slot_hour_ist: Number(r.slot_hour_ist),
      party_size: Number(r.party_size),
      gross_order_value_inr: Number(r.gross_order_value_inr),
      revenue_inr: Number(r.revenue_inr),
      net_food_revenue_inr: Number(r.net_food_revenue_inr),
      tax_inr: Number(r.tax_inr),
      cogs_inr: Number(r.cogs_inr),
      gross_profit_inr: Number(r.gross_profit_inr),
    })),
    orderItems: itemsRes.rows.map((r) => ({
      ...r,
      order_date_ist: r.order_date_ist instanceof Date ? r.order_date_ist.toISOString().slice(0, 10) : String(r.order_date_ist).slice(0, 10),
      quantity: Number(r.quantity),
      unit_price_inr: Number(r.unit_price_inr),
      unit_cost_inr: r.unit_cost_inr != null ? Number(r.unit_cost_inr) : null,
      line_revenue_inr: Number(r.line_revenue_inr),
      line_cost_inr: Number(r.line_cost_inr),
      line_profit_inr: Number(r.line_profit_inr),
    })),
    funnel: funnelRes.rows.map((r) => ({
      ...r,
      event_date_ist: r.event_date_ist instanceof Date ? r.event_date_ist.toISOString().slice(0, 10) : String(r.event_date_ist).slice(0, 10),
      sessions_started: Number(r.sessions_started),
      sessions_selected_type: Number(r.sessions_selected_type),
      sessions_selected_slot: Number(r.sessions_selected_slot),
      sessions_added_preorder: Number(r.sessions_added_preorder),
      sessions_checkout_started: Number(r.sessions_checkout_started),
      sessions_payment_failed: Number(r.sessions_payment_failed),
      sessions_submitted: Number(r.sessions_submitted),
    })),
  };

  // Reference KPI directly from SQL query 01
  const sqlKpi = (
    await pg.query<any>(
      fs.readFileSync(path.join(process.cwd(), "sql", "01_revenue_overview_and_kpis.sql"), "utf8")
    )
  ).rows[0];

  const dash = computeBiDashboard(dataset, {
    dateFrom: "",
    dateTo: "",
    status: "all",
    category: "all",
    dataScope: "synthetic",
  });

  console.log("Suite 1: Exact KPI Parity (Dashboard Engine vs SQL View)");
  assert(dash.kpis.totalBookings === Number(sqlKpi.total_bookings), `totalBookings exact (${dash.kpis.totalBookings} == ${sqlKpi.total_bookings})`);
  assert(dash.kpis.completedBookings === Number(sqlKpi.completed_bookings), `completedBookings exact (${dash.kpis.completedBookings} == ${sqlKpi.completed_bookings})`);
  assert(Math.abs(dash.kpis.realizedRevenueInr - Number(sqlKpi.realized_revenue_inr)) < 0.02, `realizedRevenueInr exact (${dash.kpis.realizedRevenueInr} == ${sqlKpi.realized_revenue_inr})`);
  assert(Math.abs(dash.kpis.netFoodRevenueInr - Number(sqlKpi.net_food_revenue_inr)) < 0.02, `netFoodRevenueInr exact (${dash.kpis.netFoodRevenueInr} == ${sqlKpi.net_food_revenue_inr})`);
  assert(Math.abs(dash.kpis.cogsInr - Number(sqlKpi.estimated_cogs_inr)) < 0.02, `cogsInr exact (${dash.kpis.cogsInr} == ${sqlKpi.estimated_cogs_inr})`);
  assert(Math.abs(dash.kpis.grossProfitInr - Number(sqlKpi.estimated_gross_profit_inr)) < 0.02, `grossProfitInr exact (${dash.kpis.grossProfitInr} == ${sqlKpi.estimated_gross_profit_inr})`);
  assert(Math.abs(dash.kpis.grossMarginPct - Number(sqlKpi.estimated_gross_margin_pct)) < 0.02, `grossMarginPct exact (${dash.kpis.grossMarginPct}% == ${sqlKpi.estimated_gross_margin_pct}%)`);
  assert(Math.abs(dash.kpis.aovInr - Number(sqlKpi.aov_inr)) < 0.02, `aovInr exact (${dash.kpis.aovInr} == ${sqlKpi.aov_inr})`);
  assert(Math.abs(dash.kpis.cancellationRatePct - Number(sqlKpi.cancellation_rate_pct)) < 0.02, `cancellationRatePct exact (${dash.kpis.cancellationRatePct}% == ${sqlKpi.cancellation_rate_pct}%)`);
  assert(Math.abs(dash.kpis.noShowRatePct - Number(sqlKpi.no_show_rate_pct)) < 0.02, `noShowRatePct exact (${dash.kpis.noShowRatePct}% == ${sqlKpi.no_show_rate_pct}%)`);
  assert(Math.abs(dash.kpis.returningCustomerPct - Number(sqlKpi.returning_customer_pct)) < 0.02, `returningCustomerPct exact (${dash.kpis.returningCustomerPct}% == ${sqlKpi.returning_customer_pct}%)`);
  assert(dash.includesSynthetic === true, "includesSynthetic banner flag correctly true");

  console.log("\nSuite 2: Filter Isolation & 'Not enough data' Guard");
  const realOnly = computeBiDashboard(dataset, {
    dateFrom: "",
    dateTo: "",
    status: "all",
    category: "all",
    dataScope: "real",
  });
  assert(realOnly.kpis.totalBookings === 0 && realOnly.includesSynthetic === false, "Real-only scope isolates out all synthetic rows");

  const smallSample = computeBiDashboard(dataset, {
    dateFrom: "2026-12-21",
    dateTo: "2026-12-22",
    status: "all",
    category: "all",
    dataScope: "synthetic",
  });
  assert(
    smallSample.insights.length === 1 && smallSample.insights[0]!.title === "Not enough data",
    `Small sample (${smallSample.kpis.totalBookings} bookings) triggers "Not enough data" guard`
  );

  const catOnly = computeBiDashboard(dataset, {
    dateFrom: "",
    dateTo: "",
    status: "all",
    category: "Hot Beverages",
    dataScope: "synthetic",
  });
  assert(catOnly.categoryPerf.length === 1 && catOnly.categoryPerf[0]!.category === "Hot Beverages", "Category filter scopes menu/category perf cleanly");

  const fullMonth = dash.monthlyTrend.find((m) => m.yearMonth === "2026-11");
  const partialMonth = dash.monthlyTrend.find((m) => m.yearMonth === "2026-06");
  assert(fullMonth?.isPartialMonth === false && partialMonth?.isPartialMonth === true, "Partial month flag correctly identifies 2026-06 vs full month 2026-11");
  assert(dash.kpis.latestMonthLabel === "2026-11", `Headline MoM growth uses latest FULL month (2026-11, got ${dash.kpis.latestMonthLabel})`);

  console.log("\n==================================================");
  console.log(`  Tests Completed: ${passed + failed}`);
  console.log(`  Passed: ${passed}`);
  console.log(`  Failed: ${failed}`);
  console.log("==================================================\n");

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("BI dashboard parity test crashed:", err);
  process.exit(1);
});
