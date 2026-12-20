import {
  InventoryItem,
  PurchaseRecord,
  SalesRecord,
  SaleLineItem,
  ExpenseRecord,
  StockAdjustmentRecord,
  StockAdjustmentType,
  InventoryOperationResult,
  InvoiceCounterState,
  PaymentStatus,
} from "../types";
import { roundCurrency } from "./financeEngine";

export function normalizeDisplayText(value?: string): string {
  return (value ?? "").trim().replace(/\s+/g, " ");
}

export function normalizePlantName(name?: string): string {
  return normalizeDisplayText(name).toLowerCase();
}

export function normalizeVariety(variety?: string): string {
  return normalizeDisplayText(variety).toLowerCase();
}

export function normalizePlantSize(size?: string): string {
  return (size ?? "").trim().toLowerCase().replace(/\s+/g, "");
}

export function getCanonicalPlantKey(
  plantName: string,
  variety?: string,
  plantSize?: string
): string {
  return `${normalizePlantName(plantName)}::${normalizeVariety(variety)}::${normalizePlantSize(
    plantSize || "General"
  )}`;
}

export function formatPlantLabel(
  plantName: string,
  variety?: string,
  plantSize?: string
): string {
  const cleanName = normalizeDisplayText(plantName);
  const cleanVariety = normalizeDisplayText(variety);
  const cleanSize = normalizeDisplayText(plantSize || "General");
  const varietyPart = cleanVariety ? ` [${cleanVariety}]` : "";
  return `${cleanName}${varietyPart} (${cleanSize})`;
}

export function findMatchingInventoryIndex(
  inventory: InventoryItem[],
  query: { id?: string; plantName: string; variety?: string; plantSize: string }
): number {
  if (query.id) {
    const byId = inventory.findIndex((inv) => inv.id === query.id);
    if (byId !== -1) return byId;
  }

  const targetKey = getCanonicalPlantKey(
    query.plantName,
    query.variety,
    query.plantSize
  );
  return inventory.findIndex(
    (inv) =>
      getCanonicalPlantKey(inv.plantName, inv.variety, inv.plantSize) ===
      targetKey
  );
}

/**
 * Fundamental nursery stock invariant formula:
 * Closing Stock = Opening Stock + Purchases - Sales + Adjustments
 */
export function calculateClosingStock(
  openingStock: number,
  purchasesQty: number,
  salesQty: number,
  adjustmentsNetQty: number
): number {
  const closing =
    openingStock + purchasesQty - salesQty + adjustmentsNetQty;
  if (!Number.isFinite(closing)) {
    throw new Error("Stock calculation produced a non-finite quantity.");
  }
  return closing;
}

function isPositiveInteger(val: unknown): val is number {
  return typeof val === "number" && Number.isInteger(val) && val > 0;
}

function isNonNegativeInteger(val: unknown): val is number {
  return typeof val === "number" && Number.isInteger(val) && val >= 0;
}

function isNonNegativeFinite(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val) && val >= 0;
}

function generateId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function extractInvoiceSequence(invoiceNumber?: string): { year: string; seq: number } | null {
  if (typeof invoiceNumber !== "string") return null;
  const match = invoiceNumber.trim().match(/^DS-INV-(\d{4})-(\d+)$/);
  if (!match) return null;
  const seq = parseInt(match[2], 10);
  if (!Number.isInteger(seq) || seq < 0) return null;
  return { year: match[1], seq };
}

export function advanceInvoiceCounters(
  counters: InvoiceCounterState | undefined,
  invoiceNumber: string
): InvoiceCounterState {
  const nextByYear: Record<string, number> = { ...(counters?.countersByYear ?? {}) };
  const parsed = extractInvoiceSequence(invoiceNumber);
  if (parsed) {
    nextByYear[parsed.year] = Math.max(nextByYear[parsed.year] ?? 0, parsed.seq);
  }
  return {
    id: "invoiceCounters",
    countersByYear: nextByYear,
    updatedAt: new Date().toISOString(),
  };
}

export function generateNextInvoiceNumber(
  sales: SalesRecord[],
  saleDate?: string,
  counters?: InvoiceCounterState
): string {
  const year =
    saleDate && /^\d{4}/.test(saleDate)
      ? parseInt(saleDate.slice(0, 4), 10)
      : new Date().getFullYear();

  const yearKey = String(year);
  const prefix = `DS-INV-${yearKey}-`;
  let maxSeq = counters?.countersByYear?.[yearKey] ?? 0;

  for (const s of sales) {
    if (typeof s.invoiceNumber === "string" && s.invoiceNumber.startsWith(prefix)) {
      const suffix = parseInt(s.invoiceNumber.slice(prefix.length), 10);
      if (Number.isInteger(suffix) && suffix > maxSeq) {
        maxSeq = suffix;
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, "0")}`;
}

export function getSaleLines(sale: Pick<SalesRecord, "items" | "plantName" | "variety" | "plantSize" | "quantitySold" | "sellingPrice">): SaleLineItem[] {
  if (sale.items && sale.items.length > 0) {
    return sale.items;
  }
  if (sale.plantName) {
    const qty = sale.quantitySold ?? 0;
    const price = sale.sellingPrice ?? 0;
    return [
      {
        plantName: sale.plantName,
        variety: sale.variety,
        size: sale.plantSize || "General",
        quantity: qty,
        sellingPrice: price,
        mrpAtSale: price,
      },
    ];
  }
  return [];
}

// ============================================================================
// INVENTORY CATALOG OPERATIONS
// ============================================================================

export function applyInventoryAdd(
  inventory: InventoryItem[],
  input: Omit<InventoryItem, "id">
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  createdItem: InventoryItem;
}> {
  const plantName = normalizeDisplayText(input.plantName);
  const variety = normalizeDisplayText(input.variety);
  const plantSize = normalizeDisplayText(input.plantSize);

  if (!plantName) {
    return { ok: false, error: "Plant name is required." };
  }
  if (!plantSize) {
    return { ok: false, error: "Plant size is required." };
  }
  if (!isPositiveInteger(input.quantityAvailable)) {
    return {
      ok: false,
      error: "Initial quantity must be a whole number of 1 or more.",
    };
  }
  if (!isNonNegativeFinite(input.sellingPrice)) {
    return { ok: false, error: "Selling price must be 0 or more." };
  }

  const existingIdx = findMatchingInventoryIndex(inventory, {
    plantName,
    variety,
    plantSize,
  });

  if (existingIdx !== -1) {
    const existing = inventory[existingIdx];
    return {
      ok: false,
      error: `Duplicate inventory entry blocked: "${formatPlantLabel(
        existing.plantName,
        existing.variety,
        existing.plantSize
      )}" already exists (ID: ${existing.id}, current stock: ${
        existing.quantityAvailable
      }). Use Purchases to restock or Stock Adjustment to modify stock.`,
    };
  }

  const createdItem: InventoryItem = {
    id: generateId("inv"),
    plantName,
    plantSize,
    quantityAvailable: input.quantityAvailable,
    sellingPrice: input.sellingPrice,
  };
  if (variety) {
    createdItem.variety = variety;
  }

  return {
    ok: true,
    data: {
      nextInventory: [...inventory, createdItem],
      createdItem,
    },
  };
}

export function applyInventoryUpdate(
  inventory: InventoryItem[],
  updatedInput: InventoryItem
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  updatedItem: InventoryItem;
}> {
  const existing = inventory.find((inv) => inv.id === updatedInput.id);
  if (!existing) {
    return { ok: false, error: `Inventory item "${updatedInput.id}" was not found.` };
  }

  const plantName = normalizeDisplayText(updatedInput.plantName);
  const variety = normalizeDisplayText(updatedInput.variety);
  const plantSize = normalizeDisplayText(updatedInput.plantSize);

  if (!plantName) {
    return { ok: false, error: "Plant name is required." };
  }
  if (!plantSize) {
    return { ok: false, error: "Plant size is required." };
  }
  if (!isNonNegativeFinite(updatedInput.sellingPrice)) {
    return { ok: false, error: "Selling price must be 0 or more." };
  }
  if (updatedInput.quantityAvailable !== existing.quantityAvailable) {
    return {
      ok: false,
      error:
        "Stock quantity cannot be modified silently here. Use the Stock Adjustment action so every stock movement records a reason and operator.",
    };
  }

  const oldKey = getCanonicalPlantKey(existing.plantName, existing.variety, existing.plantSize);
  const targetKey = getCanonicalPlantKey(plantName, variety, plantSize);
  if (targetKey !== oldKey) {
    const duplicate = inventory.find(
      (inv) =>
        inv.id !== existing.id &&
        getCanonicalPlantKey(inv.plantName, inv.variety, inv.plantSize) === targetKey
    );

    if (duplicate) {
      return {
        ok: false,
        error: `Cannot rename to "${formatPlantLabel(
          plantName,
          variety,
          plantSize
        )}": another catalog record (${duplicate.id}) already uses this exact plant, variety, and size.`,
      };
    }
  }

  const updatedItem: InventoryItem = {
    id: existing.id,
    plantName,
    plantSize,
    quantityAvailable: existing.quantityAvailable,
    sellingPrice: updatedInput.sellingPrice,
  };
  if (variety) {
    updatedItem.variety = variety;
  }

  const nextInventory = inventory.map((inv) =>
    inv.id === existing.id ? updatedItem : inv
  );

  return {
    ok: true,
    data: { nextInventory, updatedItem },
  };
}

export function applyInventoryDelete(
  inventory: InventoryItem[],
  idsToDelete: string[]
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  deletedIds: string[];
}> {
  if (idsToDelete.length === 0) {
    return { ok: false, error: "No inventory items selected for deletion." };
  }

  const idSet = new Set(idsToDelete);
  const targets = inventory.filter((inv) => idSet.has(inv.id));
  if (targets.length === 0) {
    return { ok: false, error: "Selected inventory items were not found." };
  }

  const nonZero = targets.filter((t) => t.quantityAvailable > 0);
  if (nonZero.length > 0) {
    const sample = nonZero[0];
    return {
      ok: false,
      error: `Cannot delete "${formatPlantLabel(
        sample.plantName,
        sample.variety,
        sample.plantSize
      )}" while ${sample.quantityAvailable} units remain in stock. Record a Stock Adjustment first to account for remaining plants.`,
    };
  }

  const nextInventory = inventory.filter((inv) => !idSet.has(inv.id));
  return {
    ok: true,
    data: {
      nextInventory,
      deletedIds: targets.map((t) => t.id),
    },
  };
}

export function applyInventoryBulkImport(
  inventory: InventoryItem[],
  adjustments: StockAdjustmentRecord[],
  newItems: Omit<InventoryItem, "id">[],
  options: {
    overwriteExisting?: boolean;
    operatorName: string;
    date?: string;
  }
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextAdjustments: StockAdjustmentRecord[];
  mutatedInventoryItems: InventoryItem[];
  createdAdjustments: StockAdjustmentRecord[];
}> {
  if (newItems.length === 0) {
    return { ok: false, error: "No rows provided for import." };
  }

  const overwriteExisting = options.overwriteExisting ?? true;
  const date = options.date || new Date().toISOString().split("T")[0];
  const operatorName = normalizeDisplayText(options.operatorName) || "Operator";
  const nowIso = new Date().toISOString();

  // Check duplicates within the import batch itself
  const seenBatchKeys = new Map<string, number>();
  for (let i = 0; i < newItems.length; i++) {
    const row = newItems[i];
    const plantName = normalizeDisplayText(row.plantName);
    const variety = normalizeDisplayText(row.variety);
    const plantSize = normalizeDisplayText(row.plantSize);

    if (!plantName) {
      return { ok: false, error: `Import row #${i + 1}: Plant Name is empty.` };
    }
    if (!plantSize) {
      return { ok: false, error: `Import row #${i + 1}: Plant Size is empty.` };
    }
    if (!isNonNegativeInteger(row.quantityAvailable)) {
      return {
        ok: false,
        error: `Import row #${i + 1} (${plantName}): Quantity must be a non-negative whole number.`,
      };
    }
    if (!isNonNegativeFinite(row.sellingPrice)) {
      return {
        ok: false,
        error: `Import row #${i + 1} (${plantName}): Selling price must be 0 or more.`,
      };
    }

    const key = getCanonicalPlantKey(plantName, variety, plantSize);
    if (seenBatchKeys.has(key)) {
      const prevRow = seenBatchKeys.get(key)!;
      return {
        ok: false,
        error: `Duplicate entry in import batch (rows #${prevRow} and #${i + 1}) for "${formatPlantLabel(
          plantName,
          variety,
          plantSize
        )}". Combine duplicate rows before importing.`,
      };
    }
    seenBatchKeys.set(key, i + 1);
  }

  const nextInventory = inventory.map((item) => ({ ...item }));
  const nextAdjustments = [...adjustments];
  const mutatedInventoryItems: InventoryItem[] = [];
  const createdAdjustments: StockAdjustmentRecord[] = [];

  const standardSizes = [
    "1 ft",
    "2 ft",
    "3 ft",
    "4 ft",
    "5 ft",
    "Creeper",
    "Seedling",
    "Sapling",
    "Small",
    "Medium",
    "Large",
  ];

  for (const rawItem of newItems) {
    const plantName = normalizeDisplayText(rawItem.plantName);
    const variety = normalizeDisplayText(rawItem.variety);
    let resolvedSize = normalizeDisplayText(rawItem.plantSize);
    const matchedStdSize = standardSizes.find(
      (s) => normalizePlantSize(s) === normalizePlantSize(resolvedSize)
    );
    if (matchedStdSize) {
      resolvedSize = matchedStdSize;
    }

    const matchIdx = findMatchingInventoryIndex(nextInventory, {
      plantName,
      variety,
      plantSize: resolvedSize,
    });

    if (matchIdx !== -1) {
      const existing = nextInventory[matchIdx];
      const previousStock = existing.quantityAvailable;
      const newStock = overwriteExisting
        ? rawItem.quantityAvailable
        : previousStock + rawItem.quantityAvailable;

      const updated: InventoryItem = {
        ...existing,
        quantityAvailable: newStock,
        sellingPrice:
          rawItem.sellingPrice > 0 ? rawItem.sellingPrice : existing.sellingPrice,
      };
      nextInventory[matchIdx] = updated;
      mutatedInventoryItems.push(updated);

      const delta = newStock - previousStock;
      if (delta !== 0) {
        const adj: StockAdjustmentRecord = {
          id: generateId("adj-imp"),
          inventoryId: existing.id,
          plantName: existing.plantName,
          variety: existing.variety,
          plantSize: existing.plantSize,
          adjustmentType: "Physical Correction",
          quantityChange: delta,
          previousStock,
          newStock,
          reason: overwriteExisting
            ? "Bulk CSV/Excel physical stock count import"
            : "Bulk CSV/Excel stock quantity import addition",
          date,
          operatorName,
          createdAt: nowIso,
        };
        if (!adj.variety) delete adj.variety;
        nextAdjustments.push(adj);
        createdAdjustments.push(adj);
      }
    } else {
      const created: InventoryItem = {
        id: generateId("inv-bulk"),
        plantName,
        plantSize: resolvedSize,
        quantityAvailable: rawItem.quantityAvailable,
        sellingPrice: rawItem.sellingPrice,
      };
      if (variety) {
        created.variety = variety;
      }
      nextInventory.push(created);
      mutatedInventoryItems.push(created);
    }
  }

  return {
    ok: true,
    data: {
      nextInventory,
      nextAdjustments,
      mutatedInventoryItems,
      createdAdjustments,
    },
  };
}

// ============================================================================
// STOCK ADJUSTMENTS (STEP 7)
// ============================================================================

export function applyStockAdjustment(
  inventory: InventoryItem[],
  adjustments: StockAdjustmentRecord[],
  input: {
    inventoryId: string;
    adjustmentType: StockAdjustmentType;
    quantityChange: number;
    reason: string;
    date: string;
    operatorName: string;
  }
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextAdjustments: StockAdjustmentRecord[];
  mutatedInventoryItem: InventoryItem;
  createdAdjustment: StockAdjustmentRecord;
}> {
  const targetIdx = inventory.findIndex((inv) => inv.id === input.inventoryId);
  if (targetIdx === -1) {
    return {
      ok: false,
      error: `Selected plant record "${input.inventoryId}" was not found in inventory.`,
    };
  }

  const inv = inventory[targetIdx];
  const reason = normalizeDisplayText(input.reason);
  const operatorName = normalizeDisplayText(input.operatorName);
  const date = normalizeDisplayText(input.date);

  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { ok: false, error: "A valid adjustment date (YYYY-MM-DD) is required." };
  }
  if (!reason) {
    return { ok: false, error: "A clear reason is required for every stock adjustment." };
  }
  if (!operatorName) {
    return { ok: false, error: "Responsible operator name is required." };
  }
  if (!Number.isInteger(input.quantityChange) || input.quantityChange === 0) {
    return {
      ok: false,
      error: "Adjustment quantity must be a non-zero whole number.",
    };
  }

  // Enforce directional safety: loss categories cannot add stock
  if (
    (input.adjustmentType === "Damaged" ||
      input.adjustmentType === "Dead" ||
      input.adjustmentType === "Missing") &&
    input.quantityChange > 0
  ) {
    return {
      ok: false,
      error: `"${input.adjustmentType}" adjustments must deduct stock (negative change), not add stock.`,
    };
  }

  const previousStock = inv.quantityAvailable;
  const newStock = previousStock + input.quantityChange;
  if (newStock < 0) {
    return {
      ok: false,
      error: `Insufficient stock for "${formatPlantLabel(
        inv.plantName,
        inv.variety,
        inv.plantSize
      )}": cannot deduct ${Math.abs(
        input.quantityChange
      )} units when only ${previousStock} units are in stock.`,
    };
  }

  const mutatedInventoryItem: InventoryItem = {
    ...inv,
    quantityAvailable: newStock,
  };

  const createdAdjustment: StockAdjustmentRecord = {
    id: generateId("adj"),
    inventoryId: inv.id,
    plantName: inv.plantName,
    plantSize: inv.plantSize,
    adjustmentType: input.adjustmentType,
    quantityChange: input.quantityChange,
    previousStock,
    newStock,
    reason,
    date,
    operatorName,
    createdAt: new Date().toISOString(),
  };
  if (inv.variety) {
    createdAdjustment.variety = inv.variety;
  }

  const nextInventory = inventory.map((item, idx) =>
    idx === targetIdx ? mutatedInventoryItem : item
  );
  const nextAdjustments = [...adjustments, createdAdjustment];

  return {
    ok: true,
    data: {
      nextInventory,
      nextAdjustments,
      mutatedInventoryItem,
      createdAdjustment,
    },
  };
}

// ============================================================================
// SALES VALIDATION & ATOMIC MUTATIONS (STEPS 3 & 4)
// ============================================================================

export interface AggregatedLineDemand {
  key: string;
  label: string;
  plantName: string;
  variety?: string;
  size: string;
  totalQuantity: number;
  lineIndices: number[];
}

export function aggregateSaleDemand(
  lines: SaleLineItem[]
): AggregatedLineDemand[] {
  const demandMap = new Map<string, AggregatedLineDemand>();
  lines.forEach((line, index) => {
    const key = getCanonicalPlantKey(line.plantName, line.variety, line.size);
    const existing = demandMap.get(key);
    if (existing) {
      existing.totalQuantity += line.quantity;
      existing.lineIndices.push(index + 1);
    } else {
      demandMap.set(key, {
        key,
        label: formatPlantLabel(line.plantName, line.variety, line.size),
        plantName: line.plantName,
        variety: line.variety,
        size: line.size,
        totalQuantity: line.quantity,
        lineIndices: [index + 1],
      });
    }
  });
  return Array.from(demandMap.values());
}

function validateAndApplySaleDeduction(
  workingInventory: InventoryItem[],
  lines: SaleLineItem[]
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  mutatedItems: InventoryItem[];
}> {
  if (lines.length === 0) {
    return { ok: false, error: "At least one plant item line is required." };
  }

  // Validate individual line semantics first
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!normalizePlantName(line.plantName)) {
      return { ok: false, error: `Invoice line #${i + 1}: Plant name is required.` };
    }
    if (!normalizePlantSize(line.size)) {
      return {
        ok: false,
        error: `Invoice line #${i + 1} (${line.plantName}): Plant size is required.`,
      };
    }
    if (!isPositiveInteger(line.quantity)) {
      return {
        ok: false,
        error: `Invoice line #${i + 1} (${line.plantName}): Quantity must be a whole number of 1 or more.`,
      };
    }
    if (!isNonNegativeFinite(line.sellingPrice)) {
      return {
        ok: false,
        error: `Invoice line #${i + 1} (${line.plantName}): Selling price must be 0 or more.`,
      };
    }
  }

  // Aggregate duplicate (plantName, variety, size) lines BEFORE validating stock!
  const demands = aggregateSaleDemand(lines);
  const resolvedMatches: { index: number; demand: AggregatedLineDemand }[] = [];

  for (const demand of demands) {
    const idx = findMatchingInventoryIndex(workingInventory, {
      plantName: demand.plantName,
      variety: demand.variety,
      plantSize: demand.size,
    });

    if (idx === -1) {
      return {
        ok: false,
        error: `Transaction rejected: "${demand.label}" does not exist in live inventory.`,
      };
    }

    const available = workingInventory[idx].quantityAvailable;
    if (demand.totalQuantity > available) {
      const lineRef =
        demand.lineIndices.length > 1
          ? ` (combined across invoice lines #${demand.lineIndices.join(", #")})`
          : "";
      return {
        ok: false,
        error: `Insufficient stock for ${demand.label}: invoice requests ${demand.totalQuantity} units total${lineRef}, but only ${available} units are available in inventory. Transaction rejected.`,
      };
    }

    resolvedMatches.push({ index: idx, demand });
  }

  // All lines validated -> deduct stock atomically once per plant
  const nextInventory = workingInventory.map((item) => ({ ...item }));
  const mutatedMap = new Map<string, InventoryItem>();

  for (const { index, demand } of resolvedMatches) {
    nextInventory[index] = {
      ...nextInventory[index],
      quantityAvailable: nextInventory[index].quantityAvailable - demand.totalQuantity,
    };
    mutatedMap.set(nextInventory[index].id, nextInventory[index]);
  }

  return {
    ok: true,
    data: {
      nextInventory,
      mutatedItems: Array.from(mutatedMap.values()),
    },
  };
}

export interface SaleAddOptions {
  invoiceCounters?: InvoiceCounterState;
  invoiceNumberOverride?: string;
  offlinePendingSync?: boolean;
  saleIdOverride?: string;
}

export function applySaleAdd(
  inventory: InventoryItem[],
  sales: SalesRecord[],
  input: Omit<SalesRecord, "id" | "invoiceNumber">,
  sellerName?: string,
  options?: SaleAddOptions
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextSales: SalesRecord[];
  createdSale: SalesRecord;
  mutatedInventoryItems: InventoryItem[];
  nextInvoiceCounters: InvoiceCounterState;
}> {
  const customerName = normalizeDisplayText(input.customerName);
  const saleDate = normalizeDisplayText(input.saleDate);
  if (!customerName) {
    return { ok: false, error: "Customer name is required." };
  }
  if (!saleDate || !/^\d{4}-\d{2}-\d{2}$/.test(saleDate)) {
    return { ok: false, error: "A valid sale date (YYYY-MM-DD) is required." };
  }

  const lines = getSaleLines(input);
  const deductionResult = validateAndApplySaleDeduction(inventory, lines);
  if (!deductionResult.ok || !deductionResult.data) {
    return { ok: false, error: deductionResult.error };
  }

  const subtotal = roundCurrency(
    lines.reduce((sum, item) => sum + roundCurrency(item.quantity * item.sellingPrice), 0)
  );

  const rawDiscount = input.discountAmount !== undefined ? input.discountAmount : 0;
  if (typeof rawDiscount !== "number" || !Number.isFinite(rawDiscount) || rawDiscount < 0) {
    return { ok: false, error: "Discount amount must be 0 or more." };
  }
  const discountAmount = roundCurrency(rawDiscount);
  if (discountAmount > subtotal) {
    return {
      ok: false,
      error: `Discount (Rs.${discountAmount}) cannot exceed invoice subtotal (Rs.${subtotal}).`,
    };
  }

  const totalSaleValue = roundCurrency(subtotal - discountAmount);

  const rawReceived =
    input.amountReceived !== undefined ? input.amountReceived : totalSaleValue;
  if (typeof rawReceived !== "number" || !Number.isFinite(rawReceived) || rawReceived < 0) {
    return { ok: false, error: "Amount received must be 0 or more." };
  }
  const amountReceived = roundCurrency(rawReceived);
  if (amountReceived > totalSaleValue) {
    return {
      ok: false,
      error: `Amount received (Rs.${amountReceived}) cannot exceed net payable total (Rs.${totalSaleValue}).`,
    };
  }

  const balanceDue = roundCurrency(Math.max(0, totalSaleValue - amountReceived));
  const paymentStatus: PaymentStatus =
    balanceDue <= 0 ? "Paid" : amountReceived > 0 ? "Partial" : "Unpaid";
  const paymentMode = normalizeDisplayText(input.paymentMode) || "Cash";

  let invoiceNumber =
    options?.invoiceNumberOverride && normalizeDisplayText(options.invoiceNumberOverride)
      ? normalizeDisplayText(options.invoiceNumberOverride)
      : generateNextInvoiceNumber(sales, saleDate, options?.invoiceCounters);

  // Defensive uniqueness check so duplicate invoice numbers cannot silently be created
  const existingInvNumbers = new Set(sales.map((s) => s.invoiceNumber));
  if (existingInvNumbers.has(invoiceNumber)) {
    let workingCounters = advanceInvoiceCounters(options?.invoiceCounters, invoiceNumber);
    while (existingInvNumbers.has(invoiceNumber)) {
      invoiceNumber = generateNextInvoiceNumber(sales, saleDate, workingCounters);
      workingCounters = advanceInvoiceCounters(workingCounters, invoiceNumber);
    }
  }

  const nextInvoiceCounters = advanceInvoiceCounters(options?.invoiceCounters, invoiceNumber);
  const nowIso = new Date().toISOString();

  const createdSale: SalesRecord = {
    ...input,
    id: options?.saleIdOverride || generateId("sal"),
    invoiceNumber,
    saleDate,
    customerName,
    status: "active",
    subtotal,
    discountAmount,
    totalSaleValue,
    amountReceived,
    balanceDue,
    paymentStatus,
    paymentMode,
    paymentVerified: true,
    stockRestored: false,
    offlinePendingSync: Boolean(options?.offlinePendingSync),
    createdAt: input.createdAt || nowIso,
    updatedAt: nowIso,
  };
  if (sellerName && !createdSale.sellerName) {
    createdSale.sellerName = sellerName;
  }

  return {
    ok: true,
    data: {
      nextInventory: deductionResult.data.nextInventory,
      nextSales: [...sales, createdSale],
      createdSale,
      mutatedInventoryItems: deductionResult.data.mutatedItems,
      nextInvoiceCounters,
    },
  };
}

export function applySaleCancel(
  inventory: InventoryItem[],
  sales: SalesRecord[],
  saleId: string,
  options?: { cancelledBy?: string; reason?: string }
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextSales: SalesRecord[];
  cancelledSale: SalesRecord;
  mutatedInventoryItems: InventoryItem[];
}> {
  const saleToCancel = sales.find((s) => s.id === saleId);
  if (!saleToCancel) {
    return { ok: false, error: `Sale record "${saleId}" was not found.` };
  }

  if (saleToCancel.status === "cancelled" || saleToCancel.stockRestored === true) {
    return {
      ok: false,
      error: `Invoice ${saleToCancel.invoiceNumber} is already cancelled and its stock has already been restored.`,
    };
  }

  const lines = getSaleLines(saleToCancel);
  const demands = aggregateSaleDemand(lines);

  const nextInventory = inventory.map((item) => ({ ...item }));
  const mutatedMap = new Map<string, InventoryItem>();

  for (const demand of demands) {
    const idx = findMatchingInventoryIndex(nextInventory, {
      plantName: demand.plantName,
      variety: demand.variety,
      plantSize: demand.size,
    });
    if (idx !== -1 && demand.totalQuantity > 0) {
      nextInventory[idx] = {
        ...nextInventory[idx],
        quantityAvailable: nextInventory[idx].quantityAvailable + demand.totalQuantity,
      };
      mutatedMap.set(nextInventory[idx].id, nextInventory[idx]);
    }
  }

  const nowIso = new Date().toISOString();
  const cancelledSale: SalesRecord = {
    ...saleToCancel,
    status: "cancelled",
    stockRestored: true,
    cancelledAt: nowIso,
    cancelledBy: normalizeDisplayText(options?.cancelledBy) || "Operator",
    cancellationReason: normalizeDisplayText(options?.reason) || "Cancelled invoice",
    updatedAt: nowIso,
  };

  return {
    ok: true,
    data: {
      nextInventory,
      nextSales: sales.map((s) => (s.id === saleId ? cancelledSale : s)),
      cancelledSale,
      mutatedInventoryItems: Array.from(mutatedMap.values()),
    },
  };
}

export function applySaleDelete(
  inventory: InventoryItem[],
  sales: SalesRecord[],
  saleId: string,
  counters?: InvoiceCounterState
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextSales: SalesRecord[];
  deletedSale: SalesRecord;
  mutatedInventoryItems: InventoryItem[];
  nextInvoiceCounters: InvoiceCounterState;
}> {
  const saleToDelete = sales.find((s) => s.id === saleId);
  if (!saleToDelete) {
    return { ok: false, error: `Sale record "${saleId}" was not found.` };
  }

  const alreadyRestored = saleToDelete.status === "cancelled" || saleToDelete.stockRestored === true;
  const nextInventory = inventory.map((item) => ({ ...item }));
  const mutatedMap = new Map<string, InventoryItem>();

  if (!alreadyRestored) {
    const lines = getSaleLines(saleToDelete);
    const demands = aggregateSaleDemand(lines);
    for (const demand of demands) {
      const idx = findMatchingInventoryIndex(nextInventory, {
        plantName: demand.plantName,
        variety: demand.variety,
        plantSize: demand.size,
      });
      if (idx !== -1 && demand.totalQuantity > 0) {
        nextInventory[idx] = {
          ...nextInventory[idx],
          quantityAvailable: nextInventory[idx].quantityAvailable + demand.totalQuantity,
        };
        mutatedMap.set(nextInventory[idx].id, nextInventory[idx]);
      }
    }
  }

  // Always preserve sequence floor in counters even if a sale record is hard-deleted
  const nextInvoiceCounters = advanceInvoiceCounters(counters, saleToDelete.invoiceNumber);

  return {
    ok: true,
    data: {
      nextInventory,
      nextSales: sales.filter((s) => s.id !== saleId),
      deletedSale: saleToDelete,
      mutatedInventoryItems: Array.from(mutatedMap.values()),
      nextInvoiceCounters,
    },
  };
}

export function applySaleUpdate(
  inventory: InventoryItem[],
  sales: SalesRecord[],
  updatedSale: SalesRecord
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextSales: SalesRecord[];
  updatedSale: SalesRecord;
  mutatedInventoryItems: InventoryItem[];
}> {
  const oldSale = sales.find((s) => s.id === updatedSale.id);
  if (!oldSale) {
    return { ok: false, error: `Sale record "${updatedSale.id}" was not found.` };
  }

  if (oldSale.status === "cancelled") {
    return {
      ok: false,
      error: `Invoice ${oldSale.invoiceNumber} is cancelled and cannot be edited.`,
    };
  }

  const customerName = normalizeDisplayText(updatedSale.customerName);
  const saleDate = normalizeDisplayText(updatedSale.saleDate);
  if (!customerName) {
    return { ok: false, error: "Customer name is required." };
  }
  if (!saleDate || !/^\d{4}-\d{2}-\d{2}$/.test(saleDate)) {
    return { ok: false, error: "A valid sale date (YYYY-MM-DD) is required." };
  }

  // Step 1: Virtually restore old sale quantities into a working inventory snapshot
  const restoreRes = applySaleDelete(inventory, sales, oldSale.id);
  if (!restoreRes.ok || !restoreRes.data) {
    return { ok: false, error: restoreRes.error };
  }

  // Step 2: Validate and apply updated sale quantities on the restored working inventory
  const newLines = getSaleLines(updatedSale);
  const deductRes = validateAndApplySaleDeduction(
    restoreRes.data.nextInventory,
    newLines
  );
  if (!deductRes.ok || !deductRes.data) {
    return { ok: false, error: deductRes.error };
  }

  const subtotal = roundCurrency(
    newLines.reduce((sum, item) => sum + roundCurrency(item.quantity * item.sellingPrice), 0)
  );

  const rawDiscount =
    updatedSale.discountAmount !== undefined
      ? updatedSale.discountAmount
      : oldSale.discountAmount ?? 0;
  if (typeof rawDiscount !== "number" || !Number.isFinite(rawDiscount) || rawDiscount < 0) {
    return { ok: false, error: "Discount amount must be 0 or more." };
  }
  const discountAmount = roundCurrency(rawDiscount);
  if (discountAmount > subtotal) {
    return {
      ok: false,
      error: `Discount (Rs.${discountAmount}) cannot exceed updated subtotal (Rs.${subtotal}).`,
    };
  }

  const totalSaleValue = roundCurrency(subtotal - discountAmount);

  const rawReceived =
    updatedSale.amountReceived !== undefined
      ? updatedSale.amountReceived
      : oldSale.paymentVerified && oldSale.amountReceived !== undefined
      ? Math.min(oldSale.amountReceived, totalSaleValue)
      : totalSaleValue;

  if (typeof rawReceived !== "number" || !Number.isFinite(rawReceived) || rawReceived < 0) {
    return { ok: false, error: "Amount received must be 0 or more." };
  }
  const amountReceived = roundCurrency(rawReceived);
  if (amountReceived > totalSaleValue) {
    return {
      ok: false,
      error: `Amount received (Rs.${amountReceived}) cannot exceed updated net payable total (Rs.${totalSaleValue}).`,
    };
  }

  const balanceDue = roundCurrency(Math.max(0, totalSaleValue - amountReceived));
  const paymentStatus: PaymentStatus =
    balanceDue <= 0 ? "Paid" : amountReceived > 0 ? "Partial" : "Unpaid";
  const paymentMode =
    normalizeDisplayText(updatedSale.paymentMode) || oldSale.paymentMode || "Cash";

  const finalSale: SalesRecord = {
    ...oldSale,
    ...updatedSale,
    id: oldSale.id,
    invoiceNumber: oldSale.invoiceNumber || updatedSale.invoiceNumber,
    saleDate,
    customerName,
    status: "active",
    stockRestored: false,
    subtotal,
    discountAmount,
    totalSaleValue,
    amountReceived,
    balanceDue,
    paymentStatus,
    paymentMode,
    paymentVerified: true,
    updatedAt: new Date().toISOString(),
  };

  // Merge all touched inventory item IDs (restored + deducted)
  const mutatedMap = new Map<string, InventoryItem>();
  for (const m of restoreRes.data.mutatedInventoryItems) {
    const latest = deductRes.data.nextInventory.find((i) => i.id === m.id);
    if (latest) mutatedMap.set(latest.id, latest);
  }
  for (const m of deductRes.data.mutatedItems) {
    mutatedMap.set(m.id, m);
  }

  return {
    ok: true,
    data: {
      nextInventory: deductRes.data.nextInventory,
      nextSales: sales.map((s) => (s.id === finalSale.id ? finalSale : s)),
      updatedSale: finalSale,
      mutatedInventoryItems: Array.from(mutatedMap.values()),
    },
  };
}

// ============================================================================
// PURCHASE ADD, EDIT (STEP 5), DELETE (STEP 6)
// ============================================================================

export function applyPurchaseAdd(
  inventory: InventoryItem[],
  purchases: PurchaseRecord[],
  expenses: ExpenseRecord[],
  record: Omit<PurchaseRecord, "id">,
  targetSellingPriceForNew: number
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextPurchases: PurchaseRecord[];
  nextExpenses: ExpenseRecord[];
  createdPurchase: PurchaseRecord;
  createdExpense: ExpenseRecord;
  mutatedInventoryItem: InventoryItem;
}> {
  const purchaseDate = normalizeDisplayText(record.purchaseDate);
  const supplierName = normalizeDisplayText(record.supplierName);
  const plantName = normalizeDisplayText(record.plantName);
  const variety = normalizeDisplayText(record.variety);
  const plantSize = normalizeDisplayText(record.plantSize);

  if (!purchaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
    return { ok: false, error: "A valid purchase date (YYYY-MM-DD) is required." };
  }
  if (!supplierName) {
    return { ok: false, error: "Supplier name is required." };
  }
  if (!plantName) {
    return { ok: false, error: "Plant name is required." };
  }
  if (!plantSize) {
    return { ok: false, error: "Plant size is required." };
  }
  if (!isPositiveInteger(record.quantityPurchased)) {
    return {
      ok: false,
      error: "Quantity purchased must be a whole number of 1 or more.",
    };
  }
  if (typeof record.costPerUnit !== "number" || !Number.isFinite(record.costPerUnit) || record.costPerUnit <= 0) {
    return { ok: false, error: "Cost per unit must be greater than 0." };
  }

  const totalPurchaseCost = roundCurrency(
    typeof record.totalPurchaseCost === "number" &&
      Number.isFinite(record.totalPurchaseCost) &&
      record.totalPurchaseCost >= 0
      ? record.totalPurchaseCost
      : record.quantityPurchased * record.costPerUnit
  );

  const rawPaid =
    record.amountPaid !== undefined ? record.amountPaid : totalPurchaseCost;
  if (typeof rawPaid !== "number" || !Number.isFinite(rawPaid) || rawPaid < 0) {
    return { ok: false, error: "Amount paid to supplier must be 0 or more." };
  }
  const amountPaid = roundCurrency(rawPaid);
  if (amountPaid > totalPurchaseCost) {
    return {
      ok: false,
      error: `Amount paid (Rs.${amountPaid}) cannot exceed total purchase cost (Rs.${totalPurchaseCost}).`,
    };
  }

  const balancePayable = roundCurrency(Math.max(0, totalPurchaseCost - amountPaid));
  const paymentStatus: PaymentStatus =
    balancePayable <= 0 ? "Paid" : amountPaid > 0 ? "Partial" : "Unpaid";
  const paymentMode = normalizeDisplayText(record.paymentMode) || "Other";
  const nowIso = new Date().toISOString();

  const newPurchase: PurchaseRecord = {
    id: generateId("pur"),
    purchaseDate,
    supplierName,
    plantName,
    plantSize,
    quantityPurchased: record.quantityPurchased,
    costPerUnit: roundCurrency(record.costPerUnit),
    totalPurchaseCost,
    amountPaid,
    balancePayable,
    paymentStatus,
    paymentMode,
    paymentVerified: true,
    updatedAt: nowIso,
  };
  if (variety) {
    newPurchase.variety = variety;
  }

  const createdExpense: ExpenseRecord = {
    id: `exp-${newPurchase.id}`,
    date: purchaseDate,
    category: "Stock Purchase",
    subcategory: "Procurement",
    description: `Stock Purchase: ${newPurchase.quantityPurchased}x ${formatPlantLabel(
      plantName,
      variety,
      plantSize
    )}`,
    amount: newPurchase.totalPurchaseCost,
    paymentMode,
    paidTo: supplierName,
    linkedPurchaseId: newPurchase.id,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const matchIdx = findMatchingInventoryIndex(inventory, {
    plantName,
    variety,
    plantSize,
  });

  const nextInventory = inventory.map((item) => ({ ...item }));
  let mutatedInventoryItem: InventoryItem;

  if (matchIdx !== -1) {
    mutatedInventoryItem = {
      ...nextInventory[matchIdx],
      quantityAvailable:
        nextInventory[matchIdx].quantityAvailable + newPurchase.quantityPurchased,
    };
    nextInventory[matchIdx] = mutatedInventoryItem;
  } else {
    const sellingPrice =
      isNonNegativeFinite(targetSellingPriceForNew)
        ? targetSellingPriceForNew
        : Math.round(newPurchase.costPerUnit * 1.5);

    mutatedInventoryItem = {
      id: generateId("inv-p"),
      plantName,
      plantSize,
      quantityAvailable: newPurchase.quantityPurchased,
      sellingPrice,
    };
    if (variety) {
      mutatedInventoryItem.variety = variety;
    }
    nextInventory.push(mutatedInventoryItem);
  }

  return {
    ok: true,
    data: {
      nextInventory,
      nextPurchases: [...purchases, newPurchase],
      nextExpenses: [...expenses, createdExpense],
      createdPurchase: newPurchase,
      createdExpense,
      mutatedInventoryItem,
    },
  };
}

export function applyPurchaseUpdate(
  inventory: InventoryItem[],
  purchases: PurchaseRecord[],
  expenses: ExpenseRecord[],
  updatedInput: PurchaseRecord,
  targetSellingPriceForNewTarget?: number
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextPurchases: PurchaseRecord[];
  nextExpenses: ExpenseRecord[];
  updatedPurchase: PurchaseRecord;
  updatedExpense: ExpenseRecord;
  mutatedInventoryItems: InventoryItem[];
}> {
  const oldPurchase = purchases.find((p) => p.id === updatedInput.id);
  if (!oldPurchase) {
    return { ok: false, error: `Purchase record "${updatedInput.id}" was not found.` };
  }

  const purchaseDate = normalizeDisplayText(updatedInput.purchaseDate);
  const supplierName = normalizeDisplayText(updatedInput.supplierName);
  const plantName = normalizeDisplayText(updatedInput.plantName);
  const variety = normalizeDisplayText(updatedInput.variety);
  const plantSize = normalizeDisplayText(updatedInput.plantSize);

  if (!purchaseDate || !/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
    return { ok: false, error: "A valid purchase date (YYYY-MM-DD) is required." };
  }
  if (!supplierName) {
    return { ok: false, error: "Supplier name is required." };
  }
  if (!plantName) {
    return { ok: false, error: "Plant name is required." };
  }
  if (!plantSize) {
    return { ok: false, error: "Plant size is required." };
  }
  if (!isPositiveInteger(updatedInput.quantityPurchased)) {
    return {
      ok: false,
      error: "Quantity purchased must be a whole number of 1 or more.",
    };
  }
  if (
    typeof updatedInput.costPerUnit !== "number" ||
    !Number.isFinite(updatedInput.costPerUnit) ||
    updatedInput.costPerUnit <= 0
  ) {
    return { ok: false, error: "Cost per unit must be greater than 0." };
  }

  const totalPurchaseCost = roundCurrency(
    updatedInput.quantityPurchased * updatedInput.costPerUnit
  );

  const rawPaid =
    updatedInput.amountPaid !== undefined
      ? updatedInput.amountPaid
      : oldPurchase.paymentVerified && oldPurchase.amountPaid !== undefined
      ? Math.min(oldPurchase.amountPaid, totalPurchaseCost)
      : totalPurchaseCost;

  if (typeof rawPaid !== "number" || !Number.isFinite(rawPaid) || rawPaid < 0) {
    return { ok: false, error: "Amount paid to supplier must be 0 or more." };
  }
  const amountPaid = roundCurrency(rawPaid);
  if (amountPaid > totalPurchaseCost) {
    return {
      ok: false,
      error: `Amount paid (Rs.${amountPaid}) cannot exceed total purchase cost (Rs.${totalPurchaseCost}).`,
    };
  }

  const balancePayable = roundCurrency(Math.max(0, totalPurchaseCost - amountPaid));
  const paymentStatus: PaymentStatus =
    balancePayable <= 0 ? "Paid" : amountPaid > 0 ? "Partial" : "Unpaid";
  const paymentMode =
    normalizeDisplayText(updatedInput.paymentMode) || oldPurchase.paymentMode || "Other";

  const oldKey = getCanonicalPlantKey(
    oldPurchase.plantName,
    oldPurchase.variety,
    oldPurchase.plantSize
  );
  const newKey = getCanonicalPlantKey(plantName, variety, plantSize);

  const oldInvIdx = findMatchingInventoryIndex(inventory, {
    plantName: oldPurchase.plantName,
    variety: oldPurchase.variety,
    plantSize: oldPurchase.plantSize,
  });

  if (oldInvIdx === -1) {
    return {
      ok: false,
      error: `Cannot edit purchase "${oldPurchase.id}": original inventory record for ${formatPlantLabel(
        oldPurchase.plantName,
        oldPurchase.variety,
        oldPurchase.plantSize
      )} could not be located to reverse its stock contribution.`,
    };
  }

  const nextInventory = inventory.map((item) => ({ ...item }));
  const mutatedMap = new Map<string, InventoryItem>();

  if (oldKey === newKey) {
    // Reversing old contribution and applying corrected contribution on the same item
    const currentStock = nextInventory[oldInvIdx].quantityAvailable;
    const resultingStock =
      currentStock - oldPurchase.quantityPurchased + updatedInput.quantityPurchased;

    if (resultingStock < 0) {
      const shortage = Math.abs(resultingStock);
      const alreadyUsed = oldPurchase.quantityPurchased - currentStock;
      return {
        ok: false,
        error: `Cannot reduce purchase quantity from ${oldPurchase.quantityPurchased} to ${updatedInput.quantityPurchased} for ${formatPlantLabel(
          oldPurchase.plantName,
          oldPurchase.variety,
          oldPurchase.plantSize
        )}: ${Math.max(
          0,
          alreadyUsed
        )} units have already been sold or adjusted (only ${currentStock} remain in stock, short by ${shortage} units).`,
      };
    }

    nextInventory[oldInvIdx] = {
      ...nextInventory[oldInvIdx],
      quantityAvailable: resultingStock,
    };
    mutatedMap.set(nextInventory[oldInvIdx].id, nextInventory[oldInvIdx]);
  } else {
    // Plant name, variety, or size changed: must safely reverse full original qty from old inventory first
    const oldCurrentStock = nextInventory[oldInvIdx].quantityAvailable;
    if (oldCurrentStock < oldPurchase.quantityPurchased) {
      const alreadyUsed = oldPurchase.quantityPurchased - oldCurrentStock;
      return {
        ok: false,
        error: `Cannot change plant or size on this purchase: ${oldPurchase.quantityPurchased} units of ${formatPlantLabel(
          oldPurchase.plantName,
          oldPurchase.variety,
          oldPurchase.plantSize
        )} were originally added, but only ${oldCurrentStock} units remain in stock (${alreadyUsed} units already sold or adjusted).`,
      };
    }

    nextInventory[oldInvIdx] = {
      ...nextInventory[oldInvIdx],
      quantityAvailable: oldCurrentStock - oldPurchase.quantityPurchased,
    };
    mutatedMap.set(nextInventory[oldInvIdx].id, nextInventory[oldInvIdx]);

    const newInvIdx = findMatchingInventoryIndex(nextInventory, {
      plantName,
      variety,
      plantSize,
    });

    if (newInvIdx !== -1) {
      nextInventory[newInvIdx] = {
        ...nextInventory[newInvIdx],
        quantityAvailable:
          nextInventory[newInvIdx].quantityAvailable + updatedInput.quantityPurchased,
      };
      mutatedMap.set(nextInventory[newInvIdx].id, nextInventory[newInvIdx]);
    } else {
      const newInv: InventoryItem = {
        id: generateId("inv-p"),
        plantName,
        plantSize,
        quantityAvailable: updatedInput.quantityPurchased,
        sellingPrice: isNonNegativeFinite(targetSellingPriceForNewTarget)
          ? targetSellingPriceForNewTarget
          : Math.round(updatedInput.costPerUnit * 1.5),
      };
      if (variety) {
        newInv.variety = variety;
      }
      nextInventory.push(newInv);
      mutatedMap.set(newInv.id, newInv);
    }
  }

  const nowIso = new Date().toISOString();
  const updatedPurchase: PurchaseRecord = {
    id: oldPurchase.id,
    purchaseDate,
    supplierName,
    plantName,
    plantSize,
    quantityPurchased: updatedInput.quantityPurchased,
    costPerUnit: roundCurrency(updatedInput.costPerUnit),
    totalPurchaseCost,
    amountPaid,
    balancePayable,
    paymentStatus,
    paymentMode,
    paymentVerified: true,
    updatedAt: nowIso,
  };
  if (variety) {
    updatedPurchase.variety = variety;
  }

  const associatedExpenseId = `exp-${oldPurchase.id}`;
  const existingExpense = expenses.find((e) => e.id === associatedExpenseId);

  const updatedExpense: ExpenseRecord = existingExpense
    ? {
        ...existingExpense,
        date: purchaseDate,
        description: `Stock Purchase: ${updatedPurchase.quantityPurchased}x ${formatPlantLabel(
          plantName,
          variety,
          plantSize
        )}`,
        amount: totalPurchaseCost,
        paymentMode,
        paidTo: supplierName,
        linkedPurchaseId: oldPurchase.id,
        updatedAt: nowIso,
      }
    : {
        id: associatedExpenseId,
        date: purchaseDate,
        category: "Stock Purchase",
        subcategory: "Procurement",
        description: `Stock Purchase: ${updatedPurchase.quantityPurchased}x ${formatPlantLabel(
          plantName,
          variety,
          plantSize
        )}`,
        amount: totalPurchaseCost,
        paymentMode,
        paidTo: supplierName,
        linkedPurchaseId: oldPurchase.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

  const nextExpenses = existingExpense
    ? expenses.map((e) => (e.id === associatedExpenseId ? updatedExpense : e))
    : [...expenses, updatedExpense];

  const nextPurchases = purchases.map((p) =>
    p.id === oldPurchase.id ? updatedPurchase : p
  );

  return {
    ok: true,
    data: {
      nextInventory,
      nextPurchases,
      nextExpenses,
      updatedPurchase,
      updatedExpense,
      mutatedInventoryItems: Array.from(mutatedMap.values()),
    },
  };
}

export function applyPurchaseDelete(
  inventory: InventoryItem[],
  purchases: PurchaseRecord[],
  expenses: ExpenseRecord[],
  purchaseId: string
): InventoryOperationResult<{
  nextInventory: InventoryItem[];
  nextPurchases: PurchaseRecord[];
  nextExpenses: ExpenseRecord[];
  deletedPurchase: PurchaseRecord;
  deletedExpenseId: string;
  mutatedInventoryItem: InventoryItem;
}> {
  const purchaseToDelete = purchases.find((p) => p.id === purchaseId);
  if (!purchaseToDelete) {
    return { ok: false, error: `Purchase record "${purchaseId}" was not found.` };
  }

  const invIdx = findMatchingInventoryIndex(inventory, {
    plantName: purchaseToDelete.plantName,
    variety: purchaseToDelete.variety,
    plantSize: purchaseToDelete.plantSize,
  });

  if (invIdx === -1) {
    return {
      ok: false,
      error: `Unsafe purchase deletion blocked: inventory record for ${formatPlantLabel(
        purchaseToDelete.plantName,
        purchaseToDelete.variety,
        purchaseToDelete.plantSize
      )} does not exist, so its ${purchaseToDelete.quantityPurchased}-unit stock contribution cannot be verified or reversed.`,
    };
  }

  const currentStock = inventory[invIdx].quantityAvailable;
  if (currentStock < purchaseToDelete.quantityPurchased) {
    const soldOrConsumed = purchaseToDelete.quantityPurchased - currentStock;
    return {
      ok: false,
      error: `Unsafe deletion blocked: purchase added ${purchaseToDelete.quantityPurchased} units of ${formatPlantLabel(
        purchaseToDelete.plantName,
        purchaseToDelete.variety,
        purchaseToDelete.plantSize
      )}, but only ${currentStock} units remain in inventory because ${soldOrConsumed} units have already been sold or adjusted. Historical transaction records remain intact.`,
    };
  }

  const mutatedInventoryItem: InventoryItem = {
    ...inventory[invIdx],
    quantityAvailable: currentStock - purchaseToDelete.quantityPurchased,
  };

  const nextInventory = inventory.map((item, idx) =>
    idx === invIdx ? mutatedInventoryItem : item
  );
  const deletedExpenseId = `exp-${purchaseId}`;

  return {
    ok: true,
    data: {
      nextInventory,
      nextPurchases: purchases.filter((p) => p.id !== purchaseId),
      nextExpenses: expenses.filter((e) => e.id !== deletedExpenseId),
      deletedPurchase: purchaseToDelete,
      deletedExpenseId,
      mutatedInventoryItem,
    },
  };
}
