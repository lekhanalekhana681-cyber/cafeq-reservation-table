# CafeQ - Table Reservation & Cafe Management System

CafeQ is a modern cafe table reservation and operations management application with customer self-service booking, a dedicated Admin Management Console, a live Kitchen Display System (KDS), and an end-to-end **Data Analytics & Business Intelligence (BI) portfolio suite** (PostgreSQL views, SQL business queries, interactive Recharts dashboard, Excel-ready CSV exports, and Python EDA & forecasting).

> Jump to **[Data Analytics & BI Portfolio Documentation](#-data-analytics--bi-portfolio)** below for the schema diagram, KPI definitions, SQL query index, and Python/Excel setup.

---

## 🔐 Administrator Account Setup

### Default Credentials (Development Only)
- **Admin Username:** `CafeQ`
- **Admin Email:** `admin@cafeq.com`
- **Admin Password:** `Cafe@123`
- **Admin Login Route:** `/admin/login`
- **Admin Dashboard:** `/admin`

> [!WARNING]
> **CRITICAL SECURITY REQUIREMENT FOR PRODUCTION DEPLOYMENT**  
> The default credentials (`CafeQ` / `Cafe@123`) are provided exclusively for local development and initial provisioning. **You MUST change the administrator password before deploying this application to production.**  
> Update `ADMIN_USERNAME` and `ADMIN_PASSWORD` in your production environment variables / `.env` file, and change the password via the Admin Console UI before going live. Never commit production credentials to source control.

---

## 🛠️ Environment Variables Configuration

Copy `.env.example` to `.env` or set environment variables in your hosting environment:

```env
# Supabase Configuration (Optional - falls back to persistent local storage)
VITE_SUPABASE_URL=your_supabase_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key

# Administrator Account Provisioning (Idempotent Seed Configuration)
ADMIN_USERNAME=CafeQ
ADMIN_PASSWORD=Cafe@123
ADMIN_EMAIL=admin@cafeq.com
ADMIN_NAME=CafeQ Master Administrator
ADMIN_PHONE=+1-555-0199
```

---

## 🚀 Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Seed Administrator Account
The seed script is idempotent; running it multiple times safely updates the existing admin record without creating duplicate entries:

```bash
npm run seed:admin
```

This script:
1. Reads `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `ADMIN_EMAIL` from `.env` (or environment variables).
2. Generates a secure salt and bcrypt password hash (`bcryptjs`). Never stores passwords in plain text.
3. Generates the SQL migration script at `supabase/seed_admin.sql` for Supabase/PostgreSQL.
4. Auto-seeds the browser storage for client-side offline development.

### 3. Run Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

---

### 3. Kitchen Staff Portal Setup
- **Kitchen Username:** `Kitchen`
- **Kitchen Email:** `kitchen@cafeq.com`
- **Kitchen Password:** `Kitchen@123`
- **Kitchen Login Route:** `/kitchen/login`
- **Kitchen KDS Dashboard:** `/kitchen`

> [!WARNING]
> **CRITICAL SECURITY REQUIREMENT FOR PRODUCTION DEPLOYMENT**  
> The default credentials (`Kitchen` / `Kitchen@123`) are provided exclusively for local development and initial provisioning. **You MUST change the kitchen password before deploying this application to production.**  
> Update `KITCHEN_USERNAME` and `KITCHEN_PASSWORD` in your production environment variables / `.env` file, or manage credentials via the Admin Console.

---

## 🛠️ Environment Variables Configuration

Copy `.env.example` to `.env` or set environment variables in your hosting environment:

```env
# Supabase Configuration (Optional - falls back to persistent local storage)
VITE_SUPABASE_URL=your_supabase_url
VITE_SUPABASE_ANON_KEY=your_supabase_anon_key

# Administrator Account Provisioning (Idempotent Seed Configuration)
ADMIN_USERNAME=CafeQ
ADMIN_PASSWORD=Cafe@123
ADMIN_EMAIL=admin@cafeq.com
ADMIN_NAME=CafeQ Master Administrator
ADMIN_PHONE=+91 90000 00001

# Kitchen Staff Account Provisioning (Idempotent Seed Configuration)
KITCHEN_USERNAME=Kitchen
KITCHEN_PASSWORD=Kitchen@123
KITCHEN_EMAIL=kitchen@cafeq.com
KITCHEN_NAME=CafeQ Kitchen Staff
KITCHEN_PHONE=+91 90000 00002
```

---

## 🚀 Getting Started

### 1. Install Dependencies
```bash
npm install
```

### 2. Seed Default Accounts
The seed scripts are idempotent; running them multiple times safely updates the existing records without creating duplicates:

```bash
# Seed Administrator
npm run seed:admin

# Seed Default Kitchen Staff
npm run seed:kitchen
```

### 3. Run Automated Tests
```bash
npm test
```

### 4. Run Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 📋 Features Overview

### 1. Customer Portal
- **Menu & Specialties:** Browse cafe dishes, beverages, and desserts. Out-of-stock items marked by the kitchen are automatically hidden in real time.
- **Table Reservation:** Select table, party size, date, time slot, and special requests.
- **Inline Food Pre-ordering:** Optional pre-order with live kitchen load buffering.
- **Customer Authentication:** Register and login with secure bcrypt-hashed passwords.
- **My Bookings:** View upcoming and past reservations with instant cancellation.

### 2. Administrator Portal (`/admin/login`)
- **Direct Navigation:** Click **"Admin"** in the top navigation bar or navigate to `/admin/login`.
- **Flexible Login:** Authenticate using either **Username (`CafeQ`)** or **Email (`admin@cafeq.com`)** with password `Cafe@123`.
- **Role Enforcement & Security:**
  - Strict role check (`role === "admin"`). Normal customer and kitchen accounts receive an immediate `403 Access denied` message.
  - Rate limiting protection: Locks after 5 failed attempts for 15 minutes.
  - Automatic 2-hour session expiration.
- **Operations Dashboard:**
  - Real-time KPI summary cards (Today's bookings, Total bookings, Confirmed, Completed, Cancelled).
  - Search by guest name, booking code, phone, or email.
  - Filter by status and date.
- **Manage Kitchen Staff:**
  - Create new kitchen staff accounts directly from the console.
  - Enable or disable kitchen staff access with one click.
  - Reset kitchen staff passwords with secure bcrypt hashing.

### 3. Kitchen Display System (KDS) Portal (`/kitchen/login` & `/kitchen`)
- **Dedicated Route & Station:** Built specifically for kitchen line cooks, pastry chefs, and baristas.
- **Strict Role Isolation:** Kitchen users can access only kitchen screens and are prevented from viewing the administrative management console. Administrators can access both.
- **Live Real-time Orders Board:**
  - Incoming orders update instantly via multi-channel real-time event bus (`BroadcastChannel`, WebSockets, and `StorageEvent`).
  - Native Web Audio synthesizer chime alert when new paid or confirmed orders arrive.
  - Highlighted "New" ticket badge.
  - Displays ticket #, table number or order type (Dine-in, Takeaway, Delivery), item quantities, veg/non-veg indicator, and customer special instructions.
- **Kanban Pipeline Columns:**
  - `New Tickets` → `In Prep` → `Ready / Plated` → `Completed`, plus a dedicated `Cancelled` view.
  - One-tap status buttons: **Accept & Prep**, **Mark Ready**, **Complete / Served**, and **Reject**.
  - Marking an order "Ready" immediately triggers customer WhatsApp / SMS / In-App notifications.
- **Color-Coded Running Prep Timers:**
  - Live second-by-second elapsed timer on every card.
  - 🟢 **Green:** Under 50% elapsed prep time.
  - 🟡 **Yellow:** 50% - 100% elapsed prep time.
  - 🔴 **Red:** Exceeded estimated prep time (Pulsating **OVERDUE** indicator).
- **Kitchen Tools & Station Routing:**
  - Filter by preparation station: *All Stations*, *Beverages*, *Momos*, *Fast Food*, *Desserts*, *Cocktails*.
  - Filter by order type: *All Types*, *Dine-in*, *Takeaway*, *Delivery*.
  - **Item-Level Checklist:** Tap individual items to mark them done as they are plated.
  - **86 / Out of Stock Manager:** Toggle items unavailable with one tap; automatically hides them from the customer menu and reservation pre-order picker in real time.
  - **Order Rejection with Reason:** Modal to enter cancellation reasons (e.g. ingredient shortage, kitchen capacity reached), recorded and displayed to guest and admin.
  - **Top KPI Bar:** Live active queue count, average prep time today, and ready count.
  - **Daily History View:** Searchable audit trail of today's accepted, plated, served, and rejected orders.
  - **Touch & Wall Mount Ready:** High-contrast dark layout with HTML5 Fullscreen toggle.

---

## 🧪 Testing the Flows

### Testing Kitchen Terminal
1. Navigate to `http://localhost:3000/kitchen/login`.
2. Enter:
   - **Username:** `Kitchen`
   - **Password:** `Kitchen@123`
3. Click **Unlock Kitchen Console**.
4. You will arrive at the live KDS dashboard (`/kitchen`).
5. Place a reservation with pre-ordered items on `/reserve` in another tab to observe the live audio chime, real-time ticket arrival, timer, and station filters.
6. Open **86 / Out of Stock** in the kitchen header and mark an item out of stock, then verify it is hidden on `/menu`.

### Testing Admin Console
1. Navigate to `http://localhost:3000/admin/login`.
2. Enter:
   - **Admin Username:** `CafeQ`
   - **Password:** `Cafe@123`
3. Click **Authenticate & Open Console**.
4. Notice the **Manage Kitchen Staff** button to add, disable, or reset kitchen staff accounts.


---

## 💳 Pre-order Deposits (Razorpay)

Pre-orders — takeaway orders, and dine-in orders with food pre-ordered for an arrival more than
15 minutes away — require an online deposit (or full prepayment) before the kitchen sees them.
Dine-in orders placed at the cafe and delivery orders are unchanged.

**How it works**
1. The database decides whether an order is a pre-order and prices it from `menu_items`
   (amounts in integer paise). The order is stored as `pending_payment` and is hidden from the KDS.
2. `/api/payments/create-order` creates a Razorpay order for the server-computed amount; the customer
   pays in Razorpay Checkout (UPI, cards, netbanking, wallets).
3. `/api/payments/verify` checks the signature and confirms the payment with Razorpay, then releases
   the order to the kitchen. `/api/payments/webhook` does the same if the customer closes the tab.
4. Unpaid orders expire after 15 minutes (`expire_unpaid_preorders`, every 5 min via pg_cron).
5. Cancelling before the cutoff refunds the deposit automatically; after it, or on a no-show, the
   deposit is forfeited. The cafe cancelling always refunds in full.

Settings (mode, deposit %, minimum, cutoff) are edited in **Admin › Payments**, which also handles
full/partial refunds, forfeits, no-shows and collecting the balance at the counter.

**Setup**
1. Run the migrations: `supabase db push`
2. Supabase › Database › Extensions: enable **pg_cron**, then run the last migration again or
   `select cron.schedule('expire-unpaid-preorders', '*/5 * * * *', 'select public.expire_unpaid_preorders()');`
3. Vercel › Project › Settings › Environment Variables (Production + Preview), then redeploy:
   `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `SUPABASE_URL`,
   `SUPABASE_SERVICE_ROLE_KEY` (optional: `PAYMENTS_ADMIN_SECRET`, `CRON_SECRET`).
4. Razorpay Dashboard (Test mode) › Webhooks › Add: URL `https://<your-domain>/api/payments/webhook`,
   secret = `RAZORPAY_WEBHOOK_SECRET`, events `payment.captured`, `payment.failed`, `refund.processed`.

The `/api` functions run on Vercel only; locally use `vercel dev` (plain `npm run dev` can't take payments).
Run `npm run test:payments-preorder` for the payment test suite.

---

## 📊 Data Analytics & BI Portfolio

Extended into a **café business intelligence portfolio project** (React, TypeScript, Vite, Supabase PostgreSQL, Recharts, Excel CSVs, and Python) while preserving all existing booking, KDS, and payment functionality.

> **Branch:** `feat/data-analytics-portfolio`
> **Data Honesty Note:** Demo metrics below come from a **deterministic 6-month synthetic dataset** (`is_demo = true`, booking codes `DEMO-*`), kept strictly separable from real café orders.

### 1. Business Questions Answered
1. How much net revenue is CafeQ generating, and is it growing month over month?
2. Which days, hours (IST), and order types drive peak demand?
3. Which menu items and categories generate the bulk of sales (Pareto 80/20)?
4. How many customers return, and which segments (`Champions`, `Loyal`, `At Risk`, `Lost`) matter most?
5. What are the cancellation and no-show rates, top reasons, and estimated lost revenue?
6. What should daily bookings and revenue look like over the next 30 days?

### 2. Analytics Schema & Data Flow Diagram

```mermaid
erDiagram
    bookings ||--o{ booking_status_history : "logs transitions"
    bookings ||--o{ payments : "records settlements"
    bookings }o--|| customers : "normalized 10-digit phone"
    menu_items }o--|| menu_category_map : "14 raw -> 10 clean"

    bookings {
        uuid id PK
        text code UK
        date date
        text time
        text order_type
        text status
        jsonb items
        numeric total
        text payment_method
        boolean is_demo
    }
    booking_status_history {
        uuid id PK
        uuid booking_id FK
        text from_status
        text to_status
        text reason
        timestamptz changed_at
        boolean is_demo
    }
    menu_items {
        uuid id PK
        text name UK
        text category
        numeric price
        numeric cost_price
    }
    menu_category_map {
        text raw_category PK
        text clean_category
        text category_group
    }
    customers {
        uuid id PK
        text phone UK
        int visit_count
        numeric total_spent
        boolean is_demo
    }
```

**PostgreSQL Analytics Views (`Asia/Kolkata` / IST, `security_invoker = true`):**
- `v_bookings_analytics` — clean booking facts, valid-order flag, IST hour/weekday, net revenue
- `v_order_items_flat` — flattens `bookings.items` JSONB into rows preserving `unit_price_at_sale`
- `v_daily_booking_metrics` — daily bookings, net revenue, AOV, cancel & no-show rates
- `v_menu_item_performance` — units sold, revenue, cancellations, estimated profit
- `v_customer_rfm` — Recency, Frequency, Monetary + 7 segment labels

### 3. KPI Definitions Dictionary

| KPI | Formula / Rule | Notes |
|---|---|---|
| **Valid Order** | `status NOT IN ('cancelled', 'no_show', 'expired', 'pending_payment')` | Excludes lost & unpaid holds |
| **Net Revenue (₹)** | `SUM(total)` across Valid Orders only | Includes GST & applicable fees |
| **Average Order Value (AOV)** | `Net Revenue ÷ Valid Orders` | Measured on completed/active valid orders |
| **Completion Rate (%)** | `Valid Orders ÷ Total Bookings × 100` | Share of bookings fulfilled/active |
| **Cancellation Rate (%)** | `Cancelled Bookings ÷ Total Bookings × 100` | Tracked by reason & payment method |
| **No-Show Rate (%)** | `No-Show Bookings ÷ Total Bookings × 100` | Higher on unpaid `pay_on_arrival` in demo data |
| **Estimated Lost Revenue (₹)** | `SUM(gross total)` for `cancelled` + `no_show` | Gross potential value lost |
| **Repeat Customer Rate (%)** | `Customers with 2+ valid orders ÷ Unique valid customers × 100` | Grouped by last 10 digits of phone |
| **MoM Revenue Growth (%)** | `(Month_t Revenue − Month_{t-1} Revenue) ÷ Month_{t-1} Revenue × 100` | Calculated with SQL `LAG()` |

### 4. Verified 6-Month Demo Scorecard (`sql/06_kpi_verification.sql` == React UI)

| Metric | Verified Value |
|---|---|
| Date Range | `2026-06-27` → `2026-12-23` (180 days, synthetic) |
| Total Bookings | `2,336` (`2,091` valid, `183` cancelled, `62` no-show) |
| Net Revenue | `₹964,072.84` (exact match between SQL & TypeScript) |
| Average Order Value | `₹461.06` |
| Unique / Repeat Customers | `492` unique / `328` repeat (`66.7%`) |
| Cancellation / No-Show Rate | `7.8%` / `2.7%` |
| Est. Lost Revenue | `₹125,065.00` |
| Prepaid vs Pay at Café No-Show | `1.57%` (Prepaid) vs `6.14%` (Pay at Café) |

### 5. Analytics Assets & Quickstart

- **Phase 1 — Migration & Demo Seed:**
  - Migration: `supabase/migrations/20261224000000_analytics_foundation.sql` (additive, no dropped tables)
  - Demo generator: `npm run seed:demo` → writes `supabase/seed_demo_analytics.sql` and 3 Excel-ready CSVs in `analytics/data/`
- **Phase 2 — Business SQL Portfolio (`/sql`):**
  - 6 commented files (24 queries) using `JOIN`, `CASE`, subqueries, CTEs, `RANK()`, `DENSE_RANK()`, `LAG()`, `LEAD()`, rolling window frames, and `PERCENTILE_CONT`. See [`sql/00_README.md`](sql/00_README.md).
- **Phase 3 — Admin BI Dashboard (`/admin?tab=analytics`):**
  - Interactive Recharts suite (Overview, Bookings & Heatmap, Revenue & Menu, Customers & RFM, Cancellations & Insights), global filters, formula tooltips, demo badge, `"Not enough data"` guard, and **4 UTF-8 BOM CSV exports** safe for Excel.
- **Phase 4 — Python EDA & Forecasting (`/analytics`):**
  - `analytics/cafeq_eda_and_forecast.py` & `analytics/cafeq_eda_and_forecast.ipynb` (Colab & VS Code ready). See [`analytics/README.md`](analytics/README.md).
- **Excel / Power BI Quick Guide:**
  - Click **Bookings CSV / Items CSV / Menu CSV / RFM CSV** inside Admin → Analytics (or open `analytics/data/demo_*.csv`).
  - All exports include a UTF-8 BOM (`₹` renders cleanly) and formula-injection escaping. Build PivotTables on `booking_code`, `clean_category`, `date`, and `segment`.

### 6. Automated Verification
```powershell
npm.cmd run seed:demo
npx.cmd tsx tests/analytics-foundation.test.ts   # Phase 1: migration, triggers, views, idempotency
npx.cmd tsx tests/sql-portfolio.test.ts          # Phase 2: all 24 SQL queries in PGlite
npx.cmd tsx tests/analytics-engine.test.ts       # Phase 3: KPI parity vs SQL + CSV safety
npm.cmd run build                                # Production Vite build
```

### 7. Screenshots (Add After Running Locally)
- `docs/screenshots/analytics-overview.png` — *Overview KPIs & Revenue Trend*
- `docs/screenshots/analytics-heatmap.png` — *Weekday × Hour Demand Heatmap*
- `docs/screenshots/analytics-menu.png` — *Top Items & Category Share*
- `docs/screenshots/analytics-rfm.png` — *RFM Customer Segments*

### 8. Honest Limitations & Production Security Notes
- **Data limits:** `cost_price` values in demo seed are *estimated* ratios; no website-visit funnel tracking exists yet, so conversion measures *order completion*, not visit-to-booking conversion.
- **Statistical honesty:** Comparisons (e.g., Prepaid vs Pay at Café no-show rates) show **correlation**, not proven causation.
- **Security awareness (pre-existing items to harden before real production use):**
  - Older migration `20261026000000_fix_user_auth_and_booking_rls.sql` opened `SELECT USING (true)` on `users` and `bookings` for `anon`. Move authentication to Supabase Auth and restrict RLS policies before handling real customer PII.
  - `.env.example` contains development defaults under `VITE_*` prefixes (never use default passwords or put `SUPABASE_SERVICE_ROLE_KEY` in any `VITE_*` variable).
  - Run `supabase/migrations/20261224000000_analytics_foundation.sql` manually in Supabase only after reviewing it; `supabase/seed_demo_analytics.sql` is optional and removable with `DELETE FROM public.bookings WHERE is_demo = true AND code LIKE 'DEMO-%';`.
