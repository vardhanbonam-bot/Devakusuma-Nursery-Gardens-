import {
  InventoryItem,
  PurchaseRecord,
  SalesRecord,
  ExpenseRecord,
  StockAdjustmentRecord,
  PaymentStatus,
  SaleLineItem,
} from "../types";

// ============================================================================
// CURRENCY & LOCAL DATE UTILITIES (NO UTC SHIFT BUGS)
// ============================================================================

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Returns YYYY-MM-DD in the user's LOCAL calendar timezone.
 * Avoids `new Date().toISOString().split("T")[0]` UTC day-shift bugs.
 */
export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Parses YYYY-MM-DD cleanly into a local Date at midnight without UTC offset drift.
 */
export function parseLocalDate(dateStr: string): Date {
  if (!dateStr) return new Date(NaN);
  const match = dateStr.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    return new Date(year, month, day, 0, 0, 0, 0);
  }
  const fallback = new Date(dateStr);
  if (Number.isNaN(fallback.getTime())) return fallback;
  return new Date(fallback.getFullYear(), fallback.getMonth(), fallback.getDate(), 0, 0, 0, 0);
}

export function isSameLocalDay(dateStr: string, targetDateStr: string): boolean {
  if (!dateStr || !targetDateStr) return false;
  const d = parseLocalDate(dateStr);
  const t = parseLocalDate(targetDateStr);
  if (Number.isNaN(d.getTime()) || Number.isNaN(t.getTime())) return false;
  return (
    d.getFullYear() === t.getFullYear() &&
    d.getMonth() === t.getMonth() &&
    d.getDate() === t.getDate()
  );
}

export function isWithinLocalRollingDays(
  dateStr: string,
  targetDateStr: string,
  daysBack: number = 7
): boolean {
  const d = parseLocalDate(dateStr);
  const end = parseLocalDate(targetDateStr);
  if (Number.isNaN(d.getTime()) || Number.isNaN(end.getTime())) return false;
  const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - daysBack, 0, 0, 0, 0);
  return d.getTime() >= start.getTime() && d.getTime() <= end.getTime();
}

export function isSameLocalMonth(dateStr: string, targetDateStr: string): boolean {
  const d = parseLocalDate(dateStr);
  const t = parseLocalDate(targetDateStr);
  if (Number.isNaN(d.getTime()) || Number.isNaN(t.getTime())) return false;
  return d.getFullYear() === t.getFullYear() && d.getMonth() === t.getMonth();
}

export function isSameLocalYear(dateStr: string, targetDateStr: string): boolean {
  const d = parseLocalDate(dateStr);
  const t = parseLocalDate(targetDateStr);
  if (Number.isNaN(d.getTime()) || Number.isNaN(t.getTime())) return false;
  return d.getFullYear() === t.getFullYear();
}

// ============================================================================
// CANONICAL PLANT KEY HELPERS (KEPT SELF-CONTAINED & SYNCED WITH INVENTORY ENGINE)
// ============================================================================

function canonicalKey(plantName: string, variety?: string, plantSize?: string): string {
  const n = (plantName ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const v = (variety ?? "").trim().replace(/\s+/g, " ").toLowerCase();
  const s = (plantSize || "General").trim().toLowerCase().replace(/\s+/g, "");
  return `${n}::${v}::${s}`;
}

function getLinesForSale(sale: SalesRecord): SaleLineItem[] {
  if (sale.items && sale.items.length > 0) {
    return sale.items;
  }
  if (sale.plantName) {
    const qty = Number(sale.quantitySold ?? 0);
    const price = Number(sale.sellingPrice ?? 0);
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
// PURCHASE <-> EXPENSE LINK CLASSIFICATION (ANTI DOUBLE-COUNTING)
// ============================================================================

export function isLinkedPurchaseExpense(
  expense: ExpenseRecord,
  purchases?: PurchaseRecord[]
): boolean {
  if (!expense) return false;
  if (expense.linkedPurchaseId && expense.linkedPurchaseId.trim().length > 0) {
    return true;
  }
  if (typeof expense.id === "string" && expense.id.startsWith("exp-pur-")) {
    return true;
  }
  if (purchases && purchases.length > 0) {
    const linkedIds = new Set(purchases.map((p) => `exp-${p.id}`));
    if (linkedIds.has(expense.id)) return true;
  }
  if (
    expense.category === "Stock Purchase" &&
    expense.subcategory === "Procurement" &&
    typeof expense.description === "string" &&
    expense.description.startsWith("Stock Purchase:")
  ) {
    return true;
  }
  return false;
}

export function getOperationalExpenses(
  expenses: ExpenseRecord[],
  purchases?: PurchaseRecord[]
): ExpenseRecord[] {
  return expenses.filter((e) => !isLinkedPurchaseExpense(e, purchases));
}

export function getLinkedPurchaseExpenses(
  expenses: ExpenseRecord[],
  purchases?: PurchaseRecord[]
): ExpenseRecord[] {
  return expenses.filter((e) => isLinkedPurchaseExpense(e, purchases));
}

// ============================================================================
// HISTORICAL PAYMENT COMPATIBILITY & BREAKDOWNS
// ============================================================================

export interface PaymentBreakdown {
  totalAmount: number;
  subtotal: number;
  discountAmount: number;
  amountSettled: number;
  verifiedSettled: number;
  assumedLegacySettled: number;
  balanceRemaining: number;
  paymentStatus: PaymentStatus;
  paymentVerified: boolean;
}

export function isSaleActive(sale: SalesRecord): boolean {
  return sale.status !== "cancelled";
}

export function computeSaleSubtotalFromLines(sale: SalesRecord): number {
  const lines = getLinesForSale(sale);
  if (lines.length === 0) {
    return roundCurrency(Number(sale.totalSaleValue || 0));
  }
  const sum = lines.reduce(
    (acc, line) => acc + roundCurrency(Number(line.quantity || 0) * Number(line.sellingPrice || 0)),
    0
  );
  return roundCurrency(sum);
}

export function getSaleFinancialBreakdown(sale: SalesRecord): PaymentBreakdown {
  if (!isSaleActive(sale)) {
    return {
      totalAmount: 0,
      subtotal: 0,
      discountAmount: 0,
      amountSettled: 0,
      verifiedSettled: 0,
      assumedLegacySettled: 0,
      balanceRemaining: 0,
      paymentStatus: "Paid",
      paymentVerified: sale.paymentVerified === true,
    };
  }

  const lineSubtotal = computeSaleSubtotalFromLines(sale);
  const rawTotal = roundCurrency(Number(sale.totalSaleValue || 0));
  const subtotal =
    typeof sale.subtotal === "number" && Number.isFinite(sale.subtotal) && sale.subtotal >= 0
      ? roundCurrency(sale.subtotal)
      : Math.max(lineSubtotal, rawTotal);

  const discountAmount =
    typeof sale.discountAmount === "number" && Number.isFinite(sale.discountAmount) && sale.discountAmount >= 0
      ? roundCurrency(Math.min(sale.discountAmount, subtotal))
      : roundCurrency(Math.max(0, subtotal - rawTotal));

  const totalAmount = rawTotal;

  const hasExplicitPaymentInfo =
    sale.paymentVerified === true ||
    typeof sale.amountReceived === "number" ||
    typeof sale.balanceDue === "number";

  if (hasExplicitPaymentInfo) {
    const rawReceived =
      typeof sale.amountReceived === "number" && Number.isFinite(sale.amountReceived)
        ? roundCurrency(Math.min(Math.max(0, sale.amountReceived), totalAmount))
        : typeof sale.balanceDue === "number" && Number.isFinite(sale.balanceDue)
        ? roundCurrency(Math.max(0, totalAmount - sale.balanceDue))
        : totalAmount;

    const balanceRemaining = roundCurrency(Math.max(0, totalAmount - rawReceived));
    const paymentStatus: PaymentStatus =
      balanceRemaining <= 0 ? "Paid" : rawReceived > 0 ? "Partial" : "Unpaid";
    const isVerified = sale.paymentVerified !== false;

    return {
      totalAmount,
      subtotal,
      discountAmount,
      amountSettled: rawReceived,
      verifiedSettled: isVerified ? rawReceived : 0,
      assumedLegacySettled: isVerified ? 0 : rawReceived,
      balanceRemaining,
      paymentStatus,
      paymentVerified: isVerified,
    };
  }

  // Legacy historical record without payment tracking: explicitly classify as assumed settled default (not verified)
  return {
    totalAmount,
    subtotal,
    discountAmount,
    amountSettled: totalAmount,
    verifiedSettled: 0,
    assumedLegacySettled: totalAmount,
    balanceRemaining: 0,
    paymentStatus: "Paid",
    paymentVerified: false,
  };
}

export function getPurchaseFinancialBreakdown(purchase: PurchaseRecord): PaymentBreakdown {
  const totalAmount = roundCurrency(Number(purchase.totalPurchaseCost || 0));

  const hasExplicitPaymentInfo =
    purchase.paymentVerified === true ||
    typeof purchase.amountPaid === "number" ||
    typeof purchase.balancePayable === "number";

  if (hasExplicitPaymentInfo) {
    const rawPaid =
      typeof purchase.amountPaid === "number" && Number.isFinite(purchase.amountPaid)
        ? roundCurrency(Math.min(Math.max(0, purchase.amountPaid), totalAmount))
        : typeof purchase.balancePayable === "number" && Number.isFinite(purchase.balancePayable)
        ? roundCurrency(Math.max(0, totalAmount - purchase.balancePayable))
        : totalAmount;

    const balanceRemaining = roundCurrency(Math.max(0, totalAmount - rawPaid));
    const paymentStatus: PaymentStatus =
      balanceRemaining <= 0 ? "Paid" : rawPaid > 0 ? "Partial" : "Unpaid";
    const isVerified = purchase.paymentVerified !== false;

    return {
      totalAmount,
      subtotal: totalAmount,
      discountAmount: 0,
      amountSettled: rawPaid,
      verifiedSettled: isVerified ? rawPaid : 0,
      assumedLegacySettled: isVerified ? 0 : rawPaid,
      balanceRemaining,
      paymentStatus,
      paymentVerified: isVerified,
    };
  }

  // Legacy historical purchase without payment tracking: assumed paid default (flagged unverified)
  return {
    totalAmount,
    subtotal: totalAmount,
    discountAmount: 0,
    amountSettled: totalAmount,
    verifiedSettled: 0,
    assumedLegacySettled: totalAmount,
    balanceRemaining: 0,
    paymentStatus: "Paid",
    paymentVerified: false,
  };
}

// ============================================================================
// WEIGHTED-AVERAGE COGS & STRICT COST-COVERAGE AUDIT
// ============================================================================

export type CostCoverageStatus = "complete" | "partial" | "unavailable";

export interface MissingCostItemDetail {
  key: string;
  plantLabel: string;
  soldQty: number;
  coveredQty: number;
  uncoveredQty: number;
  impliedOpeningStock: number;
  purchasedQty: number;
  reason: string;
}

export interface CogsAssessment {
  method: "Weighted-Average Purchase Cost";
  coverageStatus: CostCoverageStatus;
  totalSoldUnits: number;
  coveredSoldUnits: number;
  uncoveredSoldUnits: number;
  coveragePercent: number;
  knownCogs: number; // COGS strictly for covered units only (0 invented cost for uncovered units)
  missingCostItems: MissingCostItemDetail[];
}

/**
 * Assesses Cost of Goods Sold across active sales using Weighted-Average Purchase Cost.
 * Strictly accounts for implied Opening Inventory and Stock Adjustments:
 *   Closing Stock = Opening Stock + Purchases - Sold + Net Adjustments
 *   => Implied Opening Stock = Closing Stock - Purchases + Sold - Net Adjustments
 *
 * Safeguard:
 * - Never invents missing unit costs.
 * - If any sold item has zero purchases, positive uncosted opening stock, or positive untracked
 *   stock additions, marks coverage as "partial" or "unavailable" and reports affected plants.
 */
export function assessCogsAndCostCoverage(params: {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  activeSales: SalesRecord[];
  allActiveSalesForSupply?: SalesRecord[];
  stockAdjustments?: StockAdjustmentRecord[];
}): CogsAssessment {
  const {
    inventory,
    purchases,
    activeSales,
    allActiveSalesForSupply = activeSales,
    stockAdjustments = [],
  } = params;

  const purchaseStatsByKey = new Map<string, { qty: number; totalCost: number; label: string }>();
  for (const p of purchases) {
    const key = canonicalKey(p.plantName, p.variety, p.plantSize);
    const prev = purchaseStatsByKey.get(key) || {
      qty: 0,
      totalCost: 0,
      label: `${p.plantName}${p.variety ? ` [${p.variety}]` : ""} (${p.plantSize})`,
    };
    prev.qty += Number(p.quantityPurchased || 0);
    prev.totalCost += Number(p.totalPurchaseCost || 0);
    purchaseStatsByKey.set(key, prev);
  }

  const closingStockByKey = new Map<string, { qty: number; label: string }>();
  for (const inv of inventory) {
    const key = canonicalKey(inv.plantName, inv.variety, inv.plantSize);
    const prev = closingStockByKey.get(key) || {
      qty: 0,
      label: `${inv.plantName}${inv.variety ? ` [${inv.variety}]` : ""} (${inv.plantSize})`,
    };
    prev.qty += Number(inv.quantityAvailable || 0);
    closingStockByKey.set(key, prev);
  }

  const netAdjByKey = new Map<string, { net: number; positiveAdditions: number }>();
  for (const adj of stockAdjustments) {
    const key = canonicalKey(adj.plantName, adj.variety, adj.plantSize);
    const prev = netAdjByKey.get(key) || { net: 0, positiveAdditions: 0 };
    const delta = Number(adj.quantityChange || 0);
    prev.net += delta;
    if (delta > 0) prev.positiveAdditions += delta;
    netAdjByKey.set(key, prev);
  }

  // Total lifetime sold per plant key to reconcile Closing Stock = Opening + Purchases - Sold + Adj
  const lifetimeSoldByKey = new Map<string, number>();
  for (const sale of allActiveSalesForSupply) {
    if (!isSaleActive(sale)) continue;
    for (const line of getLinesForSale(sale)) {
      const key = canonicalKey(line.plantName, line.variety, line.size);
      lifetimeSoldByKey.set(key, (lifetimeSoldByKey.get(key) || 0) + Number(line.quantity || 0));
    }
  }

  // Target period sold units per canonical key
  const periodSoldByKey = new Map<string, { qty: number; label: string }>();
  for (const sale of activeSales) {
    if (!isSaleActive(sale)) continue;
    for (const line of getLinesForSale(sale)) {
      const key = canonicalKey(line.plantName, line.variety, line.size);
      const prev = periodSoldByKey.get(key) || {
        qty: 0,
        label: `${line.plantName}${line.variety ? ` [${line.variety}]` : ""} (${line.size})`,
      };
      prev.qty += Number(line.quantity || 0);
      periodSoldByKey.set(key, prev);
    }
  }

  let totalSoldUnits = 0;
  let coveredSoldUnits = 0;
  let uncoveredSoldUnits = 0;
  let knownCogs = 0;
  const missingCostItems: MissingCostItemDetail[] = [];

  for (const [key, periodSold] of periodSoldByKey.entries()) {
    const soldQty = periodSold.qty;
    if (soldQty <= 0) continue;
    totalSoldUnits += soldQty;

    const pur = purchaseStatsByKey.get(key);
    const purchasedQty = pur?.qty ?? 0;
    const totalPurchaseCost = pur?.totalCost ?? 0;
    const closingQty = closingStockByKey.get(key)?.qty ?? 0;
    const adjStats = netAdjByKey.get(key) || { net: 0, positiveAdditions: 0 };
    const lifetimeSold = lifetimeSoldByKey.get(key) ?? soldQty;

    // Closing = Opening + Purchases - LifetimeSold + NetAdj
    // => Opening = Closing - Purchases + LifetimeSold - NetAdj
    const impliedOpeningStock = closingQty - purchasedQty + lifetimeSold - adjStats.net;
    const uncostedOpeningUnits = Math.max(0, impliedOpeningStock);
    const uncostedAdditionUnits = adjStats.positiveAdditions;
    const totalUncostedPool = uncostedOpeningUnits + uncostedAdditionUnits;

    if (purchasedQty <= 0) {
      uncoveredSoldUnits += soldQty;
      missingCostItems.push({
        key,
        plantLabel: periodSold.label,
        soldQty,
        coveredQty: 0,
        uncoveredQty: soldQty,
        impliedOpeningStock: Math.max(0, impliedOpeningStock),
        purchasedQty: 0,
        reason: "No purchase cost history recorded for this plant/size.",
      });
      continue;
    }

    const weightedAvgCost = totalPurchaseCost / purchasedQty;

    if (totalUncostedPool === 0 && lifetimeSold <= purchasedQty) {
      // Every unit of available supply originated from documented purchase batches
      coveredSoldUnits += soldQty;
      knownCogs += soldQty * weightedAvgCost;
    } else {
      // Without batch-lot cost on opening stock / positive manual additions, up to `totalUncostedPool`
      // units (or any shortfall beyond purchasedQty) lack verified unit cost.
      const maxPotentiallyUncosted = Math.min(soldQty, Math.max(totalUncostedPool, Math.max(0, lifetimeSold - purchasedQty)));
      const conservativelyCovered = Math.max(0, soldQty - maxPotentiallyUncosted);
      const uncoveredQty = soldQty - conservativelyCovered;

      coveredSoldUnits += conservativelyCovered;
      uncoveredSoldUnits += uncoveredQty;
      if (conservativelyCovered > 0) {
        knownCogs += conservativelyCovered * weightedAvgCost;
      }

      const reasons: string[] = [];
      if (uncostedOpeningUnits > 0) {
        reasons.push(`${uncostedOpeningUnits} opening stock unit(s) lack recorded unit cost`);
      }
      if (uncostedAdditionUnits > 0) {
        reasons.push(`${uncostedAdditionUnits} manual stock addition(s) lack unit cost`);
      }
      if (lifetimeSold > purchasedQty + totalUncostedPool) {
        reasons.push("historical sold volume exceeds documented purchased supply");
      }

      missingCostItems.push({
        key,
        plantLabel: periodSold.label,
        soldQty,
        coveredQty: conservativelyCovered,
        uncoveredQty,
        impliedOpeningStock: Math.max(0, impliedOpeningStock),
        purchasedQty,
        reason: reasons.join("; ") || "Incomplete cost basis for opening/adjusted stock.",
      });
    }
  }

  knownCogs = roundCurrency(knownCogs);
  const coveragePercent =
    totalSoldUnits > 0 ? Math.round((coveredSoldUnits / totalSoldUnits) * 100) : 100;

  let coverageStatus: CostCoverageStatus = "complete";
  if (totalSoldUnits > 0) {
    if (coveredSoldUnits === 0) coverageStatus = "unavailable";
    else if (uncoveredSoldUnits > 0) coverageStatus = "partial";
  }

  return {
    method: "Weighted-Average Purchase Cost",
    coverageStatus,
    totalSoldUnits,
    coveredSoldUnits,
    uncoveredSoldUnits,
    coveragePercent,
    knownCogs,
    missingCostItems,
  };
}

// ============================================================================
// COMPREHENSIVE FINANCIAL SUMMARY (REVENUE, CASHFLOW & PROFITABILITY)
// ============================================================================

export interface FinancialSummary {
  // Sales Revenue
  activeSalesCount: number;
  cancelledSalesCount: number;
  grossSales: number;
  totalDiscounts: number;
  netSales: number; // Gross Sales - Discounts (active sales only)
  cancelledSalesValue: number;

  // Customer Cash & Receivables
  totalCashReceived: number;
  verifiedCashReceived: number;
  assumedLegacyCashReceived: number;
  customerReceivables: number;

  // Procurement & Payables
  procurementTotal: number;
  procurementCashPaid: number;
  verifiedProcurementPaid: number;
  assumedLegacyProcurementPaid: number;
  supplierPayables: number;

  // Operational Expenses (strictly excludes linked purchase expenses exp-pur-*)
  operationalExpensesTotal: number;
  linkedPurchaseExpensesTotal: number; // Audit count/value of linked records kept separate to prevent double-counting

  // Unified Cash Flow (each purchase counted strictly once)
  totalCashOutflow: number; // procurementCashPaid + operationalExpensesTotal
  netCashFlow: number; // totalCashReceived - totalCashOutflow

  // Cost-Gated Profitability
  cogs: CogsAssessment;
  grossProfit: number | null; // null when unavailable; partial estimate when partial
  netProfit: number | null; // Gross Profit - Operational Expenses
}

export function calculateFinancialSummary(params: {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  sales: SalesRecord[];
  expenses: ExpenseRecord[];
  stockAdjustments?: StockAdjustmentRecord[];
  allPurchasesForCostBasis?: PurchaseRecord[];
  allSalesForSupplyBasis?: SalesRecord[];
}): FinancialSummary {
  const {
    inventory,
    purchases,
    sales,
    expenses,
    stockAdjustments = [],
    allPurchasesForCostBasis = purchases,
    allSalesForSupplyBasis = sales,
  } = params;

  let activeSalesCount = 0;
  let cancelledSalesCount = 0;
  let cancelledSalesValue = 0;
  let grossSales = 0;
  let totalDiscounts = 0;
  let netSales = 0;
  let totalCashReceived = 0;
  let verifiedCashReceived = 0;
  let assumedLegacyCashReceived = 0;
  let customerReceivables = 0;

  const activeSales: SalesRecord[] = [];
  for (const s of sales) {
    if (!isSaleActive(s)) {
      cancelledSalesCount++;
      cancelledSalesValue += Number(s.totalSaleValue || 0);
      continue;
    }
    activeSalesCount++;
    activeSales.push(s);

    const b = getSaleFinancialBreakdown(s);
    grossSales += b.subtotal;
    totalDiscounts += b.discountAmount;
    netSales += b.totalAmount;
    totalCashReceived += b.amountSettled;
    verifiedCashReceived += b.verifiedSettled;
    assumedLegacyCashReceived += b.assumedLegacySettled;
    customerReceivables += b.balanceRemaining;
  }

  let procurementTotal = 0;
  let procurementCashPaid = 0;
  let verifiedProcurementPaid = 0;
  let assumedLegacyProcurementPaid = 0;
  let supplierPayables = 0;

  for (const p of purchases) {
    const b = getPurchaseFinancialBreakdown(p);
    procurementTotal += b.totalAmount;
    procurementCashPaid += b.amountSettled;
    verifiedProcurementPaid += b.verifiedSettled;
    assumedLegacyProcurementPaid += b.assumedLegacySettled;
    supplierPayables += b.balanceRemaining;
  }

  const operationalList = getOperationalExpenses(expenses, allPurchasesForCostBasis);
  const linkedList = getLinkedPurchaseExpenses(expenses, allPurchasesForCostBasis);

  const operationalExpensesTotal = roundCurrency(
    operationalList.reduce((sum, e) => sum + Number(e.amount || 0), 0)
  );
  const linkedPurchaseExpensesTotal = roundCurrency(
    linkedList.reduce((sum, e) => sum + Number(e.amount || 0), 0)
  );

  // CRITICAL: Purchase cash paid is summed from `purchases` only — never added again from `linkedList`
  const totalCashOutflow = roundCurrency(procurementCashPaid + operationalExpensesTotal);
  const netCashFlow = roundCurrency(totalCashReceived - totalCashOutflow);

  const cogs = assessCogsAndCostCoverage({
    inventory,
    purchases: allPurchasesForCostBasis,
    activeSales,
    allActiveSalesForSupply: allSalesForSupplyBasis,
    stockAdjustments,
  });

  let grossProfit: number | null = null;
  let netProfit: number | null = null;

  if (cogs.coverageStatus !== "unavailable" || cogs.totalSoldUnits === 0) {
    grossProfit = roundCurrency(roundCurrency(netSales) - cogs.knownCogs);
    netProfit = roundCurrency(grossProfit - operationalExpensesTotal);
  }

  return {
    activeSalesCount,
    cancelledSalesCount,
    grossSales: roundCurrency(grossSales),
    totalDiscounts: roundCurrency(totalDiscounts),
    netSales: roundCurrency(netSales),
    cancelledSalesValue: roundCurrency(cancelledSalesValue),
    totalCashReceived: roundCurrency(totalCashReceived),
    verifiedCashReceived: roundCurrency(verifiedCashReceived),
    assumedLegacyCashReceived: roundCurrency(assumedLegacyCashReceived),
    customerReceivables: roundCurrency(customerReceivables),
    procurementTotal: roundCurrency(procurementTotal),
    procurementCashPaid: roundCurrency(procurementCashPaid),
    verifiedProcurementPaid: roundCurrency(verifiedProcurementPaid),
    assumedLegacyProcurementPaid: roundCurrency(assumedLegacyProcurementPaid),
    supplierPayables: roundCurrency(supplierPayables),
    operationalExpensesTotal,
    linkedPurchaseExpensesTotal,
    totalCashOutflow,
    netCashFlow,
    cogs,
    grossProfit,
    netProfit,
  };
}
