import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  ChefHat,
  Clock,
  HandPlatter,
  Loader2,
  Radio,
  ReceiptText,
  Search,
  UtensilsCrossed,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getOrderStatusByCode,
  getPublicClient,
  type KitchenStatus,
  type PublicOrderStatus,
} from "@/lib/bookings.functions";
import { subscribeToKitchenEvents } from "@/lib/kitchen.sync";
import {
  deriveTicketStatus,
  formatItemProgress,
  ITEM_STATUS_BADGE_CLASS,
  ITEM_STATUS_LABELS,
} from "@/lib/order-items";
import { getOrderTypeDetails } from "@/lib/order-types";

export const Route = createFileRoute("/track")({
  validateSearch: (search: Record<string, unknown>): { code?: string } => ({
    code: typeof search["code"] === "string" ? search["code"].trim().toUpperCase() : undefined,
  }),
  component: TrackOrderPage,
});

const KDS_STEPS: Array<{
  key: Exclude<KitchenStatus, "cancelled">;
  label: string;
  description: string;
}> = [
  { key: "new", label: "New / Received", description: "Order received by the kitchen" },
  { key: "preparing", label: "Preparing", description: "Our chefs are preparing your order" },
  { key: "ready", label: "Ready", description: "Fresh and ready to serve or pick up" },
  { key: "completed", label: "Served", description: "Completed and served" },
];

const STEP_INDEX: Record<KitchenStatus, number> = {
  new: 0,
  preparing: 1,
  ready: 2,
  completed: 3,
  cancelled: -1,
};

const formatIstTime = (iso?: string | null): string | null => {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
};

function StepIcon({ stepKey, className }: { stepKey: Exclude<KitchenStatus, "cancelled">; className?: string }) {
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

function TrackOrderPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();

  const [inputCode, setInputCode] = useState(search.code || "");
  const [trackedCode, setTrackedCode] = useState(search.code || "");
  const [order, setOrder] = useState<PublicOrderStatus | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(false);
  const [connStatus, setConnStatus] = useState<"connected" | "reconnecting">("connected");

  const lookupOrder = useCallback(async (rawCode: string, silent = false) => {
    const clean = rawCode.trim().toUpperCase();
    if (!clean) return;
    if (!silent) {
      setLoading(true);
      setNotFound(false);
    }
    try {
      const result = await getOrderStatusByCode(clean);
      if (result) {
        setOrder(result);
        setNotFound(false);
      } else {
        setOrder(null);
        setNotFound(true);
      }
    } catch {
      if (!silent) {
        setOrder(null);
        setNotFound(true);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  // Load automatically when visiting /track?code=CQ-XXXX (supports refresh/bookmark)
  useEffect(() => {
    if (search.code) {
      setInputCode(search.code);
      setTrackedCode(search.code);
      lookupOrder(search.code);
    }
  }, [search.code, lookupOrder]);

  // Real-time sync with Kitchen KDS (Supabase Realtime + BroadcastChannel + reconnect recovery)
  useEffect(() => {
    if (!trackedCode) return;

    const refresh = () => lookupOrder(trackedCode, true);
    const unsubLocal = subscribeToKitchenEvents((event) => {
      if (event.type !== "STOCK_CHANGED") refresh();
    });

    const supabase = getPublicClient();
    let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
    if (supabase) {
      try {
        channel = supabase
          .channel(`public-track-${trackedCode}`)
          .on(
            "postgres_changes",
            { event: "*", schema: "public", table: "bookings", filter: `code=eq.${trackedCode}` },
            () => refresh()
          )
          .subscribe((status) => {
            setConnStatus(status === "SUBSCRIBED" || status === "CLOSED" ? "connected" : "reconnecting");
          });
      } catch {
        setConnStatus("reconnecting");
      }
    }

    const handleOnline = () => {
      setConnStatus("connected");
      refresh();
    };
    const handleOffline = () => setConnStatus("reconnecting");
    const handleFocus = () => refresh();
    const poll = setInterval(refresh, 10000);

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);

    return () => {
      unsubLocal();
      clearInterval(poll);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
      if (channel && supabase) supabase.removeChannel(channel);
    };
  }, [trackedCode, lookupOrder]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inputCode.trim().toUpperCase();
    if (!clean) return;
    setTrackedCode(clean);
    navigate({ to: "/track", search: { code: clean }, replace: true });
    lookupOrder(clean);
  };

  const isCancelled =
    order &&
    ((order.status || "").toLowerCase() === "cancelled" ||
      (order.kitchenStatus || "").toLowerCase() === "cancelled");
  const hasFood = Boolean(order && order.items.length > 0);
  const derivedStatus: KitchenStatus = order
    ? isCancelled
      ? "cancelled"
      : hasFood
      ? deriveTicketStatus(order.items)
      : order.kitchenStatus || "new"
    : "new";
  const currentStep = STEP_INDEX[derivedStatus];
  const progressPercent = currentStep >= 0 ? Math.round(((currentStep + 1) / KDS_STEPS.length) * 100) : 0;

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 py-10 sm:py-16">
      <div className="text-center max-w-xl mx-auto">
        <p className="eyebrow">Live Kitchen Status</p>
        <h1 className="mt-2 text-3xl sm:text-5xl font-display font-bold text-foreground">
          Track Your Status
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Enter the Order ID you received after booking to see live updates from the CafeQ kitchen.
        </p>
      </div>

      {/* Order ID Search Form */}
      <form
        onSubmit={handleSubmit}
        className="mt-8 rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-warm flex flex-col sm:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="size-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
          <Input
            value={inputCode}
            onChange={(e) => setInputCode(e.target.value.toUpperCase())}
            placeholder="Enter your Order ID (e.g. CQ-AB12)"
            aria-label="Enter your Order ID"
            autoComplete="off"
            className="pl-10 h-11 font-mono uppercase tracking-wider"
          />
        </div>
        <Button type="submit" disabled={loading || !inputCode.trim()} className="h-11 px-6 font-semibold shrink-0">
          {loading ? <Loader2 className="size-4 mr-1.5 animate-spin" /> : null}
          Track
        </Button>
      </form>

      {/* Order Not Found */}
      {notFound && !loading && (
        <div
          role="status"
          className="mt-8 rounded-2xl border border-destructive/30 bg-destructive/5 p-8 text-center space-y-2"
        >
          <XCircle className="size-9 mx-auto text-destructive" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-foreground">Order not found</h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            We couldn&apos;t find an order matching <span className="font-mono font-semibold text-foreground">{trackedCode}</span>. Please double-check your Order ID and try again.
          </p>
        </div>
      )}

      {/* Live Status Card (Privacy-Safe, Read-Only) */}
      {order && !loading && (
        <section
          aria-label="Order live status"
          className="mt-8 rounded-3xl border border-border bg-card p-5 sm:p-7 shadow-warm space-y-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border/70">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono text-xl sm:text-2xl font-bold text-foreground tracking-wider">
                  {order.code}
                </span>
                <Badge variant="outline" className="text-xs">
                  {getOrderTypeDetails(order.orderType).label}
                </Badge>
                <Badge
                  variant="outline"
                  className={`text-[10px] font-semibold inline-flex items-center gap-1 ${
                    connStatus === "connected"
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  }`}
                >
                  <Radio className={`size-2.5 ${connStatus === "connected" ? "animate-pulse" : ""}`} aria-hidden="true" />
                  {connStatus === "connected" ? "Live" : "Reconnecting…"}
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {order.date} · {order.pickupTime || order.time}
              </p>
            </div>

            <Badge
              className={
                isCancelled
                  ? "bg-destructive text-destructive-foreground"
                  : derivedStatus === "completed"
                  ? "bg-emerald-600 text-white"
                  : derivedStatus === "ready"
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40"
                  : "bg-accent/15 text-accent border border-accent/40"
              }
            >
              {isCancelled ? "Cancelled" : KDS_STEPS[currentStep]?.label || "New / Received"}
            </Badge>
          </div>

          {!hasFood ? (
            <div className="py-6 text-center space-y-2">
              <UtensilsCrossed className="size-8 mx-auto text-muted-foreground/60" aria-hidden="true" />
              <p className="font-semibold text-foreground">No food order yet</p>
              <p className="text-xs text-muted-foreground">
                This reservation is recorded. Once food items are added, live kitchen progress will appear here.
              </p>
            </div>
          ) : isCancelled ? (
            <div className="py-6 text-center space-y-2">
              <XCircle className="size-9 mx-auto text-destructive" aria-hidden="true" />
              <p className="font-semibold text-foreground">Order Cancelled</p>
              <p className="text-xs text-muted-foreground">
                {order.cancellationReason || "This order was cancelled and is no longer being prepared."}
              </p>
            </div>
          ) : (
            <>
              {/* Horizontal Progress Bar */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-foreground">{formatItemProgress(order.items)}</span>
                  <span className="font-mono text-muted-foreground">{progressPercent}%</span>
                </div>
                <div
                  className="h-2.5 w-full rounded-full bg-secondary overflow-hidden"
                  role="progressbar"
                  aria-valuenow={progressPercent}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Order preparation progress"
                >
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      derivedStatus === "completed" || derivedStatus === "ready" ? "bg-emerald-600" : "bg-accent"
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
              </div>

              {/* KDS Step List */}
              <ol className="grid gap-3 sm:grid-cols-2" aria-label="Kitchen status stages">
                {KDS_STEPS.map((step, idx) => {
                  const isDone = idx < currentStep || (idx === currentStep && derivedStatus === "completed");
                  const isActive = idx === currentStep && derivedStatus !== "completed";
                  const stamp =
                    step.key === "new"
                      ? formatIstTime(order.createdAt)
                      : step.key === "preparing"
                      ? formatIstTime(order.acceptedAt)
                      : step.key === "ready"
                      ? formatIstTime(order.readyAt)
                      : formatIstTime(order.completedAt);

                  return (
                    <li
                      key={step.key}
                      className={`rounded-2xl border p-3.5 flex items-start gap-3 transition-colors ${
                        isDone
                          ? "border-emerald-500/40 bg-emerald-500/5"
                          : isActive
                          ? "border-accent/60 bg-accent/10"
                          : "border-border/60 bg-secondary/20 opacity-75"
                      }`}
                    >
                      <div
                        className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${
                          isDone
                            ? "bg-emerald-600 text-white"
                            : isActive
                            ? "bg-accent text-accent-foreground"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        <StepIcon stepKey={step.key} className="size-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-foreground">{step.label}</p>
                          {stamp && (
                            <span className="text-[10px] font-mono text-muted-foreground inline-flex items-center gap-0.5 shrink-0">
                              <Clock className="size-2.5" aria-hidden="true" />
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

              {/* Item-level read-only status */}
              <div className="border-t border-border/70 pt-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Items Status
                </p>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {order.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-secondary/40 px-3 py-2 text-xs"
                    >
                      <span className="font-medium text-foreground truncate">
                        {item.qty} × {item.name}
                      </span>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${ITEM_STATUS_BADGE_CLASS[item.status]}`}
                      >
                        {ITEM_STATUS_LABELS[item.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}

          <p className="text-[11px] text-center text-muted-foreground">
            Updates automatically from the CafeQ Kitchen KDS — no need to refresh. View only; no personal details are shown.
          </p>
        </section>
      )}
    </div>
  );
}
