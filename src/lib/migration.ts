import {
  InventoryItem,
  PurchaseRecord,
  SalesRecord,
  SaleLineItem,
  ExpenseRecord,
  ExpenseCategory,
  ExpenseSubcategory,
  NurseryUser,
  StockAdjustmentRecord,
  StockAdjustmentType,
  PaymentStatus,
  InvoiceCounterState,
} from "../types";

export const CURRENT_SCHEMA_VERSION = 5;

export const STORAGE_KEYS = {
  inventory: "devakusuma_inventory",
  purchases: "devakusuma_purchases",
  sales: "devakusuma_sales",
  expenses: "devakusuma_expenses",
  stockAdjustments: "devakusuma_stock_adjustments",
  invoiceCounters: "devakusuma_invoice_counters",
  categories: "devakusuma_categories",
  subcategories: "devakusuma_subcategories",
  users: "devakusuma_users",
  logoUrl: "devakusuma_logo_url",
  language: "devakusuma_language",
  sessionUser: "devakusuma_session_user",
  activeUser: "active_user",
  lastActive: "devakusuma_last_active_time",
  appVersion: "devakusuma_app_version",
  schemaVersion: "devakusuma_schema_version",
  preMigrationBackup: "devakusuma_pre_migration_backup",
  preRestoreBackup: "devakusuma_pre_restore_backup",
  demoMode: "devakusuma_demo_mode",
  demoInventory: "devakusuma_demo_inventory",
  demoPurchases: "devakusuma_demo_purchases",
  demoSales: "devakusuma_demo_sales",
  demoExpenses: "devakusuma_demo_expenses",
  demoStockAdjustments: "devakusuma_demo_stock_adjustments",
  demoInvoiceCounters: "devakusuma_demo_invoice_counters",
  demoCategories: "devakusuma_demo_categories",
  demoSubcategories: "devakusuma_demo_subcategories",
} as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CollectionCounts {
  inventory: number;
  purchases: number;
  sales: number;
  expenses: number;
  stockAdjustments?: number;
  expenseCategories: number;
  expenseSubcategories: number;
  users: number;
}

export interface MigrationReport {
  status: "up-to-date" | "migrated" | "failed" | "fresh";
  fromVersion: number;
  toVersion: number;
  countsBefore: CollectionCounts;
  countsAfter: CollectionCounts;
  warnings: string[];
  error?: string;
  backupStored: boolean;
  timestamp: string;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window !== "undefined" && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function toFiniteNumber(val: unknown, fallback?: number): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string" && val.trim() !== "") {
    const parsed = Number(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (fallback !== undefined) return fallback;
  throw new Error(`Invalid numeric value: ${String(val)}`);
}

function toNonEmptyString(val: unknown, fieldName: string): string {
  if (typeof val === "string" && val.trim().length > 0) {
    return val;
  }
  throw new Error(`Missing or invalid required string field "${fieldName}"`);
}

function toOptionalString(val: unknown, fallback = ""): string {
  if (typeof val === "string") return val;
  if (val === null || val === undefined) return fallback;
  return String(val);
}

export function validateAndNormalizeInventoryRecord(raw: unknown): InventoryItem {
  if (!isPlainObject(raw)) {
    throw new Error("Inventory record is not an object");
  }
  const id = toNonEmptyString(raw.id, "id");
  const plantName = toNonEmptyString(raw.plantName, "plantName");
  const plantSize = toOptionalString(raw.plantSize, "General").trim() || "General";
  const quantityAvailable = Math.max(0, toFiniteNumber(raw.quantityAvailable, 0));
  const sellingPrice = Math.max(0, toFiniteNumber(raw.sellingPrice, 0));

  const item: InventoryItem = {
    id,
    plantName,
    plantSize,
    quantityAvailable,
    sellingPrice,
  };
  if (typeof raw.variety === "string" && raw.variety.trim().length > 0) {
    item.variety = raw.variety.trim();
  }
  return item;
}

export function validateAndNormalizePurchaseRecord(raw: unknown): PurchaseRecord {
  if (!isPlainObject(raw)) {
    throw new Error("Purchase record is not an object");
  }
  const id = toNonEmptyString(raw.id, "id");
  const purchaseDate = toNonEmptyString(raw.purchaseDate, "purchaseDate");
  const supplierName = toOptionalString(raw.supplierName, "Unknown Supplier");
  const plantName = toNonEmptyString(raw.plantName, "plantName");
  const plantSize = toOptionalString(raw.plantSize, "General").trim() || "General";
  const quantityPurchased = toFiniteNumber(raw.quantityPurchased);
  const costPerUnit = toFiniteNumber(raw.costPerUnit);
  const totalPurchaseCost =
    raw.totalPurchaseCost !== undefined
      ? toFiniteNumber(raw.totalPurchaseCost)
      : quantityPurchased * costPerUnit;

  const purchase: PurchaseRecord = {
    id,
    purchaseDate,
    supplierName,
    plantName,
    plantSize,
    quantityPurchased,
    costPerUnit,
    totalPurchaseCost,
  };
  if (typeof raw.variety === "string" && raw.variety.trim().length > 0) {
    purchase.variety = raw.variety.trim();
  }
  if (raw.amountPaid !== undefined) purchase.amountPaid = toFiniteNumber(raw.amountPaid);
  if (raw.balancePayable !== undefined) purchase.balancePayable = toFiniteNumber(raw.balancePayable);
  if (raw.paymentStatus === "Paid" || raw.paymentStatus === "Partial" || raw.paymentStatus === "Unpaid") {
    purchase.paymentStatus = raw.paymentStatus as PaymentStatus;
  }
  if (typeof raw.paymentMode === "string" && raw.paymentMode.trim().length > 0) {
    purchase.paymentMode = raw.paymentMode.trim();
  }
  if (typeof raw.paymentVerified === "boolean") {
    purchase.paymentVerified = raw.paymentVerified;
  }
  if (typeof raw.updatedAt === "string" && raw.updatedAt.length > 0) {
    purchase.updatedAt = raw.updatedAt;
  }
  return purchase;
}

export function validateAndNormalizeSalesRecord(raw: unknown): SalesRecord {
  if (!isPlainObject(raw)) {
    throw new Error("Sales record is not an object");
  }
  const id = toNonEmptyString(raw.id, "id");
  const invoiceNumber = toOptionalString(raw.invoiceNumber, id);
  const saleDate = toNonEmptyString(raw.saleDate, "saleDate");
  const customerName = toOptionalString(raw.customerName, "Walk-in Customer");
  const totalSaleValue = toFiniteNumber(raw.totalSaleValue);

  let items: SaleLineItem[] | undefined;
  if (Array.isArray(raw.items)) {
    items = raw.items.map((line, index) => {
      if (!isPlainObject(line)) {
        throw new Error(`Sale ${id} line item #${index + 1} is invalid`);
      }
      const sellingPrice = toFiniteNumber(line.sellingPrice);
      const lineItem: SaleLineItem = {
        plantName: toNonEmptyString(line.plantName, `items[${index}].plantName`),
        size: toOptionalString(line.size, "General").trim() || "General",
        quantity: toFiniteNumber(line.quantity),
        sellingPrice,
        mrpAtSale:
          line.mrpAtSale !== undefined
            ? toFiniteNumber(line.mrpAtSale)
            : sellingPrice,
      };
      if (typeof line.variety === "string" && line.variety.trim().length > 0) {
        lineItem.variety = line.variety.trim();
      }
      return lineItem;
    });
  }

  const normalized: SalesRecord = {
    id,
    invoiceNumber,
    saleDate,
    customerName,
    totalSaleValue,
  };

  if (items !== undefined) normalized.items = items;
  if (raw.status === "active" || raw.status === "cancelled") normalized.status = raw.status;
  if (raw.subtotal !== undefined) normalized.subtotal = toFiniteNumber(raw.subtotal);
  if (raw.discountAmount !== undefined) normalized.discountAmount = toFiniteNumber(raw.discountAmount);
  if (raw.amountReceived !== undefined) normalized.amountReceived = toFiniteNumber(raw.amountReceived);
  if (raw.balanceDue !== undefined) normalized.balanceDue = toFiniteNumber(raw.balanceDue);
  if (raw.paymentStatus === "Paid" || raw.paymentStatus === "Partial" || raw.paymentStatus === "Unpaid") {
    normalized.paymentStatus = raw.paymentStatus as PaymentStatus;
  }
  if (typeof raw.paymentMode === "string" && raw.paymentMode.trim().length > 0) {
    normalized.paymentMode = raw.paymentMode.trim();
  }
  if (typeof raw.paymentVerified === "boolean") normalized.paymentVerified = raw.paymentVerified;
  if (typeof raw.offlinePendingSync === "boolean") normalized.offlinePendingSync = raw.offlinePendingSync;
  if (typeof raw.cancelledAt === "string") normalized.cancelledAt = raw.cancelledAt;
  if (typeof raw.cancelledBy === "string") normalized.cancelledBy = raw.cancelledBy;
  if (typeof raw.cancellationReason === "string") normalized.cancellationReason = raw.cancellationReason;
  if (typeof raw.stockRestored === "boolean") normalized.stockRestored = raw.stockRestored;

  if (raw.plantName !== undefined) normalized.plantName = toOptionalString(raw.plantName);
  if (typeof raw.variety === "string" && raw.variety.trim().length > 0) normalized.variety = raw.variety.trim();
  if (raw.plantSize !== undefined) normalized.plantSize = toOptionalString(raw.plantSize);
  if (raw.quantitySold !== undefined) normalized.quantitySold = toFiniteNumber(raw.quantitySold);
  if (raw.sellingPrice !== undefined) normalized.sellingPrice = toFiniteNumber(raw.sellingPrice);
  if (raw.sellerName !== undefined) normalized.sellerName = toOptionalString(raw.sellerName);
  if (raw.createdAt !== undefined) normalized.createdAt = toOptionalString(raw.createdAt);
  if (raw.updatedAt !== undefined) normalized.updatedAt = toOptionalString(raw.updatedAt);

  // Guard against empty hybrid records that have neither items nor legacy plantName
  if ((!normalized.items || normalized.items.length === 0) && !normalized.plantName) {
    throw new Error(`Sales record ${id} is missing both line items and legacy plantName`);
  }

  return normalized;
}

export function validateAndNormalizeExpenseRecord(raw: unknown): ExpenseRecord {
  if (!isPlainObject(raw)) {
    throw new Error("Expense record is not an object");
  }
  const id = toNonEmptyString(raw.id, "id");
  const date = toNonEmptyString(raw.date, "date");
  const category = toNonEmptyString(raw.category, "category");
  const amount = toFiniteNumber(raw.amount);
  const fallbackIso = `${date}T00:00:00.000Z`;

  const record: ExpenseRecord = {
    id,
    date,
    category,
    subcategory: toOptionalString(raw.subcategory, "").trim() || "General",
    description: toOptionalString(raw.description, ""),
    amount,
    paymentMode: toOptionalString(raw.paymentMode, "").trim() || "Other",
    paidTo: toOptionalString(raw.paidTo, ""),
    createdAt: toOptionalString(raw.createdAt, "") || fallbackIso,
    updatedAt: toOptionalString(raw.updatedAt, "") || toOptionalString(raw.createdAt, "") || fallbackIso,
  };
  if (typeof raw.linkedPurchaseId === "string" && raw.linkedPurchaseId.trim().length > 0) {
    record.linkedPurchaseId = raw.linkedPurchaseId.trim();
  }
  return record;
}

export function validateAndNormalizeCategoryRecord(raw: unknown): ExpenseCategory {
  if (!isPlainObject(raw)) {
    throw new Error("Expense category record is not an object");
  }
  return {
    id: toNonEmptyString(raw.id, "id"),
    name: toNonEmptyString(raw.name, "name"),
  };
}

export function validateAndNormalizeSubcategoryRecord(raw: unknown): ExpenseSubcategory {
  if (!isPlainObject(raw)) {
    throw new Error("Expense subcategory record is not an object");
  }
  return {
    id: toNonEmptyString(raw.id, "id"),
    categoryName: toNonEmptyString(raw.categoryName, "categoryName"),
    name: toNonEmptyString(raw.name, "name"),
  };
}

export function validateAndNormalizeUserRecord(raw: unknown): NurseryUser {
  if (!isPlainObject(raw)) {
    throw new Error("User record is not an object");
  }
  const user: NurseryUser = {
    id: toNonEmptyString(raw.id, "id"),
    username: toNonEmptyString(raw.username, "username"),
    role: toOptionalString(raw.role, "Operator").trim() || "Operator",
    avatarColor: toOptionalString(raw.avatarColor, "#5A5A40").trim() || "#5A5A40",
  };
  if (typeof raw.pin === "string" && raw.pin.length > 0) {
    user.pin = raw.pin;
  }
  if (typeof raw.pinHash === "string" && raw.pinHash.length > 0) {
    user.pinHash = raw.pinHash;
  }
  if (typeof raw.pinSalt === "string" && raw.pinSalt.length > 0) {
    user.pinSalt = raw.pinSalt;
  }
  if (
    raw.canonicalRole === "Owner" ||
    raw.canonicalRole === "Manager" ||
    raw.canonicalRole === "Sales Staff" ||
    raw.canonicalRole === "Viewer"
  ) {
    user.canonicalRole = raw.canonicalRole;
  }
  if (typeof raw.email === "string" && raw.email.trim().length > 0) {
    user.email = raw.email.trim().toLowerCase();
  }
  if (typeof raw.linkedAuthUid === "string" && raw.linkedAuthUid.trim().length > 0) {
    user.linkedAuthUid = raw.linkedAuthUid.trim();
  }
  if (
    raw.migrationStatus === "legacy_pin" ||
    raw.migrationStatus === "linked_pending_test" ||
    raw.migrationStatus === "verified_migrated"
  ) {
    user.migrationStatus = raw.migrationStatus;
  } else if (user.pin) {
    user.migrationStatus = "legacy_pin";
  }
  if (typeof raw.authTestedAt === "string" && raw.authTestedAt.length > 0) {
    user.authTestedAt = raw.authTestedAt;
  }
  if (typeof raw.active === "boolean") {
    user.active = raw.active;
  }
  if (typeof raw.avatarImage === "string" && raw.avatarImage.length > 0) {
    user.avatarImage = raw.avatarImage;
  } else if (raw.avatarImage === null) {
    user.avatarImage = null;
  }
  return user;
}

const VALID_ADJUSTMENT_TYPES: StockAdjustmentType[] = [
  "Damaged",
  "Dead",
  "Missing",
  "Physical Correction",
  "Other",
];

export function validateAndNormalizeStockAdjustmentRecord(raw: unknown): StockAdjustmentRecord {
  if (!isPlainObject(raw)) {
    throw new Error("Stock adjustment record is not an object");
  }
  const id = toNonEmptyString(raw.id, "id");
  const inventoryId = toNonEmptyString(raw.inventoryId, "inventoryId");
  const plantName = toNonEmptyString(raw.plantName, "plantName");
  const plantSize = toOptionalString(raw.plantSize, "General").trim() || "General";
  const rawType = toOptionalString(raw.adjustmentType, "Other").trim();
  const adjustmentType: StockAdjustmentType = VALID_ADJUSTMENT_TYPES.includes(rawType as StockAdjustmentType)
    ? (rawType as StockAdjustmentType)
    : "Other";
  const quantityChange = toFiniteNumber(raw.quantityChange);
  const previousStock = Math.max(0, toFiniteNumber(raw.previousStock, 0));
  const newStock = Math.max(0, toFiniteNumber(raw.newStock, 0));
  const reason = toOptionalString(raw.reason, "Adjustment").trim() || "Adjustment";
  const date = toNonEmptyString(raw.date, "date");
  const operatorName = toOptionalString(raw.operatorName, "Operator").trim() || "Operator";
  const createdAt = toOptionalString(raw.createdAt, "") || `${date}T00:00:00.000Z`;

  const record: StockAdjustmentRecord = {
    id,
    inventoryId,
    plantName,
    plantSize,
    adjustmentType,
    quantityChange,
    previousStock,
    newStock,
    reason,
    date,
    operatorName,
    createdAt,
  };
  if (typeof raw.variety === "string" && raw.variety.trim().length > 0) {
    record.variety = raw.variety.trim();
  }
  return record;
}

/**
 * Validates and normalizes an array of records in-memory without modifying any database.
 * Preserves document IDs and throws on structural corruption.
 */
export function validateCollectionRecords<T>(
  collectionName: string,
  records: unknown,
  normalizer: (item: unknown) => T
): T[] {
  if (!Array.isArray(records)) {
    throw new Error(`Collection "${collectionName}" is not an array`);
  }

  const seenIds = new Set<string>();
  const normalized: T[] = [];

  for (let i = 0; i < records.length; i++) {
    const item = normalizer(records[i]);
    const itemId = (item as unknown as { id: string }).id;
    if (seenIds.has(itemId)) {
      throw new Error(`Duplicate document ID "${itemId}" detected in "${collectionName}"`);
    }
    seenIds.add(itemId);
    normalized.push(item);
  }

  if (normalized.length !== records.length) {
    throw new Error(`Record count mismatch during "${collectionName}" validation`);
  }

  return normalized;
}

/**
 * Safe in-memory normalizer for incoming Firestore documents.
 * Does NOT execute any database writes. Invalid docs are logged and retained raw
 * rather than discarded so no existing data is hidden or dropped.
 */
export function normalizeFirestoreCollectionInMemory<T extends { id: string }>(
  collectionName: string,
  docs: T[],
  normalizer: (item: unknown) => T
): { items: T[]; warnings: string[] } {
  const warnings: string[] = [];
  const items = docs.map((doc) => {
    try {
      return normalizer(doc);
    } catch (err) {
      warnings.push(
        `[${collectionName}] Record "${doc?.id ?? "unknown"}" preserved raw: ${
          err instanceof Error ? err.message : String(err)
        }`
      );
      return doc;
    }
  });
  return { items, warnings };
}

function emptyCounts(): CollectionCounts {
  return {
    inventory: 0,
    purchases: 0,
    sales: 0,
    expenses: 0,
    stockAdjustments: 0,
    expenseCategories: 0,
    expenseSubcategories: 0,
    users: 0,
  };
}

function parseJsonArrayFromStorage(
  storage: StorageLike,
  key: string,
  collectionName: string
): { present: boolean; raw: string | null; data: unknown[] } {
  const raw = storage.getItem(key);
  if (raw === null) {
    return { present: false, raw: null, data: [] };
  }
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`Stored key "${collectionName}" (${key}) is corrupted: expected JSON array`);
  }
  return { present: true, raw, data: parsed };
}

/**
 * Safely runs version-tracked LocalStorage data validation & non-destructive migration.
 * - Takes an immutable raw snapshot before touching anything.
 * - Validates every record, count, ID, and purchase-expense relationship before committing.
 * - On ANY error, restores original raw LocalStorage strings and reports the error.
 * - Does NOT interact with or execute migrations against live Firestore.
 */
export function runSafeLocalMigration(
  storageArg?: StorageLike | null
): MigrationReport {
  const timestamp = new Date().toISOString();
  const storage = storageArg ?? getDefaultStorage();

  if (!storage) {
    return {
      status: "fresh",
      fromVersion: 0,
      toVersion: CURRENT_SCHEMA_VERSION,
      countsBefore: emptyCounts(),
      countsAfter: emptyCounts(),
      warnings: ["Browser localStorage unavailable"],
      backupStored: false,
      timestamp,
    };
  }

  const snapshotKeys = [
    STORAGE_KEYS.inventory,
    STORAGE_KEYS.purchases,
    STORAGE_KEYS.sales,
    STORAGE_KEYS.expenses,
    STORAGE_KEYS.stockAdjustments,
    STORAGE_KEYS.invoiceCounters,
    STORAGE_KEYS.categories,
    STORAGE_KEYS.subcategories,
    STORAGE_KEYS.users,
    STORAGE_KEYS.logoUrl,
    STORAGE_KEYS.language,
    STORAGE_KEYS.schemaVersion,
  ] as const;

  const rawSnapshot: Record<string, string | null> = {};
  for (const key of snapshotKeys) {
    rawSnapshot[key] = storage.getItem(key);
  }

  const rawSchemaVersion = rawSnapshot[STORAGE_KEYS.schemaVersion];
  const parsedSchemaVersion =
    rawSchemaVersion !== null && /^\d+$/.test(rawSchemaVersion.trim())
      ? parseInt(rawSchemaVersion.trim(), 10)
      : 0;

  const hasAnyBusinessData =
    rawSnapshot[STORAGE_KEYS.inventory] !== null ||
    rawSnapshot[STORAGE_KEYS.purchases] !== null ||
    rawSnapshot[STORAGE_KEYS.sales] !== null ||
    rawSnapshot[STORAGE_KEYS.expenses] !== null ||
    rawSnapshot[STORAGE_KEYS.stockAdjustments] !== null ||
    rawSnapshot[STORAGE_KEYS.categories] !== null ||
    rawSnapshot[STORAGE_KEYS.subcategories] !== null ||
    rawSnapshot[STORAGE_KEYS.users] !== null;

  const fromVersion = parsedSchemaVersion > 0 ? parsedSchemaVersion : hasAnyBusinessData ? 1 : 0;

  // Brand-new empty browser storage: set schema version cleanly without writing demo data
  if (!hasAnyBusinessData && parsedSchemaVersion === 0) {
    storage.setItem(STORAGE_KEYS.schemaVersion, String(CURRENT_SCHEMA_VERSION));
    return {
      status: "fresh",
      fromVersion: 0,
      toVersion: CURRENT_SCHEMA_VERSION,
      countsBefore: emptyCounts(),
      countsAfter: emptyCounts(),
      warnings: [],
      backupStored: false,
      timestamp,
    };
  }

  let backupStored = false;
  const countsBefore = emptyCounts();
  const warnings: string[] = [];

  try {
    // 1. Store pre-migration snapshot when upgrading versions
    if (fromVersion < CURRENT_SCHEMA_VERSION) {
      const snapshotEnvelope = {
        capturedAt: timestamp,
        fromVersion,
        toVersion: CURRENT_SCHEMA_VERSION,
        entries: rawSnapshot,
      };
      storage.setItem(STORAGE_KEYS.preMigrationBackup, JSON.stringify(snapshotEnvelope));
      backupStored = true;
    }

    // 2. Parse all existing keys before making any writes
    const invParsed = parseJsonArrayFromStorage(storage, STORAGE_KEYS.inventory, "inventory");
    const purParsed = parseJsonArrayFromStorage(storage, STORAGE_KEYS.purchases, "purchases");
    const salParsed = parseJsonArrayFromStorage(storage, STORAGE_KEYS.sales, "sales");
    const expParsed = parseJsonArrayFromStorage(storage, STORAGE_KEYS.expenses, "expenses");
    const adjParsed = parseJsonArrayFromStorage(storage, STORAGE_KEYS.stockAdjustments, "stockAdjustments");
    const catParsed = parseJsonArrayFromStorage(storage, STORAGE_KEYS.categories, "expenseCategories");
    const subParsed = parseJsonArrayFromStorage(storage, STORAGE_KEYS.subcategories, "expenseSubcategories");
    const usrParsed = parseJsonArrayFromStorage(storage, STORAGE_KEYS.users, "users");

    countsBefore.inventory = invParsed.data.length;
    countsBefore.purchases = purParsed.data.length;
    countsBefore.sales = salParsed.data.length;
    countsBefore.expenses = expParsed.data.length;
    countsBefore.stockAdjustments = adjParsed.data.length;
    countsBefore.expenseCategories = catParsed.data.length;
    countsBefore.expenseSubcategories = subParsed.data.length;
    countsBefore.users = usrParsed.data.length;

    // 3. Validate and non-destructively normalize every collection in memory
    const migratedInv = validateCollectionRecords(
      "inventory",
      invParsed.data,
      validateAndNormalizeInventoryRecord
    );
    const migratedPur = validateCollectionRecords(
      "purchases",
      purParsed.data,
      validateAndNormalizePurchaseRecord
    );
    const migratedSal = validateCollectionRecords(
      "sales",
      salParsed.data,
      validateAndNormalizeSalesRecord
    );
    const migratedExp = validateCollectionRecords(
      "expenses",
      expParsed.data,
      validateAndNormalizeExpenseRecord
    );
    const migratedAdj = validateCollectionRecords(
      "stockAdjustments",
      adjParsed.data,
      validateAndNormalizeStockAdjustmentRecord
    );
    const migratedCat = validateCollectionRecords(
      "expenseCategories",
      catParsed.data,
      validateAndNormalizeCategoryRecord
    );
    const migratedSub = validateCollectionRecords(
      "expenseSubcategories",
      subParsed.data,
      validateAndNormalizeSubcategoryRecord
    );
    const migratedUsr = validateCollectionRecords(
      "users",
      usrParsed.data,
      validateAndNormalizeUserRecord
    );

    const countsAfter: CollectionCounts = {
      inventory: migratedInv.length,
      purchases: migratedPur.length,
      sales: migratedSal.length,
      expenses: migratedExp.length,
      stockAdjustments: migratedAdj.length,
      expenseCategories: migratedCat.length,
      expenseSubcategories: migratedSub.length,
      users: migratedUsr.length,
    };

    // 4. Verify non-destructive preservation invariants (counts + IDs + relationships)
    const countKeys = Object.keys(countsBefore) as (keyof CollectionCounts)[];
    for (const k of countKeys) {
      if (countsBefore[k] !== countsAfter[k]) {
        throw new Error(`Safety check failed: "${k}" count changed (${countsBefore[k]} -> ${countsAfter[k]})`);
      }
    }

    // Verify purchase <-> linked expense relationship IDs were preserved
    const migratedExpIds = new Set(migratedExp.map((e) => e.id));
    for (const rawExp of expParsed.data) {
      if (isPlainObject(rawExp) && typeof rawExp.id === "string" && rawExp.id.startsWith("exp-pur-")) {
        if (!migratedExpIds.has(rawExp.id)) {
          throw new Error(`Safety check failed: purchase-expense link "${rawExp.id}" was lost`);
        }
      }
    }

    // 5. Commit migrated payloads only if upgrade was needed and every check passed
    if (fromVersion < CURRENT_SCHEMA_VERSION) {
      // Non-destructively normalize & advance invoice counter floor from existing sales so old invoice numbers are never reused
      const existingRawCounters = rawSnapshot[STORAGE_KEYS.invoiceCounters];
      let countersByYear: Record<string, number> = {};
      if (existingRawCounters) {
        const parsedCounter = JSON.parse(existingRawCounters) as Partial<InvoiceCounterState>;
        if (parsedCounter && isPlainObject(parsedCounter.countersByYear)) {
          for (const [yr, seq] of Object.entries(parsedCounter.countersByYear)) {
            if (/^\d{4}$/.test(yr) && typeof seq === "number" && Number.isInteger(seq) && seq >= 0) {
              countersByYear[yr] = seq;
            }
          }
        }
      }
      for (const s of migratedSal) {
        if (typeof s.invoiceNumber === "string") {
          const m = s.invoiceNumber.match(/^DS-INV-(\d{4})-(\d+)$/);
          if (m) {
            const yr = m[1];
            const seq = parseInt(m[2], 10);
            if (Number.isInteger(seq)) {
              countersByYear[yr] = Math.max(countersByYear[yr] ?? 0, seq);
            }
          }
        }
      }
      if (Object.keys(countersByYear).length > 0 || existingRawCounters !== null) {
        const counterState: InvoiceCounterState = {
          id: "invoiceCounters",
          countersByYear,
          updatedAt: timestamp,
        };
        storage.setItem(STORAGE_KEYS.invoiceCounters, JSON.stringify(counterState));
      }

      if (invParsed.present) storage.setItem(STORAGE_KEYS.inventory, JSON.stringify(migratedInv));
      if (purParsed.present) storage.setItem(STORAGE_KEYS.purchases, JSON.stringify(migratedPur));
      if (salParsed.present) storage.setItem(STORAGE_KEYS.sales, JSON.stringify(migratedSal));
      if (expParsed.present) storage.setItem(STORAGE_KEYS.expenses, JSON.stringify(migratedExp));
      if (adjParsed.present) storage.setItem(STORAGE_KEYS.stockAdjustments, JSON.stringify(migratedAdj));
      if (catParsed.present) storage.setItem(STORAGE_KEYS.categories, JSON.stringify(migratedCat));
      if (subParsed.present) storage.setItem(STORAGE_KEYS.subcategories, JSON.stringify(migratedSub));
      if (usrParsed.present) storage.setItem(STORAGE_KEYS.users, JSON.stringify(migratedUsr));
      storage.setItem(STORAGE_KEYS.schemaVersion, String(CURRENT_SCHEMA_VERSION));

      return {
        status: "migrated",
        fromVersion,
        toVersion: CURRENT_SCHEMA_VERSION,
        countsBefore,
        countsAfter,
        warnings,
        backupStored,
        timestamp,
      };
    }

    return {
      status: "up-to-date",
      fromVersion,
      toVersion: CURRENT_SCHEMA_VERSION,
      countsBefore,
      countsAfter,
      warnings,
      backupStored: false,
      timestamp,
    };
  } catch (err) {
    // Atomic rollback: restore exact original raw values so original data is never lost
    for (const key of snapshotKeys) {
      const originalValue = rawSnapshot[key];
      if (originalValue === null) {
        storage.removeItem(key);
      } else {
        storage.setItem(key, originalValue);
      }
    }

    const message = err instanceof Error ? err.message : String(err);
    console.error("[Devakusuma Safe Migration] Migration aborted; original data retained:", message);

    return {
      status: "failed",
      fromVersion,
      toVersion: CURRENT_SCHEMA_VERSION,
      countsBefore,
      countsAfter: countsBefore,
      warnings,
      error: message,
      backupStored,
      timestamp,
    };
  }
}

/**
 * Safely reads a validated array from LocalStorage without ever seeding demo records
 * and without throwing on corrupted JSON.
 */
export function safeReadLocalArray<T>(
  storage: StorageLike | null | undefined,
  key: string
): { items: T[]; error?: string } {
  const store = storage ?? getDefaultStorage();
  if (!store) return { items: [] };
  const raw = store.getItem(key);
  if (!raw) return { items: [] };
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { items: [], error: `Stored key "${key}" is not a JSON array` };
    }
    return { items: parsed as T[] };
  } catch (err) {
    return {
      items: [],
      error: `Failed to parse "${key}": ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export function safeReadInvoiceCounters(
  storage: StorageLike | null | undefined,
  key: string = STORAGE_KEYS.invoiceCounters
): InvoiceCounterState {
  const store = storage ?? getDefaultStorage();
  const empty: InvoiceCounterState = { id: "invoiceCounters", countersByYear: {}, updatedAt: "" };
  if (!store) return empty;
  const raw = store.getItem(key);
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(raw) as Partial<InvoiceCounterState>;
    if (!parsed || !isPlainObject(parsed.countersByYear)) return empty;
    const clean: Record<string, number> = {};
    for (const [yr, seq] of Object.entries(parsed.countersByYear)) {
      if (/^\d{4}$/.test(yr) && typeof seq === "number" && Number.isInteger(seq) && seq >= 0) {
        clean[yr] = seq;
      }
    }
    return {
      id: "invoiceCounters",
      countersByYear: clean,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
    };
  } catch {
    return empty;
  }
}
