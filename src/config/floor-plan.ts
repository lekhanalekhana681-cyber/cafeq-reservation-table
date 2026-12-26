/**
 * Single source of truth for the CafeQ top-view floor plan layout and seat counts.
 * Garden: round tables G1–G5
 * Indoor: tables T1–T10, Counter, Entrance, Washroom
 * Separated by a Glass Door.
 */

export type FloorZone = "indoor" | "garden";

export type FloorTable = {
  /** Exact table code stored on bookings & KDS (e.g. "T1", "G1") */
  id: string;
  label: string;
  zone: FloorZone;
  seats: number;
  shape: "round" | "rect";
};

export const FLOOR_TABLES: FloorTable[] = [
  // Garden round tables (G1–G5)
  { id: "G1", label: "G1", zone: "garden", seats: 2, shape: "round" },
  { id: "G2", label: "G2", zone: "garden", seats: 4, shape: "round" },
  { id: "G3", label: "G3", zone: "garden", seats: 4, shape: "round" },
  { id: "G4", label: "G4", zone: "garden", seats: 6, shape: "round" },
  { id: "G5", label: "G5", zone: "garden", seats: 2, shape: "round" },

  // Indoor tables (T1–T10)
  { id: "T1", label: "T1", zone: "indoor", seats: 2, shape: "rect" },
  { id: "T2", label: "T2", zone: "indoor", seats: 2, shape: "rect" },
  { id: "T3", label: "T3", zone: "indoor", seats: 4, shape: "rect" },
  { id: "T4", label: "T4", zone: "indoor", seats: 4, shape: "rect" },
  { id: "T5", label: "T5", zone: "indoor", seats: 4, shape: "rect" },
  { id: "T6", label: "T6", zone: "indoor", seats: 2, shape: "rect" },
  { id: "T7", label: "T7", zone: "indoor", seats: 6, shape: "rect" },
  { id: "T8", label: "T8", zone: "indoor", seats: 4, shape: "rect" },
  { id: "T9", label: "T9", zone: "indoor", seats: 2, shape: "rect" },
  { id: "T10", label: "T10", zone: "indoor", seats: 6, shape: "rect" },
];

export const GARDEN_TABLES = FLOOR_TABLES.filter((t) => t.zone === "garden");
export const INDOOR_TABLES = FLOOR_TABLES.filter((t) => t.zone === "indoor");

const INACTIVE_BOOKING_STATUSES = new Set([
  "cancelled",
  "canceled",
  "completed",
  "billed",
  "no_show",
  "expired",
]);

/**
 * Normalize table inputs so "t-04", "T4", "Table 4", or "g2" compare consistently.
 */
export function normalizeTableCode(raw?: string | null): string {
  if (!raw) return "";
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, " ");
  const tgMatch = /^([TG])\s*-?\s*0*(\d+)$/.exec(cleaned);
  if (tgMatch) {
    return `${tgMatch[1]}${Number(tgMatch[2])}`;
  }
  const tableMatch = /^TABLE\s*#?\s*0*(\d+)$/.exec(cleaned);
  if (tableMatch) {
    return `T${Number(tableMatch[1])}`;
  }
  return cleaned;
}

/**
 * Returns the set of normalized table codes already occupied for a given date & time slot.
 */
export function getOccupiedTableCodes(
  bookings: Array<{
    orderType?: string | null;
    tableNumber?: string | null;
    date?: string | null;
    time?: string | null;
    status?: string | null;
  }>,
  date: string,
  time: string
): Set<string> {
  const occupied = new Set<string>();
  const targetDate = (date || "").trim();
  const targetTime = (time || "").trim();
  if (!targetDate || !targetTime) return occupied;

  for (const b of bookings) {
    if ((b.orderType || "DINE_IN").toUpperCase() !== "DINE_IN") continue;
    if (INACTIVE_BOOKING_STATUSES.has((b.status || "").toLowerCase())) continue;
    if ((b.date || "").trim() !== targetDate) continue;
    if ((b.time || "").trim() !== targetTime) continue;
    const code = normalizeTableCode(b.tableNumber);
    if (code) occupied.add(code);
  }
  return occupied;
}
