/**
 * Role-Based Access Control (RBAC) Helper for CafeQ BI & Admin Actions
 * --------------------------------------------------------------------------
 * Mirrors public.bi_has_role() from Phase 1 migration:
 *   owner   -> full access (inherits manager + staff)
 *   admin   -> legacy alias for owner
 *   manager -> manage menu (price/cost), reservations, view BI, export CSV
 *   staff   -> view BI & bookings, update operational booking/order statuses
 *   kitchen -> legacy alias for staff
 *   user / customer -> no admin/BI access
 *
 * SECURITY NOTE: Frontend checks improve UX only. Authoritative security
 * MUST be enforced by PostgreSQL RLS + Supabase Auth (see docs/SECURITY_CLEANUP_PLAN.md).
 */

export type CafeBiRole = "owner" | "manager" | "staff" | "none";

export interface BiPermissions {
  normalizedRole: CafeBiRole;
  canViewBi: boolean;
  canManageReservations: boolean;
  canUpdateOrderStatus: boolean;
  canEditMenuPriceAndCost: boolean;
  canExportCsv: boolean;
  canManageStaffRoles: boolean;
}

export function normalizeBiRole(rawRole?: string | null): CafeBiRole {
  const r = String(rawRole || "").trim().toLowerCase();
  if (r === "owner" || r === "admin") return "owner";
  if (r === "manager") return "manager";
  if (r === "staff" || r === "kitchen") return "staff";
  return "none";
}

export function getBiPermissions(rawRole?: string | null): BiPermissions {
  const normalizedRole = normalizeBiRole(rawRole);
  const isOwner = normalizedRole === "owner";
  const isManagerOrAbove = isOwner || normalizedRole === "manager";
  const isStaffOrAbove = isManagerOrAbove || normalizedRole === "staff";

  return {
    normalizedRole,
    canViewBi: isStaffOrAbove,
    canManageReservations: isStaffOrAbove,
    canUpdateOrderStatus: isStaffOrAbove,
    canEditMenuPriceAndCost: isManagerOrAbove,
    canExportCsv: isManagerOrAbove,
    canManageStaffRoles: isOwner,
  };
}

export function getRoleLabel(role: CafeBiRole): string {
  switch (role) {
    case "owner":
      return "Owner";
    case "manager":
      return "Manager";
    case "staff":
      return "Staff";
    default:
      return "Restricted";
  }
}
