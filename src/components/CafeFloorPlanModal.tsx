import { useCallback, useEffect, useState } from "react";
import { Coffee, DoorOpen, Leaf, Radio, Users, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  GARDEN_TABLES,
  getOccupiedTableCodes,
  INDOOR_TABLES,
  normalizeTableCode,
  type FloorTable,
} from "@/config/floor-plan";
import { getAllBookings, getPublicClient } from "@/lib/bookings.functions";
import { subscribeToKitchenEvents } from "@/lib/kitchen.sync";

type ZoneFilter = "all" | "indoor" | "garden";

function TableTile({
  table,
  occupied,
  selected,
  onSelect,
}: {
  table: FloorTable;
  occupied: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const shapeClass = table.shape === "round" ? "rounded-full aspect-square w-[74px] sm:w-[86px]" : "rounded-2xl min-h-[68px] w-full";
  const statusClass = selected
    ? "bg-orange-500 border-orange-600 text-white shadow-md ring-2 ring-orange-300"
    : occupied
    ? "bg-neutral-200 dark:bg-neutral-800 border-neutral-400 dark:border-neutral-600 text-neutral-500 cursor-not-allowed opacity-80"
    : "bg-white border-emerald-500 text-emerald-950 hover:bg-emerald-50 hover:shadow-md cursor-pointer";

  return (
    <button
      type="button"
      disabled={occupied}
      onClick={() => onSelect(table.id)}
      aria-label={`Table ${table.label}, ${table.seats} seats, ${selected ? "selected" : occupied ? "occupied" : "available"}`}
      data-testid={`floor-table-${table.id}`}
      className={`border-2 flex flex-col items-center justify-center p-2 transition-all select-none ${shapeClass} ${statusClass}`}
    >
      <span className="font-display font-bold text-sm sm:text-base leading-none">{table.label}</span>
      <span
        className={`mt-1 inline-flex items-center gap-0.5 text-[10px] font-medium ${
          selected ? "text-orange-50" : occupied ? "text-neutral-500" : "text-emerald-700"
        }`}
      >
        <Users className="size-2.5" aria-hidden="true" />
        {table.seats}
      </span>
      <span className="mt-0.5 text-[9px] uppercase tracking-wider font-semibold">
        {selected ? "Selected" : occupied ? "Occupied" : "Open"}
      </span>
    </button>
  );
}

/**
 * Mobile-friendly top-view CafeQ floor plan popup:
 * - Garden: round tables G1–G5 on green background with plants
 * - Glass Door divider
 * - Indoor: tables T1–T10, Counter, Entrance, and Washroom
 * Real-time occupancy sync via Supabase Realtime + BroadcastChannel + polling.
 */
export function CafeFloorPlanModal({
  date,
  time,
  selectedTable,
  onSelectTable,
  onClose,
}: {
  date: string;
  time: string;
  selectedTable: string;
  onSelectTable: (tableId: string) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState<ZoneFilter>("all");
  const [occupied, setOccupied] = useState<Set<string>>(() => new Set());
  const [loading, setLoading] = useState(true);
  const [connStatus, setConnStatus] = useState<"connected" | "reconnecting">("connected");

  const selectedCode = normalizeTableCode(selectedTable);

  const loadAvailability = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const all = await getAllBookings();
        setOccupied(getOccupiedTableCodes(all, date, time));
        setConnStatus("connected");
      } catch {
        setConnStatus("reconnecting");
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [date, time]
  );

  useEffect(() => {
    loadAvailability(false);

    const unsubKitchen = subscribeToKitchenEvents(() => loadAvailability(true));
    const poll = setInterval(() => loadAvailability(true), 10000);

    const supabase = getPublicClient();
    let channel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
    if (supabase) {
      try {
        channel = supabase
          .channel("cafe-floor-plan-realtime")
          .on("postgres_changes", { event: "*", schema: "public", table: "bookings" }, () => {
            loadAvailability(true);
          })
          .subscribe((status) => {
            setConnStatus(status === "SUBSCRIBED" || status === "CLOSED" ? "connected" : "reconnecting");
          });
      } catch {
        setConnStatus("reconnecting");
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      unsubKitchen();
      clearInterval(poll);
      window.removeEventListener("keydown", onKeyDown);
      if (channel && supabase) supabase.removeChannel(channel);
    };
  }, [loadAvailability, onClose]);

  const handlePick = (tableId: string) => {
    if (occupied.has(normalizeTableCode(tableId))) return;
    onSelectTable(tableId);
    onClose();
  };

  const showGarden = filter === "all" || filter === "garden";
  const showIndoor = filter === "all" || filter === "indoor";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/75 backdrop-blur-sm animate-in fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cafe-map-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-3xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-border bg-card text-card-foreground shadow-2xl p-4 sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-border/70">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 id="cafe-map-title" className="font-display text-xl sm:text-2xl font-bold text-foreground">
                CafeQ Floor Plan
              </h2>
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
            <p className="text-xs text-muted-foreground mt-0.5">
              Tap an available table for <strong>{date}</strong> at <strong>{time}</strong>
            </p>
          </div>
          <Button type="button" variant="ghost" size="icon" onClick={onClose} aria-label="Close floor plan" className="rounded-full shrink-0">
            <X className="size-4" />
          </Button>
        </div>

        {/* Filters + Legend */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-secondary/70 p-1 gap-1" role="tablist" aria-label="Filter seating zone">
            {(["all", "indoor", "garden"] as const).map((zone) => (
              <button
                key={zone}
                type="button"
                role="tab"
                aria-selected={filter === zone}
                onClick={() => setFilter(zone)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition-colors ${
                  filter === zone
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {zone}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-3 rounded-sm bg-white border-2 border-emerald-500 inline-block" /> Available
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-3 rounded-sm bg-neutral-300 border-2 border-neutral-400 inline-block" /> Occupied
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-3 rounded-sm bg-orange-500 border-2 border-orange-600 inline-block" /> Selected
            </span>
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-xs text-muted-foreground">Checking live table availability…</div>
        ) : (
          <div className="mt-4 space-y-3">
            {/* GARDEN ZONE (G1–G5) */}
            {showGarden && (
              <section
                aria-label="Garden seating"
                className="relative overflow-hidden rounded-2xl border-2 border-emerald-500/40 bg-emerald-100/75 dark:bg-emerald-950/40 p-4"
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-200 inline-flex items-center gap-1.5">
                    <Leaf className="size-3.5 text-emerald-600" aria-hidden="true" />
                    Garden Patio (G1–G5)
                  </p>
                  <div className="flex items-center gap-1 text-emerald-600/80" aria-hidden="true">
                    <Leaf className="size-3.5" />
                    <Leaf className="size-4 rotate-45" />
                    <Leaf className="size-3.5 -rotate-45" />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 sm:gap-5 py-2">
                  {GARDEN_TABLES.map((t) => (
                    <TableTile
                      key={t.id}
                      table={t}
                      occupied={occupied.has(t.id)}
                      selected={selectedCode === t.id}
                      onSelect={handlePick}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* GLASS DOOR DIVIDER */}
            {filter === "all" && (
              <div className="flex items-center gap-2 py-0.5" aria-label="Glass door separating Garden and Indoor">
                <div className="h-1 flex-1 rounded-full bg-sky-300/70 dark:bg-sky-500/40" />
                <span className="px-3 py-1 rounded-full border border-sky-400/70 bg-sky-500/10 text-sky-800 dark:text-sky-200 text-[10px] font-bold uppercase tracking-wider inline-flex items-center gap-1.5 shrink-0">
                  <DoorOpen className="size-3.5" aria-hidden="true" />
                  Glass Door
                </span>
                <div className="h-1 flex-1 rounded-full bg-sky-300/70 dark:bg-sky-500/40" />
              </div>
            )}

            {/* INDOOR ZONE (T1–T10, Counter, Entrance, Washroom) */}
            {showIndoor && (
              <section
                aria-label="Indoor seating"
                className="rounded-2xl border-2 border-border bg-secondary/35 p-4 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-foreground">
                    Indoor Café (T1–T10)
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
                    <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200 px-2 py-1">
                      <Coffee className="size-3" aria-hidden="true" /> Counter
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-lg border border-border bg-background/80 text-foreground px-2 py-1">
                      Washroom
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 sm:gap-3">
                  {INDOOR_TABLES.map((t) => (
                    <TableTile
                      key={t.id}
                      table={t}
                      occupied={occupied.has(t.id)}
                      selected={selectedCode === t.id}
                      onSelect={handlePick}
                    />
                  ))}
                </div>

                {/* Entrance marker at bottom */}
                <div className="pt-2 border-t border-dashed border-border flex justify-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <DoorOpen className="size-3.5 text-accent" aria-hidden="true" />
                    Entrance
                  </span>
                </div>
              </section>
            )}
          </div>
        )}

        <div className="mt-4 pt-3 border-t border-border/60 flex justify-end">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </div>
  );
}
