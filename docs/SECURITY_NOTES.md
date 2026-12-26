# Security Notes & Testing Environment (Phase 1)

This document records what Phase 1 fixed, which temporary development trade-offs remain, and how **PGlite** compares to a live **Supabase PostgreSQL** project.

---

## 1. What Phase 1 Hardened
- **Row Level Security (RLS) enabled on every table** (including `tables`, `menu_items`, `booking_items`, `menu_categories`, `cafe_tables`, `orders`, `order_items`, `booking_status_history`, and `booking_form_events`).
- **Role-based helper functions** (`bi_current_role`, `bi_has_role`, `bi_is_owner`, `bi_is_manager_or_above`, `bi_is_staff_or_above`) supporting `owner`, `manager`, and `staff`, while preserving backward compatibility with legacy `admin` and `kitchen` role values.
- **Double-booking prevention** via a partial unique index (`uniq_bookings_active_table_slot`) and overlap-checking trigger (`trg_z_bi_prevent_double_booking`).
- **Historical revenue integrity**: `order_items` snapshots `unit_price_paise` and `unit_cost_paise` at time of sale so future menu edits never rewrite past financials.
- **Automatic audit trail**: `booking_status_history` records every status transition via trigger.
- **Environment template cleanup**: Removed `VITE_`-prefixed secrets and hardcoded sample passwords from `.env.example`, and removed the plaintext admin credential hint from `/admin/login`.
- **No `service_role` key in frontend code**: `SUPABASE_SERVICE_ROLE_KEY` remains strictly inside `/api` serverless functions.

---

## 2. Known Remaining Risks (NOT Production-Secure Yet)

> [!WARNING]
> Because Phase 1 intentionally preserves the existing login flow for development compatibility, **do not treat the legacy authentication layer as production-secure**.

| # | Risk | Where | Recommended Fix (Before Production) |
|---|---|---|---|
| 1 | Custom browser-side auth using `localStorage` and a non-cryptographic signature (`simpleSignature`) with a hardcoded fallback secret | `src/lib/auth.ts` | Migrate login/signup to **Supabase Auth** so Postgres receives a real cryptographically signed JWT and `auth.uid()` |
| 2 | Legacy open RLS policies (`USING (true)` for `anon`) kept temporarily so existing screens still load without Supabase Auth | `users`, `bookings`, `customers`, `receipts`, `notification_logs`, `notification_preferences` | Drop those `anon` policies once Supabase Auth is enabled and restrict reads to owning customer (`user_id = auth.uid()`) or `bi_is_staff_or_above()` |
| 3 | Fallback WiFi password exposed to client bundle | `vite.config.ts` (`envPrefix`), `src/config/wifi.ts` | Move guest WiFi display strictly behind `/api/wifi` (which already exists) and remove `WIFI_PASSWORD` from `envPrefix` and fallback literals |
| 4 | Personal UPI ID & payee name committed in a historical migration | `supabase/migrations/20261105000000_parcel_charge_and_upi_verify.sql` | Rotate/move to environment configuration or Supabase Dashboard settings and avoid committing personal details to public repos |
| 5 | Historical migration replay bug | `supabase/migrations/20260922141500_create_reserve_tables.sql` | Runs `create table bookings` without `IF NOT EXISTS` (conflicts with `20260825144946` on a brand-new DB); keep noted or baseline when provisioning a fresh staging project |
| 6 | Invalid UUIDs in legacy seed SQL | `supabase/seed_admin.sql`, `supabase/seed_kitchen.sql` | Replace string IDs (`'admin_master_001'`, `'kitchen_master_001'`) with valid UUIDs before running on Postgres |
| 7 | Fallback credentials inside `src/lib/auth.ts` | `src/lib/auth.ts` | Remove hardcoded fallback admin/kitchen passwords once Supabase Auth is wired |
| 8 | Existing `test:payment-methods` failure (pre-existing) | `tests/payment-methods.test.ts` | 2 assertions fail because default UPI ID/name env handling wasn't configured in this local clone; unrelated to Phase 1 |

---

## 3. PGlite vs. Live Supabase PostgreSQL — Limitations

Phase 1 is verified locally using **PGlite** (`@electric-sql/pglite`), which runs real PostgreSQL inside Node.js with zero risk to your live database. Keep these differences in mind:

| Capability | PGlite (Local Test DB) | Live Supabase PostgreSQL |
|---|---|---|
| SQL tables, FKs, CHECKs, triggers, partial unique indexes, views | Same real PostgreSQL engine | Full PostgreSQL engine |
| RLS policies & `SET ROLE anon/authenticated` | Supported and tested | Enforced automatically per PostgREST JWT |
| `pg_cron` scheduled jobs (e.g. `expire_unpaid_preorders`) | Not available | Available via Supabase Extensions |
| PostgREST HTTP API (`/rest/v1/*`) & `supabase-js` client | Simulated via direct SQL | Real HTTP API + JWT claim injection |
| Supabase Auth (`auth.users`, `auth.uid()`) | Simulated via `request.jwt.claims` | Managed GoTrue auth service |
| Realtime WebSockets (`supabase_realtime`) | Not active | Active |
| High-concurrency TCP row locking | Single-connection WASM | True multi-connection pooler |

**Next Safe Step:** Before applying Phase 1 to production, run `supabase/migrations/20261223000000_bi_data_foundation.sql` on a **separate Supabase staging project** and verify login, booking, KDS, and payment flows end-to-end.
