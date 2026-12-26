/**
 * Automated Test Suite for CafeQ Phase 1 BI Data Foundation
 * Runs real PostgreSQL migrations in PGlite (in-process WASM Postgres).
 * Verifies:
 *  1. Additive migration runs cleanly without losing pre-existing rows (backfill).
 *  2. menu_categories, menu_items.category_id, menu_items.cost constraints.
 *  3. cafe_tables physical inventory (25 tables across 5 types).
 *  4. Double-booking prevention (exact match, overlap, adjacent allowed, cancelled frees slot).
 *  5. Normalized orders & order_items preserve price & cost AT TIME OF SALE.
 *  6. Automatic booking_status_history records every transition.
 *  7. booking_form_events accepts valid funnel events and blocks invalid ones.
 *  8. is_synthetic separation flag defaults to false and preserves true.
 *  9. Row Level Security enabled on every table + owner/manager/staff RBAC policies.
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

async function expectError(fn: () => Promise<unknown>, expected: string, label: string) {
  try {
    await fn();
    assert(false, `${label} (expected error containing "${expected}")`);
  } catch (err: any) {
    const msg = `${err?.code || ""} ${err?.message || ""}`;
    assert(msg.includes(expected), `${label} → ${msg.trim()}`);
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
  console.log("  Running CafeQ Phase 1 BI Data Foundation Tests");
  console.log("==================================================\n");

  const pg = new PGlite();

  // Base schema mirroring existing live Supabase tables prior to Phase 1
  await pg.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;

    CREATE TABLE public.users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      email text NOT NULL UNIQUE,
      phone text NOT NULL,
      password_hash text NOT NULL,
      role text NOT NULL DEFAULT 'user',
      is_disabled boolean DEFAULT false,
      created_at timestamptz DEFAULT now()
    );

    CREATE TABLE public.customers (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      phone text NOT NULL UNIQUE,
      name text NOT NULL,
      email text,
      visit_count integer NOT NULL DEFAULT 1,
      total_spent integer NOT NULL DEFAULT 0,
      favorite_items jsonb DEFAULT '[]'::jsonb,
      first_visited_at timestamptz DEFAULT now(),
      last_visited_at timestamptz DEFAULT now()
    );

    CREATE TABLE public.tables (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      type varchar NOT NULL,
      min_capacity integer NOT NULL,
      max_capacity integer NOT NULL,
      total_count integer NOT NULL,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );

    CREATE TABLE public.menu_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name varchar NOT NULL UNIQUE,
      category varchar NOT NULL,
      price numeric(10,2) NOT NULL,
      is_veg boolean DEFAULT true,
      is_alcoholic boolean DEFAULT false,
      is_available boolean DEFAULT true
    );

    CREATE TABLE public.bookings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code text NOT NULL UNIQUE,
      date date NOT NULL,
      time text NOT NULL,
      party integer NOT NULL,
      seating text NOT NULL,
      name text NOT NULL,
      phone text NOT NULL,
      notes text,
      dietary text[] DEFAULT '{}',
      occasion text,
      accessibility text[] DEFAULT '{}',
      window_priority boolean DEFAULT false,
      items jsonb DEFAULT '[]'::jsonb NOT NULL,
      total numeric(10,2) NOT NULL DEFAULT 0,
      paid_amount integer DEFAULT 0,
      payment_method text DEFAULT 'pay_on_arrival',
      status text DEFAULT 'confirmed',
      created_at timestamptz DEFAULT now(),
      table_type text DEFAULT 'window',
      has_preorder boolean DEFAULT false,
      estimated_prep_time integer DEFAULT 0,
      food_ready_time text,
      is_peak_hour boolean DEFAULT false,
      deposit_required boolean DEFAULT false,
      deposit_amount integer DEFAULT 0,
      kitchen_load text DEFAULT 'normal',
      customer_email text,
      payment_status text DEFAULT 'pending_cash',
      payment_reference text,
      user_id uuid
    );

    CREATE TABLE public.booking_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
      menu_item_id uuid REFERENCES public.menu_items(id),
      quantity integer NOT NULL,
      notes text
    );

    CREATE TABLE public.events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title text NOT NULL,
      active boolean DEFAULT true
    );

    CREATE TABLE public.cafe_settings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      key text NOT NULL UNIQUE,
      value text NOT NULL
    );

    CREATE TABLE public.receipts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      booking_code text NOT NULL,
      receipt_number text NOT NULL UNIQUE,
      amount numeric(10,2) NOT NULL,
      tax_amount numeric(10,2) NOT NULL DEFAULT 0,
      items jsonb DEFAULT '[]'::jsonb NOT NULL,
      customer_name text NOT NULL,
      customer_phone text NOT NULL,
      created_at timestamptz DEFAULT now()
    );

    INSERT INTO public.tables (type, min_capacity, max_capacity, total_count) VALUES
      ('window', 1, 2, 5), ('booth', 2, 4, 4);

    INSERT INTO public.menu_items (name, category, price, is_veg, is_available) VALUES
      ('Cafe Latte', 'Hot Beverages', 180, true, true),
      ('Classic Fries', 'Starters & Snacks', 120, true, true),
      ('Specialty Matcha', 'Seasonal Specials', 240, true, true);

    INSERT INTO public.customers (phone, name, email, visit_count, total_spent) VALUES
      ('9876543210', 'Aarav Rao', 'aarav@example.com', 1, 300);

    GRANT SELECT, INSERT, UPDATE ON public.bookings, public.receipts TO anon, authenticated;
    GRANT SELECT ON public.cafe_settings, public.menu_items, public.tables TO anon, authenticated;
    GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
  `);

  for (const m of PRE_MIGRATIONS) {
    await pg.exec(fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", m), "utf8"));
  }

  // Insert one pre-existing booking BEFORE Phase 1 migration to test backfill
  const latte = (await pg.query<{ id: string }>("SELECT id FROM public.menu_items WHERE name = 'Cafe Latte'")).rows[0]!;
  await pg.query(
    `INSERT INTO public.bookings (code, date, time, party, seating, name, phone, order_type, table_number, items, total, payment_method, status)
     VALUES ('CQ-LEGACY-1', '2026-12-20', '18:00', 2, 'Window 2-Top', 'Aarav Rao', '9876543210', 'DINE_IN', 'W-01', $1::jsonb, 189, 'pay_on_arrival', 'confirmed')`,
    [JSON.stringify([{ id: latte.id, name: "Cafe Latte", qty: 1, price: 180, fulfillment: "at_table" }])]
  );

  // Run Phase 1 migration
  console.log("Suite 1: Additive Migration & Non-Destructive Backfill");
  const phase1Sql = fs.readFileSync(
    path.join(process.cwd(), "supabase", "migrations", "20261223000000_bi_data_foundation.sql"),
    "utf8"
  );
  await pg.exec(phase1Sql);
  assert(true, "Phase 1 migration executes cleanly");

  // Re-run to verify idempotency
  await pg.exec(phase1Sql);
  assert(true, "Phase 1 migration is idempotent (safe to re-run)");

  const legacyOrder = (await pg.query<any>("SELECT * FROM public.orders WHERE booking_code = 'CQ-LEGACY-1'")).rows[0];
  const legacyItems = (await pg.query<any>("SELECT * FROM public.order_items WHERE order_id = $1", [legacyOrder.id])).rows;
  const legacyHist = (await pg.query<any>("SELECT * FROM public.booking_status_history WHERE booking_code = 'CQ-LEGACY-1'")).rows;
  assert(!!legacyOrder, "Pre-existing booking backfilled into public.orders");
  assert(legacyItems.length === 1 && legacyItems[0].unit_price_paise === 18000, "Pre-existing booking item backfilled with unit_price_paise=18000");
  assert(legacyHist.length >= 1, "Pre-existing booking backfilled into booking_status_history");
  const legacyBooking = (await pg.query<any>("SELECT customer_id, cafe_table_id, is_synthetic FROM public.bookings WHERE code = 'CQ-LEGACY-1'")).rows[0];
  assert(!!legacyBooking.customer_id, "Pre-existing booking auto-linked to customer_id by phone");
  assert(!!legacyBooking.cafe_table_id, "Pre-existing booking auto-linked to cafe_table_id for W-01");
  assert(legacyBooking.is_synthetic === false, "Existing booking defaults is_synthetic = false");

  // Suite 2: Categories, Cost & Physical Tables
  console.log("\nSuite 2: Menu Categories, Cost Constraints & Physical Tables");
  const catCount = Number((await pg.query<any>("SELECT count(*) AS c FROM public.menu_categories")).rows[0].c);
  assert(catCount >= 15, `14 base categories + custom 'Seasonal Specials' category created (${catCount})`);
  const unlinked = Number((await pg.query<any>("SELECT count(*) AS c FROM public.menu_items WHERE category_id IS NULL")).rows[0].c);
  assert(unlinked === 0, "All menu_items automatically linked to menu_categories.id");

  await expectError(
    () => pg.exec("UPDATE public.menu_items SET cost = -10 WHERE name = 'Cafe Latte'"),
    "menu_items_cost_non_negative",
    "Negative menu_items.cost rejected"
  );

  const tblCount = Number((await pg.query<any>("SELECT count(*) AS c FROM public.cafe_tables")).rows[0].c);
  assert(tblCount === 25, `25 physical café tables seeded (${tblCount})`);

  // Suite 3: Double-Booking Prevention
  console.log("\nSuite 3: Double-Booking Prevention");
  // Same exact slot as CQ-LEGACY-1 (W-01, 2026-12-20, 18:00)
  await expectError(
    () =>
      pg.exec(`INSERT INTO public.bookings (code, date, time, party, seating, name, phone, order_type, table_number, items, total, payment_method, status)
               VALUES ('CQ-DUP-1', '2026-12-20', '18:00', 2, 'Window 2-Top', 'Meera K', '9876500001', 'DINE_IN', 'W-01', '[]'::jsonb, 0, 'pay_on_arrival', 'pending')`),
    "already reserved",
    "Exact duplicate active slot on W-01 blocked"
  );

  // Overlapping slot (18:30 overlaps 18:00–19:30)
  await expectError(
    () =>
      pg.exec(`INSERT INTO public.bookings (code, date, time, party, seating, name, phone, order_type, table_number, items, total, payment_method, status)
               VALUES ('CQ-OVL-1', '2026-12-20', '18:30', 2, 'Window 2-Top', 'Meera K', '9876500001', 'DINE_IN', 'W-01', '[]'::jsonb, 0, 'pay_on_arrival', 'pending')`),
    "already reserved",
    "Overlapping time slot (18:30 vs 18:00–19:30) on W-01 blocked"
  );

  // Adjacent non-overlapping slot (19:30 starts right when 18:00+90m ends)
  await pg.exec(`INSERT INTO public.bookings (code, date, time, party, seating, name, phone, order_type, table_number, items, total, payment_method, status)
                 VALUES ('CQ-ADJ-1', '2026-12-20', '19:30', 2, 'Window 2-Top', 'Meera K', '9876500001', 'DINE_IN', 'W-01', '[]'::jsonb, 0, 'pay_on_arrival', 'pending')`);
  assert(true, "Adjacent non-overlapping slot (19:30) on W-01 allowed");

  // Different table at same time (W-02, 18:00)
  await pg.exec(`INSERT INTO public.bookings (code, date, time, party, seating, name, phone, order_type, table_number, items, total, payment_method, status)
                 VALUES ('CQ-DIFF-1', '2026-12-20', '18:00', 2, 'Window 2-Top', 'Rohan S', '9876500002', 'DINE_IN', 'W-02', '[]'::jsonb, 0, 'pay_on_arrival', 'pending')`);
  assert(true, "Same time on different table (W-02) allowed");

  // Cancel CQ-LEGACY-1 -> frees W-01 at 18:00
  await pg.exec("UPDATE public.bookings SET status = 'cancelled', cancellation_reason = 'Changed plan' WHERE code = 'CQ-LEGACY-1'");
  await pg.exec(`INSERT INTO public.bookings (code, date, time, party, seating, name, phone, order_type, table_number, items, total, payment_method, status)
                 VALUES ('CQ-REBOOK-1', '2026-12-20', '18:00', 2, 'Window 2-Top', 'Neha V', '9876500003', 'DINE_IN', 'W-01', '[]'::jsonb, 0, 'pay_on_arrival', 'pending')`);
  assert(true, "Cancelling a booking frees the table slot for rebooking");

  // Suite 4: Price & Cost At Time of Sale + Status History
  console.log("\nSuite 4: Price & Cost Snapshot + Status History");
  await pg.exec("UPDATE public.menu_items SET price = 200, cost = 75 WHERE name = 'Cafe Latte'");
  await pg.query(
    `INSERT INTO public.bookings (code, date, time, party, seating, name, phone, order_type, table_number, items, total, payment_method, status, is_synthetic)
     VALUES ('CQ-SALE-1', '2026-12-21', '11:00', 2, 'Cozy Booth', 'Priya N', '9876500004', 'DINE_IN', 'B-01', $1::jsonb, 420, 'pay_on_arrival', 'pending', true)`,
    [JSON.stringify([{ id: latte.id, name: "Cafe Latte", qty: 2, price: 200, fulfillment: "at_table" }])]
  );

  // Change menu price & cost AFTER the sale
  await pg.exec("UPDATE public.menu_items SET price = 300, cost = 110 WHERE name = 'Cafe Latte'");
  await pg.exec("UPDATE public.bookings SET status = 'confirmed' WHERE code = 'CQ-SALE-1'");
  await pg.exec("UPDATE public.bookings SET status = 'completed' WHERE code = 'CQ-SALE-1'");

  const saleOrder = (await pg.query<any>("SELECT * FROM public.orders WHERE booking_code = 'CQ-SALE-1'")).rows[0];
  const saleItem = (await pg.query<any>("SELECT * FROM public.order_items WHERE order_id = $1", [saleOrder.id])).rows[0];
  assert(saleItem.unit_price_paise === 20000, `unit_price_paise frozen at sale (20000, got ${saleItem.unit_price_paise})`);
  assert(saleItem.unit_cost_paise === 7500, `unit_cost_paise frozen at sale (7500, got ${saleItem.unit_cost_paise})`);
  assert(Number(saleItem.line_total_paise) === 40000, `generated line_total_paise = 40000 (got ${saleItem.line_total_paise})`);
  assert(Number(saleItem.line_cost_paise) === 15000, `generated line_cost_paise = 15000 (got ${saleItem.line_cost_paise})`);
  assert(saleOrder.is_synthetic === true && saleItem.is_synthetic === true, "is_synthetic propagated to orders & order_items");

  const hist = (await pg.query<any>("SELECT old_status, new_status FROM public.booking_status_history WHERE booking_code = 'CQ-SALE-1' ORDER BY changed_at ASC, id ASC")).rows;
  assert(
    hist.length === 3 &&
      hist[0].old_status === null &&
      hist[0].new_status === "pending" &&
      hist[1].old_status === "pending" &&
      hist[1].new_status === "confirmed" &&
      hist[2].old_status === "confirmed" &&
      hist[2].new_status === "completed",
    `booking_status_history logged all 3 transitions (${hist.map((h) => `${h.old_status ?? "NULL"}->${h.new_status}`).join(", ")})`
  );

  // Suite 5: Funnel Events
  console.log("\nSuite 5: Booking Form Events");
  await pg.exec(`INSERT INTO public.booking_form_events (session_id, event_name, order_type, step_number)
                 VALUES ('sess-1', 'form_started', 'DINE_IN', 1), ('sess-1', 'booking_submitted', 'DINE_IN', 4)`);
  assert(true, "Valid funnel events inserted cleanly");

  await expectError(
    () => pg.exec("INSERT INTO public.booking_form_events (session_id, event_name) VALUES ('sess-2', 'bogus_event')"),
    "23514",
    "Invalid funnel event_name rejected by CHECK constraint"
  );

  // Suite 6: RLS & Role Checks
  console.log("\nSuite 6: Row Level Security (RLS) on Every Table & Role Policies");
  const tablesWithoutRls = (
    await pg.query<any>(
      `SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`
    )
  ).rows;
  assert(
    tablesWithoutRls.length === 0,
    `RLS enabled on 100% of public tables (missing: ${tablesWithoutRls.map((t) => t.relname).join(", ") || "none"})`
  );

  // Anon can log funnel events and read catalog, NOT read orders or edit menu_items
  await pg.exec("SET ROLE anon");
  await pg.exec("INSERT INTO public.booking_form_events (session_id, event_name) VALUES ('anon-s1', 'form_started')");
  const anonCat = (await pg.query<any>("SELECT count(*) AS c FROM public.menu_categories")).rows[0];
  assert(Number(anonCat.c) >= 15, "anon can read active menu_categories");
  await expectError(() => pg.query("SELECT * FROM public.orders"), "42501", "anon denied SELECT on public.orders");
  await expectError(() => pg.query("SELECT * FROM public.booking_form_events"), "42501", "anon denied SELECT on public.booking_form_events");
  await pg.exec("RESET ROLE");

  // Staff role (via JWT claim) can read orders, CANNOT update menu_items (RLS filters it to 0 rows)
  await pg.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claims', '{"app_metadata":{"role":"staff"}}', false);`);
  const staffOrders = (await pg.query<any>("SELECT count(*) AS c FROM public.orders")).rows[0];
  assert(Number(staffOrders.c) >= 1, "staff role can SELECT public.orders");
  const staffUpdate = await pg.query("UPDATE public.menu_items SET price = 999 WHERE name = 'Cafe Latte' RETURNING price");
  assert(staffUpdate.rows.length === 0, "staff role blocked by RLS from updating public.menu_items (0 rows affected)");
  await pg.exec("RESET ROLE");

  // Manager role can update menu_items
  await pg.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claims', '{"app_metadata":{"role":"manager"}}', false);`);
  const mgrUpdate = await pg.query("UPDATE public.menu_items SET price = 310 WHERE name = 'Cafe Latte' RETURNING price");
  assert(mgrUpdate.rows.length === 1 && Number((mgrUpdate.rows[0] as any).price) === 310, "manager role allowed UPDATE on public.menu_items (price=310)");
  await pg.exec("RESET ROLE");

  // Owner role inherits manager + staff permissions
  await pg.exec(`SET ROLE authenticated; SELECT set_config('request.jwt.claims', '{"app_metadata":{"role":"owner"}}', false);`);
  const ownerOrders = (await pg.query<any>("SELECT count(*) AS c FROM public.orders")).rows[0];
  const ownerUpdate = await pg.query("UPDATE public.menu_items SET price = 320 WHERE name = 'Cafe Latte' RETURNING price");
  assert(Number(ownerOrders.c) >= 1 && ownerUpdate.rows.length === 1, "owner role inherits staff read & manager write permissions");
  await pg.exec("RESET ROLE");

  console.log("\n==================================================");
  console.log(`  Tests Completed: ${passed + failed}`);
  console.log(`  Passed: ${passed}`);
  console.log(`  Failed: ${failed}`);
  console.log("==================================================\n");

  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Test suite crashed:", err);
  process.exit(1);
});
