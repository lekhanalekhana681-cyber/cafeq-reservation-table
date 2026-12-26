# Security Cleanup & Supabase Auth Migration Plan

> [!IMPORTANT]
> This is a **plan only** — no live Supabase database, credentials, or production Vercel deployments have been modified. Execute these steps on a **separate staging project** first before touching production.

---

## 1. Immediate Credential Hygiene & Rotation
1. **Rotate all exposed or default secrets** (do not reuse old values):
   - Admin & Kitchen account passwords (replace default dev passwords with strong random passphrases).
   - Café WiFi password (if the previous fallback string was ever used on the live café router).
   - Notification provider API keys (MSG91, Twilio, SMTP, WhatsApp Cloud API) if any were ever set under `VITE_*` prefixes.
   - Razorpay keys & webhook secret (rotate if ever shared outside Vercel server env vars).
2. **Move secrets strictly server-side**:
   - Ensure `.env` stays gitignored and never contains secrets prefixed with `VITE_`.
   - Keep `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PAYMENTS_ADMIN_SECRET`, `CRON_SECRET`, and notification keys inside **Vercel Server Environment Variables** only.
3. **Remove browser-exposed WiFi fallback**:
   - Remove `WIFI_PASSWORD` from `vite.config.ts` `envPrefix` and remove the hardcoded fallback in `src/config/wifi.ts`.
   - Serve guest WiFi credentials exclusively through the existing authenticated `/api/wifi` endpoint.
4. **Externalize personal payment details**:
   - Replace the personal UPI ID/payee name stored in historical migration `20261105000000_parcel_charge_and_upi_verify.sql` with business account details managed in Supabase Dashboard (`cafe_settings`) or Vercel environment variables.
   - *(Note: if the repository is public and old values must be removed from Git history, coordinate a Git history scrub using `git filter-repo` only after team confirmation.)*

---

## 2. Migrating from Legacy `localStorage` Auth to Supabase Auth
Current state: `src/lib/auth.ts` verifies bcrypt hashes in the browser and signs sessions using a non-cryptographic hash (`simpleSignature`). Because Postgres never receives a real signed JWT (`auth.uid()`), legacy open RLS policies (`USING (true)`) had to remain temporarily.

### Step-by-Step Cutover Plan
1. **Enable Supabase Auth (Email + Password)** on the staging project.
2. **Create `public.profiles` linked to `auth.users(id)`** (or map existing `users.id` to `auth.users.id`) with a `role` column (`customer`, `staff`, `manager`, `owner`).
   - Store roles in **`auth.users.raw_app_meta_data.role`** (server-controlled — users cannot self-edit `app_metadata`!).
   - Our Phase 1 helper `public.bi_current_role()` **already reads `request.jwt.claims -> app_metadata.role` first**, so Phase 1 RLS policies activate automatically!
3. **Migrate frontend login/register** (`AuthContext.tsx`, `/login`, `/register`, `/admin/login`, `/kitchen/login`) to call `supabase.auth.signInWithPassword()`, `supabase.auth.signUp()`, and `supabase.auth.signOut()`.
   - Remove `simpleSignature()`, fallback passwords, and `localStorage` session forging from `src/lib/auth.ts`.
4. **Tighten legacy RLS policies** once Auth is live:
   - Drop `USING (true)` policies on `users`, `bookings`, `customers`, `receipts`, `notification_logs`, and `notification_preferences`.
   - Replace with least-privilege policies:
     - Customers: `SELECT` / cancel **only their own rows** (`user_id = auth.uid()`).
     - `staff`: `SELECT` bookings, orders, order items, status history; update kitchen/order statuses via audited RPCs.
     - `manager`: `staff` rights + manage menu items (price/cost/availability), tables, events, and view BI analytics.
     - `owner`: full access including staff role management, refunds, and financial settings.
5. **Fix legacy SQL scripts before fresh staging replay**:
   - Guard `20260922141500_create_reserve_tables.sql` (or baseline the staging schema) because it duplicates `create table bookings`.
   - Replace non-UUID IDs in `supabase/seed_admin.sql` and `supabase/seed_kitchen.sql` with valid UUIDs (or provision accounts via Supabase Auth Admin API).

---

## 3. Production Verification Checklist
- [ ] `anon` key cannot read `users`, `customers`, `bookings`, `orders`, `receipts`, or `payment_*`.
- [ ] Logged-in customer A cannot view or cancel customer B's booking.
- [ ] `staff` account cannot edit `menu_items.price` or `menu_items.cost`.
- [ ] `manager` / `owner` account can view BI dashboards and manage menu/orders.
- [ ] Zero `VITE_` secrets or `service_role` keys appear anywhere in `dist/` after `npm run build`.
