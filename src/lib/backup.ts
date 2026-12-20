import {
  InventoryItem,
  PurchaseRecord,
  SalesRecord,
  ExpenseRecord,
  ExpenseCategory,
  ExpenseSubcategory,
  NurseryUser,
  StockAdjustmentRecord,
  InvoiceCounterState,
} from "../types";
import {
  CURRENT_SCHEMA_VERSION,
  CollectionCounts,
  STORAGE_KEYS,
  StorageLike,
  validateCollectionRecords,
  validateAndNormalizeInventoryRecord,
  validateAndNormalizePurchaseRecord,
  validateAndNormalizeSalesRecord,
  validateAndNormalizeExpenseRecord,
  validateAndNormalizeStockAdjustmentRecord,
  validateAndNormalizeCategoryRecord,
  validateAndNormalizeSubcategoryRecord,
  validateAndNormalizeUserRecord,
} from "./migration";
import { stripPinsFromUsers } from "./authRbac";

export interface BackupSettingsData {
  branding: {
    id: string;
    logoUrl?: string | null;
  };
  language: "en" | "te";
}

export interface NurseryBackupPayload {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  sales: SalesRecord[];
  expenses: ExpenseRecord[];
  stockAdjustments?: StockAdjustmentRecord[];
  invoiceCounters?: InvoiceCounterState;
  expenseCategories: ExpenseCategory[];
  expenseSubcategories: ExpenseSubcategory[];
  users: NurseryUser[];
  settings: BackupSettingsData;
}

export interface NurseryBackupBundle {
  format: "devakusuma-backup-v1";
  app: "Devakusuma Nursery Gardens Farm OS";
  exportedAt: string;
  schemaVersion: number;
  source: "production" | "demo";
  counts: CollectionCounts & { settings: number };
  checksum: string;
  data: NurseryBackupPayload;
}

export interface BackupValidationResult {
  valid: boolean;
  checksumMatched: boolean;
  errors: string[];
  warnings: string[];
  bundle?: NurseryBackupBundle;
}

function getDefaultStorage(): StorageLike | null {
  if (typeof window !== "undefined" && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

/**
 * Computes a deterministic 32-bit FNV-1a integrity digest over canonical JSON.
 */
export function computeBackupChecksum(data: NurseryBackupPayload): string {
  const canonical = JSON.stringify(data);
  let hash = 0x811c9dc5;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function createBackupBundle(params: {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  sales: SalesRecord[];
  expenses: ExpenseRecord[];
  stockAdjustments?: StockAdjustmentRecord[];
  invoiceCounters?: InvoiceCounterState;
  expenseCategories: ExpenseCategory[];
  expenseSubcategories: ExpenseSubcategory[];
  users: NurseryUser[];
  appLogo: string;
  language: "en" | "te";
  source: "production" | "demo";
}): NurseryBackupBundle {
  const payload: NurseryBackupPayload = {
    inventory: params.inventory,
    purchases: params.purchases,
    sales: params.sales,
    expenses: params.expenses,
    stockAdjustments: params.stockAdjustments ?? [],
    ...(params.invoiceCounters ? { invoiceCounters: params.invoiceCounters } : {}),
    expenseCategories: params.expenseCategories,
    expenseSubcategories: params.expenseSubcategories,
    users: stripPinsFromUsers(params.users),
    settings: {
      branding: {
        id: "branding",
        logoUrl: params.appLogo && params.appLogo !== "/logo.svg" ? params.appLogo : null,
      },
      language: params.language,
    },
  };

  return {
    format: "devakusuma-backup-v1",
    app: "Devakusuma Nursery Gardens Farm OS",
    exportedAt: new Date().toISOString(),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    source: params.source,
    counts: {
      inventory: payload.inventory.length,
      purchases: payload.purchases.length,
      sales: payload.sales.length,
      expenses: payload.expenses.length,
      stockAdjustments: payload.stockAdjustments?.length ?? 0,
      expenseCategories: payload.expenseCategories.length,
      expenseSubcategories: payload.expenseSubcategories.length,
      users: payload.users.length,
      settings: 1,
    },
    checksum: computeBackupChecksum(payload),
    data: payload,
  };
}

export function downloadBackupJson(bundle: NurseryBackupBundle): string {
  const datePart = bundle.exportedAt.slice(0, 10);
  const timePart = bundle.exportedAt.slice(11, 16).replace(":", "-");
  const filename = `Devakusuma_Full_Backup_${datePart}_${timePart}.json`;
  const jsonString = JSON.stringify(bundle, null, 2);
  const blob = new Blob([jsonString], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return filename;
}

export function validateBackupFile(jsonText: string): BackupValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      valid: false,
      checksumMatched: false,
      errors: [`Invalid JSON file: ${err instanceof Error ? err.message : String(err)}`],
      warnings,
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      valid: false,
      checksumMatched: false,
      errors: ["Backup root must be a JSON object."],
      warnings,
    };
  }

  const rawBundle = parsed as Record<string, unknown>;
  if (rawBundle.format !== "devakusuma-backup-v1") {
    errors.push(`Unsupported backup format: "${String(rawBundle.format ?? "unknown")}".`);
  }

  if (typeof rawBundle.data !== "object" || rawBundle.data === null) {
    return {
      valid: false,
      checksumMatched: false,
      errors: [...errors, "Backup file is missing the required 'data' object."],
      warnings,
    };
  }

  const rawData = rawBundle.data as Record<string, unknown>;

  let inventory: InventoryItem[] = [];
  let purchases: PurchaseRecord[] = [];
  let sales: SalesRecord[] = [];
  let expenses: ExpenseRecord[] = [];
  let stockAdjustments: StockAdjustmentRecord[] = [];
  let expenseCategories: ExpenseCategory[] = [];
  let expenseSubcategories: ExpenseSubcategory[] = [];
  let users: NurseryUser[] = [];

  try {
    inventory = validateCollectionRecords("inventory", rawData.inventory ?? [], validateAndNormalizeInventoryRecord);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  try {
    purchases = validateCollectionRecords("purchases", rawData.purchases ?? [], validateAndNormalizePurchaseRecord);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  try {
    sales = validateCollectionRecords("sales", rawData.sales ?? [], validateAndNormalizeSalesRecord);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  try {
    expenses = validateCollectionRecords("expenses", rawData.expenses ?? [], validateAndNormalizeExpenseRecord);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  try {
    if (rawData.stockAdjustments !== undefined) {
      stockAdjustments = validateCollectionRecords(
        "stockAdjustments",
        rawData.stockAdjustments,
        validateAndNormalizeStockAdjustmentRecord
      );
    }
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  try {
    expenseCategories = validateCollectionRecords(
      "expenseCategories",
      rawData.expenseCategories ?? [],
      validateAndNormalizeCategoryRecord
    );
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  try {
    expenseSubcategories = validateCollectionRecords(
      "expenseSubcategories",
      rawData.expenseSubcategories ?? [],
      validateAndNormalizeSubcategoryRecord
    );
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  try {
    users = validateCollectionRecords("users", rawData.users ?? [], validateAndNormalizeUserRecord);
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }

  const rawSettings = (typeof rawData.settings === "object" && rawData.settings !== null
    ? rawData.settings
    : {}) as Record<string, unknown>;
  const rawBranding = (typeof rawSettings.branding === "object" && rawSettings.branding !== null
    ? rawSettings.branding
    : {}) as Record<string, unknown>;

  const settings: BackupSettingsData = {
    branding: {
      id: "branding",
      logoUrl: typeof rawBranding.logoUrl === "string" ? rawBranding.logoUrl : null,
    },
    language: rawSettings.language === "te" ? "te" : "en",
  };

  if (errors.length > 0) {
    return {
      valid: false,
      checksumMatched: false,
      errors,
      warnings,
    };
  }

  let invoiceCounters: InvoiceCounterState | undefined;
  if (typeof rawData.invoiceCounters === "object" && rawData.invoiceCounters !== null) {
    const rawCounters = rawData.invoiceCounters as { countersByYear?: unknown; updatedAt?: unknown };
    if (typeof rawCounters.countersByYear === "object" && rawCounters.countersByYear !== null) {
      const cleanCounters: Record<string, number> = {};
      for (const [yr, seq] of Object.entries(rawCounters.countersByYear as Record<string, unknown>)) {
        if (/^\d{4}$/.test(yr) && typeof seq === "number" && Number.isInteger(seq) && seq >= 0) {
          cleanCounters[yr] = seq;
        }
      }
      invoiceCounters = {
        id: "invoiceCounters",
        countersByYear: cleanCounters,
        updatedAt: typeof rawCounters.updatedAt === "string" ? rawCounters.updatedAt : "",
      };
    }
  }

  const normalizedPayload: NurseryBackupPayload = {
    inventory,
    purchases,
    sales,
    expenses,
    stockAdjustments,
    ...(invoiceCounters ? { invoiceCounters } : {}),
    expenseCategories,
    expenseSubcategories,
    users,
    settings,
  };

  const checksumSource: NurseryBackupPayload = {
    inventory: (rawData.inventory ?? []) as InventoryItem[],
    purchases: (rawData.purchases ?? []) as PurchaseRecord[],
    sales: (rawData.sales ?? []) as SalesRecord[],
    expenses: (rawData.expenses ?? []) as ExpenseRecord[],
    ...(rawData.stockAdjustments !== undefined
      ? { stockAdjustments: rawData.stockAdjustments as StockAdjustmentRecord[] }
      : {}),
    ...(rawData.invoiceCounters !== undefined
      ? { invoiceCounters: rawData.invoiceCounters as InvoiceCounterState }
      : {}),
    expenseCategories: (rawData.expenseCategories ?? []) as ExpenseCategory[],
    expenseSubcategories: (rawData.expenseSubcategories ?? []) as ExpenseSubcategory[],
    users: (rawData.users ?? []) as NurseryUser[],
    settings: (rawData.settings ?? settings) as BackupSettingsData,
  };

  const expectedChecksum = computeBackupChecksum(checksumSource);

  const checksumMatched =
    typeof rawBundle.checksum === "string" && rawBundle.checksum === expectedChecksum;

  if (!checksumMatched) {
    warnings.push(
      "Backup checksum did not match original export digest (file may have been manually edited). Record schemas are still valid."
    );
  }

  const validatedBundle: NurseryBackupBundle = {
    format: "devakusuma-backup-v1",
    app: "Devakusuma Nursery Gardens Farm OS",
    exportedAt:
      typeof rawBundle.exportedAt === "string" ? rawBundle.exportedAt : new Date().toISOString(),
    schemaVersion:
      typeof rawBundle.schemaVersion === "number" ? rawBundle.schemaVersion : CURRENT_SCHEMA_VERSION,
    source: rawBundle.source === "demo" ? "demo" : "production",
    counts: {
      inventory: inventory.length,
      purchases: purchases.length,
      sales: sales.length,
      expenses: expenses.length,
      stockAdjustments: stockAdjustments.length,
      expenseCategories: expenseCategories.length,
      expenseSubcategories: expenseSubcategories.length,
      users: users.length,
      settings: 1,
    },
    checksum: computeBackupChecksum(normalizedPayload),
    data: normalizedPayload,
  };

  return {
    valid: true,
    checksumMatched,
    errors,
    warnings,
    bundle: validatedBundle,
  };
}

/**
 * Restores a validated backup into LocalStorage only (never touches live Firestore).
 * Automatically captures a pre-restore rollback snapshot first so the user can undo.
 */
export function restoreBackupToLocalStorage(
  bundle: NurseryBackupBundle,
  storageArg?: StorageLike | null
): { success: boolean; error?: string } {
  const storage = storageArg ?? getDefaultStorage();
  if (!storage) {
    return { success: false, error: "LocalStorage is unavailable." };
  }

  const keys = [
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
  ] as const;

  const previousEntries: Record<string, string | null> = {};
  for (const k of keys) {
    previousEntries[k] = storage.getItem(k);
  }

  try {
    storage.setItem(
      STORAGE_KEYS.preRestoreBackup,
      JSON.stringify({
        capturedAt: new Date().toISOString(),
        entries: previousEntries,
      })
    );

    storage.setItem(STORAGE_KEYS.inventory, JSON.stringify(bundle.data.inventory));
    storage.setItem(STORAGE_KEYS.purchases, JSON.stringify(bundle.data.purchases));
    storage.setItem(STORAGE_KEYS.sales, JSON.stringify(bundle.data.sales));
    storage.setItem(STORAGE_KEYS.expenses, JSON.stringify(bundle.data.expenses));
    if (bundle.data.stockAdjustments !== undefined) {
      storage.setItem(STORAGE_KEYS.stockAdjustments, JSON.stringify(bundle.data.stockAdjustments));
    }
    if (bundle.data.invoiceCounters !== undefined) {
      storage.setItem(STORAGE_KEYS.invoiceCounters, JSON.stringify(bundle.data.invoiceCounters));
    }
    storage.setItem(STORAGE_KEYS.categories, JSON.stringify(bundle.data.expenseCategories));
    storage.setItem(STORAGE_KEYS.subcategories, JSON.stringify(bundle.data.expenseSubcategories));
    if (bundle.data.users.length > 0) {
      storage.setItem(STORAGE_KEYS.users, JSON.stringify(bundle.data.users));
    }
    if (bundle.data.settings.branding.logoUrl) {
      storage.setItem(STORAGE_KEYS.logoUrl, bundle.data.settings.branding.logoUrl);
    } else {
      storage.removeItem(STORAGE_KEYS.logoUrl);
    }
    storage.setItem(STORAGE_KEYS.language, bundle.data.settings.language);
    storage.setItem(STORAGE_KEYS.schemaVersion, String(CURRENT_SCHEMA_VERSION));

    return { success: true };
  } catch (err) {
    for (const k of keys) {
      const prev = previousEntries[k];
      if (prev === null) storage.removeItem(k);
      else storage.setItem(k, prev);
    }
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function rollbackLastLocalRestore(storageArg?: StorageLike | null): boolean {
  const storage = storageArg ?? getDefaultStorage();
  if (!storage) return false;
  const raw = storage.getItem(STORAGE_KEYS.preRestoreBackup);
  if (!raw) return false;

  try {
    const parsed = JSON.parse(raw) as { entries?: Record<string, string | null> };
    if (!parsed.entries || typeof parsed.entries !== "object") return false;

    for (const [key, val] of Object.entries(parsed.entries)) {
      if (val === null) storage.removeItem(key);
      else storage.setItem(key, val);
    }
    return true;
  } catch {
    return false;
  }
}
