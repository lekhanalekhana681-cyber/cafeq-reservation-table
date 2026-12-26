/**
 * tests/sql-portfolio.test.ts
 * Executes EVERY SQL file inside /sql/ against an in-process PostgreSQL (PGlite)
 * loaded with Phase 1 schema + 6-month synthetic demo data.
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

async function main() {
  console.log("🧪 Phase 2 SQL Portfolio Verification (PGlite)");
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

  const sqlDir = path.resolve("sql");
  const sqlFiles = fs.readdirSync(sqlDir).filter((f) => f.endsWith(".sql")).sort();

  for (const file of sqlFiles) {
    const content = readSql(path.join("sql", file));
    const results = await db.exec(content);
    const totalRows = results.reduce((sum, r) => sum + (r.rows?.length || 0), 0);
    assert(results.length >= 1 && totalRows > 0, `${file} ran ${results.length} query(ies), returned ${totalRows} total rows`);
  }

  // Print the executive KPI scorecard & top insights
  const kpiRes = await db.query(readSql("sql/06_kpi_verification.sql"));
  console.log("\n📊 Executive KPI Scorecard (sql/06_kpi_verification.sql):");
  console.log(kpiRes.rows[0]);

  const payDropRes = await db.query(`
    SELECT
      CASE WHEN payment_method IN ('online_razorpay', 'upi_razorpay', 'upi_prepay') THEN 'Prepaid (Online / UPI)' ELSE 'Pay at Cafe (Unpaid)' END AS payment_commitment,
      COUNT(*) AS total,
      ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'no_show') / NULLIF(COUNT(*), 0), 2) AS no_show_pct,
      ROUND(100.0 * COUNT(*) FILTER (WHERE status = 'cancelled') / NULLIF(COUNT(*), 0), 2) AS cancel_pct
    FROM public.v_bookings_analytics WHERE is_demo = true GROUP BY 1 ORDER BY no_show_pct DESC;
  `);
  console.log("\n📉 Drop-off by Payment Commitment:");
  console.table(payDropRes.rows);

  const topItemsRes = await db.query(`
    SELECT item_name, clean_category, units_sold, total_revenue
    FROM public.v_menu_item_performance WHERE is_demo = true
    ORDER BY total_revenue DESC LIMIT 5;
  `);
  console.log("\n🏆 Top 5 Menu Items by Revenue:");
  console.table(topItemsRes.rows);

  console.log(`\nResults: ${passed} passed, ${failed} failed.`);
  await db.close();
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error("SQL portfolio test crashed:", err);
  process.exit(1);
});
