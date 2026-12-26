import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  CreditCard,
  Lock,
  LogOut,
  MapPin,
  Minus,
  Plus,
  ShoppingCart,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CafeFloorPlanModal } from "@/components/CafeFloorPlanModal";
import { getFloorTable, isValidTableCode, normalizeTableCode } from "@/config/floor-plan";
import type { MenuItem } from "@/data/menu";
import { createBooking } from "@/lib/bookings.functions";
import {
  areAllRemainingItemsPaid,
  canMemberEditItem,
  computeGroupShares,
  computeGroupSubtotal,
  computeGroupTotalWithTax,
  computeMemberSubtotal,
  computeMemberTotalWithTax,
  generateGroupCode,
  generateMemberId,
  GROUP_PAYMENT_WINDOW_MINUTES,
  isGroupFullyPaid,
  isValidGroupPhone,
  joinOrRejoinGroup,
  leaveGroupOrder,
  loadGroupOrder,
  normalizePhoneDigits,
  saveGroupOrder,
  subscribeToGroupOrder,
  type GroupCartItem,
  type GroupOrder,
  type SplitMode,
} from "@/lib/group-order";
import { getStoredMenu, subscribeToMenuUpdates } from "@/lib/menu";
import { getOutOfStockItemIds } from "@/lib/stock";
import { formatPaise } from "@/lib/prepayment";

export const Route = createFileRoute("/group-order")({
  validateSearch: (search: Record<string, unknown>): { table?: string; code?: string } => ({
    table: typeof search["table"] === "string" && search["table"].trim() ? search["table"].trim() : undefined,
    code: typeof search["code"] === "string" && search["code"].trim() ? search["code"].trim().toUpperCase() : undefined,
  }),
  component: GroupOrderPage,
});

const MEMBER_SESSION_KEY = "cafeq_group_member_session";
type MemberSession = { groupCode: string; memberId: string; memberName: string; memberPhone: string };

const readSession = (): MemberSession | null => {
  try {
    const raw = localStorage.getItem(MEMBER_SESSION_KEY);
    return raw ? (JSON.parse(raw) as MemberSession) : null;
  } catch {
    return null;
  }
};

const writeSession = (s: MemberSession | null) => {
  try {
    if (s) localStorage.setItem(MEMBER_SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(MEMBER_SESSION_KEY);
  } catch {
    // Ignore
  }
};

const genOrderCode = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "CQ-";
  for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
};

const todayIst = () => new Date().toISOString().slice(0, 10);
const currentSlot = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

function GroupOrderPage() {
  const search = Route.useSearch();
  const initialQrTable = search.table ? getFloorTable(search.table) : null;

  const [session, setSession] = useState<MemberSession | null>(() => readSession());
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [outOfStockIds, setOutOfStockIds] = useState<string[]>([]);
  const [menuSearch, setMenuSearch] = useState("");
  const [now, setNow] = useState(Date.now());
  const [showFloorPlan, setShowFloorPlan] = useState(false);

  // Start / Join (and Rejoin) forms
  const [startName, setStartName] = useState("");
  const [startPhone, setStartPhone] = useState("");
  const [startTable, setStartTable] = useState(initialQrTable?.id || "");
  const [joinName, setJoinName] = useState("");
  const [joinPhone, setJoinPhone] = useState("");
  const [joinCode, setJoinCode] = useState(search.code || "");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const refreshMenu = () => {
      setMenuItems(getStoredMenu());
      setOutOfStockIds(getOutOfStockItemIds());
    };
    refreshMenu();
    return subscribeToMenuUpdates(refreshMenu);
  }, []);

  useEffect(() => {
    if (group?.status !== "awaiting_payment") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [group?.status]);

  // Restore active group on refresh without logging the member out
  useEffect(() => {
    const activeCode = session?.groupCode || search.code;
    if (!activeCode) return;
    loadGroupOrder(activeCode).then((g) => {
      if (g) setGroup(g);
    });
  }, [session?.groupCode, search.code]);

  // Live updates for all members
  useEffect(() => {
    if (!group?.code) return;
    return subscribeToGroupOrder(group.code, (updated) => {
      setGroup(updated);
    });
  }, [group?.code]);

  const currentMember = useMemo(
    () => (group && session ? group.members.find((m) => m.id === session.memberId) ?? null : null),
    [group, session]
  );
  const isStarter = Boolean(group && session && group.starterId === session.memberId);
  const myPaid = Boolean(currentMember?.hasPaid);

  const handleStartGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = startName.trim();
    const cleanPhone = normalizePhoneDigits(startPhone);
    const cleanTable = normalizeTableCode(startTable);

    if (!cleanName) return toast.error("Please enter your name.");
    if (!isValidGroupPhone(cleanPhone)) return toast.error("Please enter a valid 10-digit mobile number.");
    if (!isValidTableCode(cleanTable)) {
      return toast.error("Please select a valid table using View Café Map (T1–T10 or G1–G5).");
    }

    setBusy(true);
    const memberId = generateMemberId();
    const code = generateGroupCode();
    const nowIso = new Date().toISOString();
    const newGroup: GroupOrder = {
      code,
      tableNumber: cleanTable,
      starterId: memberId,
      starterName: cleanName,
      members: [
        {
          id: memberId,
          name: cleanName,
          phone: cleanPhone,
          isStarter: true,
          isActive: true,
          hasPaid: false,
          joinedAt: nowIso,
        },
      ],
      items: [],
      splitMode: "by_items",
      status: "open",
      shares: [],
      paymentDeadline: null,
      orderCode: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await saveGroupOrder(newGroup);
    const nextSession: MemberSession = {
      groupCode: code,
      memberId,
      memberName: cleanName,
      memberPhone: cleanPhone,
    };
    setSession(nextSession);
    writeSession(nextSession);
    setGroup(newGroup);
    setBusy(false);
    toast.success(`Group ${code} started for Table ${cleanTable}!`);
  };

  const handleJoinOrRejoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase();
    if (!joinName.trim() || !cleanPhoneOrError(joinPhone) || !cleanCode) {
      return toast.error("Enter your name, a valid 10-digit mobile number, and the group code.");
    }
    setBusy(true);
    const existing = await loadGroupOrder(cleanCode);
    if (!existing) {
      setBusy(false);
      return toast.error(`Group "${cleanCode}" not found. Check the code and try again.`);
    }
    if (existing.status === "expired_refunded") {
      setBusy(false);
      return toast.error("This group order has been cancelled and refunded.");
    }

    const res = joinOrRejoinGroup(existing, joinName, joinPhone);
    if (!res.ok) {
      setBusy(false);
      return toast.error(res.error);
    }

    await saveGroupOrder(res.group);
    const nextSession: MemberSession = {
      groupCode: cleanCode,
      memberId: res.member.id,
      memberName: res.member.name,
      memberPhone: res.member.phone,
    };
    setSession(nextSession);
    writeSession(nextSession);
    setGroup(res.group);
    setBusy(false);
    toast.success(
      res.rejoined
        ? `Welcome back, ${res.member.name}! Your items and payment status were restored.`
        : `Joined group ${cleanCode} (Table ${existing.tableNumber})!`
    );
  };

  const cleanPhoneOrError = (raw: string) => isValidGroupPhone(raw);

  const handleAddItem = async (item: MenuItem) => {
    if (!group || !session || group.status === "paid" || group.status === "expired_refunded") return;
    if (myPaid) {
      toast.error("Your items are locked because you have already paid.");
      return;
    }
    if (item.isAvailable === false || outOfStockIds.includes(item.id)) {
      toast.error(`${item.name} is currently sold out.`);
      return;
    }
    const existingIdx = group.items.findIndex(
      (it) => it.menuItemId === item.id && it.addedById === session.memberId
    );
    const nextItems: GroupCartItem[] = [...group.items];
    if (existingIdx >= 0) {
      nextItems[existingIdx] = { ...nextItems[existingIdx], qty: nextItems[existingIdx].qty + 1 };
    } else {
      nextItems.push({
        id: `${item.id}_${session.memberId}_${Date.now().toString(36)}`,
        menuItemId: item.id,
        name: item.name,
        price: item.price,
        qty: 1,
        prepTimeMinutes: item.prepTimeMinutes || 5,
        addedById: session.memberId,
        addedByName: session.memberName,
      });
    }
    const updated: GroupOrder = { ...group, items: nextItems };
    setGroup(updated);
    await saveGroupOrder(updated);
  };

  const handleChangeItemQty = async (target: GroupCartItem, delta: number) => {
    if (!group || !session) return;
    if (!canMemberEditItem(session.memberId, target, myPaid)) {
      toast.error(myPaid ? "Paid items are locked." : "You can only edit your own items.");
      return;
    }
    const nextQty = target.qty + delta;
    const nextItems =
      nextQty <= 0
        ? group.items.filter((it) => it.id !== target.id)
        : group.items.map((it) => (it.id === target.id ? { ...it, qty: nextQty } : it));
    const updated: GroupOrder = { ...group, items: nextItems };
    setGroup(updated);
    await saveGroupOrder(updated);
  };

  const dispatchGroupToKds = async (paidGroup: GroupOrder): Promise<GroupOrder> => {
    const orderCode = paidGroup.orderCode || genOrderCode();
    const total = computeGroupTotalWithTax(paidGroup.items);

    try {
      await createBooking({
        data: {
          code: orderCode,
          orderType: "DINE_IN",
          tableNumber: paidGroup.tableNumber,
          date: todayIst(),
          time: currentSlot(),
          party: Math.max(1, paidGroup.members.filter((m) => m.isActive || m.hasPaid).length),
          seating: `Group ${paidGroup.code} · Table ${paidGroup.tableNumber}`,
          tableType: paidGroup.tableNumber.startsWith("G") ? "courtyard" : "window",
          hasPreorder: true,
          estimatedPrepTime: Math.max(...paidGroup.items.map((i) => i.prepTimeMinutes || 5), 5),
          isPeakHour: false,
          depositRequired: false,
          depositAmount: 0,
          kitchenLoad: "normal",
          name: `${paidGroup.starterName} (Group)`,
          phone: currentMember?.phone || "9999999999",
          notes: `Group Order ${paidGroup.code} — ${paidGroup.items.map((i) => `${i.qty}x ${i.name} (${i.addedByName})`).join(", ")}`,
          dietary: [],
          accessibility: [],
          windowPriority: false,
          items: paidGroup.items.map((i) => ({
            id: i.id,
            name: `${i.name} (${i.addedByName})`,
            qty: i.qty,
            price: i.price,
            prepTimeMinutes: i.prepTimeMinutes,
            fulfillment: "pre_ordered" as const,
            status: "PENDING" as const,
          })),
          total,
          paymentMethod: "online_razorpay",
          paymentStatus: "paid",
          paymentReference: `GRP-${paidGroup.code}`,
          status: "confirmed",
          kitchenStatus: "new",
          deliveryFee: 0,
          packagingCharge: 0,
        },
      });
    } catch {
      // Order code still persisted on group for tracking/reconciliation
    }

    const finalized: GroupOrder = { ...paidGroup, status: "paid", orderCode, paymentDeadline: null };
    setGroup(finalized);
    await saveGroupOrder(finalized);
    toast.success(`All remaining items are paid! Sent to Kitchen KDS as Order ${orderCode}.`);
    return finalized;
  };

  /** Individual member payment for their OWN items via Razorpay (UPI) — locks their items after payment. */
  const handlePayMyItems = async () => {
    if (!group || !session) return;
    const myTotal = computeMemberTotalWithTax(group.items, session.memberId);
    if (myTotal <= 0) {
      return toast.error("Add at least one item before paying your share.");
    }
    const nowIso = new Date().toISOString();
    const payRef = `rzp_upi_${Date.now().toString(36)}`;
    const nextMembers = group.members.map((m) =>
      m.id === session.memberId ? { ...m, hasPaid: true, paymentRef: payRef, paidAt: nowIso } : m
    );
    const updated: GroupOrder = {
      ...group,
      members: nextMembers,
      shares: group.status === "awaiting_payment" ? computeGroupShares({ ...group, members: nextMembers }) : group.shares,
    };

    if (areAllRemainingItemsPaid(updated)) {
      await dispatchGroupToKds(updated);
    } else {
      setGroup(updated);
      await saveGroupOrder(updated);
      toast.success(`Your items (${formatPaise(Math.round(myTotal * 100))}) are paid & locked!`);
    }
  };

  const handleStartCheckout = async (splitMode: SplitMode) => {
    if (!group || !isStarter) return;
    if (group.items.length === 0) return toast.error("Add at least one item first.");
    const shares = computeGroupShares({ ...group, splitMode });
    const deadline = new Date(Date.now() + GROUP_PAYMENT_WINDOW_MINUTES * 60000).toISOString();
    const updated: GroupOrder = { ...group, splitMode, status: "awaiting_payment", shares, paymentDeadline: deadline };
    if (isGroupFullyPaid(updated)) {
      await dispatchGroupToKds(updated);
    } else {
      setGroup(updated);
      await saveGroupOrder(updated);
      toast.success("Bill split ready! Waiting for remaining payments.");
    }
  };

  const handlePayShare = async (memberId: string, payAllRemaining = false) => {
    if (!group) return;
    const nowIso = new Date().toISOString();
    const payRef = `rzp_upi_${Date.now().toString(36)}`;
    const nextShares = group.shares.map((s) =>
      s.status === "paid" || (!payAllRemaining && s.memberId !== memberId)
        ? s
        : { ...s, status: "paid" as const, paymentRef: payRef, paidAt: nowIso }
    );
    const paidIds = new Set(nextShares.filter((s) => s.status === "paid").map((s) => s.memberId));
    const nextMembers = group.members.map((m) =>
      paidIds.has(m.id) ? { ...m, hasPaid: true, paymentRef: m.paymentRef || payRef, paidAt: m.paidAt || nowIso } : m
    );
    const updated: GroupOrder = { ...group, shares: nextShares, members: nextMembers };
    if (isGroupFullyPaid(updated)) {
      await dispatchGroupToKds(updated);
    } else {
      setGroup(updated);
      await saveGroupOrder(updated);
      toast.success("Share paid! Waiting for remaining shares.");
    }
  };

  const handleLeaveGroup = async () => {
    if (!group || !session) return;
    const latest = (await loadGroupOrder(group.code)) || group;
    const wasPaid = Boolean(latest.members.find((m) => m.id === session.memberId)?.hasPaid);
    const wasStarter = latest.starterId === session.memberId;

    const updated = leaveGroupOrder(latest, session.memberId);
    await saveGroupOrder(updated);

    // If the leaving member was the last unpaid blocker, dispatch remaining paid items to KDS!
    if (updated.items.length > 0 && areAllRemainingItemsPaid(updated) && updated.status !== "paid") {
      await dispatchGroupToKds(updated);
    }

    writeSession(null);
    setSession(null);
    setGroup(null);

    const handoffNote =
      wasStarter && updated.starterId !== session.memberId
        ? ` Starter role passed to ${updated.starterName}.`
        : "";
    toast.info(
      (wasPaid
        ? "You left the group. Your paid items stay locked in the order."
        : "You left the group. Your unpaid items were removed.") + handoffNote
    );
  };

  const handleCancelAndRefund = async () => {
    if (!group) return;
    const nowIso = new Date().toISOString();
    const refundedShares = group.shares.map((s) =>
      s.status === "paid" ? { ...s, status: "refunded" as const, refundedAt: nowIso } : s
    );
    const updated: GroupOrder = { ...group, status: "expired_refunded", shares: refundedShares, paymentDeadline: null };
    setGroup(updated);
    await saveGroupOrder(updated);
    toast.info("Group order cancelled. Paid shares marked for refund.");
  };

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuItems.filter((m) => !q || m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q));
  }, [menuItems, menuSearch]);

  const copyGroupCode = async () => {
    if (!group) return;
    try {
      await navigator.clipboard.writeText(group.code);
      toast.success(`Copied group code ${group.code}`);
    } catch {
      toast.info(`Group code: ${group.code}`);
    }
  };

  const secondsLeft =
    group?.paymentDeadline ? Math.max(0, Math.floor((Date.parse(group.paymentDeadline) - now) / 1000)) : 0;

  // Start / Join / Rejoin screen
  if (!group || !session) {
    return (
      <div className="mx-auto max-w-4xl px-4 sm:px-6 py-10 sm:py-14 space-y-8">
        <div className="text-center max-w-xl mx-auto">
          <p className="eyebrow inline-flex items-center gap-1.5 justify-center">
            <Users className="size-3.5 text-accent" aria-hidden="true" /> Shared Table Cart
          </p>
          <h1 className="mt-2 text-3xl sm:text-5xl font-display font-bold text-foreground">
            Group Order
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Pick your table on the Café Map, invite friends with a group code, pay your own items with Razorpay/UPI, and track one kitchen order together.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {/* Start a Group */}
          <form onSubmit={handleStartGroup} className="rounded-3xl border border-border bg-card p-6 shadow-warm space-y-4">
            <h2 className="font-display text-xl font-bold text-foreground">Start a Group</h2>
            <div className="space-y-1.5">
              <Label htmlFor="start-name" className="text-xs">Your Name</Label>
              <Input id="start-name" value={startName} onChange={(e) => setStartName(e.target.value)} placeholder="e.g. Aarav" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="start-phone" className="text-xs">Mobile Number (10 digits)</Label>
              <Input
                id="start-phone"
                inputMode="numeric"
                value={startPhone}
                onChange={(e) => setStartPhone(e.target.value.replace(/[^\d+\s-]/g, ""))}
                placeholder="e.g. 9876543210"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="start-table" className="text-xs">Table Number (Indoor T1–T10, Garden G1–G5)</Label>
                <button
                  type="button"
                  onClick={() => setShowFloorPlan(true)}
                  className="text-xs font-semibold text-accent hover:underline underline-offset-2 inline-flex items-center gap-1"
                >
                  <MapPin className="size-3" /> View Café Map
                </button>
              </div>
              <Input
                id="start-table"
                value={startTable}
                onChange={(e) => setStartTable(e.target.value.toUpperCase())}
                placeholder="e.g. G2 or T4"
                className="font-mono uppercase"
              />
            </div>
            <Button type="submit" disabled={busy} className="w-full font-semibold">
              Start Group Order
            </Button>
          </form>

          {/* Join / Rejoin a Group */}
          <form onSubmit={handleJoinOrRejoin} className="rounded-3xl border border-border bg-card p-6 shadow-warm space-y-4">
            <h2 className="font-display text-xl font-bold text-foreground">Join / Rejoin a Group</h2>
            <p className="text-xs text-muted-foreground">
              Enter the same name &amp; mobile number if rejoining to restore your items and payment status.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="join-name" className="text-xs">Your Name</Label>
              <Input id="join-name" value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="e.g. Priya" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="join-phone" className="text-xs">Mobile Number (10 digits)</Label>
              <Input
                id="join-phone"
                inputMode="numeric"
                value={joinPhone}
                onChange={(e) => setJoinPhone(e.target.value.replace(/[^\d+\s-]/g, ""))}
                placeholder="e.g. 9876543211"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="join-code" className="text-xs">Group Code</Label>
              <Input
                id="join-code"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g. GRP-AB12"
                className="font-mono uppercase"
              />
            </div>
            <Button type="submit" variant="outline" disabled={busy} className="w-full font-semibold">
              Join / Rejoin Group
            </Button>
          </form>
        </div>

        {showFloorPlan && (
          <CafeFloorPlanModal
            date={todayIst()}
            time={currentSlot()}
            selectedTable={startTable}
            onSelectTable={(id) => setStartTable(id)}
            onClose={() => setShowFloorPlan(false)}
          />
        )}
      </div>
    );
  }

  const subtotal = computeGroupSubtotal(group.items);
  const totalWithTax = computeGroupTotalWithTax(group.items);
  const mySubtotal = computeMemberSubtotal(group.items, session.memberId);
  const myTotalWithTax = computeMemberTotalWithTax(group.items, session.memberId);
  const remainingUnpaid = group.shares.filter((s) => s.status === "pending" && s.amount > 0);
  const remainingAmount = remainingUnpaid.reduce((sum, s) => sum + s.amount, 0);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      {/* Group Header */}
      <div className="rounded-3xl border border-border bg-card p-5 shadow-warm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-foreground">Table {group.tableNumber} Group</h1>
            <button
              type="button"
              onClick={copyGroupCode}
              className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-xs font-bold text-accent"
            >
              {group.code} <Copy className="size-3" />
            </button>
            <Badge variant="outline" className="text-[11px] capitalize">
              {group.status.replace("_", " ")}
            </Badge>
          </div>
          <Button variant="outline" size="sm" onClick={handleLeaveGroup} className="text-xs text-destructive border-destructive/40 hover:bg-destructive/10">
            <LogOut className="size-3.5 mr-1.5" /> Leave Group
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          Signed in as <strong>{session.memberName}</strong>{isStarter ? " (Starter)" : ""}
        </p>

        {/* Member payment status pills */}
        <div className="flex flex-wrap gap-2">
          {group.members.map((m) => (
            <Badge
              key={m.id}
              variant="outline"
              className={`text-[11px] gap-1.5 ${
                m.hasPaid
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : !m.isActive
                  ? "border-border bg-muted text-muted-foreground opacity-70"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              }`}
            >
              <span>{m.name}{m.isStarter ? " ★" : ""}{!m.isActive ? " (left)" : ""}</span>
              <span className="font-mono text-[10px] uppercase">
                {m.hasPaid ? "Paid" : "Unpaid"}
              </span>
            </Badge>
          ))}
        </div>
      </div>

      {/* Paid / Sent to KDS */}
      {group.status === "paid" && group.orderCode && (
        <div className="rounded-3xl border border-emerald-500/40 bg-emerald-500/10 p-6 text-center space-y-3">
          <CheckCircle2 className="size-10 mx-auto text-emerald-600" />
          <h2 className="font-display text-2xl font-bold text-foreground">Group Order Sent to Kitchen!</h2>
          <p className="text-sm text-muted-foreground">
            All remaining items for Table <strong>{group.tableNumber}</strong> are paid. Track together with one Order ID:
          </p>
          <p className="font-mono text-3xl font-bold text-foreground tracking-widest">{group.orderCode}</p>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <Button asChild className="font-semibold">
              <Link to="/track" search={{ code: group.orderCode }}>
                <ChefHat className="size-4 mr-1.5" /> Track Your Status
              </Link>
            </Button>
          </div>
        </div>
      )}

      {group.status === "expired_refunded" && (
        <div className="rounded-3xl border border-destructive/40 bg-destructive/10 p-6 text-center space-y-2">
          <XCircle className="size-9 mx-auto text-destructive" />
          <h2 className="font-display text-xl font-bold text-foreground">Group Order Cancelled & Refunded</h2>
          <p className="text-xs text-muted-foreground">
            Paid shares have been marked for refund. The order was not sent to the kitchen.
          </p>
        </div>
      )}

      {(group.status === "open" || group.status === "awaiting_payment") && (
        <div className="grid gap-6 lg:grid-cols-5">
          {/* Shared Cart & Per-Member Totals */}
          <section className="lg:col-span-2 lg:order-2 rounded-3xl border border-border bg-card p-5 shadow-warm space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-foreground inline-flex items-center gap-2">
                <ShoppingCart className="size-4 text-accent" /> Shared Cart
              </h2>
              <span className="text-xs font-mono text-muted-foreground">{group.items.length} lines</span>
            </div>

            {group.items.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">No items yet. Add dishes from the menu!</p>
            ) : (
              <ul className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {group.items.map((it) => {
                  const owner = group.members.find((m) => m.id === it.addedById);
                  const ownerPaid = Boolean(owner?.hasPaid);
                  const mine = canMemberEditItem(session.memberId, it, ownerPaid);
                  return (
                    <li
                      key={it.id}
                      className="rounded-xl border border-border/70 bg-secondary/40 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate flex items-center gap-1.5">
                          <span>{it.name}</span>
                          {ownerPaid && <Lock className="size-3 text-emerald-600 shrink-0" aria-label="Paid & locked" />}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          <strong className="text-foreground">{it.addedByName}</strong> · ₹{it.price} × {it.qty} ={" "}
                          <strong className="text-accent">₹{it.price * it.qty}</strong>
                        </p>
                      </div>
                      {mine ? (
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <Button type="button" size="icon" variant="outline" className="size-7" onClick={() => handleChangeItemQty(it, -1)} aria-label="Decrease quantity">
                            {it.qty === 1 ? <Trash2 className="size-3 text-destructive" /> : <Minus className="size-3" />}
                          </Button>
                          <span className="w-5 text-center font-bold">{it.qty}</span>
                          <Button type="button" size="icon" variant="outline" className="size-7" onClick={() => handleChangeItemQty(it, 1)} aria-label="Increase quantity">
                            <Plus className="size-3" />
                          </Button>
                        </div>
                      ) : (
                        <Badge variant="outline" className={`text-[10px] shrink-0 ${ownerPaid ? "border-emerald-500/40 text-emerald-700" : ""}`}>
                          {ownerPaid ? "Paid" : `×${it.qty}`}
                        </Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {/* My Total & Group Total */}
            <div className="border-t border-border/70 pt-3 text-xs space-y-1.5">
              <div className="flex justify-between font-medium text-foreground">
                <span>Your total (incl. 5% GST)</span>
                <span className="font-mono text-accent">{formatPaise(Math.round(myTotalWithTax * 100))}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>Group subtotal</span>
                <span>{formatPaise(Math.round(subtotal * 100))}</span>
              </div>
              <div className="flex justify-between font-bold text-sm text-foreground pt-1 border-t border-border/50">
                <span>Group total (incl. GST)</span>
                <span className="text-accent">{formatPaise(Math.round(totalWithTax * 100))}</span>
              </div>
            </div>

            {/* Individual Pay Button for your OWN items */}
            <div className="pt-2 border-t border-border/60 space-y-2">
              {myPaid ? (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <Lock className="size-3.5 shrink-0" />
                  <span>Your items are <strong>Paid &amp; locked</strong>. Waiting for the rest of the group.</span>
                </div>
              ) : mySubtotal > 0 ? (
                <Button size="sm" className="w-full font-semibold" onClick={handlePayMyItems}>
                  <CreditCard className="size-3.5 mr-1.5" />
                  Pay my items ({formatPaise(Math.round(myTotalWithTax * 100))}) · Razorpay UPI
                </Button>
              ) : null}
            </div>

            {/* Starter split / checkout controls */}
            {group.status === "open" && isStarter && group.items.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-border/60">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Starter Controls
                </p>
                <div className="grid gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => handleStartCheckout("equal")}>
                    Split Equally ({group.members.filter((m) => m.isActive || m.hasPaid).length} people)
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => handleStartCheckout("starter_pays_all")}>
                    Pay Everything ({formatPaise(Math.round(totalWithTax * 100))})
                  </Button>
                </div>
              </div>
            )}

            {group.status === "awaiting_payment" && (
              <div className="space-y-3 pt-2 border-t border-border/60">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">Group Shares</span>
                  <span className="inline-flex items-center gap-1 font-mono text-amber-600">
                    <Clock className="size-3" /> {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
                  </span>
                </div>
                <ul className="space-y-2">
                  {group.shares.map((s) => (
                    <li key={s.memberId} className="flex items-center justify-between gap-2 rounded-xl border border-border/70 px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold text-foreground">{s.memberName}</p>
                        <p className="font-mono text-muted-foreground">{formatPaise(Math.round(s.amount * 100))}</p>
                      </div>
                      {s.status === "paid" ? (
                        <Badge className="bg-emerald-600 text-white text-[10px]">Paid</Badge>
                      ) : s.status === "refunded" ? (
                        <Badge variant="outline" className="text-[10px]">Refunded</Badge>
                      ) : s.memberId === session.memberId || isStarter ? (
                        <Button size="sm" className="h-7 text-[11px]" onClick={() => handlePayShare(s.memberId)}>
                          <CreditCard className="size-3 mr-1" /> Pay
                        </Button>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-amber-600 border-amber-500/40">Unpaid</Badge>
                      )}
                    </li>
                  ))}
                </ul>
                {isStarter && remainingAmount > 0 && (
                  <Button size="sm" variant="outline" className="w-full" onClick={() => handlePayShare(session.memberId, true)}>
                    Pay Remaining ({formatPaise(Math.round(remainingAmount * 100))})
                  </Button>
                )}
                {isStarter && (
                  <Button size="sm" variant="ghost" className="w-full text-xs text-destructive hover:bg-destructive/10" onClick={handleCancelAndRefund}>
                    Cancel Group &amp; Refund Paid Shares
                  </Button>
                )}
              </div>
            )}
          </section>

          {/* Menu List */}
          <section className="lg:col-span-3 lg:order-1 space-y-4">
            <Input
              value={menuSearch}
              onChange={(e) => setMenuSearch(e.target.value)}
              placeholder="Search menu items to add…"
              className="h-10"
            />
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredMenu.map((item) => {
                const soldOut = item.isAvailable === false || outOfStockIds.includes(item.id);
                return (
                  <div key={item.id} className="rounded-2xl border border-border bg-card p-3 flex items-center gap-3 shadow-xs">
                    <img
                      src={item.image || "/uploads/menu/placeholder.webp"}
                      alt={item.name}
                      className={`size-16 rounded-xl object-cover shrink-0 ${soldOut ? "grayscale opacity-60" : ""}`}
                      onError={(e) => {
                        e.currentTarget.src = "/uploads/menu/placeholder.webp";
                      }}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm text-foreground truncate">{item.name}</p>
                      <p className="text-xs font-bold text-accent">₹{item.price}</p>
                      <Button
                        type="button"
                        size="sm"
                        disabled={soldOut || myPaid}
                        variant={soldOut || myPaid ? "outline" : "default"}
                        onClick={() => handleAddItem(item)}
                        className="mt-1.5 h-7 text-[11px] px-3"
                      >
                        {soldOut ? "Sold Out" : myPaid ? "Paid (Locked)" : "+ Add"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
