/**
 * Cafe UPI details for pre-order UPI intent buttons & dynamic QR code.
 * Set in .env (or Vercel Environment Variables) and redeploy:
 *   CAFE_UPI_ID=yourcafe@upi
 *   CAFE_UPI_NAME=CafeQ
 * (VITE_CAFE_UPI_ID and VITE_CAFE_UPI_NAME are also supported.)
 *
 * IMPORTANT: Vite ONLY statically replaces literal `import.meta.env.KEY` accesses
 * during `vite build`. Never use dynamic bracket lookup (`import.meta.env[key]`).
 */

const procEnv: Record<string, string | undefined> =
  typeof process !== "undefined" && process?.env ? process.env : {};

const clean = (value: string | undefined): string => (typeof value === "string" ? value.trim() : "");

export const CAFE_UPI_ID: string =
  clean(import.meta.env?.CAFE_UPI_ID) ||
  clean(import.meta.env?.VITE_CAFE_UPI_ID) ||
  clean(procEnv.CAFE_UPI_ID) ||
  clean(procEnv.VITE_CAFE_UPI_ID);

export const CAFE_UPI_NAME: string =
  clean(import.meta.env?.CAFE_UPI_NAME) ||
  clean(import.meta.env?.VITE_CAFE_UPI_NAME) ||
  clean(import.meta.env?.CAFE_PAYEE_NAME) ||
  clean(procEnv.CAFE_UPI_NAME) ||
  clean(procEnv.VITE_CAFE_UPI_NAME) ||
  clean(procEnv.CAFE_PAYEE_NAME) ||
  "CafeQ";

/** Kept for backwards compatibility with existing imports */
export const CAFE_PAYEE_NAME: string = CAFE_UPI_NAME;

/** Static PhonePe QR (no amount in it — the customer types the amount). */
export const CAFE_STATIC_QR_URL = "/images/cafeq-phonepe-qr.jpeg";

/**
 * upi://pay?pa=<id>&pn=<name>&am=<amount>&cu=INR&tn=<orderId>
 * Values are URL-encoded (spaces as %20). Amount is always 2 decimal places.
 */
export function buildUpiQueryString({
  amount,
  reference,
  upiId = CAFE_UPI_ID,
  payeeName = CAFE_UPI_NAME,
}: {
  amount: number;
  reference: string;
  upiId?: string;
  payeeName?: string;
}): string {
  const enc = (v: string) => encodeURIComponent(v);
  const am = (Math.round(Math.max(amount, 0) * 100) / 100).toFixed(2);
  return `pa=${enc(upiId)}&pn=${enc(payeeName)}&am=${am}&cu=INR&tn=${enc(reference)}`;
}

export function buildUpiPaymentLink(params: {
  amount: number;
  reference: string;
  upiId?: string;
  payeeName?: string;
}): string {
  return `upi://pay?${buildUpiQueryString(params)}`;
}

/** App-specific deep links for mobile UPI buttons (GPay, PhonePe, Paytm). */
export function buildUpiAppLinks(params: {
  amount: number;
  reference: string;
  upiId?: string;
  payeeName?: string;
}) {
  const query = buildUpiQueryString(params);
  return {
    upi: `upi://pay?${query}`,
    gpay: `tez://upi/pay?${query}`,
    phonepe: `phonepe://pay?${query}`,
    paytm: `paytmmp://pay?${query}`,
  };
}

/** Normalize a UPI reference ID / UTR (strip whitespace). */
export const normalizeUtr = (utr: string) => utr.replace(/\s+/g, "");
/** Optional check: when entered, a standard UPI UTR is 12 digits. */
export const isValidUtr = (utr: string) => /^\d{12}$/.test(normalizeUtr(utr));
