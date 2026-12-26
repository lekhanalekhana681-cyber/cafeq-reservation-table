/**
 * Deterministic 6-Month Synthetic BI Data Generator for CafeQ
 * --------------------------------------------------------------------------
 * Generates realistic Bangalore café reservations, pre-orders, order items,
 * customers, status history, funnel events, and editable COGS estimates for
 * ALL 84 menu items — 100% marked `is_synthetic = true`.
 *
 * Outputs:
 *   1. supabase/seed_synthetic_bi.sql   (idempotent SQL seed for PGlite/staging)
 *   2. analytics/data/*.csv             (UTF-8 BOM CSVs ready for Excel, Power BI & Python)
 *
 * IMPORTANT: Never inserts or deletes real customer records.
 * Run with: npx tsx scripts/seed-synthetic-bi.ts
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { menu, tableTypes } from "../src/data/menu";

// ─── Deterministic PRNG (Mulberry32) so numbers are 100% reproducible ─────────
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261223);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(rand() * arr.length)]!;
const randInt = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;

// Deterministic UUID helper for idempotent SQL seeding (ON CONFLICT DO NOTHING)
function detUuid(namespace: string): string {
  const hex = crypto.createHash("sha256").update(`cafeq-synthetic:${namespace}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// ─── Realistic Estimated COGS % by Category (SYNTHETIC ESTIMATES, editable!) ──
const COGS_RANGE_BY_CATEGORY: Record<string, [number, number]> = {
  "Hot Beverages": [0.24, 0.29],
  "Cold Beverages": [0.25, 0.31],
  "Coffee & Drinks": [0.24, 0.30],
  "Mocktails": [0.22, 0.28],
  "Cocktails (18+)": [0.22, 0.27],
  "Momos (6 pcs)": [0.34, 0.40],
  "Starters & Snacks": [0.33, 0.39],
  "Bites & Sides": [0.30, 0.35],
  "Burgers & Sandwiches": [0.36, 0.42],
  "Pizza & Pasta": [0.33, 0.40],
  "Artisanal Mains": [0.38, 0.44],
  "Fresh & Bowls": [0.36, 0.42],
  "Desserts": [0.30, 0.36],
  "Bakery & Desserts": [0.31, 0.37],
};

// Popularity weights by category to create realistic café sales mix
const CATEGORY_WEIGHT: Record<string, number> = {
  "Hot Beverages": 22,
  "Cold Beverages": 18,
  "Coffee & Drinks": 14,
  "Mocktails": 8,
  "Cocktails (18+)": 5,
  "Momos (6 pcs)": 10,
  "Starters & Snacks": 11,
  "Bites & Sides": 6,
  "Burgers & Sandwiches": 9,
  "Pizza & Pasta": 9,
  "Artisanal Mains": 5,
  "Fresh & Bowls": 4,
  "Desserts": 9,
  "Bakery & Desserts": 6,
};

// ─── Build Menu with Estimated Synthetic Costs (ALL 84 items) ─────────────────
type SeedMenuItem = {
  id: string;
  key: string;
  name: string;
  category: string;
  price: number;
  estimatedCost: number;
  cogsPct: number;
  isVeg: boolean;
  isAlcoholic: boolean;
  prepTimeMinutes: number;
};

const seedMenu: SeedMenuItem[] = menu.map((item) => {
  const [minPct, maxPct] = COGS_RANGE_BY_CATEGORY[item.category] ?? [0.32, 0.38];
  const pct = Number((minPct + rand() * (maxPct - minPct)).toFixed(3));
  const estimatedCost = Math.round(item.price * pct * 100) / 100;
  return {
    id: detUuid(`menu:${item.id}`),
    key: item.id,
    name: item.name,
    category: item.category,
    price: item.price,
    estimatedCost,
    cogsPct: Number((pct * 100).toFixed(1)),
    isVeg: item.isVeg ?? true,
    isAlcoholic: item.isAlcoholic ?? false,
    prepTimeMinutes: item.prepTimeMinutes ?? 10,
  };
});

// Weighted menu selector (also varies by hour: coffee morning, meals lunch, cocktails/mocktails evening)
function pickMenuItem(hourIst: number): SeedMenuItem {
  const weighted = seedMenu.map((item) => {
    let w = (CATEGORY_WEIGHT[item.category] ?? 5) / seedMenu.filter((x) => x.category === item.category).length;
    if (hourIst <= 11 && (item.category === "Hot Beverages" || item.category === "Bakery & Desserts" || item.category === "Coffee & Drinks")) w *= 2.4;
    if (hourIst >= 12 && hourIst <= 15 && (item.category === "Burgers & Sandwiches" || item.category === "Pizza & Pasta" || item.category === "Artisanal Mains" || item.category === "Fresh & Bowls")) w *= 2.2;
    if (hourIst >= 17 && (item.category === "Cold Beverages" || item.category === "Mocktails" || item.category === "Momos (6 pcs)" || item.category === "Starters & Snacks" || item.category === "Desserts")) w *= 1.9;
    if (hourIst >= 19 && item.category === "Cocktails (18+)") w *= 3.0;
    if (hourIst < 17 && item.category === "Cocktails (18+)") w *= 0.1;
    return { item, w };
  });
  const totalW = weighted.reduce((s, x) => s + x.w, 0);
  let r = rand() * totalW;
  for (const entry of weighted) {
    r -= entry.w;
    if (r <= 0) return entry.item;
  }
  return seedMenu[0]!;
}

// ─── Synthetic Physical Tables (matches migration 20261223000000) ─────────────
const PHYSICAL_TABLES = [
  ...Array.from({ length: 5 }, (_, i) => ({ code: `W-0${i + 1}`, type: "window", maxCap: 2 })),
  ...Array.from({ length: 4 }, (_, i) => ({ code: `B-0${i + 1}`, type: "booth", maxCap: 4 })),
  ...Array.from({ length: 4 }, (_, i) => ({ code: `G-0${i + 1}`, type: "courtyard", maxCap: 6 })),
  ...Array.from({ length: 6 }, (_, i) => ({ code: `C-0${i + 1}`, type: "communal", maxCap: 8 })),
  ...Array.from({ length: 6 }, (_, i) => ({ code: `E-0${i + 1}`, type: "counter", maxCap: 2 })),
];

// ─── Synthetic Customers (280 realistic Indian names, clearly fictional phones)
const FIRST_NAMES = [
  "Aarav", "Aditi", "Akash", "Ananya", "Arjun", "Bhavana", "Chaitra", "Darshan",
  "Deepak", "Divya", "Esha", "Gaurav", "Harsha", "Ishita", "Karthik", "Kavya",
  "Kiran", "Meera", "Nikhil", "Nisha", "Pooja", "Pranav", "Priya", "Rahul",
  "Riya", "Rohan", "Sahana", "Sanjay", "Shreya", "Siddharth", "Sneha", "Surya",
  "Tanvi", "Varun", "Vidya", "Vikram", "Yash", "Zoya",
];
const LAST_NAMES = [
  "Rao", "Nair", "Sharma", "Kulkarni", "Reddy", "Menon", "Patel", "Iyer",
  "Joshi", "Verma", "Desai", "Bhat", "Hegde", "Shetty", "Gowda", "Gupta",
  "Pillai", "Kumar", "Murthy", "Kamath",
];

type SeedCustomer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  tier: "champion" | "regular" | "occasional" | "churned" | "new_recent";
  firstAllowedDay: number;
  lastAllowedDay: number;
};

const START_DATE = new Date("2026-06-23T00:00:00+05:30");
const TOTAL_DAYS = 183; // ~6 months: 2026-06-23 to 2026-12-22 IST

const customers: SeedCustomer[] = Array.from({ length: 280 }, (_, idx) => {
  const r = rand();
  let tier: SeedCustomer["tier"] = "occasional";
  let firstAllowedDay = randInt(0, TOTAL_DAYS - 30);
  let lastAllowedDay = TOTAL_DAYS - 1;

  if (r < 0.08) {
    tier = "champion"; // loyal VIPs across all 6 months
    firstAllowedDay = randInt(0, 40);
  } else if (r < 0.25) {
    tier = "regular";
    firstAllowedDay = randInt(0, 80);
  } else if (r < 0.40) {
    tier = "churned"; // visited months 1-3, stopped returning (great for At-Risk RFM!)
    firstAllowedDay = randInt(0, 60);
    lastAllowedDay = randInt(60, 115);
  } else if (r < 0.62) {
    tier = "new_recent"; // joined in final 45 days
    firstAllowedDay = randInt(TOTAL_DAYS - 45, TOTAL_DAYS - 2);
  }

  const name = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
  // Fictional test-safe phone range (+91 60000 00xxx)
  const phone = `60000${String(10000 + idx).slice(-5)}`;
  const slug = name.toLowerCase().replace(/\s+/g, ".") + idx;
  return {
    id: detUuid(`cust:${idx}`),
    name,
    phone,
    email: `${slug}@demo.cafeq.invalid`,
    tier,
    firstAllowedDay,
    lastAllowedDay,
  };
});

// Pick a customer eligible for day index `d` with realistic repeat loyalty weights
function pickCustomerForDay(dayIdx: number): SeedCustomer {
  const eligible = customers.filter((c) => dayIdx >= c.firstAllowedDay && dayIdx <= c.lastAllowedDay);
  const pool = eligible.length > 0 ? eligible : customers;
  const weights = pool.map((c) => {
    if (c.tier === "champion") return 7.5;
    if (c.tier === "regular") return 3.6;
    if (c.tier === "churned") return 2.2;
    if (c.tier === "new_recent") return 2.0;
    return 1.0;
  });
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return pool[i]!;
  }
  return pool[0]!;
}

// Hour weights (IST) reflecting café morning + lunch rush + strong evening peak
const HOUR_SLOTS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
function pickHour(isWeekend: boolean): number {
  const weights = isWeekend
    ? [4, 7, 10, 13, 14, 10, 7, 9, 14, 18, 20, 16, 9] // strong brunch + dinner
    : [5, 7, 6, 14, 15, 9, 5, 8, 14, 17, 18, 12, 6]; // lunch & evening rush
  const total = weights.reduce((s, w) => s + w, 0);
  let r = rand() * total;
  for (let i = 0; i < HOUR_SLOTS.length; i++) {
    r -= weights[i]!;
    if (r <= 0) return HOUR_SLOTS[i]!;
  }
  return 19;
}

function addDaysIst(base: Date, days: number): { isoDate: string; dow: number } {
  const dt = new Date(base.getTime() + days * 86_400_000);
  const ist = new Date(dt.getTime() + 330 * 60_000);
  const isoDate = ist.toISOString().slice(0, 10);
  const dow = ist.getUTCDay(); // 0=Sun..6=Sat
  return { isoDate, dow };
}

// ─── Generate Bookings, Orders, Order Items, Status History & Funnel Events ───
type GenBooking = {
  id: string;
  code: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  date: string;
  time: string;
  hourIst: number;
  weekdayNum: number;
  party: number;
  orderType: "DINE_IN" | "TAKEAWAY" | "DELIVERY";
  tableCode: string | null;
  tableType: string;
  seating: string;
  status: "pending" | "confirmed" | "completed" | "billed" | "cancelled" | "no_show" | "expired";
  paymentMethod: "pay_on_arrival" | "online_razorpay" | "upi_razorpay" | "upi_prepay";
  paymentStatus: "paid" | "pending_cash" | "failed" | "refunded";
  paymentState: "PAID" | "UNPAID" | "REFUNDED" | "FORFEITED";
  hasPreorder: boolean;
  isPeakHour: boolean;
  depositRequired: boolean;
  depositAmount: number;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  packagingPaise: number;
  deliveryPaise: number;
  totalPaise: number;
  costPaise: number;
  createdAtIso: string;
  completedAtIso: string | null;
  cancellationReason: string | null;
  items: {
    id: string;
    menuItemId: string;
    name: string;
    category: string;
    isVeg: boolean;
    qty: number;
    unitPricePaise: number;
    unitCostPaise: number;
    fulfillment: "pre_ordered" | "at_table";
  }[];
};

type GenFunnelEvent = {
  id: string;
  sessionId: string;
  eventName: string;
  orderType: string | null;
  bookingCode: string | null;
  stepNumber: number;
  occurredAtIso: string;
};

const bookings: GenBooking[] = [];
const funnelEvents: GenFunnelEvent[] = [];
const occupiedSlots = new Map<string, Array<{ start: number; end: number }>>();
const custStats = new Map<string, { visits: number; spent: number; firstDate: string; lastDate: string }>();

let bookingSeq = 0;

for (let d = 0; d < TOTAL_DAYS; d++) {
  const { isoDate, dow } = addDaysIst(START_DATE, d);
  const isWeekend = dow === 0 || dow === 5 || dow === 6;
  const weekdayNum = dow === 0 ? 7 : dow;
  // ~6.5% monthly upward growth across 6 months (0.85 -> 1.18 multiplier)
  const growthFactor = 0.85 + (d / TOTAL_DAYS) * 0.34;
  // Slight festive bump in Nov/Dec
  const month = Number(isoDate.slice(5, 7));
  const festiveBoost = month === 11 || month === 12 ? 1.12 : 1.0;

  const baseBookings = isWeekend ? randInt(13, 19) : randInt(7, 12);
  const dailyCount = Math.max(4, Math.round(baseBookings * growthFactor * festiveBoost));

  // Create extra abandoned funnel sessions (realistic ~60-72% overall form conversion)
  const abandonedSessions = Math.max(1, Math.round(dailyCount * (0.35 + rand() * 0.2)));
  for (let a = 0; a < abandonedSessions; a++) {
    const sessId = `syn-abn-${isoDate}-${a}`;
    const hr = pickHour(isWeekend);
    const ts = `${isoDate}T${String(hr).padStart(2, "0")}:${String(randInt(0, 50)).padStart(2, "0")}:00+05:30`;
    const oType = rand() < 0.65 ? "DINE_IN" : rand() < 0.85 ? "TAKEAWAY" : "DELIVERY";
    funnelEvents.push({ id: detUuid(`fe:${sessId}:1`), sessionId: sessId, eventName: "form_started", orderType: oType, bookingCode: null, stepNumber: 1, occurredAtIso: ts });
    if (rand() < 0.78) {
      funnelEvents.push({ id: detUuid(`fe:${sessId}:2`), sessionId: sessId, eventName: "order_type_selected", orderType: oType, bookingCode: null, stepNumber: 1, occurredAtIso: ts });
    }
    if (rand() < 0.55) {
      funnelEvents.push({ id: detUuid(`fe:${sessId}:3`), sessionId: sessId, eventName: "slot_selected", orderType: oType, bookingCode: null, stepNumber: 2, occurredAtIso: ts });
    }
    if (rand() < 0.30) {
      funnelEvents.push({ id: detUuid(`fe:${sessId}:4`), sessionId: sessId, eventName: "checkout_started", orderType: oType, bookingCode: null, stepNumber: 3, occurredAtIso: ts });
      if (rand() < 0.65) {
        funnelEvents.push({ id: detUuid(`fe:${sessId}:5`), sessionId: sessId, eventName: "payment_failed", orderType: oType, bookingCode: null, stepNumber: 3, occurredAtIso: ts });
      }
    }
  }

  for (let i = 0; i < dailyCount; i++) {
    bookingSeq++;
    const cust = pickCustomerForDay(d);
    const hourIst = pickHour(isWeekend);
    const minute = pick([0, 30]);
    const timeStr = `${String(hourIst).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    const isPeakHour = (hourIst >= 12 && hourIst <= 14) || (hourIst >= 18 && hourIst <= 21);

    const oRoll = rand();
    const orderType: GenBooking["orderType"] =
      oRoll < 0.62 ? "DINE_IN" : oRoll < 0.86 ? "TAKEAWAY" : "DELIVERY";

    const party =
      orderType !== "DINE_IN"
        ? 1
        : isWeekend
        ? pick([2, 2, 3, 4, 4, 5, 6])
        : pick([1, 2, 2, 2, 3, 4]);

    // Assign a non-overlapping physical table for DINE_IN bookings
    let tableCode: string | null = null;
    let tableType = "standard";
    let seating = `Order: ${orderType}`;
    if (orderType === "DINE_IN") {
      const startMins = hourIst * 60 + minute;
      const endMins = startMins + 90;
      const candidates = PHYSICAL_TABLES.filter((t) => t.maxCap >= party).sort(() => rand() - 0.5);
      let chosen = candidates.find((t) => {
        const key = `${isoDate}|${t.code}`;
        const slots = occupiedSlots.get(key) ?? [];
        return slots.every((s) => !(startMins < s.end && endMins > s.start));
      });
      if (!chosen) continue; // skip if café fully booked for this slot
      const key = `${isoDate}|${chosen.code}`;
      const slots = occupiedSlots.get(key) ?? [];
      slots.push({ start: startMins, end: endMins });
      occupiedSlots.set(key, slots);
      tableCode = chosen.code;
      tableType = chosen.type;
      seating = tableTypes.find((tt) => tt.id === chosen.type)?.name ?? chosen.type;
    }

    const hasPreorder = orderType !== "DINE_IN" ? true : rand() < 0.52;
    const itemCount = hasPreorder
      ? Math.min(6, Math.max(1, party + randInt(0, 2)))
      : rand() < 0.9
      ? Math.min(5, Math.max(1, party + randInt(0, 1)))
      : 0;

    // Pick unique items per booking for cleaner baskets
    const itemMap = new Map<string, GenBooking["items"][number]>();
    for (let k = 0; k < itemCount; k++) {
      const mi = pickMenuItem(hourIst);
      const existing = itemMap.get(mi.id);
      if (existing) {
        existing.qty = Math.min(4, existing.qty + 1);
      } else {
        itemMap.set(mi.id, {
          id: detUuid(`oi:${bookingSeq}:${mi.key}`),
          menuItemId: mi.id,
          name: mi.name,
          category: mi.category,
          isVeg: mi.isVeg,
          qty: rand() < 0.25 ? 2 : 1,
          unitPricePaise: Math.round(mi.price * 100),
          unitCostPaise: Math.round(mi.estimatedCost * 100),
          fulfillment: hasPreorder ? "pre_ordered" : "at_table",
        });
      }
    }
    const items = Array.from(itemMap.values());
    const subtotalPaise = items.reduce((s, it) => s + it.qty * it.unitPricePaise, 0);
    const costPaise = items.reduce((s, it) => s + it.qty * it.unitCostPaise, 0);
    const cgstPaise = Math.round(subtotalPaise * 0.025);
    const sgstPaise = Math.round(subtotalPaise * 0.025);
    const packagingPaise = orderType === "TAKEAWAY" ? 3000 : 0;
    const deliveryPaise = orderType === "DELIVERY" ? 4000 : 0;
    const totalPaise = subtotalPaise + cgstPaise + sgstPaise + packagingPaise + deliveryPaise;

    // Payment method & realistic deposit effect on no-shows
    const pmRoll = rand();
    const paymentMethod: GenBooking["paymentMethod"] =
      pmRoll < 0.38 ? "upi_razorpay" : pmRoll < 0.56 ? "online_razorpay" : pmRoll < 0.68 ? "upi_prepay" : "pay_on_arrival";
    const depositRequired = orderType === "DINE_IN" && isPeakHour && party >= 4;
    const depositAmount = depositRequired ? 100 : 0;

    // Status distribution (recent last 3 days have a few confirmed/pending)
    const isRecent = d >= TOTAL_DAYS - 3;
    const sRoll = rand();
    let status: GenBooking["status"];
    let cancellationReason: string | null = null;
    if (isRecent && sRoll > 0.68) {
      status = sRoll > 0.88 ? "pending" : "confirmed";
    } else {
      // Higher no-show probability when unpaid cash vs. prepaid online
      const noShowProb = paymentMethod === "pay_on_arrival" ? 0.075 : 0.022;
      const cancelProb = isWeekend && hourIst >= 18 ? 0.13 : 0.085;
      if (sRoll < noShowProb && orderType === "DINE_IN") {
        status = "no_show";
      } else if (sRoll < noShowProb + cancelProb) {
        status = "cancelled";
        cancellationReason = pick([
          "Change of plans",
          "Traffic delay",
          "Group size changed",
          "Weather",
          "Duplicate booking",
        ]);
      } else if (sRoll > 0.985 && hasPreorder && paymentMethod !== "pay_on_arrival") {
        status = "expired";
      } else {
        status = rand() < 0.62 ? "billed" : "completed";
      }
    }

    // Remove slot from occupied if terminal non-active? Actually leave safe so no overlap regardless.
    const isPaid = status === "completed" || status === "billed" || (paymentMethod !== "pay_on_arrival" && status === "confirmed");
    const paymentState: GenBooking["paymentState"] =
      status === "cancelled" && paymentMethod !== "pay_on_arrival"
        ? "REFUNDED"
        : status === "no_show" && paymentMethod !== "pay_on_arrival"
        ? "FORFEITED"
        : isPaid
        ? "PAID"
        : "UNPAID";
    const paymentStatus: GenBooking["paymentStatus"] =
      paymentState === "PAID"
        ? "paid"
        : paymentState === "REFUNDED"
        ? "refunded"
        : status === "expired"
        ? "failed"
        : "pending_cash";

    // Lead time: booked 1–36 hours ahead (DINE_IN) or 15–90 mins ahead (TAKEAWAY/DELIVERY)
    const leadHours = orderType === "DINE_IN" ? randInt(1, 36) : 0.5 + rand() * 1.2;
    const slotMs = new Date(`${isoDate}T${timeStr}:00+05:30`).getTime();
    const createdMs = slotMs - Math.round(leadHours * 3_600_000);
    const createdAtIso = new Date(createdMs).toISOString();
    const completedAtIso =
      status === "completed" || status === "billed"
        ? new Date(slotMs + randInt(35, 95) * 60_000).toISOString()
        : null;

    const code = `CQ-S${String(bookingSeq).padStart(5, "0")}`;
    bookings.push({
      id: detUuid(`bkg:${code}`),
      code,
      customerId: cust.id,
      customerName: cust.name,
      customerPhone: cust.phone,
      customerEmail: cust.email,
      date: isoDate,
      time: timeStr,
      hourIst,
      weekdayNum,
      party,
      orderType,
      tableCode,
      tableType,
      seating,
      status,
      paymentMethod,
      paymentStatus,
      paymentState,
      hasPreorder,
      isPeakHour,
      depositRequired,
      depositAmount,
      subtotalPaise,
      cgstPaise,
      sgstPaise,
      packagingPaise,
      deliveryPaise,
      totalPaise,
      costPaise,
      createdAtIso,
      completedAtIso,
      cancellationReason,
      items,
    });

    // Update customer aggregate stats (ONLY realized revenue counts!)
    if (status === "completed" || status === "billed") {
      const prev = custStats.get(cust.id) ?? { visits: 0, spent: 0, firstDate: isoDate, lastDate: isoDate };
      prev.visits += 1;
      prev.spent += Math.round(totalPaise / 100);
      if (isoDate < prev.firstDate) prev.firstDate = isoDate;
      if (isoDate > prev.lastDate) prev.lastDate = isoDate;
      custStats.set(cust.id, prev);
    }

    // Track matching successful funnel session
    const sessId = `syn-ok-${code}`;
    funnelEvents.push({ id: detUuid(`fe:${sessId}:1`), sessionId: sessId, eventName: "form_started", orderType, bookingCode: code, stepNumber: 1, occurredAtIso: createdAtIso });
    funnelEvents.push({ id: detUuid(`fe:${sessId}:2`), sessionId: sessId, eventName: "order_type_selected", orderType, bookingCode: code, stepNumber: 1, occurredAtIso: createdAtIso });
    funnelEvents.push({ id: detUuid(`fe:${sessId}:3`), sessionId: sessId, eventName: "slot_selected", orderType, bookingCode: code, stepNumber: 2, occurredAtIso: createdAtIso });
    if (hasPreorder) {
      funnelEvents.push({ id: detUuid(`fe:${sessId}:4`), sessionId: sessId, eventName: "preorder_added", orderType, bookingCode: code, stepNumber: 2, occurredAtIso: createdAtIso });
    }
    funnelEvents.push({ id: detUuid(`fe:${sessId}:5`), sessionId: sessId, eventName: "checkout_started", orderType, bookingCode: code, stepNumber: 3, occurredAtIso: createdAtIso });
    funnelEvents.push({ id: detUuid(`fe:${sessId}:6`), sessionId: sessId, eventName: "booking_submitted", orderType, bookingCode: code, stepNumber: 4, occurredAtIso: createdAtIso });
  }
}

// ─── SQL Escape Helper ────────────────────────────────────────────────────────
const sqlStr = (s: string | null | undefined) => (s == null ? "NULL" : `'${String(s).replace(/'/g, "''")}'`);

// ─── Write supabase/seed_synthetic_bi.sql ─────────────────────────────────────
const sqlLines: string[] = [
  "-- ==============================================================================",
  "-- CafeQ Phase 2: 6-Month Synthetic BI Dataset (AUTO-GENERATED)",
  `-- Range: 2026-06-23 to 2026-12-22 (Asia/Kolkata) | Bookings: ${bookings.length}`,
  `-- Customers: ${customers.length} | Menu items: ${seedMenu.length} (COGS = SYNTHETIC ESTIMATES)`,
  `-- Funnel events: ${funnelEvents.length}`,
  "--",
  "-- ALL rows are marked is_synthetic = true (and menu costs cost_is_estimated = true).",
  "-- Real customer data is NEVER touched or deleted.",
  "--",
  "-- Safe cleanup command (removes ONLY synthetic demo rows):",
  "--   DELETE FROM public.booking_form_events WHERE is_synthetic = true;",
  "--   DELETE FROM public.bookings WHERE is_synthetic = true;",
  "--   DELETE FROM public.customers WHERE is_synthetic = true;",
  "--   UPDATE public.menu_items SET cost = NULL, cost_is_estimated = false WHERE cost_is_estimated = true;",
  "-- ==============================================================================",
  "",
  "BEGIN;",
  "",
  "-- Disable double-booking/status-flow triggers during bulk historical seed ONLY inside this txn",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_order_status_flow;",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_prepare_preorder_payment;",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_check_payment_method_rules;",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_enforce_order_type_rules;",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_kds_reset_new_order_items;",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_zz_price_takeaway_on_server;",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_guard_upi_qr_status;",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_bi_sync_booking_to_orders;",
  "ALTER TABLE public.bookings DISABLE TRIGGER trg_bi_log_booking_status_history;",
  "",
  "-- 1. Upsert all 84 menu items with EDITABLE synthetic COGS estimates",
];

for (const m of seedMenu) {
  sqlLines.push(
    `INSERT INTO public.menu_items (id, name, category, price, cost, cost_is_estimated, is_veg, is_alcoholic, is_available, prep_time_minutes)` +
      ` VALUES (${sqlStr(m.id)}, ${sqlStr(m.name)}, ${sqlStr(m.category)}, ${m.price}, ${m.estimatedCost}, true, ${m.isVeg}, ${m.isAlcoholic}, true, ${m.prepTimeMinutes})` +
      ` ON CONFLICT (name) DO UPDATE SET` +
      ` cost = COALESCE(public.menu_items.cost, EXCLUDED.cost),` +
      ` cost_is_estimated = CASE WHEN public.menu_items.cost IS NULL THEN true ELSE public.menu_items.cost_is_estimated END;`
  );
}

sqlLines.push("", "-- 2. Seed synthetic customers (is_synthetic = true)");
for (const c of customers) {
  const st = custStats.get(c.id);
  const visits = st?.visits ?? 0;
  const spent = st?.spent ?? 0;
  const firstAt = st ? `${st.firstDate}T12:00:00+05:30` : "2026-07-01T12:00:00+05:30";
  const lastAt = st ? `${st.lastDate}T12:00:00+05:30` : firstAt;
  sqlLines.push(
    `INSERT INTO public.customers (id, phone, name, email, visit_count, total_spent, first_visited_at, last_visited_at, is_synthetic)` +
      ` VALUES (${sqlStr(c.id)}, ${sqlStr(c.phone)}, ${sqlStr(c.name)}, ${sqlStr(c.email)}, ${visits}, ${spent}, ${sqlStr(firstAt)}, ${sqlStr(lastAt)}, true)` +
      ` ON CONFLICT (phone) DO NOTHING;`
  );
}

sqlLines.push("", "-- 3. Seed synthetic bookings, orders, order_items, and status history");
for (const b of bookings) {
  const itemsJson = JSON.stringify(
    b.items.map((it) => ({
      id: it.menuItemId,
      name: it.name,
      category: it.category,
      qty: it.qty,
      price: it.unitPricePaise / 100,
      isVeg: it.isVeg,
      fulfillment: it.fulfillment,
      status: b.status === "completed" || b.status === "billed" ? "SERVED" : b.status === "cancelled" ? "CANCELLED" : "PENDING",
    }))
  );
  const tableLookup = b.tableCode
    ? `(SELECT id FROM public.cafe_tables WHERE table_code = ${sqlStr(b.tableCode)} LIMIT 1)`
    : "NULL";

  sqlLines.push(
    `INSERT INTO public.bookings (id, code, date, time, party, seating, table_type, table_number, cafe_table_id, order_type, has_preorder, is_peak_hour, deposit_required, deposit_amount, name, phone, customer_name, customer_phone, customer_email, customer_id, items, total, total_amount_paise, packaging_charge, delivery_fee, payment_method, payment_status, payment_state, status, kitchen_status, cancellation_reason, completed_at, is_synthetic, created_at)` +
      ` VALUES (${sqlStr(b.id)}, ${sqlStr(b.code)}, ${sqlStr(b.date)}, ${sqlStr(b.time)}, ${b.party}, ${sqlStr(b.seating)}, ${sqlStr(b.tableType)}, ${sqlStr(b.tableCode)}, ${tableLookup}, ${sqlStr(b.orderType)}::public.order_type_enum, ${b.hasPreorder}, ${b.isPeakHour}, ${b.depositRequired}, ${b.depositAmount}, ${sqlStr(b.customerName)}, ${sqlStr(b.customerPhone)}, ${sqlStr(b.customerName)}, ${sqlStr(b.customerPhone)}, ${sqlStr(b.customerEmail)}, ${sqlStr(b.customerId)}, ${sqlStr(itemsJson)}::jsonb, ${(b.totalPaise / 100).toFixed(2)}, ${b.totalPaise}, ${(b.packagingPaise / 100).toFixed(2)}, ${(b.deliveryPaise / 100).toFixed(2)}, ${sqlStr(b.paymentMethod)}, ${sqlStr(b.paymentStatus)}, ${sqlStr(b.paymentState)}, ${sqlStr(b.status)}, ${b.status === "completed" || b.status === "billed" ? "'completed'" : b.status === "cancelled" ? "'cancelled'" : "'new'"}, ${sqlStr(b.cancellationReason)}, ${sqlStr(b.completedAtIso)}, true, ${sqlStr(b.createdAtIso)})` +
      ` ON CONFLICT (code) DO NOTHING;`
  );

  const orderId = detUuid(`ord:${b.code}`);
  sqlLines.push(
    `INSERT INTO public.orders (id, booking_id, booking_code, customer_id, order_type, status, payment_state, subtotal_paise, cgst_paise, sgst_paise, packaging_charge_paise, delivery_fee_paise, total_paise, is_synthetic, ordered_at, completed_at)` +
      ` VALUES (${sqlStr(orderId)}, ${sqlStr(b.id)}, ${sqlStr(b.code)}, ${sqlStr(b.customerId)}, ${sqlStr(b.orderType)}::public.order_type_enum, ${sqlStr(b.status)}, ${sqlStr(b.paymentState)}, ${b.subtotalPaise}, ${b.cgstPaise}, ${b.sgstPaise}, ${b.packagingPaise}, ${b.deliveryPaise}, ${b.totalPaise}, true, ${sqlStr(b.createdAtIso)}, ${sqlStr(b.completedAtIso)})` +
      ` ON CONFLICT (booking_id) DO NOTHING;`
  );

  for (const it of b.items) {
    sqlLines.push(
      `INSERT INTO public.order_items (id, order_id, menu_item_id, menu_category_id, item_name_at_sale, category_name_at_sale, quantity, unit_price_paise, unit_cost_paise, fulfillment, kitchen_status, is_veg, is_synthetic, created_at)` +
        ` SELECT ${sqlStr(it.id)}, o.id, m.id, m.category_id, ${sqlStr(it.name)}, ${sqlStr(it.category)}, ${it.qty}, ${it.unitPricePaise}, ${it.unitCostPaise}, ${sqlStr(it.fulfillment)}, ${b.status === "completed" || b.status === "billed" ? "'SERVED'" : "'PENDING'"}, ${it.isVeg}, true, ${sqlStr(b.createdAtIso)}` +
        ` FROM public.orders o LEFT JOIN public.menu_items m ON lower(m.name) = lower(${sqlStr(it.name)})` +
        ` WHERE o.booking_code = ${sqlStr(b.code)}` +
        ` ON CONFLICT (id) DO NOTHING;`
    );
  }

  // Status history chain
  sqlLines.push(
    `INSERT INTO public.booking_status_history (id, booking_id, booking_code, old_status, new_status, changed_by, source, reason, is_synthetic, changed_at)` +
      ` VALUES (${sqlStr(detUuid(`hist:${b.code}:1`))}, ${sqlStr(b.id)}, ${sqlStr(b.code)}, NULL, 'pending', 'synthetic_seed', 'seed_script', NULL, true, ${sqlStr(b.createdAtIso)})` +
      ` ON CONFLICT (id) DO NOTHING;`
  );
  if (b.status !== "pending") {
    sqlLines.push(
      `INSERT INTO public.booking_status_history (id, booking_id, booking_code, old_status, new_status, changed_by, source, reason, is_synthetic, changed_at)` +
        ` VALUES (${sqlStr(detUuid(`hist:${b.code}:2`))}, ${sqlStr(b.id)}, ${sqlStr(b.code)}, 'pending', ${sqlStr(b.status)}, 'synthetic_seed', 'seed_script', ${sqlStr(b.cancellationReason)}, true, ${sqlStr(b.completedAtIso ?? b.createdAtIso)})` +
        ` ON CONFLICT (id) DO NOTHING;`
    );
  }
}

sqlLines.push("", "-- 4. Seed booking funnel events (is_synthetic = true)");
for (const ev of funnelEvents) {
  sqlLines.push(
    `INSERT INTO public.booking_form_events (id, session_id, event_name, order_type, booking_code, step_number, is_synthetic, occurred_at)` +
      ` VALUES (${sqlStr(ev.id)}, ${sqlStr(ev.sessionId)}, ${sqlStr(ev.eventName)}, ${sqlStr(ev.orderType)}, ${sqlStr(ev.bookingCode)}, ${ev.stepNumber}, true, ${sqlStr(ev.occurredAtIso)})` +
      ` ON CONFLICT (id) DO NOTHING;`
  );
}

sqlLines.push(
  "",
  "-- Re-enable all live triggers immediately",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_order_status_flow;",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_prepare_preorder_payment;",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_check_payment_method_rules;",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_enforce_order_type_rules;",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_kds_reset_new_order_items;",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_zz_price_takeaway_on_server;",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_guard_upi_qr_status;",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_bi_sync_booking_to_orders;",
  "ALTER TABLE public.bookings ENABLE TRIGGER trg_bi_log_booking_status_history;",
  "",
  "COMMIT;"
);

const sqlOutPath = path.join(process.cwd(), "supabase", "seed_synthetic_bi.sql");
fs.writeFileSync(sqlOutPath, sqlLines.join("\n"), "utf8");

// ─── Write UTF-8 BOM CSV exports for Excel, Power BI & Python EDA ─────────────
const csvDir = path.join(process.cwd(), "analytics", "data");
fs.mkdirSync(csvDir, { recursive: true });

function writeCsv(filename: string, headers: string[], rows: unknown[][]) {
  const esc = (v: unknown) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const body = [headers.join(","), ...rows.map((r) => r.map(esc).join(","))].join("\r\n");
  fs.writeFileSync(path.join(csvDir, filename), `\uFEFF${body}\r\n`, "utf8");
}

writeCsv(
  "menu_costs_estimated.csv",
  ["menu_item_id", "item_name", "category", "price_inr", "estimated_cost_inr", "estimated_cogs_pct", "unit_margin_inr", "cost_basis", "is_veg", "is_alcoholic", "prep_time_minutes"],
  seedMenu.map((m) => [m.id, m.name, m.category, m.price, m.estimatedCost, m.cogsPct, Number((m.price - m.estimatedCost).toFixed(2)), "synthetic_estimate", m.isVeg, m.isAlcoholic, m.prepTimeMinutes])
);

writeCsv(
  "customers.csv",
  ["customer_id", "customer_name", "phone_synthetic", "tier_label_generator", "completed_visits", "total_spent_inr", "first_visit_ist", "last_visit_ist", "is_synthetic"],
  customers.map((c) => {
    const st = custStats.get(c.id);
    return [c.id, c.name, c.phone, c.tier, st?.visits ?? 0, st?.spent ?? 0, st?.firstDate ?? "", st?.lastDate ?? "", true];
  })
);

writeCsv(
  "bookings.csv",
  ["booking_code", "customer_id", "reservation_date_ist", "slot_time_ist", "slot_hour_ist", "weekday_num", "party_size", "order_type", "table_code", "table_type", "booking_status", "is_realized_revenue", "payment_method", "payment_state", "has_preorder", "is_peak_hour", "gross_order_value_inr", "revenue_inr", "net_food_revenue_inr", "tax_inr", "cogs_inr", "gross_profit_inr", "cancellation_reason", "is_synthetic"],
  bookings.map((b) => {
    const realized = b.status === "completed" || b.status === "billed";
    const netFood = realized ? b.subtotalPaise / 100 : 0;
    const cogs = realized ? b.costPaise / 100 : 0;
    return [
      b.code, b.customerId, b.date, b.time, b.hourIst, b.weekdayNum, b.party, b.orderType,
      b.tableCode ?? "", b.tableType, b.status, realized, b.paymentMethod, b.paymentState,
      b.hasPreorder, b.isPeakHour, (b.totalPaise / 100).toFixed(2),
      realized ? (b.totalPaise / 100).toFixed(2) : "0.00",
      netFood.toFixed(2),
      realized ? ((b.cgstPaise + b.sgstPaise) / 100).toFixed(2) : "0.00",
      cogs.toFixed(2),
      (netFood - cogs).toFixed(2),
      b.cancellationReason ?? "",
      true,
    ];
  })
);

const allOrderItemsRows: unknown[][] = [];
for (const b of bookings) {
  const realized = b.status === "completed" || b.status === "billed";
  for (const it of b.items) {
    const rev = realized ? (it.qty * it.unitPricePaise) / 100 : 0;
    const cost = realized ? (it.qty * it.unitCostPaise) / 100 : 0;
    allOrderItemsRows.push([
      b.code, b.date, b.orderType, b.status, realized, it.name, it.category, it.isVeg,
      it.fulfillment, it.qty, (it.unitPricePaise / 100).toFixed(2), (it.unitCostPaise / 100).toFixed(2),
      rev.toFixed(2), cost.toFixed(2), (rev - cost).toFixed(2), true,
    ]);
  }
}
writeCsv(
  "order_items.csv",
  ["booking_code", "order_date_ist", "order_type", "order_status", "is_realized_revenue", "item_name", "category_name", "is_veg", "fulfillment", "quantity", "unit_price_inr", "unit_cost_inr", "line_revenue_inr", "line_cost_inr", "line_profit_inr", "is_synthetic"],
  allOrderItemsRows
);

writeCsv(
  "funnel_events.csv",
  ["event_id", "session_id", "event_name", "order_type", "booking_code", "step_number", "occurred_at", "is_synthetic"],
  funnelEvents.map((e) => [e.id, e.sessionId, e.eventName, e.orderType ?? "", e.bookingCode ?? "", e.stepNumber, e.occurredAtIso, true])
);

// Daily rollup CSV for instant Excel/Python forecasting
const dailyMap = new Map<string, { total: number; comp: number; canc: number; ns: number; rev: number; food: number; cost: number }>();
for (const b of bookings) {
  const cur = dailyMap.get(b.date) ?? { total: 0, comp: 0, canc: 0, ns: 0, rev: 0, food: 0, cost: 0 };
  cur.total++;
  if (b.status === "completed" || b.status === "billed") {
    cur.comp++;
    cur.rev += b.totalPaise / 100;
    cur.food += b.subtotalPaise / 100;
    cur.cost += b.costPaise / 100;
  } else if (b.status === "cancelled") {
    cur.canc++;
  } else if (b.status === "no_show") {
    cur.ns++;
  }
  dailyMap.set(b.date, cur);
}
writeCsv(
  "daily_kpis.csv",
  ["report_date_ist", "total_bookings", "completed_bookings", "cancelled_bookings", "no_show_bookings", "revenue_inr", "net_food_revenue_inr", "cogs_inr", "gross_profit_inr", "aov_inr", "is_synthetic"],
  Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([dt, x]) => [
      dt, x.total, x.comp, x.canc, x.ns, x.rev.toFixed(2), x.food.toFixed(2), x.cost.toFixed(2),
      (x.food - x.cost).toFixed(2), x.comp > 0 ? (x.rev / x.comp).toFixed(2) : "0.00", true,
    ])
);

const realizedBookings = bookings.filter((b) => b.status === "completed" || b.status === "billed");
const totalRev = realizedBookings.reduce((s, b) => s + b.totalPaise, 0) / 100;
console.log(`✅ Generated supabase/seed_synthetic_bi.sql and analytics/data/*.csv`);
console.log(`   Menu items (synthetic COGS): ${seedMenu.length}`);
console.log(`   Customers (is_synthetic=true): ${customers.length}`);
console.log(`   Total bookings: ${bookings.length} | Completed/Billed: ${realizedBookings.length}`);
console.log(`   Realized revenue (excl. cancelled/no_show/pending/expired): ₹${totalRev.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
console.log(`   Order items: ${allOrderItemsRows.length} | Funnel events: ${funnelEvents.length}`);
