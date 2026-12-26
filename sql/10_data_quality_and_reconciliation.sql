-- ==============================================================================
-- 10_data_quality_and_reconciliation.sql
-- Business Question: Is our analytics warehouse clean, reconciled, and ready
--   for Power BI & executive reporting?
-- SQL Skills: LEFT JOIN, HAVING, CASE audit checks
-- ==============================================================================

-- Check 1: Count real vs synthetic rows (verifies clean separation)
SELECT
  'bookings' AS table_name,
  count(*) FILTER (WHERE NOT is_synthetic) AS real_rows,
  count(*) FILTER (WHERE is_synthetic) AS synthetic_rows
FROM public.bookings
UNION ALL
SELECT 'orders', count(*) FILTER (WHERE NOT is_synthetic), count(*) FILTER (WHERE is_synthetic) FROM public.orders
UNION ALL
SELECT 'order_items', count(*) FILTER (WHERE NOT is_synthetic), count(*) FILTER (WHERE is_synthetic) FROM public.order_items
UNION ALL
SELECT 'customers', count(*) FILTER (WHERE NOT is_synthetic), count(*) FILTER (WHERE is_synthetic) FROM public.customers
UNION ALL
SELECT 'booking_form_events', count(*) FILTER (WHERE NOT is_synthetic), count(*) FILTER (WHERE is_synthetic) FROM public.booking_form_events;

-- Check 2: Bookings missing a synced row in public.orders (should return 0 rows)
SELECT b.code, b.status, b.created_at
FROM public.bookings b
LEFT JOIN public.orders o ON o.booking_id = b.id
WHERE o.id IS NULL;

-- Check 3: Order total mismatch > ₹1 between bookings and orders (should return 0 rows)
SELECT
  b.code,
  b.total_amount_paise AS booking_paise,
  o.total_paise AS order_paise,
  (b.total_amount_paise - o.total_paise) AS diff_paise
FROM public.bookings b
JOIN public.orders o ON o.booking_id = b.id
WHERE abs(coalesce(b.total_amount_paise, round(b.total * 100)::bigint) - o.total_paise) > 100;

-- Check 4: Menu items missing estimated/actual COGS (should return 0 after Phase 2 seed)
SELECT m.name, m.category, m.price, m.cost, m.cost_is_estimated
FROM public.menu_items m
WHERE m.cost IS NULL;
