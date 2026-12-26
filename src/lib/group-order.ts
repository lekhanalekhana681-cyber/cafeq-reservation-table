/**
 * CafeQ Group Order Service (Updated rules)
 * - Every member adds items & edits/removes only their own.
 * - Unpaid items of a member who leaves BEFORE order placement STAY in the cart under their name;
 *   when they rejoin (name + phone), they regain control. The starter can remove left unpaid items.
 * - Starter can click "Place Order" (with confirmation) to send ALL items to KDS even if unpaid.
 * - Bill split by name shows each member's items, total (incl. 5% GST), and group total.
 * - Each member pays Online (Razorpay/UPI) or chooses Pay Cash -> "Cash Pending".
 * - Only staff can mark Cash Pending as Paid ("Mark Cash Received") from the Admin dashboard.
 * - Duplicate-charge guard prevents paying for the same member's items twice.
 */

import { getPublicClient } from "./bookings.functions";

export type SplitMode = "equal" | "by_items" | "starter_pays_all";
export type MemberPaymentStatus = "unpaid" | "cash_pending" | "paid";

export type GroupMember = {
  id: string;
  name: string;
  phone: string;
  isStarter: boolean;
  isActive: boolean;
  paymentMethod?: "online" | "cash";
  paymentStatus: MemberPaymentStatus;
  /** Convenience mirror for older checks */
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

export type GroupOrder = {
  code: string;
  tableNumber: string;
  starterId: string;
  starterName: string;
  members: GroupMember[];
  items: GroupCartItem[];
  splitMode: SplitMode;
  status: "open" | "placed" | "paid";
  orderCode?: string | null;
  placedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export const GROUP_TAX_RATE = 0.05; // CGST 2.5% + SGST 2.5%
const STORAGE_PREFIX = "cafeq_group_order_";
const INDEX_KEY = "cafeq_group_order_codes";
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

export function getMemberPaymentStatusLabel(status?: MemberPaymentStatus): "Paid" | "Cash Pending" | "Unpaid" {
  if (status === "paid") return "Paid";
  if (status === "cash_pending") return "Cash Pending";
  return "Unpaid";
}

export function computeGroupSubtotal(items: GroupCartItem[]): number {
  return Math.round(items.reduce((sum, it) => sum + it.price * it.qty, 0) * 100) / 100;
}

export function computeGroupTotalWithTax(items: GroupCartItem[]): number {
  return Math.round(computeGroupSubtotal(items) * (1 + GROUP_TAX_RATE) * 100) / 100;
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
  return Math.round(computeMemberSubtotal(items, memberId) * (1 + GROUP_TAX_RATE) * 100) / 100;
}

/**
 * Ownership & edit permissions:
 * - A paid member's items are always locked (cannot be edited or removed).
 * - Active member can edit/remove only their own unpaid items.
 * - Group starter can ALSO remove unpaid items belonging to a member who has left.
 */
export function canMemberEditItem(
  viewerId: string,
  viewerIsStarter: boolean,
  item: Pick<GroupCartItem, "addedById">,
  owner?: Pick<GroupMember, "isActive" | "paymentStatus" | "hasPaid">
): boolean {
  const ownerPaid = owner?.paymentStatus === "paid" || Boolean(owner?.hasPaid);
  if (ownerPaid) return false;
  if (viewerId && item.addedById === viewerId) return true;
  if (viewerIsStarter && owner && !owner.isActive) return true;
  return false;
}

/**
 * Normalize legacy member records so paymentStatus is always set.
 */
function normalizeGroup(group: GroupOrder): GroupOrder {
  const members = (group.members || []).map((m) => {
    const paymentStatus: MemberPaymentStatus =
      m.paymentStatus || (m.hasPaid ? "paid" : "unpaid");
    return {
      ...m,
      isActive: m.isActive !== false,
      paymentStatus,
      hasPaid: paymentStatus === "paid",
    };
  });
  return { ...group, members };
}

export function areAllBillableMembersPaid(group: Pick<GroupOrder, "members" | "items">): boolean {
  const billable = group.members.filter((m) => computeMemberSubtotal(group.items, m.id) > 0);
  if (billable.length === 0) return false;
  return billable.every((m) => m.paymentStatus === "paid" || m.hasPaid);
}

export function joinOrRejoinGroup(
  group: GroupOrder,
  rawName: string,
  rawPhone: string
): { ok: true; group: GroupOrder; member: GroupMember; rejoined: boolean } | { ok: false; error: string } {
  const name = rawName.trim();
  const phone = normalizePhoneDigits(rawPhone);
  if (!name) return { ok: false, error: "Please enter your name." };
  if (phone.length !== 10) return { ok: false, error: "Please enter a valid 10-digit mobile number." };

  const normalized = normalizeGroup(group);
  const existing = normalized.members.find((m) => normalizePhoneDigits(m.phone) === phone);
  if (existing) {
    if (existing.name.trim().toLowerCase() !== name.toLowerCase()) {
      return {
        ok: false,
        error: "That mobile number belongs to another member. Name and mobile number must match to rejoin.",
      };
    }
    const restored: GroupMember = { ...existing, isActive: true, leftAt: null };
    return {
      ok: true,
      group: {
        ...normalized,
        members: normalized.members.map((m) => (m.id === existing.id ? restored : m)),
      },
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
    paymentStatus: "unpaid",
    hasPaid: false,
    joinedAt: new Date().toISOString(),
  };
  return {
    ok: true,
    group: { ...normalized, members: [...normalized.members, newMember] },
    member: newMember,
    rejoined: false,
  };
}

/**
 * Rule 3: Leaving ALWAYS keeps the member's items in the cart under their name
 * (so they regain control on rejoin, or the starter can remove unpaid items if needed).
 * Rule 7: If the starter leaves while other active members remain, promote the next active member.
 */
export function leaveGroupOrder(group: GroupOrder, memberId: string): GroupOrder {
  const normalized = normalizeGroup(group);
  const nowIso = new Date().toISOString();
  let nextMembers = normalized.members.map((m) =>
    m.id === memberId ? { ...m, isActive: false, isStarter: false, leftAt: nowIso } : m
  );

  let nextStarterId = normalized.starterId;
  let nextStarterName = normalized.starterName;

  if (normalized.starterId === memberId) {
    const replacement = nextMembers.find((m) => m.isActive);
    if (replacement) {
      nextStarterId = replacement.id;
      nextStarterName = replacement.name;
      nextMembers = nextMembers.map((m) =>
        m.id === replacement.id ? { ...m, isStarter: true } : m
      );
    }
  }

  return {
    ...normalized,
    members: nextMembers,
    starterId: nextStarterId,
    starterName: nextStarterName,
  };
}

/**
 * Prevents charging the same member's items twice.
 * Returns null if the member is already paid.
 */
export function markMemberPaid(
  group: GroupOrder,
  memberId: string,
  method: "online" | "cash",
  paymentRef?: string
): GroupOrder | null {
  const normalized = normalizeGroup(group);
  const target = normalized.members.find((m) => m.id === memberId);
  if (!target || target.paymentStatus === "paid") return null;

  const nowIso = new Date().toISOString();
  const nextMembers = normalized.members.map((m) =>
    m.id === memberId
      ? {
          ...m,
          paymentMethod: method,
          paymentStatus: "paid" as const,
          hasPaid: true,
          paymentRef: paymentRef || m.paymentRef || (method === "cash" ? "CASH_VERIFIED_BY_STAFF" : `rzp_${Date.now().toString(36)}`),
          paidAt: nowIso,
        }
      : m
  );

  const updated: GroupOrder = { ...normalized, members: nextMembers };
  if (updated.status === "placed" && areAllBillableMembersPaid(updated)) {
    updated.status = "paid";
  }
  return updated;
}

export function markMemberCashPending(group: GroupOrder, memberId: string): GroupOrder | null {
  const normalized = normalizeGroup(group);
  const target = normalized.members.find((m) => m.id === memberId);
  if (!target || target.paymentStatus === "paid") return null;

  return {
    ...normalized,
    members: normalized.members.map((m) =>
      m.id === memberId
        ? { ...m, paymentMethod: "cash", paymentStatus: "cash_pending" as const, hasPaid: false }
        : m
    ),
  };
}

function trackGroupCodeLocally(code: string) {
  try {
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem(INDEX_KEY);
    const list: string[] = raw ? JSON.parse(raw) : [];
    if (!list.includes(code)) {
      list.unshift(code);
      localStorage.setItem(INDEX_KEY, JSON.stringify(list.slice(0, 50)));
    }
  } catch {
    // Ignore
  }
}

export async function saveGroupOrder(group: GroupOrder): Promise<void> {
  const code = group.code.trim().toUpperCase();
  const updated = normalizeGroup({ ...group, code, updatedAt: new Date().toISOString() });
  try {
    if (typeof window !== "undefined") {
      localStorage.setItem(storageKey(code), JSON.stringify(updated));
      trackGroupCodeLocally(code);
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
      // Local fallback stays active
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
        const parsed = normalizeGroup(JSON.parse(data.value) as GroupOrder);
        if (typeof window !== "undefined") {
          localStorage.setItem(storageKey(code), JSON.stringify(parsed));
          trackGroupCodeLocally(code);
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
      return raw ? normalizeGroup(JSON.parse(raw) as GroupOrder) : null;
    }
  } catch {
    // Ignore
  }
  return null;
}

/** Load all group orders for the Admin Payments dashboard (staff cash verification). */
export async function listAllGroupOrders(): Promise<GroupOrder[]> {
  const map = new Map<string, GroupOrder>();
  const supabase = getPublicClient();
  if (supabase) {
    try {
      const { data } = await supabase
        .from("cafe_settings")
        .select("key, value")
        .like("key", "group_order:%");
      if (data) {
        for (const row of data) {
          try {
            const parsed = normalizeGroup(JSON.parse(row.value) as GroupOrder);
            map.set(parsed.code, parsed);
          } catch {
            // Skip malformed rows
          }
        }
      }
    } catch {
      // Fall back to localStorage
    }
  }

  try {
    if (typeof window !== "undefined") {
      const raw = localStorage.getItem(INDEX_KEY);
      const codes: string[] = raw ? JSON.parse(raw) : [];
      for (const c of codes) {
        if (!map.has(c)) {
          const item = localStorage.getItem(storageKey(c));
          if (item) map.set(c, normalizeGroup(JSON.parse(item) as GroupOrder));
        }
      }
    }
  } catch {
    // Ignore
  }

  return Array.from(map.values()).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

export function subscribeToGroupOrder(code: string, callback: (group: GroupOrder) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const clean = code.trim().toUpperCase();

  const bcHandler = (e: MessageEvent) => {
    if (e.data?.type === "GROUP_UPDATED" && e.data?.code === clean && e.data?.group) {
      callback(normalizeGroup(e.data.group as GroupOrder));
    }
  };
  const storageHandler = (e: StorageEvent) => {
    if (e.key === storageKey(clean) && e.newValue) {
      try {
        callback(normalizeGroup(JSON.parse(e.newValue) as GroupOrder));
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
                callback(normalizeGroup(JSON.parse(val) as GroupOrder));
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
