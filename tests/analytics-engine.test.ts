/**
 * tests/analytics-engine.test.ts
 * Verifies Phase 3 analytics-engine.ts KPI parity against PostgreSQL (PGlite),
 * filter correctness, small-sample "Not enough data" guard, and Excel-safe CSV escaping.
 */

import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import {
  buildCsvString,
  buildDashboardDataset,
  escapeCsvCell,
  type AnalyticsBooking,
} from "../src/lib/analytics-engine";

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
  console.log("🧪 Phase 3 Analytics Engine & KPI Parity Test");

  // 1. Test Excel CSV formula-injection guard & UTF-8 BOM
  assert(escapeCsvCell("=SUM(A1:A2)") === `"'=SUM(A1:A2)"`, "CSV guards formula starting with '='");
  assert(escapeCsvCell("+91 9812345678") === `"+91 9812345678"`, "CSV keeps +91 phone clean");
  const csv = buildCsvString(["Item", "Price"], [["Cafe Latte", "₹159"]]);
  assert(csv.startsWith("\uFEFF"), "CSV includes UTF-8 BOM for Excel ₹ symbol support");

  // 2. Test "Not enough data" small-sample insight guard
  const tiny: AnalyticsBooking[] = Array.from({ length: 5 }, (_, i) => ({
    code: `T-${i}`,
    date: "2026-12-20",
    time: "09:00",
    party: 2,
    seating: "Window 2-Top",
    tableType: "window",
    hasPreorder: true,
    estimatedPrepTime: 5,
    isPeakHour: true,
    depositRequired: false,
    depositAmount: 0,
    kitchenLoad: "normal",
    name: "Test",
    phone: "+91 99999 00001",
    dietary: [],
    accessibility: [],
    windowPriority: false,
    items: [],
    total: 200,
    paymentMethod: "upi_prepay",
    paymentStatus: "paid",
    status: "billed",
    kitchenStatus: "completed",
    orderType: "DINE_IN",
    deliveryFee: 0,
    packagingCharge: 0,
    isDemo: false,
  }));
  const tinyDs = buildDashboardDataset(tiny, {
    dateRange: "all",
    orderType: "all",
    status: "all",
    category: "all",
    scope: "all",
  });
  assert(
    tinyDs.insights.length === 1 && tinyDs.insights[0]!.title.includes("Not enough data"),
    'Small sample (<20) triggers honest "Not enough data" insight'
  );

  // 3. Verify EXACT KPI parity with PostgreSQL sql/06_kpi_verification.sql
  const db = new PGlite();
  const readSql = (rel: string) => fs.readFileSync(path.resolve(rel), "utf8");

  await db.exec(`
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN;
    CREATE OR REPLACE FUNCTION public.uuid_generate_v4() RETURNS uuid LANGUAGE sql AS $$ SELECT gen_random_uuid(); $$;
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
    "supabase/migrations/20261224000000_analytics_foundation.sql",
  ];
  for (const m of migrations) {
    await db.exec(readSql(m));
    if (m.includes("20261026000000")) {
      await db.exec(`
        ALTER TABLE public.users
          ADD COLUMN IF NOT EXISTS username text,
          ADD COLUMN IF NOT EXISTS is_disabled boolean DEFAULT false;
      `);
    }
  }
  await db.exec(readSql("supabase/seed_menu.sql"));
  await db.exec(readSql("supabase/seed_demo_analytics.sql"));

  const sqlScorecard = (await db.query<any>(readSql("sql/06_kpi_verification.sql"))).rows[0];
  const rawRows = (await db.query<any>("SELECT * FROM public.bookings WHERE is_demo = true")).rows;

  const bookings: AnalyticsBooking[] = rawRows.map((d) => ({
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
    customerEmail: d.customer_email || undefined,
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
    cancellationReason: d.cancellation_reason || null,
    isDemo: d.is_demo,
  }));

  const ds = buildDashboardDataset(bookings, {
    dateRange: "all",
    orderType: "all",
    status: "all",
    category: "all",
    scope: "demo",
  });

  assert(ds.kpis.totalBookings === Number(sqlScorecard.total_bookings), `totalBookings parity (${ds.kpis.totalBookings})`);
  assert(ds.kpis.validOrders === Number(sqlScorecard.valid_orders), `validOrders parity (${ds.kpis.validOrders})`);
  assert(Math.abs(ds.kpis.netRevenue - Number(sqlScorecard.net_revenue_inr)) < 0.05, `netRevenue parity (₹${ds.kpis.netRevenue})`);
  assert(Math.abs(ds.kpis.avgOrderValue - Number(sqlScorecard.avg_order_value_inr)) < 0.05, `AOV parity (₹${ds.kpis.avgOrderValue})`);
  assert(ds.kpis.uniqueCustomers === Number(sqlScorecard.unique_customers), `uniqueCustomers parity (${ds.kpis.uniqueCustomers})`);
  assert(ds.kpis.repeatCustomers === Number(sqlScorecard.repeat_customers), `repeatCustomers parity (${ds.kpis.repeatCustomers})`);
  assert(Math.abs(ds.kpis.estLostRevenue - Number(sqlScorecard.est_lost_revenue_inr)) < 0.05, `lostRevenue parity (₹${ds.kpis.estLostRevenue})`);
  assert(ds.categories.length === 10, `categories collapsed to 10 clean groups (${ds.categories.length})`);
  assert(ds.insights.length >= 4, `generated ${ds.insights.length} actionable rule-based insights`);

  // Filter sanity check
  const takeawayOnly = buildDashboardDataset(bookings, {
    dateRange: "30d",
    orderType: "TAKEAWAY",
    status: "all",
    category: "all",
    scope: "demo",
  });
  assert(takeawayOnly.kpis.totalBookings > 0 && takeawayOnly.kpis.totalBookings < ds.kpis.totalBookings, "30d + TAKEAWAY filter narrows dataset cleanly");

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  await db.close();
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("Engine test crashed:", err);
  process.exit(1);
});
