/**
 * Single source of truth for the CafeQ WhatsApp click-to-chat number and URLs.
 * Uses literal `import.meta.env.KEY` accesses so Vite statically inlines them at build time.
 * Format: country code first, digits only (no +, spaces, or dashes), e.g. 917349540534.
 */

const procEnv: Record<string, string | undefined> =
  typeof process !== "undefined" && process?.env ? process.env : {};

const clean = (value: string | undefined): string => (typeof value === "string" ? value.trim() : "");
const normalizeDigits = (raw: string): string => raw.replace(/\D/g, "");

export const CAFE_WHATSAPP_NUMBER = normalizeDigits(
  clean(import.meta.env?.CAFE_WHATSAPP_NUMBER) || clean(procEnv.CAFE_WHATSAPP_NUMBER) || "917349540534"
);

/** Display format, e.g. "917349540534" -> "+91 73495 40534". */
export function formatWhatsAppNumber(digits: string = CAFE_WHATSAPP_NUMBER): string {
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return digits ? `+${digits}` : "";
}

export const CAFE_WHATSAPP_DISPLAY = formatWhatsAppNumber(CAFE_WHATSAPP_NUMBER);

export const CAFE_WHATSAPP_URL = `https://wa.me/${CAFE_WHATSAPP_NUMBER}`;

export type WhatsAppBookingDetails = {
  id: string;
  name?: string;
  date?: string;
  time?: string;
  guests?: number | string;
};

/** Build the pre-filled WhatsApp click-to-chat URL for a confirmed booking. */
export function buildBookingWhatsAppUrl({ id, name, date, time, guests }: WhatsAppBookingDetails): string {
  const message =
    `Hi CafeQ! My table booking is confirmed. ` +
    `Booking ID: ${id}, ` +
    `Name: ${name || "Guest"}, ` +
    `Date: ${date || "N/A"}, ` +
    `Time: ${time || "N/A"}, ` +
    `Guests: ${guests ?? "N/A"}.`;
  return `${CAFE_WHATSAPP_URL}?text=${encodeURIComponent(message)}`;
}
