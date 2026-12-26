/**
 * CafeQ Group Order Service
 * Shared real-time table cart with:
 * - Member identity verified by name + mobile number (for secure Leave / Rejoin)
 * - Starter role handoff when starter leaves
 * - Paid-member item locking (paid members who leave keep their paid items in the order)
 * - Unpaid-member leave cleanup (removes only unpaid items belonging to that member)
 * - Exact per-member totals incl. CGST 2.5% + SGST 2.5%
 * - Single KDS order dispatch ONLY when all remaining items are paid
 */

import { getPublicClient } from "./bookings.functions";

export type SplitMode = "equal" | "by_items" | "starter_pays_all";

export type GroupMember = {
  id: string;
  name: string;
  /** Digits-only mobile number used to verify rejoin identity */
  phone: string;
  isStarter: boolean;
  /** Whether the member is currently active in the room (false after Leave Group) */
  isActive: boolean;
  hasPaid: boolean;
  paymentRef?: string;
  paidAt?: string;
  joinedAt: string;
  leftAt?: string | null;
};

export type GroupCartItem = {
  id: string;
  menuItemId: string;
  name: string;
  price: number;
  qty: number;
  prepTimeMinutes: number;
  addedById: string;
  addedByName: string;
};

export type GroupShareStatus = "pending" | "paid" | "refunded";

export type GroupShare = {
  memberId: string;
  memberName: string;
  amount: number;
  status: GroupShareStatus;
  paymentRef?: string;
  paidAt?: string;
  refundedAt?: string;
};

export type GroupOrder = {
  code: string;
  tableNumber: string;
  starterId: string;
  starterName: string;
  members: GroupMember[];
  items: GroupCartItem[];
  splitMode: SplitMode;
  status: "open" | "awaiting_payment" | "paid" | "expired_refunded";
  shares: GroupShare[];
  paymentDeadline?: string | null;
  orderCode?: string | null;
  createdAt: string;
  updatedAt: string;
};

export const GROUP_PAYMENT_WINDOW_MINUTES = 15;
export const GROUP_TAX_RATE = 0.05; // CGST 2.5% + SGST 2.5%
const STORAGE_PREFIX = "cafeq_group_order_";
const CHANNEL_NAME = "cafeq_group_order_bus";

let channel: BroadcastChannel | null = null;
if (typeof window !== "undefined" && "BroadcastChannel" in window) {
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
  } catch {
    channel = null;
  }
}

export function normalizePhoneDigits(raw: string): string {
  return (raw || "").replace(/\D/g, "").slice(-10);
}

export function isValidGroupPhone(raw: string): boolean {
  return normalizePhoneDigits(raw).length === 10;
}

export function generateGroupCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "GRP-";
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function generateMemberId(): string {
  return `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

const storageKey = (code: string) => `${STORAGE_PREFIX}${code.trim().toUpperCase()}`;

export function computeGroupSubtotal(items: GroupCartItem[]): number {
  return Math.round(items.reduce((sum, it) => sum + it.price * it.qty, 0) * 100) / 100;
}

export function computeGroupTotalWithTax(items: GroupCartItem[]): number {
  const subtotal = computeGroupSubtotal(items);
  return Math.round(subtotal * (1 + GROUP_TAX_RATE) * 100) / 100;
}

export function computeMemberSubtotal(items: GroupCartItem[], memberId: string): number {
  return (
    Math.round(
      items
        .filter((it) => it.addedById === memberId)
        .reduce((sum, it) => sum + it.price * it.qty, 0) * 100
    ) / 100
  );
}

export function computeMemberTotalWithTax(items: GroupCartItem[], memberId: string): number {
  const sub = computeMemberSubtotal(items, memberId);
  return Math.round(sub * (1 + GROUP_TAX_RATE) * 100) / 100;
}

/** True only if this member owns the item AND hasn't already paid for their share. */
export function canMemberEditItem(
  memberId: string,
  item: Pick<GroupCartItem, "addedById">,
  memberHasPaid = false
): boolean {
  return Boolean(memberId && item.addedById === memberId && !memberHasPaid);
}

/**
 * Exact per-person shares rounded to 2 decimals so they always sum to the group total.
 * Preserves paid status for members who already paid individually.
 */
export function computeGroupShares(
  group: Pick<GroupOrder, "members" | "items" | "splitMode" | "starterId">
): GroupShare[] {
  const relevantMembers = group.members.filter(
    (m) => m.isActive || m.hasPaid || computeMemberSubtotal(group.items, m.id) > 0
  );
  const total = computeGroupTotalWithTax(group.items);
  if (relevantMembers.length === 0 || total <= 0) return [];

  if (group.splitMode === "starter_pays_all") {
    const starter = relevantMembers.find((m) => m.id === group.starterId) || relevantMembers[0];
    return relevantMembers.map((m) => ({
      memberId: m.id,
      memberName: m.name,
      amount: m.id === starter.id ? total : 0,
      status: m.hasPaid || m.id !== starter.id ? "paid" : "pending",
      paymentRef: m.paymentRef,
      paidAt: m.paidAt,
    }));
  }

  if (group.splitMode === "equal") {
    const totalPaise = Math.round(total * 100);
    const base = Math.floor(totalPaise / relevantMembers.length);
    let remainder = totalPaise - base * relevantMembers.length;
    return relevantMembers.map((m) => {
      const sharePaise = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder--;
      return {
        memberId: m.id,
        memberName: m.name,
        amount: sharePaise / 100,
        status: m.hasPaid ? "paid" : "pending",
        paymentRef: m.paymentRef,
        paidAt: m.paidAt,
      };
    });
  }

  // "by_items": each member pays their own items + proportional GST
  const subtotal = computeGroupSubtotal(group.items);
  const totalPaise = Math.round(total * 100);
  const rawShares = relevantMembers.map((m) => {
    const memberSub = computeMemberSubtotal(group.items, m.id);
    const ratio = subtotal > 0 ? memberSub / subtotal : 0;
    return { member: m, paise: Math.floor(totalPaise * ratio) };
  });
  let diff = totalPaise - rawShares.reduce((s, r) => s + r.paise, 0);
  for (let i = 0; i < rawShares.length && diff > 0; i++) {
    rawShares[i].paise += 1;
    diff--;
  }
  return rawShares.map((r) => ({
    memberId: r.member.id,
    memberName: r.member.name,
    amount: r.paise / 100,
    status: r.member.hasPaid || r.paise === 0 ? "paid" : "pending",
    paymentRef: r.member.paymentRef,
    paidAt: r.member.paidAt,
  }));
}

/** True when every remaining item in the group belongs to a paid member (and there is at least one item). */
export function areAllRemainingItemsPaid(group: Pick<GroupOrder, "members" | "items">): boolean {
  if (group.items.length === 0) return false;
  const paidIds = new Set(group.members.filter((m) => m.hasPaid).map((m) => m.id));
  return group.items.every((it) => paidIds.has(it.addedById));
}

export function isGroupFullyPaid(group: Pick<GroupOrder, "shares" | "members" | "items">): boolean {
  if (group.items.length === 0) return false;
  if (group.shares.length > 0 && group.shares.every((s) => s.amount <= 0 || s.status === "paid")) {
    return true;
  }
  return areAllRemainingItemsPaid(group);
}

/**
 * Join or securely rejoin a group using name + 10-digit mobile number.
 * - If a member with the same phone already exists, name must also match (case-insensitive);
 *   restores their exact member record (no duplicates) with their items and payment status.
 * - If a member with the same phone exists with a DIFFERENT name, rejects the attempt.
 */
export function joinOrRejoinGroup(
  group: GroupOrder,
  rawName: string,
  rawPhone: string
): { ok: true; group: GroupOrder; member: GroupMember; rejoined: boolean } | { ok: false; error: string } {
  const name = rawName.trim();
  const phone = normalizePhoneDigits(rawPhone);
  if (!name) return { ok: false, error: "Please enter your name." };
  if (phone.length !== 10) return { ok: false, error: "Please enter a valid 10-digit mobile number." };

  const existing = group.members.find((m) => normalizePhoneDigits(m.phone) === phone);
  if (existing) {
    if (existing.name.trim().toLowerCase() !== name.toLowerCase()) {
      return {
        ok: false,
        error: "That mobile number belongs to another member in this group. Name and mobile number must match to rejoin.",
      };
    }
    const restored: GroupMember = { ...existing, isActive: true, leftAt: null };
    const nextMembers = group.members.map((m) => (m.id === existing.id ? restored : m));
    return {
      ok: true,
      group: { ...group, members: nextMembers },
      member: restored,
      rejoined: true,
    };
  }

  const newMember: GroupMember = {
    id: generateMemberId(),
    name,
    phone,
    isStarter: false,
    isActive: true,
    hasPaid: false,
    joinedAt: new Date().toISOString(),
  };
  return {
    ok: true,
    group: { ...group, members: [...group.members, newMember] },
    member: newMember,
    rejoined: false,
  };
}

/**
 * Handles a member leaving the group:
 * - If they already PAID: keep their paid items in the order and mark them inactive.
 * - If they have NOT paid: remove their unpaid items so remaining items can be checked out.
 * - If they were the STARTER: pass the starter role to the next active member (if any).
 */
export function leaveGroupOrder(group: GroupOrder, memberId: string): GroupOrder {
  const target = group.members.find((m) => m.id === memberId);
  if (!target) return group;

  const nowIso = new Date().toISOString();
  let nextMembers = group.members.map((m) =>
    m.id === memberId ? { ...m, isActive: false, isStarter: false, leftAt: nowIso } : m
  );

  // Keep paid member's items locked in the order; drop unpaid leaver's items
  const nextItems = target.hasPaid
    ? group.items
    : group.items.filter((it) => it.addedById !== memberId);

  let nextStarterId = group.starterId;
  let nextStarterName = group.starterName;

  if (group.starterId === memberId) {
    const replacement = nextMembers.find((m) => m.isActive);
    if (replacement) {
      nextStarterId = replacement.id;
      nextStarterName = replacement.name;
      nextMembers = nextMembers.map((m) =>
        m.id === replacement.id ? { ...m, isStarter: true } : m
      );
    }
  }

  const updated: GroupOrder = {
    ...group,
    members: nextMembers,
    items: nextItems,
    starterId: nextStarterId,
    starterName: nextStarterName,
  };

  // Recompute shares only if awaiting payment
  if (updated.status === "awaiting_payment") {
    updated.shares = computeGroupShares(updated);
  }
  return updated;
}

/** Save locally, broadcast across tabs, and persist to Supabase `cafe_settings` when available. */
export async function saveGroupOrder(group: GroupOrder): Promise<void> {
  const code = group.code.trim().toUpperCase();
  const updated: GroupOrder = { ...group, code, updatedAt: new Date().toISOString() };
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem(storageKey(code), JSON.stringify(updated));
    }
  } catch {
    // Ignore
  }
  if (channel) {
    try {
      channel.postMessage({ type: "GROUP_UPDATED", code, group: updated });
    } catch {
      // Ignore
    }
  }
  const supabase = getPublicClient();
  if (supabase) {
    try {
      await supabase
        .from("cafe_settings")
        .upsert({ key: `group_order:${code}`, value: JSON.stringify(updated) }, { onConflict: "key" });
    } catch {
      // Local fallback remains active
    }
  }
}

export async function loadGroupOrder(rawCode: string): Promise<GroupOrder | null> {
  const code = rawCode.trim().toUpperCase();
  if (!code) return null;

  const supabase = getPublicClient();
  if (supabase) {
    try {
      const { data } = await supabase
        .from("cafe_settings")
        .select("value")
        .eq("key", `group_order:${code}`)
        .maybeSingle();
      if (data?.value) {
        const parsed = JSON.parse(data.value) as GroupOrder;
        if (typeof window !== "undefined") {
          localStorage.setItem(storageKey(code), JSON.stringify(parsed));
        }
        return parsed;
      }
    } catch {
      // Fall back to localStorage
    }
  }

  try {
    if (typeof window !== "undefined") {
      const raw = localStorage.getItem(storageKey(code));
      return raw ? (JSON.parse(raw) as GroupOrder) : null;
    }
  } catch {
    // Ignore
  }
  return null;
}

export function subscribeToGroupOrder(code: string, callback: (group: GroupOrder) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const clean = code.trim().toUpperCase();

  const bcHandler = (e: MessageEvent) => {
    if (e.data?.type === "GROUP_UPDATED" && e.data?.code === clean && e.data?.group) {
      callback(e.data.group as GroupOrder);
    }
  };
  const storageHandler = (e: StorageEvent) => {
    if (e.key === storageKey(clean) && e.newValue) {
      try {
        callback(JSON.parse(e.newValue) as GroupOrder);
      } catch {
        // Ignore
      }
    }
  };

  if (channel) channel.addEventListener("message", bcHandler);
  window.addEventListener("storage", storageHandler);

  const supabase = getPublicClient();
  let rtChannel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
  if (supabase) {
    try {
      rtChannel = supabase
        .channel(`group-order-${clean}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "cafe_settings", filter: `key=eq.group_order:${clean}` },
          (payload: any) => {
            const val = payload?.new?.value;
            if (typeof val === "string") {
              try {
                callback(JSON.parse(val) as GroupOrder);
              } catch {
                // Ignore
              }
            }
          }
        )
        .subscribe();
    } catch {
      // Ignore
    }
  }

  const poll = setInterval(() => {
    loadGroupOrder(clean).then((g) => {
      if (g) callback(g);
    });
  }, 5000);

  return () => {
    if (channel) channel.removeEventListener("message", bcHandler);
    window.removeEventListener("storage", storageHandler);
    clearInterval(poll);
    if (rtChannel && supabase) supabase.removeChannel(rtChannel);
  };
}
