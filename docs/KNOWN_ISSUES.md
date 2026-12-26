# Known Issues & Pre-Existing Test Failures

This file tracks pre-existing issues observed during the Phase 0 audit and intentionally left untouched during Phases 1–2 so our BI work stays focused and low-risk.

---

## 1. `tests/payment-methods.test.ts` — 2 Pre-Existing Failures (22 / 24 passed)
Observed on clean `main` baseline (commit `4618424`) before any Phase 1 edits:

1. **`upi://pay link with amount and reservation ID`**
   - **Cause:** Test assumes placeholder/env-configured UPI values, while `src/lib/upi.ts` currently returns a configured default UPI ID/name when no env override is supplied.
   - **Status:** Deferred — do **not** print personal payment details in docs or logs. Fix during the credential cleanup pass by removing hardcoded personal defaults and updating the test to pass mock env values explicitly.
2. **`Real UPI ID / name can be swapped in; values are URL-encoded`**
   - **Cause:** Same root cause as #1 (`src/lib/upi.ts` env resolution vs. hardcoded fallback).
   - **Status:** Deferred alongside security cleanup.

---

## 2. Historical Migration Replay Issue
- `supabase/migrations/20260922141500_create_reserve_tables.sql` executes `create table bookings` without `IF NOT EXISTS`, which conflicts with `20260825144946_0344019e-58c1-4679-81c1-380749803340.sql` if all 22 migrations are replayed on an empty database from scratch.
- **Workaround for local/PGlite testing:** Load the base tables first, then replay `20261026120000` onward + Phase 1/2 migrations (exact pattern used in `tests/preorder-payments.test.ts` and `tests/bi-schema.test.ts`).

---

## 3. Legacy Seed SQL UUID Format
- `supabase/seed_admin.sql` and `supabase/seed_kitchen.sql` use string IDs (`'admin_master_001'`, `'kitchen_master_001'`) for a `uuid` column and will fail on strict PostgreSQL unless replaced with valid UUIDs.

---

## 4. Hardcoded Placeholder Data in Non-BI Pages
- `src/lib/reviews.functions.ts` always appends 4 `SEED_REVIEWS` marked `is_seed: true`.
- `src/lib/events.functions.ts` provides 10 `defaultEvents` with relative dates when Supabase returns no events.
- Neither source is included in BI revenue/booking views or analytics KPIs.
