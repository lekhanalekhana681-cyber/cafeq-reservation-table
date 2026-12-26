/**
 * scripts/seed-demo-analytics.ts
 *
 * Generates 6 months (180 days) of realistic, DETERMINISTIC synthetic café data
 * for CafeQ's Data Analytics portfolio.
 *
 * Safety guarantees:
 *  - Every generated booking & customer has `is_demo = true` and code prefix `DEMO-`.
 *  - NEVER touches or deletes real customer records.
 *  - Uses a fixed PRNG seed so re-running produces the exact same SQL file & numbers.
 *  - Outputs:
 *      1. supabase/seed_demo_analytics.sql   (idempotent SQL for Supabase SQL Editor)
 *      2. analytics/data/demo_bookings.csv   (Excel & Python ready!)
 *      3. analytics/data/demo_order_items.csv (Flat line-items table for PivotTables & Python!)
 *      4. analytics/data/demo_menu_items.csv (Menu catalog with estimated cost_price for margin EDA)
 *
 * Usage:
 *   npm run seed:demo
 */

import fs from "node:fs";
import path from "node:path";
import { menu, tableTypes } from "../src/data/menu";
import { computeOrderTaxes, PARCEL_CHARGE } from "../src/config/charges";

const DELIVERY_FEE = 40;
const DAYS_BACK = 180;
const RNG_SEED = 20261224;

// Deterministic Mulberry32 PRNG (same output every run)
function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = createRng(RNG_SEED);
const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;
const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;

function weightedPick<T>(items: readonly T[], weights: readonly number[]): T {
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return items[i]!;
  }
  return items[items.length - 1]!;
}

// Synthetic Indian café customer pool (realistic variety of repeat vs one-time guests)
const FIRST_NAMES = [
  "Aarav", "Ananya", "Rohan", "Priya", "Karthik", "Sneha", "Vikram", "Diya",
  "Siddharth", "Meera", "Arjun", "Kavya", "Aditya", "Nisha", "Rahul", "Pooja",
  "Nikhil", "Ishita", "Varun", "Tanvi", "Akash", "Shreya", "Deepak", "Riya",
  "Manoj", "Aditi", "Pranav", "Sanya", "Suresh", "Neha", "Kiran", "Swati",
];
const LAST_NAMES = [
  "Sharma", "Rao", "Nair", "Patel", "Menon", "Reddy", "Kulkarni", "Joshi",
  "Verma", "Desai", "Iyer", "Gupta", "Shetty", "Hegde", "Bhat", "Singh",
];

type DemoCustomer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  loyaltyTier: "regular" | "occasional" | "onetime";
  prefersVeg: boolean;
  joinedDayOffset: number;
};

const CUSTOMER_POOL_SIZE = 760;
const customers: DemoCustomer[] = [];
for (let i = 0; i < CUSTOMER_POOL_SIZE; i++) {
  const first = pick(FIRST_NAMES);
  const last = pick(LAST_NAMES);
  const phoneSuffix = String(10000000 + i * 313 + randInt(1, 99)).slice(-8);
  const phone = `+91 98${phoneSuffix}`; // Clearly synthetic demo range
  const tier = weightedPick(
    ["regular", "occasional", "onetime"] as const,
    [8, 22, 70]
  );
  customers.push({
    id: `demo_cust_${String(i + 1).padStart(4, "0")}`,
    name: `${first} ${last}`,
    phone,
    email: `${first.toLowerCase()}.${last.toLowerCase()}${i + 1}@demo.cafeq.local`,
    loyaltyTier: tier,
    prefersVeg: rand() < 0.7,
    joinedDayOffset: randInt(0, DAYS_BACK - 1),
  });
}

// Estimated COGS ratio by category (ONLY for portfolio demo margin analysis — clearly labeled as estimated)
const ESTIMATED_COST_RATIO: Record<string, number> = {
  "Hot Beverages": 0.24,
  "Coffee & Drinks": 0.26,
  "Cold Beverages": 0.25,
  "Mocktails": 0.22,
  "Cocktails (18+)": 0.30,
  "Momos (6 pcs)": 0.34,
  "Starters & Snacks": 0.32,
  "Bites & Sides": 0.30,
  "Burgers & Sandwiches": 0.36,
  "Pizza & Pasta": 0.33,
  "Artisanal Mains": 0.38,
  "Fresh & Bowls": 0.35,
  "Desserts": 0.32,
  "Bakery & Desserts": 0.30,
};

function getEstimatedCostPrice(price: number, category: string): number {
  const baseRatio = ESTIMATED_COST_RATIO[category] ?? 0.33;
  // Tiny deterministic jitter so items in the same category vary naturally
  const jitter = (rand() - 0.5) * 0.06;
  return Math.round(price * Math.max(0.18, Math.min(0.48, baseRatio + jitter)));
}

// Popularity weights so sales follow a realistic Pareto-like curve
const STAR_IDS = new Set([
  "cappuccino", "cold-coffee", "cafe-latte", "filter-coffee", "masala-chai",
  "iced-latte", "velvet-cappuccino", "24h-slow-cold-brew", "veg-steamed-momos",
  "chicken-steamed-momos", "paneer-momos", "peri-peri-fries", "french-fries",
  "virgin-mojito", "grilled-veg-sandwich", "margherita-pizza", "chocolate-lava-cake",
  "brownie-with-ice-cream", "golden-butter-croissant", "tiramisu",
]);

function menuWeight(item: (typeof menu)[number], hour: number, isWeekend: boolean, prefersVeg: boolean): number {
  let w = STAR_IDS.has(item.id) ? 5.0 : item.tag ? 2.2 : 1.0;
  if (prefersVeg && !item.isVeg) w *= 0.12;
  // Morning coffee & bakery peak
  if (hour < 11) {
    if (item.category === "Hot Beverages" || item.category === "Coffee & Drinks" || item.category === "Bakery & Desserts") {
      w *= 2.8;
    }
    if (item.isAlcoholic) w *= 0.0;
  } else if (hour < 15) {
    // Lunch peak: food, momos, burgers, pizza, cold drinks
    if (item.category === "Pizza & Pasta" || item.category === "Burgers & Sandwiches" || item.category === "Artisanal Mains" || item.category === "Momos (6 pcs)") {
      w *= 2.2;
    }
    if (item.isAlcoholic) w *= 0.15;
  } else if (hour < 18) {
    // Afternoon snack/coffee/desserts
    if (item.category === "Cold Beverages" || item.category === "Desserts" || item.category === "Starters & Snacks" || item.category === "Hot Beverages") {
      w *= 2.0;
    }
    if (item.isAlcoholic) w *= 0.4;
  } else {
    // Evening peak: mocktails, cocktails, starters, momos, desserts
    if (item.category === "Mocktails" || item.category === "Starters & Snacks" || item.category === "Momos (6 pcs)" || item.category === "Desserts") {
      w *= 2.2;
    }
    if (item.isAlcoholic) w *= isWeekend ? 3.2 : 1.6;
  }
  return w;
}

const SLOTS = [
  { time: "07:30", hour: 7, baseW: 2 },
  { time: "08:00", hour: 8, baseW: 6 },
  { time: "08:30", hour: 8, baseW: 8 },
  { time: "09:00", hour: 9, baseW: 11 }, // Morning peak
  { time: "09:30", hour: 9, baseW: 9 },
  { time: "10:00", hour: 10, baseW: 6 },
  { time: "11:00", hour: 11, baseW: 4 },
  { time: "12:00", hour: 12, baseW: 9 }, // Lunch peak
  { time: "13:00", hour: 13, baseW: 13 },
  { time: "14:00", hour: 14, baseW: 7 },
  { time: "15:30", hour: 15, baseW: 4 },
  { time: "17:00", hour: 17, baseW: 10 }, // Evening peak
  { time: "18:00", hour: 18, baseW: 14 },
  { time: "19:00", hour: 19, baseW: 15 },
  { time: "20:00", hour: 20, baseW: 10 },
  { time: "21:00", hour: 21, baseW: 5 },
];

const CANCEL_REASONS = [
  "Change of plans",
  "Traffic / Running late",
  "Wait time too long",
  "Booked wrong time slot",
  "Weather / Rain",
  "Group size changed",
];

const DELIVERY_AREAS = [
  "12th Cross, Malleshwaram, Bengaluru 560003",
  "4th Block, Rajajinagar, Bengaluru 560010",
  "Sadashivanagar Main Rd, Bengaluru 560080",
  "8th Main, Vyalikaval, Bengaluru 560003",
  "New BEL Road, Mathikere, Bengaluru 560054",
  "Seshadripuram 1st Main, Bengaluru 560020",
];

const PICKUP_WINDOWS = ["ASAP (~15-20 mins)", "In 30 mins", "In 45 mins", "In 1 hour"];

const OCCASIONS = ["", "", "", "", "Date", "Business meeting", "Birthday", "Family brunch", "Anniversary", "Celebration"];

function sqlStr(val: string | null | undefined): string {
  if (val === null || val === undefined) return "NULL";
  return `'${val.replace(/'/g, "''")}'`;
}

function csvCell(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  // Protect Excel against formula injection on strings starting with =, +, -, @
  const safe = /^[=+\-@\t\r]/.test(s) && !/^\+91 /.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function formatDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function istToIso(dateStr: string, timeStr: string, offsetMinutes = 0): string {
  const [h, m] = timeStr.split(":").map(Number);
  const dt = new Date(`${dateStr}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00+05:30`);
  dt.setMinutes(dt.getMinutes() + offsetMinutes);
  return dt.toISOString();
}

// ─── Generate Menu Cost Estimates ────────────────────────────────────────────
const menuWithCosts = menu.map((item) => ({
  ...item,
  estimatedCostPrice: getEstimatedCostPrice(item.price, item.category),
}));

// ─── Generate 6 Months of Synthetic Bookings ─────────────────────────────────
// Anchor end date to 2026-12-23 so output is 100% deterministic & reproducible
const END_DATE = new Date("2026-12-23T00:00:00+05:30");

type GeneratedBooking = {
  code: string;
  date: string;
  time: string;
  party: number;
  tableType: string;
  seating: string;
  tableNumber: string | null;
  pickupTime: string | null;
  deliveryAddress: string | null;
  orderType: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
  hasPreorder: boolean;
  estimatedPrepTime: number;
  isPeakHour: boolean;
  kitchenLoad: "normal" | "busy" | "high";
  customer: DemoCustomer;
  occasion: string;
  windowPriority: boolean;
  items: Array<{
    id: string;
    name: string;
    category: string;
    isVeg: boolean;
    qty: number;
    price: number;
    prepTimeMinutes: number;
    fulfillment: "pre_ordered" | "at_table";
    status: string;
  }>;
  subtotal: number;
  taxAmount: number;
  deliveryFee: number;
  packagingCharge: number;
  total: number;
  paymentMethod: "upi_prepay" | "online_razorpay" | "upi_razorpay" | "pay_on_arrival";
  paymentStatus: "paid" | "pending_cash" | "refunded" | "failed";
  paymentState: "PAID" | "UNPAID" | "REFUNDED" | "FORFEITED";
  status: "billed" | "completed" | "confirmed" | "pending" | "cancelled" | "no_show";
  cancellationReason: string | null;
  cancelledBy: "customer" | "admin" | "kitchen" | null;
  createdAt: string;
  acceptedAt: string | null;
  readyAt: string | null;
  completedAt: string | null;
};

const generatedBookings: GeneratedBooking[] = [];
const customerVisitTracker = new Map<string, { visits: number; spent: number; first: string; last: string; customer: DemoCustomer }>();

let seq = 1;

for (let dayIdx = DAYS_BACK - 1; dayIdx >= 0; dayIdx--) {
  const current = new Date(END_DATE);
  current.setDate(END_DATE.getDate() - dayIdx);
  const dateStr = formatDate(current);
  const dow = current.getDay(); // 0=Sun..6=Sat
  const isWeekend = dow === 0 || dow === 6;
  const isFriday = dow === 5;

  // Gradual realistic café growth trend over 6 months (approx +22% from month 1 to month 6)
  const progress = (DAYS_BACK - 1 - dayIdx) / (DAYS_BACK - 1);
  const growthMultiplier = 0.86 + progress * 0.30;

  // Realistic daily volume: weekdays ~9-13, Friday ~12-16, weekends ~16-22
  const baseOrders = isWeekend ? randInt(15, 21) : isFriday ? randInt(11, 15) : randInt(8, 12);
  const dailyOrders = Math.max(5, Math.round(baseOrders * growthMultiplier));

  const daySlotsCount = new Map<string, number>();

  for (let o = 0; o < dailyOrders; o++) {
    // Pick time slot (weekends skew slightly more toward brunch & evening)
    const slotWeights = SLOTS.map((s) => {
      let w = s.baseW;
      if (isWeekend && s.hour >= 9 && s.hour <= 13) w *= 1.4;
      if (isWeekend && s.hour >= 17 && s.hour <= 20) w *= 1.3;
      return w;
    });
    const slot = weightedPick(SLOTS, slotWeights);
    const slotCount = (daySlotsCount.get(slot.time) ?? 0) + 1;
    daySlotsCount.set(slot.time, slotCount);

    const isPeakHour = isWeekend
      ? (slot.hour >= 9 && slot.hour <= 13) || (slot.hour >= 17 && slot.hour <= 20)
      : (slot.hour >= 8 && slot.hour <= 10) || (slot.hour >= 12 && slot.hour <= 14) || (slot.hour >= 17 && slot.hour <= 20);

    const kitchenLoad: "normal" | "busy" | "high" =
      slotCount >= 4 ? "high" : slotCount >= 2 || isPeakHour ? "busy" : "normal";

    // Pick customer weighted by loyalty tier (repeat customers show up more often!)
    const eligible = customers.filter((c) => c.joinedDayOffset <= DAYS_BACK - 1 - dayIdx || dayIdx === 0);
    const pool = eligible.length > 0 ? eligible : customers;
    const custWeights = pool.map((c) =>
      c.loyaltyTier === "regular" ? 6 : c.loyaltyTier === "occasional" ? 2.4 : 0.7
    );
    const customer = weightedPick(pool, custWeights);

    // Order type mix: 60% DINE_IN, 25% TAKEAWAY, 15% DELIVERY
    const orderType = weightedPick(
      ["DINE_IN", "TAKEAWAY", "DELIVERY"] as const,
      [60, 25, 15]
    );

    const tableInfo = pick(tableTypes);
    const party = orderType === "DINE_IN"
      ? Math.max(tableInfo.minCapacity, Math.min(tableInfo.maxCapacity, weightedPick([1, 2, 3, 4, 5, 6], [14, 38, 16, 20, 7, 5])))
      : 1;
    const tableNumber = orderType === "DINE_IN" ? `T-${String(randInt(1, 25)).padStart(2, "0")}` : null;
    const pickupTime = orderType === "TAKEAWAY" ? pick(PICKUP_WINDOWS) : null;
    const deliveryAddress = orderType === "DELIVERY" ? `No. ${randInt(10, 290)}, ${pick(DELIVERY_AREAS)}` : null;

    // Pick 1–4 distinct menu items based on hour/weekend/veg preference
    const itemCount = orderType === "DINE_IN"
      ? Math.min(5, weightedPick([1, 2, 3, 4], [12, 38, 32, 18]) + (party >= 4 ? 1 : 0))
      : weightedPick([1, 2, 3], [30, 46, 24]);

    const chosenIds = new Set<string>();
    const items: GeneratedBooking["items"] = [];
    const availableMenu = menu.filter((m) => m.isAvailable !== false);
    const itemWeights = availableMenu.map((m) => menuWeight(m, slot.hour, isWeekend, customer.prefersVeg));

    for (let k = 0; k < itemCount; k++) {
      const m = weightedPick(availableMenu, itemWeights);
      if (chosenIds.has(m.id)) continue;
      chosenIds.add(m.id);
      const qty = party >= 3 && rand() < 0.35 ? 2 : 1;
      items.push({
        id: m.id,
        name: m.name,
        category: m.category,
        isVeg: m.isVeg,
        qty,
        price: m.price,
        prepTimeMinutes: m.prepTimeMinutes,
        fulfillment: orderType === "DINE_IN" && rand() < 0.35 ? "at_table" : "pre_ordered",
        status: "SERVED",
      });
    }

    // Guarantee at least 1 item
    if (items.length === 0) {
      const fallback = menu[1]!; // Cappuccino
      items.push({
        id: fallback.id,
        name: fallback.name,
        category: fallback.category,
        isVeg: fallback.isVeg,
        qty: 1,
        price: fallback.price,
        prepTimeMinutes: fallback.prepTimeMinutes,
        fulfillment: "pre_ordered",
        status: "SERVED",
      });
    }

    const subtotal = items.reduce((s, it) => s + it.price * it.qty, 0);
    const { taxAmount } = computeOrderTaxes(subtotal);
    const packagingCharge = orderType === "TAKEAWAY" ? PARCEL_CHARGE : 0;
    const deliveryFee = orderType === "DELIVERY" ? DELIVERY_FEE : 0;
    const total = Math.round((subtotal + taxAmount + packagingCharge + deliveryFee) * 100) / 100;

    // Payment method mix
    const paymentMethod = weightedPick(
      ["upi_prepay", "online_razorpay", "upi_razorpay", "pay_on_arrival"] as const,
      orderType === "DINE_IN" ? [28, 22, 18, 32] : [34, 30, 22, 14]
    );

    // Status mix: unpaid pay_on_arrival has higher no-show & cancel rate (realistic restaurant insight!)
    const isRecentDay = dayIdx <= 1;
    let status: GeneratedBooking["status"];
    if (isRecentDay && rand() < 0.35) {
      status = rand() < 0.7 ? "confirmed" : "pending";
    } else {
      const cancelWeight = paymentMethod === "pay_on_arrival" ? 12 : 6;
      const noShowWeight = orderType === "DINE_IN" ? (paymentMethod === "pay_on_arrival" ? 9 : 2) : 0;
      status = weightedPick(
        ["billed", "completed", "cancelled", "no_show"] as const,
        [68, 17, cancelWeight, noShowWeight]
      );
    }

    // Set item statuses consistent with booking status
    for (const it of items) {
      it.status =
        status === "cancelled" || status === "no_show"
          ? "CANCELLED"
          : status === "billed" || status === "completed"
          ? "SERVED"
          : "PENDING";
    }

    const paymentStatus: GeneratedBooking["paymentStatus"] =
      status === "cancelled"
        ? paymentMethod === "pay_on_arrival" ? "pending_cash" : "refunded"
        : status === "no_show"
        ? paymentMethod === "pay_on_arrival" ? "pending_cash" : "paid"
        : status === "pending"
        ? paymentMethod === "pay_on_arrival" ? "pending_cash" : "paid"
        : paymentMethod === "pay_on_arrival"
        ? (status === "billed" || status === "completed" ? "paid" : "pending_cash")
        : "paid";

    const paymentState: GeneratedBooking["paymentState"] =
      status === "cancelled"
        ? paymentMethod === "pay_on_arrival" ? "UNPAID" : "REFUNDED"
        : status === "no_show"
        ? paymentMethod === "pay_on_arrival" ? "UNPAID" : "FORFEITED"
        : paymentStatus === "paid"
        ? "PAID"
        : "UNPAID";

    const createdOffset = -randInt(25, 240);
    const createdAt = istToIso(dateStr, slot.time, createdOffset);
    const prepMins = Math.max(...items.map((i) => i.prepTimeMinutes)) + (kitchenLoad === "high" ? 7 : kitchenLoad === "busy" ? 3 : 0);

    const acceptedAt = status === "billed" || status === "completed" ? istToIso(dateStr, slot.time, 0) : null;
    const readyAt = acceptedAt ? istToIso(dateStr, slot.time, prepMins) : null;
    const completedAt = readyAt ? istToIso(dateStr, slot.time, prepMins + randInt(10, 35)) : null;

    const code = `DEMO-${String(seq++).padStart(4, "0")}`;

    generatedBookings.push({
      code,
      date: dateStr,
      time: slot.time,
      party,
      tableType: tableInfo.id,
      seating: tableInfo.name,
      tableNumber,
      pickupTime,
      deliveryAddress,
      orderType,
      hasPreorder: items.some((i) => i.fulfillment === "pre_ordered"),
      estimatedPrepTime: prepMins,
      isPeakHour,
      kitchenLoad,
      customer,
      occasion: orderType === "DINE_IN" ? pick(OCCASIONS) : "",
      windowPriority: tableInfo.id === "window" && rand() < 0.4,
      items,
      subtotal,
      taxAmount,
      deliveryFee,
      packagingCharge,
      total,
      paymentMethod,
      paymentStatus,
      paymentState,
      status,
      cancellationReason: status === "cancelled" ? pick(CANCEL_REASONS) : null,
      cancelledBy: status === "cancelled" ? weightedPick(["customer", "admin", "kitchen"] as const, [80, 14, 6]) : null,
      createdAt,
      acceptedAt,
      readyAt,
      completedAt,
    });

    if (status !== "cancelled" && status !== "no_show") {
      const prev = customerVisitTracker.get(customer.phone);
      if (prev) {
        prev.visits += 1;
        prev.spent = Math.round((prev.spent + total) * 100) / 100;
        if (dateStr < prev.first) prev.first = dateStr;
        if (dateStr > prev.last) prev.last = dateStr;
      } else {
        customerVisitTracker.set(customer.phone, {
          visits: 1,
          spent: total,
          first: dateStr,
          last: dateStr,
          customer,
        });
      }
    }
  }
}

// ─── Write Outputs ───────────────────────────────────────────────────────────
const outSqlPath = path.resolve("supabase/seed_demo_analytics.sql");
const outDataDir = path.resolve("analytics/data");
fs.mkdirSync(outDataDir, { recursive: true });

// 1. SQL seed file (100% idempotent, tagged with is_demo = true, never touches real data)
const sqlLines: string[] = [
  "-- ============================================================================",
  "-- supabase/seed_demo_analytics.sql",
  "-- SYNTHETIC 6-MONTH DEMO DATASET FOR CAFEQ DATA ANALYTICS PORTFOLIO",
  "-- Generated by: npm run seed:demo (deterministic seed: " + RNG_SEED + ")",
  "-- Date span: " + generatedBookings[0]?.date + " to " + generatedBookings[generatedBookings.length - 1]?.date,
  "-- Total synthetic bookings: " + generatedBookings.length,
  "--",
  "-- SAFETY:",
  "--   * Every booking & customer row has is_demo = true and code prefix 'DEMO-'.",
  "--   * Uses ON CONFLICT DO NOTHING so re-running never duplicates or overwrites data.",
  "--   * To remove ONLY demo data later:",
  "--       DELETE FROM public.bookings WHERE is_demo = true AND code LIKE 'DEMO-%';",
  "--       DELETE FROM public.customers WHERE is_demo = true;",
  "-- ============================================================================",
  "",
  "BEGIN;",
  "",
  "-- 1. Populate estimated cost_price on menu_items ONLY where currently NULL",
  "--    (never overwrites real ingredient costs you enter later)",
];

for (const item of menuWithCosts) {
  sqlLines.push(
    `UPDATE public.menu_items SET cost_price = ${item.estimatedCostPrice} WHERE lower(name) = lower(${sqlStr(item.name)}) AND cost_price IS NULL;`
  );
}

sqlLines.push("", "-- 2. Synthetic customers (is_demo = true)");
for (const entry of customerVisitTracker.values()) {
  sqlLines.push(
    `INSERT INTO public.customers (phone, name, email, visit_count, total_spent, first_visited_at, last_visited_at, is_demo) ` +
    `VALUES (${sqlStr(entry.customer.phone)}, ${sqlStr(entry.customer.name)}, ${sqlStr(entry.customer.email)}, ` +
    `${entry.visits}, ${Math.round(entry.spent)}, ${sqlStr(entry.first + "T09:00:00+05:30")}, ${sqlStr(entry.last + "T19:00:00+05:30")}, true) ` +
    `ON CONFLICT (phone) DO NOTHING;`
  );
}

sqlLines.push("", "-- 3. Synthetic bookings (is_demo = true)");
// Note: Insert as pay_on_arrival first when past/demo so the pre-order hold trigger doesn't
// leave completed historical rows stuck as pending_payment, then update the exact historical fields.
for (const b of generatedBookings) {
  const itemsJson = JSON.stringify(b.items);
  sqlLines.push(
    `INSERT INTO public.bookings (` +
    `code, date, time, party, seating, table_type, table_number, pickup_time, delivery_address, order_type, has_preorder, ` +
    `estimated_prep_time, is_peak_hour, kitchen_load, name, phone, customer_name, customer_phone, customer_email, ` +
    `occasion, window_priority, items, total, total_amount_paise, delivery_fee, packaging_charge, ` +
    `payment_method, payment_status, payment_state, status, kitchen_status, ` +
    `cancellation_reason, cancelled_by, accepted_at, ready_at, completed_at, created_at, is_demo` +
    `) VALUES (` +
    `${sqlStr(b.code)}, ${sqlStr(b.date)}, ${sqlStr(b.time)}, ${b.party}, ${sqlStr(b.seating)}, ${sqlStr(b.tableType)}, ${sqlStr(b.tableNumber)}, ` +
    `${sqlStr(b.pickupTime)}, ${sqlStr(b.deliveryAddress)}, ` +
    `${sqlStr(b.orderType)}, ${b.hasPreorder}, ${b.estimatedPrepTime}, ${b.isPeakHour}, ${sqlStr(b.kitchenLoad)}, ` +
    `${sqlStr(b.customer.name)}, ${sqlStr(b.customer.phone)}, ${sqlStr(b.customer.name)}, ${sqlStr(b.customer.phone)}, ${sqlStr(b.customer.email)}, ` +
    `${sqlStr(b.occasion || null)}, ${b.windowPriority}, ${sqlStr(itemsJson)}::jsonb, ${b.total.toFixed(2)}, ${Math.round(b.total * 100)}, ` +
    `${b.deliveryFee.toFixed(2)}, ${b.packagingCharge.toFixed(2)}, ` +
    `'pay_on_arrival', ${sqlStr(b.paymentStatus)}, ${sqlStr(b.paymentState)}, ` +
    `${sqlStr(b.status)}, ${sqlStr(b.status === "cancelled" || b.status === "no_show" ? "cancelled" : b.status === "billed" || b.status === "completed" ? "completed" : "new")}, ` +
    `${sqlStr(b.cancellationReason)}, ${sqlStr(b.cancelledBy)}, ` +
    `${sqlStr(b.acceptedAt)}, ${sqlStr(b.readyAt)}, ${sqlStr(b.completedAt)}, ${sqlStr(b.createdAt)}, true` +
    `) ON CONFLICT (code) DO NOTHING;`
  );
  // Restore exact payment method, kitchen timestamps & item statuses cleanly
  // (INSERT triggers reset items/timestamps on new orders; triggers only lock anon/authenticated on status)
  const kitchenStatus =
    b.status === "cancelled" || b.status === "no_show"
      ? "cancelled"
      : b.status === "billed" || b.status === "completed"
      ? "completed"
      : "new";
  sqlLines.push(
    `UPDATE public.bookings SET ` +
    `payment_method = ${sqlStr(b.paymentMethod)}, ` +
    `payment_status = ${sqlStr(b.paymentStatus)}, ` +
    `payment_state = ${sqlStr(b.paymentState)}, ` +
    `total = ${b.total.toFixed(2)}, ` +
    `total_amount_paise = ${Math.round(b.total * 100)}, ` +
    `status = ${sqlStr(b.status)}, ` +
    `kitchen_status = ${sqlStr(kitchenStatus)}, ` +
    `accepted_at = ${sqlStr(b.acceptedAt)}, ` +
    `ready_at = ${sqlStr(b.readyAt)}, ` +
    `completed_at = ${sqlStr(b.completedAt)}, ` +
    `cancellation_reason = ${sqlStr(b.cancellationReason)}, ` +
    `cancelled_by = ${sqlStr(b.cancelledBy)}, ` +
    `items = ${sqlStr(itemsJson)}::jsonb ` +
    `WHERE code = ${sqlStr(b.code)} AND is_demo = true;`
  );
}

sqlLines.push("", "COMMIT;", "");
fs.writeFileSync(outSqlPath, sqlLines.join("\n"), "utf8");

// 2. Excel-ready CSV: demo_bookings.csv
const bookingsHeader = [
  "code", "date", "time", "party", "order_type", "table_type", "is_peak_hour", "kitchen_load",
  "customer_name", "customer_phone", "customer_email", "occasion", "subtotal", "gst_amount",
  "delivery_fee", "packaging_charge", "total", "payment_method", "payment_status", "payment_state",
  "status", "cancellation_reason", "cancelled_by", "items_count", "created_at_utc", "is_demo",
];
const bookingsCsv = [
  bookingsHeader.join(","),
  ...generatedBookings.map((b) => [
    b.code, b.date, b.time, b.party, b.orderType, b.tableType, b.isPeakHour, b.kitchenLoad,
    b.customer.name, b.customer.phone, b.customer.email, b.occasion, b.subtotal.toFixed(2), b.taxAmount.toFixed(2),
    b.deliveryFee.toFixed(2), b.packagingCharge.toFixed(2), b.total.toFixed(2), b.paymentMethod, b.paymentStatus,
    b.paymentState, b.status, b.cancellationReason ?? "", b.cancelledBy ?? "",
    b.items.reduce((s, i) => s + i.qty, 0), b.createdAt, "true",
  ].map(csvCell).join(",")),
].join("\n");
fs.writeFileSync(path.join(outDataDir, "demo_bookings.csv"), bookingsCsv, "utf8");

// 3. Excel-ready CSV: demo_order_items.csv
const itemsHeader = [
  "booking_code", "date", "time", "order_type", "booking_status", "item_id", "item_name",
  "category", "is_veg", "qty", "unit_price_at_sale", "line_revenue", "item_status", "is_demo",
];
const itemsRows: string[] = [itemsHeader.join(",")];
for (const b of generatedBookings) {
  const valid = !["cancelled", "no_show"].includes(b.status);
  for (const it of b.items) {
    itemsRows.push([
      b.code, b.date, b.time, b.orderType, b.status, it.id, it.name,
      it.category, it.isVeg, it.qty, it.price.toFixed(2),
      valid && it.status !== "CANCELLED" ? (it.qty * it.price).toFixed(2) : "0.00",
      it.status, "true",
    ].map(csvCell).join(","));
  }
}
fs.writeFileSync(path.join(outDataDir, "demo_order_items.csv"), itemsRows.join("\n"), "utf8");

// 4. Excel-ready CSV: demo_menu_items.csv (with estimated cost_price clearly labeled)
const menuHeader = ["id", "name", "category", "price", "estimated_cost_price", "is_veg", "is_alcoholic", "prep_time_minutes", "tag"];
const menuCsv = [
  menuHeader.join(","),
  ...menuWithCosts.map((m) => [
    m.id, m.name, m.category, m.price, m.estimatedCostPrice, m.isVeg, Boolean(m.isAlcoholic), m.prepTimeMinutes, m.tag ?? "",
  ].map(csvCell).join(",")),
].join("\n");
fs.writeFileSync(path.join(outDataDir, "demo_menu_items.csv"), menuCsv, "utf8");

// 5. Optional on-demand JSON for previewing the BI dashboard locally (never auto-loaded)
const publicDemoDir = path.resolve("public/demo");
fs.mkdirSync(publicDemoDir, { recursive: true });
const demoJson = generatedBookings.map((b) => ({
  code: b.code,
  date: b.date,
  time: b.time,
  party: b.party,
  seating: b.seating,
  tableType: b.tableType,
  hasPreorder: b.hasPreorder,
  estimatedPrepTime: b.estimatedPrepTime,
  isPeakHour: b.isPeakHour,
  depositRequired: false,
  depositAmount: 0,
  kitchenLoad: b.kitchenLoad,
  name: b.customer.name,
  phone: b.customer.phone,
  customerEmail: b.customer.email,
  dietary: [],
  accessibility: [],
  windowPriority: b.windowPriority,
  items: b.items.map((it) => ({
    id: it.id,
    name: it.name,
    category: it.category,
    isVeg: it.isVeg,
    qty: it.qty,
    price: it.price,
    prepTimeMinutes: it.prepTimeMinutes,
    fulfillment: it.fulfillment,
    status: it.status,
  })),
  total: b.total,
  paymentMethod: b.paymentMethod,
  paymentStatus: b.paymentStatus,
  paymentState: b.paymentState,
  status: b.status,
  kitchenStatus: b.status === "cancelled" || b.status === "no_show" ? "cancelled" : b.status === "billed" || b.status === "completed" ? "completed" : "new",
  orderType: b.orderType,
  deliveryFee: b.deliveryFee,
  packagingCharge: b.packagingCharge,
  cancellationReason: b.cancellationReason,
  cancelledBy: b.cancelledBy,
  isDemo: true,
}));
fs.writeFileSync(path.join(publicDemoDir, "demo_analytics.json"), JSON.stringify(demoJson), "utf8");

// Summary stats
const validBookings = generatedBookings.filter((b) => !["cancelled", "no_show"].includes(b.status));
const netRevenue = validBookings.reduce((s, b) => s + b.total, 0);
const repeatCount = [...customerVisitTracker.values()].filter((c) => c.visits >= 2).length;
const cancelCount = generatedBookings.filter((b) => b.status === "cancelled").length;
const noShowCount = generatedBookings.filter((b) => b.status === "no_show").length;

console.log("✅ Synthetic 6-month CafeQ demo dataset generated!");
console.log(`   Date range:        ${generatedBookings[0]?.date} → ${generatedBookings[generatedBookings.length - 1]?.date}`);
console.log(`   Total bookings:    ${generatedBookings.length}`);
console.log(`   Valid orders:      ${validBookings.length}`);
console.log(`   Cancelled:         ${cancelCount} (${((cancelCount / generatedBookings.length) * 100).toFixed(1)}%)`);
console.log(`   No-show:           ${noShowCount} (${((noShowCount / generatedBookings.length) * 100).toFixed(1)}%)`);
console.log(`   Net revenue:       ₹${netRevenue.toFixed(2)}`);
console.log(`   Avg order value:   ₹${(netRevenue / validBookings.length).toFixed(2)}`);
console.log(`   Unique customers:  ${customerVisitTracker.size} (${repeatCount} repeat = ${((repeatCount / customerVisitTracker.size) * 100).toFixed(1)}%)`);
console.log(`   SQL output:        supabase/seed_demo_analytics.sql`);
console.log(`   CSV outputs:       analytics/data/demo_bookings.csv, demo_order_items.csv, demo_menu_items.csv`);
