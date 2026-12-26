/**
 * Booking Funnel Event Tracker
 * Records anonymous step-level events (form_started -> order_type_selected ->
 * slot_selected -> table_selected -> preorder_added -> checkout_started ->
 * payment_failed -> booking_submitted) into public.booking_form_events.
 *
 * Non-blocking by design: analytics tracking must NEVER break a customer's booking.
 */
import { getPublicClient } from "./bookings.functions";

export type BookingFormEventName =
  | "form_started"
  | "order_type_selected"
  | "slot_selected"
  | "table_selected"
  | "preorder_added"
  | "checkout_started"
  | "payment_failed"
  | "booking_submitted"
  | "form_abandoned";

export interface TrackFormEventInput {
  eventName: BookingFormEventName;
  sessionId?: string;
  orderType?: string | null;
  bookingCode?: string | null;
  userId?: string | null;
  stepNumber?: number | null;
  metadata?: Record<string, unknown>;
}

const SESSION_KEY = "cafeq_funnel_session_id";
const LOCAL_EVENTS_KEY = "cafeq_form_events";
const MAX_LOCAL_EVENTS = 500;

/**
 * Returns a stable per-tab/browser session ID for funnel conversion tracking.
 */
export function getBookingSessionId(): string {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      let id = window.sessionStorage.getItem(SESSION_KEY);
      if (!id) {
        id =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        window.sessionStorage.setItem(SESSION_KEY, id);
      }
      return id;
    }
  } catch {
    // Non-browser or storage disabled
  }
  return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function saveLocalFormEvent(row: Record<string, unknown>) {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const raw = window.localStorage.getItem(LOCAL_EVENTS_KEY);
    const list = raw ? (JSON.parse(raw) as unknown[]) : [];
    list.push(row);
    if (list.length > MAX_LOCAL_EVENTS) {
      list.splice(0, list.length - MAX_LOCAL_EVENTS);
    }
    window.localStorage.setItem(LOCAL_EVENTS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Logs a booking funnel event to Supabase (or localStorage fallback).
 * Always swallows network errors so checkout is never interrupted.
 */
export async function trackBookingFormEvent(input: TrackFormEventInput): Promise<void> {
  const payload = {
    session_id: input.sessionId || getBookingSessionId(),
    event_name: input.eventName,
    order_type: input.orderType ?? null,
    booking_code: input.bookingCode ?? null,
    user_id: input.userId ?? null,
    step_number: input.stepNumber ?? null,
    metadata: input.metadata ?? {},
    is_synthetic: false,
  };

  try {
    const supabase = getPublicClient();
    if (supabase) {
      const { error } = await (supabase as any).from("booking_form_events").insert(payload);
      if (!error) return;
    }
  } catch {
    // Fall back to local buffer
  }

  saveLocalFormEvent({ ...payload, occurred_at: new Date().toISOString() });
}
