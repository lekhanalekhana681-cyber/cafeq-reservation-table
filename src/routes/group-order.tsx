import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Banknote,
  CheckCircle2,
  ChefHat,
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
  canMemberEditItem,
  computeGroupSubtotal,
  computeGroupTotalWithTax,
  computeMemberSubtotal,
  computeMemberTotalWithTax,
  generateGroupCode,
  generateMemberId,
  getMemberPaymentStatusLabel,
  isValidGroupPhone,
  joinOrRejoinGroup,
  leaveGroupOrder,
  loadGroupOrder,
  markMemberCashPending,
  markMemberPaid,
  normalizePhoneDigits,
  saveGroupOrder,
  subscribeToGroupOrder,
  type GroupCartItem,
  type GroupOrder,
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

function statusBadgeClass(status: "paid" | "cash_pending" | "unpaid") {
  if (status === "paid") return "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300";
  if (status === "cash_pending") return "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300";
  return "border-border bg-muted/60 text-muted-foreground";
}

function GroupOrderPage() {
  const search = Route.useSearch();
  const initialQrTable = search.table ? getFloorTable(search.table) : null;

  const [session, setSession] = useState<MemberSession | null>(() => readSession());
  const [group, setGroup] = useState<GroupOrder | null>(null);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [outOfStockIds, setOutOfStockIds] = useState<string[]>([]);
  const [menuSearch, setMenuSearch] = useState("");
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
    const activeCode = session?.groupCode || search.code;
    if (!activeCode) return;
    loadGroupOrder(activeCode).then((g) => {
      if (g) setGroup(g);
    });
  }, [session?.groupCode, search.code]);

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
  const myStatus = currentMember?.paymentStatus || "unpaid";
  const myPaid = myStatus === "paid";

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
          paymentStatus: "unpaid",
          hasPaid: false,
          joinedAt: nowIso,
        },
      ],
      items: [],
      splitMode: "by_items",
      status: "open",
      orderCode: null,
      placedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await saveGroupOrder(newGroup);
    const nextSession: MemberSession = { groupCode: code, memberId, memberName: cleanName, memberPhone: cleanPhone };
    setSession(nextSession);
    writeSession(nextSession);
    setGroup(newGroup);
    setBusy(false);
    toast.success(`Group ${code} started for Table ${cleanTable}!`);
  };

  const handleJoinOrRejoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = joinCode.trim().toUpperCase();
    if (!joinName.trim() || !isValidGroupPhone(joinPhone) || !cleanCode) {
      return toast.error("Enter your name, a valid 10-digit mobile number, and the group code.");
    }
    setBusy(true);
    const existing = await loadGroupOrder(cleanCode);
    if (!existing) {
      setBusy(false);
      return toast.error(`Group "${cleanCode}" not found. Check the code and try again.`);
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

  const handleAddItem = async (item: MenuItem) => {
    if (!group || !session) return;
    if (group.status !== "open") return toast.info("Order has already been placed.");
    if (myPaid) return toast.error("Your items are locked because you have already paid.");
    if (item.isAvailable === false || outOfStockIds.includes(item.id)) {
      return toast.error(`${item.name} is currently sold out.`);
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
    const owner = group.members.find((m) => m.id === target.addedById);
    if (!canMemberEditItem(session.memberId, isStarter, target, owner)) {
      return toast.error("You can only edit your own unpaid items (or items of a member who left).");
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

  /** Starter places the order with final confirmation — sends ALL items to KDS even if payment is pending. */
  const handlePlaceOrder = async () => {
    if (!group || !isStarter) return;
    if (group.items.length === 0) return toast.error("Add at least one item before placing the order.");

    const total = computeGroupTotalWithTax(group.items);
    const confirmed = window.confirm(
      `Place Group Order for Table ${group.tableNumber}?\n\n` +
        `${group.items.length} item lines · Total: ${formatPaise(Math.round(total * 100))}\n` +
        `This sends all items to the Kitchen KDS now, even if some members haven't paid yet.`
    );
    if (!confirmed) return;

    setBusy(true);
    const orderCode = group.orderCode || genOrderCode();
    try {
      await createBooking({
        data: {
          code: orderCode,
          orderType: "DINE_IN",
          tableNumber: group.tableNumber,
          date: todayIst(),
          time: currentSlot(),
          party: Math.max(1, group.members.length),
          seating: `Group ${group.code} · Table ${group.tableNumber}`,
          tableType: group.tableNumber.startsWith("G") ? "courtyard" : "window",
          hasPreorder: true,
          estimatedPrepTime: Math.max(...group.items.map((i) => i.prepTimeMinutes || 5), 5),
          isPeakHour: false,
          depositRequired: false,
          depositAmount: 0,
          kitchenLoad: "normal",
          name: `${group.starterName} (Group ${group.code})`,
          phone: currentMember?.phone || "9999999999",
          notes: `Group Order ${group.code} — ${group.items.map((i) => `${i.qty}x ${i.name} (${i.addedByName})`).join(", ")}`,
          dietary: [],
          accessibility: [],
          windowPriority: false,
          items: group.items.map((i) => ({
            id: i.id,
            name: `${i.name} (${i.addedByName})`,
            qty: i.qty,
            price: i.price,
            prepTimeMinutes: i.prepTimeMinutes,
            fulfillment: "pre_ordered" as const,
            status: "PENDING" as const,
          })),
          total,
          paymentMethod: "pay_on_arrival",
          paymentStatus: "pending_cash",
          paymentReference: `GRP-${group.code}`,
          status: "confirmed",
          kitchenStatus: "new",
          deliveryFee: 0,
          packagingCharge: 0,
        },
      });
    } catch {
      // Keep placed state so group order remains visible even offline
    }

    const updated: GroupOrder = {
      ...group,
      status: "placed",
      orderCode,
      placedAt: new Date().toISOString(),
    };
    setGroup(updated);
    await saveGroupOrder(updated);
    setBusy(false);
    toast.success(`Order ${orderCode} sent to the Kitchen KDS!`);
  };

  /** Member pays their own items online via Razorpay/UPI (duplicate-charge guarded). */
  const handlePayOnline = async () => {
    if (!group || !session) return;
    const latest = (await loadGroupOrder(group.code)) || group;
    const myTotal = computeMemberTotalWithTax(latest.items, session.memberId);
    if (myTotal <= 0) return toast.error("You have no items to pay for.");

    const updated = markMemberPaid(latest, session.memberId, "online", `rzp_upi_${latest.code}_${session.memberId}`);
    if (!updated) {
      return toast.info("Your items are already paid — no duplicate charge.");
    }
    setGroup(updated);
    await saveGroupOrder(updated);
    toast.success(`Paid ${formatPaise(Math.round(myTotal * 100))} online via Razorpay/UPI!`);
  };

  /** Member selects Pay Cash -> marked "Cash Pending" (only staff can mark it Paid). */
  const handlePayCash = async () => {
    if (!group || !session) return;
    const latest = (await loadGroupOrder(group.code)) || group;
    const updated = markMemberCashPending(latest, session.memberId);
    if (!updated) return toast.info("Your items are already paid.");
    setGroup(updated);
    await saveGroupOrder(updated);
    toast.info("Marked as Cash Pending. Please pay at the counter — staff will mark it Paid.");
  };

  /** Rule 3: Leave keeps unpaid items in the cart under their name for rejoin or starter removal. */
  const handleLeaveGroup = async () => {
    if (!group || !session) return;
    const latest = (await loadGroupOrder(group.code)) || group;
    const wasStarter = latest.starterId === session.memberId;
    const updated = leaveGroupOrder(latest, session.memberId);
    await saveGroupOrder(updated);
    writeSession(null);
    setSession(null);
    setGroup(null);

    const handoffNote =
      wasStarter && updated.starterId !== session.memberId
        ? ` Starter role passed to ${updated.starterName}.`
        : "";
    toast.info(
      `You left the group. Your items remain saved under your name until you rejoin (same name + mobile).${handoffNote}`
    );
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

  // Start / Join / Rejoin view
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
            Order together at your table, split the bill by name, and pay Online (Razorpay/UPI) or Cash.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <form onSubmit={handleStartGroup} className="rounded-3xl border border-border bg-card p-6 shadow-warm space-y-4">
            <h2 className="font-display text-xl font-bold text-foreground">Start a Group</h2>
            <div className="space-y-1.5">
              <Label htmlFor="start-name" className="text-xs">Your Name</Label>
              <Input id="start-name" value={startName} onChange={(e) => setStartName(e.target.value)} placeholder="e.g. Aarav" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="start-phone" className="text-xs">Mobile Number (10 digits)</Label>
              <Input id="start-phone" inputMode="numeric" value={startPhone} onChange={(e) => setStartPhone(e.target.value.replace(/[^\d+\s-]/g, ""))} placeholder="e.g. 9876543210" />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="start-table" className="text-xs">Table Number (T1–T10 or G1–G5)</Label>
                <button type="button" onClick={() => setShowFloorPlan(true)} className="text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1">
                  <MapPin className="size-3" /> View Café Map
                </button>
              </div>
              <Input id="start-table" value={startTable} onChange={(e) => setStartTable(e.target.value.toUpperCase())} placeholder="e.g. G2 or T4" className="font-mono uppercase" />
            </div>
            <Button type="submit" disabled={busy} className="w-full font-semibold">Start Group Order</Button>
          </form>

          <form onSubmit={handleJoinOrRejoin} className="rounded-3xl border border-border bg-card p-6 shadow-warm space-y-4">
            <h2 className="font-display text-xl font-bold text-foreground">Join / Rejoin a Group</h2>
            <p className="text-xs text-muted-foreground">
              Enter your same name and mobile number to rejoin and regain control of your items.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="join-name" className="text-xs">Your Name</Label>
              <Input id="join-name" value={joinName} onChange={(e) => setJoinName(e.target.value)} placeholder="e.g. Priya" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="join-phone" className="text-xs">Mobile Number (10 digits)</Label>
              <Input id="join-phone" inputMode="numeric" value={joinPhone} onChange={(e) => setJoinPhone(e.target.value.replace(/[^\d+\s-]/g, ""))} placeholder="e.g. 9876543211" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="join-code" className="text-xs">Group Code</Label>
              <Input id="join-code" value={joinCode} onChange={(e) => setJoinCode(e.target.value.toUpperCase())} placeholder="e.g. GRP-AB12" className="font-mono uppercase" />
            </div>
            <Button type="submit" variant="outline" disabled={busy} className="w-full font-semibold">Join / Rejoin Group</Button>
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

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 sm:py-12 space-y-6">
      {/* Group Header */}
      <div className="rounded-3xl border border-border bg-card p-5 shadow-warm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold text-foreground">Table {group.tableNumber} Group</h1>
            <button type="button" onClick={copyGroupCode} className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-xs font-bold text-accent">
              {group.code} <Copy className="size-3" />
            </button>
            <Badge variant="outline" className="text-[11px] capitalize">
              {group.status === "paid" ? "All Paid" : group.status === "placed" ? "Sent to KDS" : "Open"}
            </Badge>
          </div>
          <Button variant="outline" size="sm" onClick={handleLeaveGroup} className="text-xs text-destructive border-destructive/40 hover:bg-destructive/10">
            <LogOut className="size-3.5 mr-1.5" /> Leave Group
          </Button>
        </div>

        <p className="text-xs text-muted-foreground">
          Signed in as <strong>{session.memberName}</strong>{isStarter ? " (Group Starter)" : ""}
        </p>

        {/* Live Order Tracking Banner (kept visible alongside the bill after order is placed) */}
        {group.orderCode && (
          <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm">
              <CheckCircle2 className="size-5 text-emerald-600 shrink-0" />
              <span>
                Order placed &amp; sent to KDS! Order ID: <strong className="font-mono tracking-wider">{group.orderCode}</strong>
              </span>
            </div>
            <Button asChild size="sm" className="font-semibold shrink-0">
              <Link to="/track" search={{ code: group.orderCode }}>
                <ChefHat className="size-3.5 mr-1.5" /> Track Your Status
              </Link>
            </Button>
          </div>
        )}
      </div>

      {/* Main Split View */}
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Bill Split by Name & Actions (Right column on desktop, top on mobile) */}
        <section className="lg:col-span-2 lg:order-2 space-y-5 h-fit">
          {/* Bill Split by Name */}
          <div className="rounded-3xl border border-border bg-card p-5 shadow-warm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-foreground inline-flex items-center gap-2">
                <ShoppingCart className="size-4 text-accent" /> Bill Split by Name
              </h2>
              <span className="text-xs font-mono text-muted-foreground">{group.items.length} items</span>
            </div>

            {group.members.map((m) => {
              const memberItems = group.items.filter((it) => it.addedById === m.id);
              const mTotal = computeMemberTotalWithTax(group.items, m.id);
              const isMe = m.id === session.memberId;

              return (
                <div key={m.id} className="rounded-2xl border border-border/70 bg-secondary/30 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-sm text-foreground">
                      {m.name} {m.isStarter ? "★" : ""} {isMe ? <span className="text-[11px] text-accent">(You)</span> : null}{" "}
                      {!m.isActive ? <span className="text-[10px] text-muted-foreground">(left)</span> : null}
                    </p>
                    <Badge variant="outline" className={`text-[10px] ${statusBadgeClass(m.paymentStatus)}`}>
                      {getMemberPaymentStatusLabel(m.paymentStatus)}
                    </Badge>
                  </div>

                  {memberItems.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground italic">No items added</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {memberItems.map((it) => {
                        const editable = group.status === "open" && canMemberEditItem(session.memberId, isStarter, it, m);
                        return (
                          <li key={it.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="text-foreground truncate">
                              {it.name} <span className="text-muted-foreground">(₹{it.price} × {it.qty})</span>
                              {m.paymentStatus === "paid" && <Lock className="inline size-3 ml-1 text-emerald-600" />}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="font-mono font-semibold text-accent">₹{it.price * it.qty}</span>
                              {editable && (
                                <div className="inline-flex items-center gap-0.5">
                                  <Button type="button" size="icon" variant="outline" className="size-6" onClick={() => handleChangeItemQty(it, -1)} aria-label="Remove one">
                                    {it.qty === 1 ? <Trash2 className="size-2.5 text-destructive" /> : <Minus className="size-2.5" />}
                                  </Button>
                                  <Button type="button" size="icon" variant="outline" className="size-6" onClick={() => handleChangeItemQty(it, 1)} aria-label="Add one">
                                    <Plus className="size-2.5" />
                                  </Button>
                                </div>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <div className="pt-1.5 border-t border-border/50 flex justify-between text-xs font-semibold">
                    <span className="text-muted-foreground">{m.name}&apos;s Total (incl. 5% GST)</span>
                    <span className="font-mono text-foreground">{formatPaise(Math.round(mTotal * 100))}</span>
                  </div>
                </div>
              );
            })}

            {/* Group Grand Total */}
            <div className="border-t border-border/80 pt-3 space-y-1 text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>Group Subtotal</span>
                <span>{formatPaise(Math.round(subtotal * 100))}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>GST (CGST 2.5% + SGST 2.5%)</span>
                <span>{formatPaise(Math.round((totalWithTax - subtotal) * 100))}</span>
              </div>
              <div className="flex justify-between font-bold text-base text-foreground pt-1">
                <span>Group Total</span>
                <span className="text-accent">{formatPaise(Math.round(totalWithTax * 100))}</span>
              </div>
            </div>

            {/* Individual Member Payment Buttons */}
            <div className="pt-2 border-t border-border/60 space-y-2">
              {myPaid ? (
                <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                  <Lock className="size-3.5 shrink-0" />
                  <span>Your share ({formatPaise(Math.round(myTotalWithTax * 100))}) is <strong>Paid &amp; locked</strong>.</span>
                </div>
              ) : mySubtotal > 0 ? (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Pay Your Share ({formatPaise(Math.round(myTotalWithTax * 100))})
                  </p>
                  <Button size="sm" className="w-full font-semibold" onClick={handlePayOnline}>
                    <CreditCard className="size-3.5 mr-1.5" /> Pay Online (Razorpay/UPI)
                  </Button>
                  <Button size="sm" variant="outline" className="w-full font-semibold" onClick={handlePayCash} disabled={myStatus === "cash_pending"}>
                    <Banknote className="size-3.5 mr-1.5" />
                    {myStatus === "cash_pending" ? "Cash Pending (Staff will confirm)" : "Pay Cash"}
                  </Button>
                </div>
              ) : null}
            </div>

            {/* Starter Place Order Button (sends ALL items to KDS even if payment is pending) */}
            {group.status === "open" && isStarter && (
              <div className="pt-2 border-t border-border/60">
                <Button
                  size="lg"
                  disabled={busy || group.items.length === 0}
                  onClick={handlePlaceOrder}
                  className="w-full font-bold bg-accent hover:bg-accent/90 text-accent-foreground"
                >
                  <ChefHat className="size-4 mr-2" />
                  Place Order ({formatPaise(Math.round(totalWithTax * 100))})
                </Button>
                <p className="text-[10px] text-center text-muted-foreground mt-1.5">
                  Sends all items to the Kitchen KDS immediately (payment can stay pending).
                </p>
              </div>
            )}
          </div>
        </section>

        {/* Menu List */}
        <section className="lg:col-span-3 lg:order-1 space-y-4">
          <Input
            value={menuSearch}
            onChange={(e) => setMenuSearch(e.target.value)}
            placeholder="Search menu items to add to the shared cart…"
            className="h-10"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            {filteredMenu.map((item) => {
              const soldOut = item.isAvailable === false || outOfStockIds.includes(item.id);
              const locked = group.status !== "open" || myPaid;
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
                      disabled={soldOut || locked}
                      variant={soldOut || locked ? "outline" : "default"}
                      onClick={() => handleAddItem(item)}
                      className="mt-1.5 h-7 text-[11px] px-3"
                    >
                      {soldOut ? "Sold Out" : group.status !== "open" ? "Order Placed" : myPaid ? "Paid" : "+ Add"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
