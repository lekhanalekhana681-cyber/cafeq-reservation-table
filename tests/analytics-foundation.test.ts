/**
 * tests/analytics-foundation.test.ts
 * Verifies Phase 1 migration, SQL views, booking_status_history trigger,
 * synthetic 6-month demo seed idempotency, real vs demo separation, and
 * computeCafeAnalytics() parity with PostgreSQL views using in-process PGlite.
 */

import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { computeCafeAnalytics } from "../src/lib/analytics.functions";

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

async function main() {
  console.log("🧪 Phase 1 Analytics Foundation Verification (PGlite)");
  const db = new PGlite();

  // Minimal Supabase role & schema bootstrap matching tests/preorder-payments.test.ts
  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
    CREATE OR REPLACE FUNCTION public.uuid_generate_v4() RETURNS uuid LANGUAGE sql AS $$ SELECT gen_random_uuid(); $$;
  `);

  const readSql = (rel: string) => fs.readFileSync(path.resolve(rel), "utf8");

  // Run base migrations + menu seed + our Phase 1 migration
  const migrations = [
    "supabase/migrations/20260825144946_0344019e-58c1-4679-81c1-380749803340.sql",
    "supabase/migrations/20260825145027_26dca0ed-bbb8-4dc3-a046-f785bc53ab97.sql",
    "supabase/migrations/20260825145100_extended_booking_features.sql",
    "supabase/migrations/20260825145200_analytics_and_customer_data.sql",
    "supabase/migrations/20260930123000_create_users_table.sql",
    "supabase/migrations/20261016140000_create_payments_and_notifications.sql",
    "supabase/migrations/20261025000000_ensure_menu_items_stock_availability.sql",
    "supabase/migrations/20261026000000_fix_user_auth_and_booking_rls.sql",
    "supabase/migrations/20261026120000_add_order_type_and_delivery_fields.sql",
    "supabase/migrations/20261028000000_enforce_order_type_rules.sql",
    "supabase/migrations/20261029000000_per_item_kitchen_status.sql",
    "supabase/migrations/20261030000000_preorder_payments.sql",
    "supabase/migrations/20261031000000_order_status_flow.sql",
    "supabase/migrations/20261101000000_billed_status.sql",
    "supabase/migrations/20261102000000_online_payment_methods.sql",
    "supabase/migrations/20261104000000_upi_qr_backup.sql",
    "supabase/migrations/20261105000000_parcel_charge_and_upi_verify.sql",
    "supabase/migrations/20261107000000_pay_at_cafe_and_gst.sql",
  ];

  // Create minimal menu_items table before seed_menu.sql if not created by skipped 20260922
  await db.exec(`
    CREATE TABLE IF NOT EXISTS public.menu_items (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name varchar NOT NULL,
      category varchar NOT NULL,
      price numeric(10,2) NOT NULL,
      description text,
      is_veg boolean DEFAULT true,
      is_alcoholic boolean DEFAULT false,
      is_available boolean DEFAULT true,
      tag varchar,
      image_url varchar,
      prep_time_minutes integer DEFAULT 5,
      created_at timestamptz DEFAULT now(),
      updated_at timestamptz DEFAULT now()
    );
  `);

  for (const m of migrations) {
    if (!fs.existsSync(path.resolve(m))) continue;
    await db.exec(readSql(m));
    if (m.includes("20261026000000")) {
      // Older migration 20260930 created users without username/is_disabled
      await db.exec(`
        ALTER TABLE public.users
          ADD COLUMN IF NOT EXISTS username text,
          ADD COLUMN IF NOT EXISTS is_disabled boolean DEFAULT false;
      `);
    }
  }
  await db.exec(readSql("supabase/seed_menu.sql"));

  // Apply Phase 1 migration
  await db.exec(readSql("supabase/migrations/20261224000000_analytics_foundation.sql"));
  assert(true, "Phase 1 migration executes cleanly on PostgreSQL");

  // Re-run Phase 1 migration to verify idempotency
  await db.exec(readSql("supabase/migrations/20261224000000_analytics_foundation.sql"));
  assert(true, "Phase 1 migration is idempotent (re-runs safely)");

  // Insert 1 real booking before demo seed
  await db.exec(`
    INSERT INTO public.bookings (
      code, date, time, party, seating, table_type, table_number, order_type,
      name, phone, customer_name, customer_phone, items, total, payment_method, status
    ) VALUES (
      'REAL-0001', '2026-12-20', '10:00', 2, 'Window 2-Top', 'window', 'T-01', 'DINE_IN',
      'Real Guest', '+91 90000 12345', 'Real Guest', '+91 90000 12345',
      '[{"id":"cappuccino","name":"Cappuccino","category":"Hot Beverages","isVeg":true,"qty":2,"price":149,"status":"SERVED"}]'::jsonb,
      312.90, 'pay_on_arrival', 'completed'
    );
  `);

  // Apply synthetic demo seed TWICE to verify idempotency and non-interference with REAL-0001
  const demoSeedSql = readSql("supabase/seed_demo_analytics.sql");
  await db.exec(demoSeedSql);
  const firstCount = await db.query<{ cnt: string }>("SELECT count(*)::text AS cnt FROM public.bookings WHERE is_demo = true");
  await db.exec(demoSeedSql);
  const secondCount = await db.query<{ cnt: string }>("SELECT count(*)::text AS cnt FROM public.bookings WHERE is_demo = true");

  assert(Number(firstCount.rows[0]?.cnt) > 1000, `Demo seed inserted >1000 bookings (${firstCount.rows[0]?.cnt})`);
  assert(firstCount.rows[0]?.cnt === secondCount.rows[0]?.cnt, "Demo seed is 100% idempotent (no duplicates on re-run)");

  // Check real vs demo separation
  const realRows = await db.query<{ cnt: string }>("SELECT count(*)::text AS cnt FROM public.bookings WHERE is_demo = false");
  assert(Number(realRows.rows[0]?.cnt) === 1, "Real booking REAL-0001 stays completely untouched (is_demo = false)");

  // Verify booking_status_history trigger captured entries
  const histRows = await db.query<{ cnt: string }>("SELECT count(*)::text AS cnt FROM public.booking_status_history");
  assert(Number(histRows.rows[0]?.cnt) > 1000, `booking_status_history auto-recorded ${histRows.rows[0]?.cnt} events`);

  // Verify all 5 analytics views query cleanly
  const daily = await db.query<{ net_revenue: string; total_bookings: string }>(
    "SELECT count(*)::text AS total_bookings, sum(net_revenue)::text AS net_revenue FROM public.v_daily_booking_metrics WHERE is_demo = true"
  );
  const flatItems = await db.query<{ cnt: string; rev: string }>(
    "SELECT count(*)::text AS cnt, sum(line_revenue)::text AS rev FROM public.v_order_items_flat WHERE is_demo = true"
  );
  const menuPerf = await db.query<{ clean_category: string; rev: string }>(
    "SELECT clean_category, sum(total_revenue)::text AS rev FROM public.v_menu_item_performance WHERE is_demo = true GROUP BY clean_category ORDER BY sum(total_revenue) DESC"
  );
  const rfm = await db.query<{ rfm_segment: string; cnt: string }>(
    "SELECT rfm_segment, count(*)::text AS cnt FROM public.v_customer_rfm WHERE is_demo = true GROUP BY rfm_segment ORDER BY count(*) DESC"
  );

  assert(Number(daily.rows[0]?.total_bookings) >= 175, `v_daily_booking_metrics covers ~180 days (${daily.rows[0]?.total_bookings} days)`);
  assert(Number(flatItems.rows[0]?.cnt) > 2000, `v_order_items_flat flattened ${flatItems.rows[0]?.cnt} line items`);
  assert(menuPerf.rows.length === 10, `menu_category_map collapsed 14 raw categories into 10 clean categories (${menuPerf.rows.length})`);
  assert(rfm.rows.length >= 3, `v_customer_rfm produced ${rfm.rows.length} customer segments`);

  // Verify TS computeCafeAnalytics() matches SQL view totals EXACTLY (KPI parity!)
  const demoDbRows = await db.query<any>("SELECT * FROM public.bookings WHERE is_demo = true");
  const tsMetrics = computeCafeAnalytics(
    demoDbRows.rows.map((d) => ({
      code: d.code,
      date: typeof d.date === "string" ? d.date : new Date(d.date).toISOString().slice(0, 10),
      time: d.time,
      party: d.party,
      seating: d.seating,
      tableType: d.table_type,
      hasPreorder: d.has_preorder,
      estimatedPrepTime: d.estimated_prep_time,
      isPeakHour: d.is_peak_hour,
      depositRequired: d.deposit_required,
      depositAmount: d.deposit_amount,
      kitchenLoad: d.kitchen_load,
      name: d.name,
      phone: d.phone,
      dietary: d.dietary || [],
      accessibility: d.accessibility || [],
      windowPriority: d.window_priority,
      items: d.items || [],
      total: Number(d.total),
      paymentMethod: d.payment_method,
      paymentStatus: d.payment_status,
      status: d.status,
      kitchenStatus: d.kitchen_status,
      orderType: d.order_type,
      deliveryFee: Number(d.delivery_fee || 0),
      packagingCharge: Number(d.packaging_charge || 0),
      isDemo: d.is_demo,
    })),
    "demo"
  );

  const sqlNetRev = Number(daily.rows[0]?.net_revenue || 0);
  const diff = Math.abs(tsMetrics.totalRevenue - sqlNetRev);
  assert(diff < 0.05, `KPI parity: TS net revenue (₹${tsMetrics.totalRevenue}) matches SQL view (₹${sqlNetRev})`);

  // Verify deleting demo data leaves real data untouched
  await db.exec("DELETE FROM public.bookings WHERE is_demo = true;");
  const afterDeleteReal = await db.query<{ cnt: string }>("SELECT count(*)::text AS cnt FROM public.bookings WHERE is_demo = false");
  assert(Number(afterDeleteReal.rows[0]?.cnt) === 1, "Deleting demo rows leaves real customer data 100% intact");

  console.log("\n📊 Sample Demo KPIs from SQL:");
  console.log(`   Total demo days:   ${daily.rows[0]?.total_bookings}`);
  console.log(`   Net revenue:       ₹${sqlNetRev.toFixed(2)}`);
  console.log(`   Valid orders:      ${tsMetrics.validOrders} / ${tsMetrics.totalBookings}`);
  console.log(`   Avg order value:   ₹${tsMetrics.avgOrderValue}`);
  console.log(`   Repeat rate:       ${tsMetrics.repeatRatePct}%`);
  console.log(`   Cancel / No-show:  ${tsMetrics.cancellationRatePct}% / ${tsMetrics.noShowRatePct}%`);
  console.log("   RFM Segments:", rfm.rows.map((r) => `${r.rfm_segment}=${r.cnt}`).join(", "));
  console.log(`\nResults: ${passed} passed, ${failed} failed.`);

  await db.close();
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Test crashed:", err);
  process.exit(1);
});
