export type CanonicalRole = "Owner" | "Manager" | "Sales Staff" | "Viewer";

export type UserMigrationStatus =
  | "legacy_pin"
  | "linked_pending_test"
  | "verified_migrated";

export interface RolePermissions {
  role: CanonicalRole;
  viewDashboard: boolean;
  viewInventory: boolean;
  editInventory: boolean;
  stockAdjust: boolean;
  createPurchase: boolean;
  editPurchase: boolean;
  deletePurchase: boolean;
  createSale: boolean;
  editOrCancelSale: boolean;
  createOrEditExpense: boolean;
  deleteExpenseOrCategory: boolean;
  exportBackup: boolean;
  restoreBackup: boolean;
  manageBranding: boolean;
  manageUsers: boolean;
}

export interface AuthUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: CanonicalRole;
  active: boolean;
  linkedProfileId?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OperatorInviteRecord {
  emailLower: string;
  role: CanonicalRole;
  linkedProfileId?: string | null;
  status: "pending" | "claimed" | "revoked";
  invitedByUid: string;
  claimedByUid?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OwnerBootstrapState {
  completed: boolean;
  ownerUid?: string;
  pendingEmail?: string | null;
  claimedAt?: unknown;
}

export interface InventoryItem {
  id: string;
  plantName: string;
  variety?: string;
  plantSize: string; // e.g., "1 ft", "2 ft", "3 ft"
  quantityAvailable: number;
  sellingPrice: number;
}

export type PaymentStatus = "Paid" | "Partial" | "Unpaid";
export type SaleStatus = "active" | "cancelled";

export interface PurchaseRecord {
  id: string;
  purchaseDate: string; // YYYY-MM-DD
  supplierName: string;
  plantName: string;
  variety?: string;
  plantSize: string;
  quantityPurchased: number;
  costPerUnit: number;
  totalPurchaseCost: number;
  amountPaid?: number;
  balancePayable?: number;
  paymentStatus?: PaymentStatus;
  paymentMode?: string;
  paymentVerified?: boolean;
  updatedAt?: string;
}

export interface SaleLineItem {
  plantName: string;
  variety?: string;
  size: string;
  quantity: number;
  sellingPrice: number;
  mrpAtSale: number;
}

export interface SalesRecord {
  id: string;
  invoiceNumber: string; // e.g., "DS-INV-2026-001"
  saleDate: string; // YYYY-MM-DD
  customerName: string;
  totalSaleValue: number;

  // Authoritative financial & payment breakdown (optional for legacy backward compatibility)
  status?: SaleStatus; // Defaults to "active" when omitted
  subtotal?: number;
  discountAmount?: number;
  amountReceived?: number;
  balanceDue?: number;
  paymentStatus?: PaymentStatus;
  paymentMode?: string;
  paymentVerified?: boolean; // true for Phase 3+ recorded payments; false/undefined for historical records
  offlinePendingSync?: boolean; // true if invoice was issued offline before Firestore sequence sync

  // Cancellation audit metadata
  cancelledAt?: string;
  cancelledBy?: string;
  cancellationReason?: string;
  stockRestored?: boolean;

  // Multiple items field
  items?: SaleLineItem[];

  // Legacy fields for backward compatibility
  plantName?: string;
  variety?: string;
  plantSize?: string;
  quantitySold?: number;
  sellingPrice?: number;

  // Metadata
  sellerName?: string;
  createdAt?: string; // ISO string
  updatedAt?: string; // ISO string
}

export interface InvoiceCounterState {
  id?: string;
  countersByYear: Record<string, number>;
  updatedAt: string;
}

export type StockAdjustmentType =
  | "Damaged"
  | "Dead"
  | "Missing"
  | "Physical Correction"
  | "Other";

export interface StockAdjustmentRecord {
  id: string;
  inventoryId: string;
  plantName: string;
  variety?: string;
  plantSize: string;
  adjustmentType: StockAdjustmentType;
  quantityChange: number; // Signed integer (+ addition, - deduction)
  previousStock: number;
  newStock: number;
  reason: string;
  date: string; // YYYY-MM-DD
  operatorName: string;
  createdAt: string; // ISO string
}

export interface InventoryOperationResult<T = void> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface SeasonalInfo {
  plantName: string;
  bestSeason: string; // e.g., "Monsoon", "Winter", "Summer", "Spring"
}

export interface NurseryUser {
  id: string;
  username: string;
  role: string; // Legacy display designation (e.g. "Stalwart", "Head - Manager") or canonical role
  canonicalRole?: CanonicalRole; // Verified RBAC role assigned by Owner
  pin?: string; // Preserved legacy PIN during migration / compatibility
  pinHash?: string; // SHA-256 salted digest for Profile + PIN sign-in
  pinSalt?: string; // Per-profile salt for pinHash
  email?: string;
  linkedAuthUid?: string;
  migrationStatus?: UserMigrationStatus;
  authTestedAt?: string;
  active?: boolean;
  avatarColor: string; // e.g., #5A5A40 for brand-aligned options
  avatarImage?: string | null; // base64 or custom image URL
}

export interface ExpenseRecord {
  id: string;
  date: string; // YYYY-MM-DD
  category: string;
  subcategory: string; // Mandatory subcategory for robust secondary grouping
  description: string;
  amount: number;
  paymentMode: string; // Cash / UPI / Bank transfer / Other
  paidTo: string;
  linkedPurchaseId?: string; // Explicit foreign key for procurement-linked expenses (alongside exp-pur-* id convention)
  createdAt: string; // ISO string
  updatedAt: string; // ISO string
}

export interface ExpenseCategory {
  id: string;
  name: string;
}

export interface ExpenseSubcategory {
  id: string;
  categoryName: string; // Maps to ExpenseCategory name (or id)
  name: string;
}
