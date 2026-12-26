import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Copy,
  CreditCard,
  Minus,
  Plus,
  RotateCcw,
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
import { getFloorTable, isValidTableCode, normalizeTableCode } from "@/config/floor-plan";
import type { MenuItem } from "@/data/menu";
import { createBooking } from "@/lib/bookings.functions";
import {
  canMemberEditItem,
  computeGroupShares,
  computeGroupSubtotal,
  computeGroupTotalWithTax,
  generateGroupCode,
  generateMemberId,
  GROUP_PAYMENT_WINDOW_MINUTES,
  isGroupFullyPaid,
  loadGroupOrder,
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
type MemberSession = { groupCode: string; memberId: string; memberName: string };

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

function GroupOrderPage() {
  const search = Route.useSearch();
  const initialQrTable = search.table ? getFloorTable(search.table) : null;

  const [session, setSession] = useState<MemberSession | null>(() => readSession());
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [outOfStockIds, setOutOfStockIds] = useState<string[]>([]);
  const [menuSearch, setMenuSearch] = useState("");
  const [now, setNow] = useState(Date.now());

  // Start / Join forms
  const [startName, setStartName] = useState("");
  const [startTable, setStartTable] = useState(initialQrTable?.id || "");
  const [joinName, setJoinName] = useState("");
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

  // Live countdown ticker when awaiting payment
  useEffect(() => {
    if (group?.status !== "awaiting_payment") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [group?.status]);

  // Restore session group on load/refresh
  useEffect(() => {
    const activeCode = session?.groupCode || search.code;
    if (!activeCode) return;
    loadGroupOrder(activeCode).then((g) => {
      if (g) setGroup(g);
    });
  }, [session?.groupCode, search.code]);

  // Real-time subscription for active group
  useEffect(() => {
    if (!group?.code) return;
    return subscribeToGroupOrder(group.code, (updated) => {
      setGroup(updated);
    });
  }, [group?.code]);

  const handleStartGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = startName.trim();
    const cleanTable = normalizeTableCode(startTable);
    if (!cleanName) {
      toast.error("Please enter your name.");
      return;
    }
    if (!isValidTableCode(cleanTable)) {
      toast.error("Please enter a valid table number (Indoor T1–T10 or Garden G1–G5).");
      return;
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
      members: [{ id: memberId, name: cleanName, isStarter: true, joinedAt: nowIso }],
      items: [],
      splitMode: "equal",
      status: "open",
      shares: [],
      paymentDeadline: null,
      orderCode: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await saveGroupOrder(newGroup);
    const nextSession = { groupCode: code, memberId, memberName: cleanName };
    setSession(nextSession);
    writeSession(nextSession);
    setGroup(newGroup);
    setBusy(false);
    toast.success(`Group ${code} started for Table ${cleanTable}! Share the code with your friends.`);
  };

  const handleJoinGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = joinName.trim();
    const cleanCode = joinCode.trim().toUpperCase();
    if (!cleanName || !cleanCode) {
      toast.error("Enter both your name and the group code.");
      return;
    }
    setBusy(true);
    const existing = await loadGroupOrder(cleanCode);
    if (!existing) {
      setBusy(false);
      toast.error(`Group "${cleanCode}" not found. Check the code and try again.`);
      return;
    }
    if (existing.status === "paid" || existing.status === "expired_refunded") {
      setBusy(false);
      toast.error("This group order is already closed.");
      return;
    }
    const memberId = generateMemberId();
    const updated: GroupOrder = {
      ...existing,
      members: [
        ...existing.members,
        { id: memberId, name: cleanName, isStarter: false, joinedAt: new Date().toISOString() },
      ],
    };
    await saveGroupOrder(updated);
    const nextSession = { groupCode: cleanCode, memberId, memberName: cleanName };
    setSession(nextSession);
    writeSession(nextSession);
    setGroup(updated);
    setBusy(false);
    toast.success(`Joined group ${cleanCode} (Table ${existing.tableNumber})!`);
  };

  const isStarter = Boolean(group && session && group.starterId === session.memberId);

  const handleAddItem = async (item: MenuItem) => {
    if (!group || !session || group.status !== "open") return;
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
    if (!group || !session || group.status !== "open") return;
    if (!canMemberEditItem(session.memberId, target)) {
      toast.error("You can only edit your own items.");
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

  const handleStartCheckout = async (splitMode: SplitMode) => {
    if (!group || !isStarter) return;
    if (group.items.length === 0) {
      toast.error("Add at least one item before placing the group order.");
      return;
    }
    const shares = computeGroupShares({ ...group, splitMode });
    const deadline = new Date(Date.now() + GROUP_PAYMENT_WINDOW_MINUTES * 60000).toISOString();
    const updated: GroupOrder = {
      ...group,
      splitMode,
      status: "awaiting_payment",
      shares,
      paymentDeadline: deadline,
    };
    setGroup(updated);
    await saveGroupOrder(updated);
    toast.success("Split calculated! Each person can now pay their share.");
  };

  const dispatchGroupToKds = async (paidGroup: GroupOrder): Promise<GroupOrder> => {
    const orderCode = paidGroup.orderCode || genOrderCode();
    const total = computeGroupTotalWithTax(paidGroup.items);
    const todayStr = new Date().toISOString().slice(0, 10);
    const nowTime = new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

    try {
      await createBooking({
        data: {
          code: orderCode,
          orderType: "DINE_IN",
          tableNumber: paidGroup.tableNumber,
          date: todayStr,
          time: nowTime,
          party: paidGroup.members.length,
          seating: `Group ${paidGroup.code} · Table ${paidGroup.tableNumber}`,
          tableType: paidGroup.tableNumber.startsWith("G") ? "courtyard" : "window",
          hasPreorder: true,
          estimatedPrepTime: Math.max(...paidGroup.items.map((i) => i.prepTimeMinutes || 5), 5),
          isPeakHour: false,
          depositRequired: false,
          depositAmount: 0,
          kitchenLoad: "normal",
          name: `${paidGroup.starterName} (Group of ${paidGroup.members.length})`,
          phone: "9999999999",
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
      // Order code still recorded on group so KDS/fallback retry can reconcile
    }

    const finalized: GroupOrder = { ...paidGroup, status: "paid", orderCode, paymentDeadline: null };
    setGroup(finalized);
    await saveGroupOrder(finalized);
    toast.success(`All shares paid! Sent to Kitchen KDS as Order ${orderCode}.`);
    return finalized;
  };

  const handlePayShare = async (memberId: string, payAllRemaining = false) => {
    if (!group || group.status !== "awaiting_payment") return;
    const nowIso = new Date().toISOString();
    const payRef = `rzp_grp_${Date.now().toString(36)}`;
    const nextShares = group.shares.map((s) => {
      if (s.status === "paid") return s;
      if (payAllRemaining || s.memberId === memberId) {
        return { ...s, status: "paid" as const, paymentRef: payRef, paidAt: nowIso };
      }
      return s;
    });
    const updated: GroupOrder = { ...group, shares: nextShares };
    if (isGroupFullyPaid(updated)) {
      await dispatchGroupToKds(updated);
    } else {
      setGroup(updated);
      await saveGroupOrder(updated);
      toast.success("Share paid via Razorpay! Waiting for remaining shares.");
    }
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

  const handleLeaveGroup = () => {
    writeSession(null);
    setSession(null);
    setGroup(null);
  };

  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menuItems.filter(
      (m) => !q || m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q)
    );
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

  // Start / Join view when not in a group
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
            Order together at your table, see everyone&apos;s items live, split the bill easily, and send one order to the kitchen.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {/* Start a Group */}
          <form onSubmit={handleStartGroup} className="rounded-3xl border border-border bg-card p-6 shadow-warm space-y-4">
            <h2 className="font-display text-xl font-bold text-foreground">Start a Group</h2>
            <p className="text-xs text-muted-foreground">
              You&apos;ll get a group code to share with friends at your table.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="start-name" className="text-xs">Your Name</Label>
              <Input
                id="start-name"
                value={startName}
                onChange={(e) => setStartName(e.target.value)}
                placeholder="e.g. Aarav"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="start-table" className="text-xs">Table Number (T1–T10 or G1–G5)</Label>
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

          {/* Join a Group */}
          <form onSubmit={handleJoinGroup} className="rounded-3xl border border-border bg-card p-6 shadow-warm space-y-4">
            <h2 className="font-display text-xl font-bold text-foreground">Join a Group</h2>
            <p className="text-xs text-muted-foreground">
              Enter your name and the group code shared by your friend.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="join-name" className="text-xs">Your Name</Label>
              <Input
                id="join-name"
                value={joinName}
                onChange={(e) => setJoinName(e.target.value)}
                placeholder="e.g. Priya"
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
              Join Group
            </Button>
          </form>
        </div>
      </div>
    );
  }

  const subtotal = computeGroupSubtotal(group.items);
  const totalWithTax = computeGroupTotalWithTax(group.items);
  const remainingUnpaid = group.shares.filter((s) => s.status === "pending" && s.amount > 0);
  const remainingAmount = remainingUnpaid.reduce((sum, s) => sum + s.amount, 0);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      {/* Group Header */}
      <div className="rounded-3xl border border-border bg-card p-5 shadow-warm flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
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
          <p className="text-xs text-muted-foreground">
            Joined as <strong>{session.memberName}</strong> {isStarter ? "(Starter)" : ""} · Members:{" "}
            {group.members.map((m) => m.name).join(", ")}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={handleLeaveGroup} className="text-xs text-muted-foreground">
          <RotateCcw className="size-3.5 mr-1" /> Leave / New Group
        </Button>
      </div>

      {/* Paid / Sent to KDS Confirmation */}
      {group.status === "paid" && group.orderCode && (
        <div className="rounded-3xl border border-emerald-500/40 bg-emerald-500/10 p-6 text-center space-y-3">
          <CheckCircle2 className="size-10 mx-auto text-emerald-600" />
          <h2 className="font-display text-2xl font-bold text-foreground">Group Order Sent to Kitchen!</h2>
          <p className="text-sm text-muted-foreground">
            Full payment received for Table <strong>{group.tableNumber}</strong>. Track the group with one Order ID:
          </p>
          <p className="font-mono text-3xl font-bold text-foreground tracking-widest">{group.orderCode}</p>
          <div className="pt-2 flex flex-wrap justify-center gap-3">
            <Button asChild className="font-semibold">
              <Link to="/track" search={{ code: group.orderCode }}>
                <ChefHat className="size-4 mr-1.5" /> Track Your Status
              </Link>
            </Button>
            <Button variant="outline" onClick={handleLeaveGroup}>
              Start Another Group
            </Button>
          </div>
        </div>
      )}

      {/* Expired / Refunded Notice */}
      {group.status === "expired_refunded" && (
        <div className="rounded-3xl border border-destructive/40 bg-destructive/10 p-6 text-center space-y-2">
          <XCircle className="size-9 mx-auto text-destructive" />
          <h2 className="font-display text-xl font-bold text-foreground">Group Order Cancelled & Refunded</h2>
          <p className="text-xs text-muted-foreground">
            Any paid shares have been marked as refunded. The order was never sent to the kitchen.
          </p>
        </div>
      )}

      {/* Main Split View: Menu (left) + Shared Cart & Bill Split (right) */}
      {(group.status === "open" || group.status === "awaiting_payment") && (
        <div className="grid gap-6 lg:grid-cols-5">
          {/* Shared Cart & Split Panel */}
          <section className="lg:col-span-2 lg:order-2 rounded-3xl border border-border bg-card p-5 shadow-warm space-y-4 h-fit">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-foreground inline-flex items-center gap-2">
                <ShoppingCart className="size-4 text-accent" /> Shared Cart
              </h2>
              <span className="text-xs font-mono text-muted-foreground">{group.items.length} lines</span>
            </div>

            {group.items.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No items yet. Add dishes from the menu!
              </p>
            ) : (
              <ul className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {group.items.map((it) => {
                  const mine = canMemberEditItem(session.memberId, it);
                  return (
                    <li
                      key={it.id}
                      className="rounded-xl border border-border/70 bg-secondary/40 p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-foreground truncate">{it.name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          Added by <strong className="text-foreground">{it.addedByName}</strong> · ₹{it.price * it.qty}
                        </p>
                      </div>
                      {group.status === "open" && mine ? (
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
                        <Badge variant="outline" className="text-[10px] shrink-0">×{it.qty}</Badge>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="border-t border-border/70 pt-3 text-xs space-y-1">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal</span>
                <span>{formatPaise(Math.round(subtotal * 100))}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>GST (CGST 2.5% + SGST 2.5%)</span>
                <span>{formatPaise(Math.round((totalWithTax - subtotal) * 100))}</span>
              </div>
              <div className="flex justify-between font-bold text-sm text-foreground pt-1">
                <span>Total</span>
                <span className="text-accent">{formatPaise(Math.round(totalWithTax * 100))}</span>
              </div>
            </div>

            {group.status === "open" && (
              isStarter ? (
                <div className="space-y-2 pt-2 border-t border-border/60">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Place Order & Choose Split
                  </p>
                  <div className="grid gap-2">
                    <Button disabled={group.items.length === 0} size="sm" onClick={() => handleStartCheckout("equal")}>
                      Split Equally ({group.members.length} people)
                    </Button>
                    <Button disabled={group.items.length === 0} size="sm" variant="outline" onClick={() => handleStartCheckout("by_items")}>
                      Split by Each Person&apos;s Items
                    </Button>
                    <Button disabled={group.items.length === 0} size="sm" variant="secondary" onClick={() => handleStartCheckout("starter_pays_all")}>
                      I&apos;ll Pay Everything ({formatPaise(Math.round(totalWithTax * 100))})
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground text-center pt-2 border-t border-border/60">
                  Waiting for <strong>{group.starterName}</strong> to place the order & split the bill.
                </p>
              )
            )}

            {group.status === "awaiting_payment" && (
              <div className="space-y-3 pt-2 border-t border-border/60">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-foreground">Razorpay Split Shares</span>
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
                    Cancel Group & Refund Paid Shares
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
              placeholder="Search menu items to add to the group cart…"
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
                        disabled={soldOut || group.status !== "open"}
                        variant={soldOut ? "outline" : "default"}
                        onClick={() => handleAddItem(item)}
                        className="mt-1.5 h-7 text-[11px] px-3"
                      >
                        {soldOut ? "Sold Out" : "+ Add"}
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
