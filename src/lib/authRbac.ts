import type { AuthUserRecord, CanonicalRole, NurseryUser, RolePermissions } from "../types";

export const CANONICAL_ROLES: CanonicalRole[] = [
  "Owner",
  "Manager",
  "Sales Staff",
  "Viewer",
];

export function isCanonicalRole(value: unknown): value is CanonicalRole {
  return (
    value === "Owner" ||
    value === "Manager" ||
    value === "Sales Staff" ||
    value === "Viewer"
  );
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,8}$/.test(pin.trim());
}

export function generatePinSalt(): string {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const cleanPin = pin.trim();
  const payload = `${salt}:devakusuma:${cleanPin}`;
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const encoded = new TextEncoder().encode(payload);
    const digest = await subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Fallback deterministic digest if WebCrypto subtle is unavailable in a non-secure test environment
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i += 1) {
    const c = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
}

export async function createPinCredentials(pin: string): Promise<{ pinHash: string; pinSalt: string }> {
  const pinSalt = generatePinSalt();
  const pinHash = await hashPin(pin, pinSalt);
  return { pinHash, pinSalt };
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies a candidate PIN against an operator's profile:
 * - Uses salted SHA-256 `pinHash` + `pinSalt` when configured.
 * - Falls back cleanly to preserved legacy `pin` when existing profiles haven't rotated yet.
 */
export async function verifyProfilePin(
  user: NurseryUser | null | undefined,
  candidatePin: string
): Promise<boolean> {
  if (!user || user.active === false) return false;
  const cleanCandidate = candidatePin.trim();
  if (!cleanCandidate) return false;

  if (typeof user.pinHash === "string" && user.pinHash.length > 0 && typeof user.pinSalt === "string" && user.pinSalt.length > 0) {
    const candidateDigest = await hashPin(cleanCandidate, user.pinSalt);
    return constantTimeEqual(candidateDigest, user.pinHash);
  }

  if (typeof user.pin === "string" && user.pin.length > 0) {
    return constantTimeEqual(cleanCandidate, user.pin.trim());
  }

  return false;
}

export function getRolePermissions(role: CanonicalRole | null | undefined): RolePermissions {
  const effective: CanonicalRole = role ?? "Viewer";
  switch (effective) {
    case "Owner":
      return {
        role: "Owner",
        viewDashboard: true,
        viewInventory: true,
        editInventory: true,
        stockAdjust: true,
        createPurchase: true,
        editPurchase: true,
        deletePurchase: true,
        createSale: true,
        editOrCancelSale: true,
        createOrEditExpense: true,
        deleteExpenseOrCategory: true,
        exportBackup: true,
        restoreBackup: true,
        manageBranding: true,
        manageUsers: true,
      };
    case "Manager":
      return {
        role: "Manager",
        viewDashboard: true,
        viewInventory: true,
        editInventory: true,
        stockAdjust: true,
        createPurchase: true,
        editPurchase: true,
        deletePurchase: false,
        createSale: true,
        editOrCancelSale: true,
        createOrEditExpense: true,
        deleteExpenseOrCategory: false,
        exportBackup: true,
        restoreBackup: false,
        manageBranding: false,
        manageUsers: false,
      };
    case "Sales Staff":
      return {
        role: "Sales Staff",
        viewDashboard: true,
        viewInventory: true,
        editInventory: false,
        stockAdjust: false,
        createPurchase: false,
        editPurchase: false,
        deletePurchase: false,
        createSale: true,
        editOrCancelSale: false,
        createOrEditExpense: false,
        deleteExpenseOrCategory: false,
        exportBackup: false,
        restoreBackup: false,
        manageBranding: false,
        manageUsers: false,
      };
    case "Viewer":
    default:
      return {
        role: "Viewer",
        viewDashboard: true,
        viewInventory: true,
        editInventory: false,
        stockAdjust: false,
        createPurchase: false,
        editPurchase: false,
        deletePurchase: false,
        createSale: false,
        editOrCancelSale: false,
        createOrEditExpense: false,
        deleteExpenseOrCategory: false,
        exportBackup: false,
        restoreBackup: false,
        manageBranding: false,
        manageUsers: false,
      };
  }
}

export interface LegacyRoleReview {
  suggestedRole: CanonicalRole;
  requiresOwnerVerification: boolean;
  rationale: string;
}

/**
 * Maps legacy role designations to canonical RBAC roles safely.
 */
export function reviewLegacyRoleMapping(legacyRole?: string): LegacyRoleReview {
  const normalized = (legacyRole ?? "").trim().toLowerCase();

  if (normalized === "owner") {
    return {
      suggestedRole: "Owner",
      requiresOwnerVerification: true,
      rationale: "Legacy 'Owner' designation — confirm Owner PIN and profile access.",
    };
  }
  if (normalized === "stalwart") {
    return {
      suggestedRole: "Owner",
      requiresOwnerVerification: true,
      rationale: "Legacy 'Stalwart' designation — requires explicit Owner confirmation before granting Owner access.",
    };
  }
  if (normalized === "head - manager") {
    return {
      suggestedRole: "Manager",
      requiresOwnerVerification: true,
      rationale: "Legacy 'Head - Manager' mapped to Manager by default (not auto-elevated to Owner).",
    };
  }
  if (normalized === "manager") {
    return {
      suggestedRole: "Manager",
      requiresOwnerVerification: false,
      rationale: "Legacy 'Manager' maps to Manager.",
    };
  }
  if (
    normalized === "sales staff" ||
    normalized === "assistant manager" ||
    normalized === "salesman" ||
    normalized === "operator"
  ) {
    return {
      suggestedRole: "Sales Staff",
      requiresOwnerVerification: false,
      rationale: `Legacy '${legacyRole || "Operator"}' maps to Sales Staff (create sales/invoices only).`,
    };
  }
  if (normalized === "viewer") {
    return {
      suggestedRole: "Viewer",
      requiresOwnerVerification: false,
      rationale: "Viewer (read-only access).",
    };
  }

  return {
    suggestedRole: "Viewer",
    requiresOwnerVerification: true,
    rationale: `Unrecognized legacy role '${legacyRole || "none"}' defaults safely to Viewer until reviewed by Owner.`,
  };
}

/**
 * Resolves the active canonical role from a verified AuthUserRecord (legacy helper preserved).
 */
export function resolveAuthoritativeRole(authRecord: AuthUserRecord | null): CanonicalRole | null {
  if (!authRecord || authRecord.active !== true) return null;
  return isCanonicalRole(authRecord.role) ? authRecord.role : null;
}

/**
 * Resolves the canonical role for a NurseryUser profile authenticated via Profile + PIN.
 */
export function resolveProfileRole(user: NurseryUser | null | undefined): CanonicalRole | null {
  if (!user || user.active === false) return null;
  if (isCanonicalRole(user.canonicalRole)) return user.canonicalRole;
  return reviewLegacyRoleMapping(user.role).suggestedRole;
}

export function sanitizeUserForBackup(user: NurseryUser): NurseryUser {
  const { pin: _omittedPin, pinHash: _omittedHash, pinSalt: _omittedSalt, ...safeUser } = user;
  return safeUser;
}

export function stripPinsFromUsers(users: NurseryUser[]): NurseryUser[] {
  return users.map(sanitizeUserForBackup);
}
