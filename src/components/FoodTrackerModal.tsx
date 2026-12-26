import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChefHat,
  Clock,
  HandPlatter,
  Radio,
  ReceiptText,
  UtensilsCrossed,
  X,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  deriveTicketStatus,
  formatItemProgress,
  ITEM_STATUS_BADGE_CLASS,
  ITEM_STATUS_LABELS,
  type TicketStatus,
} from "@/lib/order-items";
import {
  getPublicClient,
  withKitchenState,
  type BookingInput,
} from "@/lib/bookings.functions";
import { subscribeToKitchenEvents } from "@/lib/kitchen.sync";

export const TRACKER_STEPS: Array<{
  key: Exclude<TicketStatus, "cancelled">;
  label: string;
  description: string;
}> = [
  { key: "new", label: "Order Received", description: "Sent to the CafeQ kitchen" },
  { key: "preparing", label: "Preparing", description: "Our chefs are cooking your items" },
  { key: "ready", label: "Ready", description: "Fresh and ready to serve / collect" },
  { key: "completed", label: "Served", description: "Enjoy your meal!" },
];

export function getTrackerStepIndex(ticketStatus: TicketStatus): number {
  switch (ticketStatus) {
    case "new":
      return 0;
    case "preparing":
      return 1;
    case "ready":
      return 2;
    case "completed":
      return 3;
    case "cancelled":
      return -1;
  }
}

const formatShortTime = (iso?: string | null): string | null => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
};

function StepIcon({ stepKey, className }: { stepKey: Exclude<TicketStatus, "cancelled">; className?: string }) {
  switch (stepKey) {
    case "new":
      return <ReceiptText className={className} aria-hidden="true" />;
    case "preparing":
      return <ChefHat className={className} aria-hidden="true" />;
    case "ready":
      return <CheckCircle2 className={className} aria-hidden="true" />;
    case "completed":
      return <HandPlatter className={className} aria-hidden="true" />;
  }
}

/**
 * Read-only "Track Your Food" modal synced live with the Kitchen KDS.
 * Reads the shared `bookings` record (linked by reservation/order `code`).
 * Customers can never mutate order status from this view.
 */
export function FoodTrackerModal({
  booking,
  connectionStatus = "connected",
  onClose,
  onRefresh,
}: {
  booking: BookingInput;
  connectionStatus?: "connected" | "reconnecting";
  onClose: () => void;
  onRefresh?: () => void;
}) {
  const [liveBooking, setLiveBooking] = useState<BookingInput>(() => withKitchenState(booking));
  const [localConn, setLocalConn] = useState<"connected" | "reconnecting">(connectionStatus);

  // Sync when parent pushes an updated booking snapshot
  useEffect(() => {
    setLiveBooking(withKitchenState(booking));
  }, [booking]);

  useEffect(() => {
    setLocalConn(connectionStatus);
  }, [connectionStatus]);

  // Direct live subscription for this specific order/reservation code
  useEffect(() => {
    const refreshFromDb = async () => {
      onRefresh?.();
      const supabase = getPublicClient();
      if (!supabase) return;
      const { data, error } = await supabase
        .from("bookings")
        .select("*")
        .eq("code", booking.code)
        .maybeSingle();
      if (!error && data) {
        const items = Array.isArray(data.items) ? data.items : [];
        setLiveBooking(
          withKitchenState({
            ...booking,
            status: (data.status as BookingInput["status"]) || booking.status,
            kitchenStatus: (data.kitchen_status as BookingInput["kitchenStatus"]) || booking.kitchenStatus,
            items: items as BookingInput["items"],
            acceptedAt: (data as any).accepted_at ?? booking.acceptedAt,
            readyAt: (data as any).ready_at ?? booking.readyAt,
            completedAt: (data as any).completed_at ?? booking.completedAt,
          })
        );
      }
    };

    const unsubKitchen = subscribeToKitchenEvents((event) => {
      if (event.type !== "STOCK_CHANGED") refreshFromDb();
    });

    const supabase = getPublicClient();
    let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
    if (supabase) {
      try {
        channel = supabase
          .channel(`food-tracker-${booking.code}`)
          .on(
            "postgres_changes",
            { event: "UPDATE", schema: "public", table: "bookings", filter: `code=eq.${booking.code}` },
            () => {
              refreshFromDb();
            }
          )
          .subscribe((status) => {
            setLocalConn(status === "SUBSCRIBED" || status === "CLOSED" ? "connected" : "reconnecting");
          });
      } catch {
        setLocalConn("reconnecting");
      }
    }

    const handleOnline = () => {
      setLocalConn("connected");
      refreshFromDb();
    };
    const handleOffline = () => setLocalConn("reconnecting");
    const handleFocus = () => refreshFromDb();

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);

    return () => {
      unsubKitchen();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
      if (channel && supabase) supabase.removeChannel(channel);
    };
  }, [booking.code]);

  // Close on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const items = liveBooking.items || [];
  const hasFoodOrder = items.length > 0;
  const isCancelled =
    (liveBooking.status || "").toLowerCase() === "cancelled" ||
    (liveBooking.kitchenStatus || "").toLowerCase() === "cancelled";

  const derivedStatus: TicketStatus = !hasFoodOrder
    ? "new"
    : isCancelled
    ? "cancelled"
    : deriveTicketStatus(items);
  const currentStep = getTrackerStepIndex(derivedStatus);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="food-tracker-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-border bg-card text-card-foreground shadow-2xl p-5 sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-4 border-b border-border/70">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="food-tracker-title" className="font-display text-xl sm:text-2xl font-bold text-foreground">
                Track Your Food
              </h2>
              <Badge
                variant="outline"
                className={`text-[10px] font-semibold inline-flex items-center gap-1 ${
                  localConn === "connected"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                }`}
              >
                <Radio className={`size-2.5 ${localConn === "connected" ? "animate-pulse" : ""}`} aria-hidden="true" />
                {localConn === "connected" ? "Live" : "Reconnecting…"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1 font-mono">
              Order / Reservation ID: <strong className="text-foreground">{liveBooking.code}</strong>
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label="Close food tracker"
            className="shrink-0 rounded-full"
          >
            <X className="size-4" />
          </Button>
        </div>

        {/* Body */}
        {!hasFoodOrder ? (
          <div className="py-10 text-center space-y-2">
            <UtensilsCrossed className="size-8 mx-auto text-muted-foreground/60" aria-hidden="true" />
            <p className="font-semibold text-foreground">No food order yet</p>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto">
              Once a food order is linked to reservation {liveBooking.code}, live kitchen progress will appear here automatically.
            </p>
          </div>
        ) : isCancelled ? (
          <div className="py-8 text-center space-y-2">
            <XCircle className="size-9 mx-auto text-destructive" aria-hidden="true" />
            <p className="font-semibold text-foreground">Order Cancelled</p>
            <p className="text-xs text-muted-foreground max-w-xs mx-auto">
              {liveBooking.cancellationReason || "This reservation's food order was cancelled and is no longer being prepared."}
            </p>
          </div>
        ) : (
          <div className="mt-5 space-y-6">
            {/* 4-Step Progress Timeline */}
            <ol className="space-y-4" aria-label="Order preparation status">
              {TRACKER_STEPS.map((step, idx) => {
                const isDone = idx < currentStep || (idx === currentStep && derivedStatus === "completed");
                const isActive = idx === currentStep && derivedStatus !== "completed";
                const stamp =
                  step.key === "new"
                    ? formatShortTime(liveBooking.createdAt)
                    : step.key === "preparing"
                    ? formatShortTime(liveBooking.acceptedAt)
                    : step.key === "ready"
                    ? formatShortTime(liveBooking.readyAt)
                    : formatShortTime(liveBooking.completedAt);

                return (
                  <li key={step.key} className="flex items-start gap-3">
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex size-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                          isDone
                            ? "bg-emerald-600 border-emerald-600 text-white"
                            : isActive
                            ? "bg-accent border-accent text-accent-foreground shadow-sm animate-pulse"
                            : "bg-secondary/60 border-border text-muted-foreground"
                        }`}
                      >
                        <StepIcon stepKey={step.key} className="size-4" />
                      </div>
                      {idx < TRACKER_STEPS.length - 1 && (
                        <div
                          className={`mt-1 h-5 w-0.5 rounded-full transition-colors ${
                            idx < currentStep ? "bg-emerald-500" : "bg-border"
                          }`}
                        />
                      )}
                    </div>

                    <div className="flex-1 min-w-0 pt-1">
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`text-sm font-semibold ${
                            isDone || isActive ? "text-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {step.label}
                        </p>
                        {stamp && (
                          <span className="text-[11px] font-mono text-muted-foreground inline-flex items-center gap-1 shrink-0">
                            <Clock className="size-3" aria-hidden="true" />
                            {stamp}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">{step.description}</p>
                    </div>
                  </li>
                );
              })}
            </ol>

            {/* Per-item live status (read-only) */}
            <div className="border-t border-border/70 pt-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Items in Your Order
                </p>
                <span className="text-xs font-medium text-foreground">{formatItemProgress(items)}</span>
              </div>

              <ul className="space-y-2">
                {items.map((item) => {
                  const status = item.status || "PENDING";
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-secondary/40 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-foreground min-w-0 truncate">
                        {item.qty ?? 1} × {item.name || item.id}
                      </span>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${ITEM_STATUS_BADGE_CLASS[status]}`}
                      >
                        {ITEM_STATUS_LABELS[status]}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>

            <p className="text-[11px] text-center text-muted-foreground">
              Updates automatically from the CafeQ kitchen — no need to refresh. (View only)
            </p>
          </div>
        )}

        <div className="mt-5 pt-3 border-t border-border/60 flex justify-end">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
