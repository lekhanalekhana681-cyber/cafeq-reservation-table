/**
 * Automated Test Suite for CafeQ Phase 2 Analytics Views, 6-Month Seed & /sql Queries
 * Runs real PostgreSQL inside PGlite, loads Phase 1 + Phase 2 migrations + the full
 * generated 6-month synthetic seed, verifies real vs synthetic separation, revenue
 * exclusion rules, reconciles totals, and executes every query in /sql/*.sql!
 */
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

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
  console.log("  Running CafeQ Phase 2 Analytics & SQL Tests");
  console.log("==================================================\n");

  const pg = new PGlite();
  await pg.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, email text NOT NULL UNIQUE,
      phone text NOT NULL, password_hash text NOT NULL, role text NOT NULL DEFAULT 'user', is_disabled boolean DEFAULT false, created_at timestamptz DEFAULT now());
    CREATE TABLE public.customers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), phone text NOT NULL UNIQUE, name text NOT NULL, email text,
      visit_count integer NOT NULL DEFAULT 1, total_spent integer NOT NULL DEFAULT 0, favorite_items jsonb DEFAULT '[]'::jsonb,
      first_visited_at timestamptz DEFAULT now(), last_visited_at timestamptz DEFAULT now());
    CREATE TABLE public.tables (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type varchar NOT NULL, min_capacity integer NOT NULL, max_capacity integer NOT NULL,
      total_count integer NOT NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
    CREATE TABLE public.menu_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar NOT NULL UNIQUE, category varchar NOT NULL, price numeric(10,2) NOT NULL,
      is_veg boolean DEFAULT true, is_alcoholic boolean DEFAULT false, is_available boolean DEFAULT true, prep_time_minutes integer DEFAULT 5);
    CREATE TABLE public.bookings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE, date date NOT NULL, time text NOT NULL, party integer NOT NULL,
      seating text NOT NULL, name text NOT NULL, phone text NOT NULL, notes text, dietary text[] DEFAULT '{}', occasion text,
      accessibility text[] DEFAULT '{}', window_priority boolean DEFAULT false, items jsonb DEFAULT '[]'::jsonb NOT NULL,
      total numeric(10,2) NOT NULL DEFAULT 0, paid_amount integer DEFAULT 0, payment_method text DEFAULT 'pay_on_arrival',
      status text DEFAULT 'confirmed', created_at timestamptz DEFAULT now(), table_type text DEFAULT 'window', has_preorder boolean DEFAULT false,
      estimated_prep_time integer DEFAULT 0, food_ready_time text, is_peak_hour boolean DEFAULT false, deposit_required boolean DEFAULT false,
      deposit_amount integer DEFAULT 0, kitchen_load text DEFAULT 'normal', customer_email text, payment_status text DEFAULT 'pending_cash',
      payment_reference text, user_id uuid);
    CREATE TABLE public.booking_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
      menu_item_id uuid REFERENCES public.menu_items(id), quantity integer NOT NULL, notes text);
    CREATE TABLE public.events (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), title text NOT NULL, active boolean DEFAULT true);
    CREATE TABLE public.cafe_settings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), key text NOT NULL UNIQUE, value text NOT NULL);
    CREATE TABLE public.receipts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), booking_code text NOT NULL, receipt_number text NOT NULL UNIQUE,
      amount numeric(10,2) NOT NULL, tax_amount numeric(10,2) NOT NULL DEFAULT 0, items jsonb DEFAULT '[]'::jsonb NOT NULL,
      customer_name text NOT NULL, customer_phone text NOT NULL, created_at timestamptz DEFAULT now());
    GRANT SELECT, INSERT, UPDATE ON public.bookings, public.receipts TO anon, authenticated;
    GRANT SELECT ON public.cafe_settings, public.menu_items, public.tables TO anon, authenticated;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  `);

  for (const m of PRE_MIGRATIONS) {
    await pg.exec(fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", m), "utf8"));
  }
  await pg.exec(fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", "20261223000000_bi_data_foundation.sql"), "utf8"));
  await pg.exec(fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", "20261224000000_bi_analytics_views.sql"), "utf8"));
  assert(true, "Phase 2 analytics views migration executes cleanly");

  // Insert 1 REAL booking + 1 REAL cancelled booking to verify real vs synthetic separation & exclusion
  await pg.exec(`
    INSERT INTO public.customers (phone, name, email, visit_count, total_spent, is_synthetic)
    VALUES ('9988776655', 'Real Customer', 'real@example.com', 1, 525, false);
    INSERT INTO public.bookings (code, date, time, party, seating, name, phone, order_type, table_number, items, total, total_amount_paise, payment_method, status, is_synthetic)
    VALUES
      ('CQ-REAL-1', '2026-12-20', '13:00', 2, 'Cozy Booth', 'Real Customer', '9988776655', 'DINE_IN', 'B-02', '[]'::jsonb, 525, 52500, 'pay_on_arrival', 'pending', false),
      ('CQ-REAL-CANC', '2026-12-20', '15:00', 2, 'Cozy Booth', 'Real Customer', '9988776655', 'DINE_IN', 'B-02', '[]'::jsonb, 999, 99900, 'pay_on_arrival', 'pending', false);
    UPDATE public.bookings SET status = 'confirmed' WHERE code = 'CQ-REAL-1';
    UPDATE public.bookings SET status = 'completed' WHERE code = 'CQ-REAL-1';
    UPDATE public.bookings SET status = 'cancelled' WHERE code = 'CQ-REAL-CANC';
  `);

  console.log("Suite 1: Loading 6-Month Synthetic Seed (Idempotency Check)");
  const seedSql = fs.readFileSync(path.join(process.cwd(), "supabase", "seed_synthetic_bi.sql"), "utf8");
  await pg.exec(seedSql);
  assert(true, "6-month synthetic seed loaded cleanly (zero double-booking conflicts)");

  // Re-run synthetic seed once to prove idempotency
  const countBefore = Number((await pg.query<any>("SELECT count(*) AS c FROM public.bookings WHERE is_synthetic = true")).rows[0].c);
  await pg.exec(seedSql);
  const countAfter = Number((await pg.query<any>("SELECT count(*) AS c FROM public.bookings WHERE is_synthetic = true")).rows[0].c);
  assert(countBefore === countAfter && countBefore > 2000, `Synthetic seed is 100% idempotent (${countAfter} bookings)`);

  console.log("\nSuite 2: Real vs Synthetic Separation & Revenue Exclusion Rules");
  const realRev = (await pg.query<any>("SELECT sum(revenue_inr) AS rev, count(*) AS cnt FROM public.vw_bi_bookings_fact WHERE is_synthetic = false")).rows[0];
  assert(Number(realRev.rev) === 525 && Number(realRev.cnt) === 2, `Real data isolated: 2 bookings, realized rev = ₹${realRev.rev} (cancelled ₹999 excluded!)`);

  const badRev = Number((await pg.query<any>("SELECT count(*) AS c FROM public.vw_bi_bookings_fact WHERE is_synthetic = true AND booking_status NOT IN ('completed','billed') AND revenue_inr <> 0")).rows[0].c);
  assert(badRev === 0, "Zero revenue counted from cancelled/no_show/pending/expired/confirmed bookings");

  const missingCosts = Number((await pg.query<any>("SELECT count(*) AS c FROM public.menu_items WHERE cost IS NULL")).rows[0].c);
  const estCount = Number((await pg.query<any>("SELECT count(*) AS c FROM public.menu_items WHERE cost_is_estimated = true")).rows[0].c);
  assert(missingCosts === 0 && estCount === 84, `All 84 menu items have editable cost marked cost_is_estimated=true (missing: ${missingCosts}, est: ${estCount})`);

  const menuCheck = (await pg.query<any>("SELECT count(*) AS c FROM public.vw_bi_dim_menu_costs WHERE cost_basis = 'synthetic_estimate'")).rows[0];
  assert(Number(menuCheck.c) === 84, "vw_bi_dim_menu_costs labels all 84 costs as 'synthetic_estimate'");

  console.log("\nSuite 3: Executing All 10 Portfolio SQL Queries in /sql/");
  const sqlDir = path.join(process.cwd(), "sql");
  const sqlFiles = fs.readdirSync(sqlDir).filter((f) => f.endsWith(".sql")).sort();
  assert(sqlFiles.length === 10, `Found 10 SQL portfolio files (${sqlFiles.length})`);

  for (const f of sqlFiles) {
    const content = fs.readFileSync(path.join(sqlDir, f), "utf8");
    // Strip single-line comments BEFORE splitting on ';' so semicolons in prose comments don't break parsing
    const withoutComments = content.replace(/--.*$/gm, "");
    const statements = withoutComments
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    let ok = true;
    for (const stmt of statements) {
      try {
        await pg.query(stmt);
      } catch (err: any) {
        ok = false;
        console.error(`    SQL error in ${f}:`, err?.message);
      }
    }
    assert(ok, `Executed /sql/${f} cleanly (${statements.length} stmt)`);
  }

  console.log("\nSuite 4: Key Reconciliation & Business Insight Spot-Check");
  const kpi = (await pg.query<any>(fs.readFileSync(path.join(sqlDir, "01_revenue_overview_and_kpis.sql"), "utf8"))).rows[0];
  console.log("   Headline KPI (synthetic, IST):", JSON.stringify(kpi));
  assert(Number(kpi.realized_revenue_inr) > 1_000_000, `Realized 6m revenue > ₹10L (₹${kpi.realized_revenue_inr})`);
  assert(Number(kpi.estimated_gross_margin_pct) >= 55 && Number(kpi.estimated_gross_margin_pct) <= 80, `Realistic café gross margin % (${kpi.estimated_gross_margin_pct}%)`);

  const unlinkedOrders = Number((await pg.query<any>("SELECT count(*) AS c FROM public.bookings b LEFT JOIN public.orders o ON o.booking_id = b.id WHERE o.id IS NULL")).rows[0].c);
  assert(unlinkedOrders === 0, "Reconciliation: 0 bookings missing synced row in public.orders");

  const mismatches = Number((await pg.query<any>("SELECT count(*) AS c FROM public.bookings b JOIN public.orders o ON o.booking_id = b.id WHERE abs(coalesce(b.total_amount_paise, round(b.total*100)::bigint) - o.total_paise) > 100")).rows[0].c);
  assert(mismatches === 0, "Reconciliation: 0 total mismatches > ₹1 between bookings and orders");

  // Print top 3 monthly growth rows & RFM segments for report verification
  const monthlyRows = (await pg.query<any>("SELECT year_month, completed_bookings, revenue_inr, mom_revenue_growth_pct FROM public.vw_bi_monthly_growth WHERE is_synthetic = true ORDER BY month_start_ist")).rows;
  console.log("\n   Monthly Growth (IST, Synthetic):");
  for (const r of monthlyRows) {
    console.log(`     ${r.year_month}: ${r.completed_bookings} orders | ₹${r.revenue_inr} | MoM: ${r.mom_revenue_growth_pct ?? "n/a"}%`);
  }

  const rfmRows = (await pg.query<any>("SELECT rfm_segment, count(*)::int AS cnt, round(sum(monetary_inr),2) AS rev FROM public.vw_bi_customer_rfm WHERE is_synthetic = true GROUP BY rfm_segment ORDER BY rev DESC")).rows;
  console.log("\n   RFM Segments (Synthetic):");
  for (const r of rfmRows) {
    console.log(`     ${r.rfm_segment}: ${r.cnt} customers | ₹${r.rev}`);
  }

  // Verify CSV exports exist
  const csvFiles = fs.readdirSync(path.join(process.cwd(), "analytics", "data")).filter((f) => f.endsWith(".csv"));
  assert(csvFiles.length === 6, `All 6 Excel/Power BI CSV files exported (${csvFiles.join(", ")})`);

  console.log("\n==================================================");
  console.log(`  Tests Completed: ${passed + failed}`);
  console.log(`  Passed: ${passed}`);
  console.log(`  Failed: ${failed}`);
  console.log("==================================================\n");

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Phase 2 test suite crashed:", err);
  process.exit(1);
});
