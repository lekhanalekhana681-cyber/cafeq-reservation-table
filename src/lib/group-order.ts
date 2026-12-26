/**
 * CafeQ Group Order Service
 * Shared real-time table cart with member ownership rules, bill splitting
 * (equal / by items / starter pays all), unpaid-share timeout/refunds, and
 * single KDS order dispatch ONLY after 100% of the total is paid.
 *
 * Syncs across tabs via BroadcastChannel + localStorage, and across devices
 * via Supabase `cafe_settings` (`group_order:<CODE>`) when connected.
 */

import { getPublicClient } from "./bookings.functions";

export type SplitMode = "equal" | "by_items" | "starter_pays_all";

export type GroupMember = {
  id: string;
  name: string;
  isStarter: boolean;
  joinedAt: string;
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
const TAX_RATE = 0.05; // CGST 2.5% + SGST 2.5%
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

export function generateGroupCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "GRP-";
  for (let i = 0; i < 4; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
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
  return Math.round(subtotal * (1 + TAX_RATE) * 100) / 100;
}

/**
 * Computes exact per-person shares rounded to 2 decimals so they always sum to the exact total.
 */
export function computeGroupShares(group: Pick<GroupOrder, "members" | "items" | "splitMode" | "starterId">): GroupShare[] {
  const total = computeGroupTotalWithTax(group.items);
  const members = group.members;
  if (members.length === 0 || total <= 0) return [];

  if (group.splitMode === "starter_pays_all") {
    const starter = members.find((m) => m.id === group.starterId) || members[0];
    return members.map((m) => ({
      memberId: m.id,
      memberName: m.name,
      amount: m.id === starter.id ? total : 0,
      status: m.id === starter.id ? "pending" : "paid",
    }));
  }

  if (group.splitMode === "equal") {
    const totalPaise = Math.round(total * 100);
    const base = Math.floor(totalPaise / members.length);
    let remainder = totalPaise - base * members.length;
    return members.map((m) => {
      const sharePaise = base + (remainder > 0 ? 1 : 0);
      if (remainder > 0) remainder--;
      return {
        memberId: m.id,
        memberName: m.name,
        amount: sharePaise / 100,
        status: "pending",
      };
    });
  }

  // "by_items": each member pays their own items + proportional share of GST
  const subtotal = computeGroupSubtotal(group.items);
  const totalPaise = Math.round(total * 100);
  const rawShares = members.map((m) => {
    const memberSub = group.items
      .filter((it) => it.addedById === m.id)
      .reduce((sum, it) => sum + it.price * it.qty, 0);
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
    status: r.paise === 0 ? "paid" : "pending",
  }));
}

export function isGroupFullyPaid(group: Pick<GroupOrder, "shares">): boolean {
  if (group.shares.length === 0) return false;
  return group.shares.every((s) => s.amount <= 0 || s.status === "paid");
}

export function canMemberEditItem(memberId: string, item: Pick<GroupCartItem, "addedById">): boolean {
  return Boolean(memberId && item.addedById === memberId);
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
      // Ignore network/RLS errors gracefully — local fallback stays active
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
  }, 6000);

  return () => {
    if (channel) channel.removeEventListener("message", bcHandler);
    window.removeEventListener("storage", storageHandler);
    clearInterval(poll);
    if (rtChannel && supabase) supabase.removeChannel(rtChannel);
  };
}
