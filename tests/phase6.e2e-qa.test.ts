import assert from "node:assert/strict";
import {
  getRolePermissions,
  reviewLegacyRoleMapping,
  resolveAuthoritativeRole,
  sanitizeUserForBackup,
  stripPinsFromUsers,
} from "../src/lib/authRbac";
import {
  CURRENT_SCHEMA_VERSION,
  STORAGE_KEYS,
  runSafeLocalMigration,
  validateAndNormalizeExpenseRecord,
  validateAndNormalizeInventoryRecord,
  validateAndNormalizePurchaseRecord,
  validateAndNormalizeSalesRecord,
} from "../src/lib/migration";
import {
  createBackupBundle,
  validateBackupFile,
  restoreBackupToLocalStorage,
  rollbackLastLocalRestore,
} from "../src/lib/backup";
import {
  applyInventoryAdd,
  applyInventoryUpdate,
  applyInventoryBulkImport,
  applyPurchaseAdd,
  applyPurchaseUpdate,
  applyPurchaseDelete,
  applySaleAdd,
  applySaleUpdate,
  applySaleCancel,
  applyStockAdjustment,
} from "../src/lib/inventoryEngine";
import {
  assessCogsAndCostCoverage,
  calculateFinancialSummary,
  getLocalDateString,
  getOperationalExpenses,
  getLinkedPurchaseExpenses,
  isLinkedPurchaseExpense,
  isSameLocalDay,
} from "../src/lib/financeEngine";
import {
  commitOnlineSaleTransaction,
  reconcileOfflineInvoicesTransaction,
  TransactionContextPort,
  TransactionRunner,
} from "../src/lib/firebase";
import {
  INITIAL_EXPENSES,
  INITIAL_INVENTORY,
  INITIAL_PURCHASES,
  INITIAL_SALES,
} from "../src/sampleData";
import type {
  AuthUserRecord,
  ExpenseRecord,
  InventoryItem,
  InvoiceCounterState,
  NurseryUser,
  PurchaseRecord,
  SalesRecord,
  StockAdjustmentRecord,
} from "../src/types";

function createMockLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

let passed = 0;
async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

/**
 * Simulates an isolated in-memory Firestore transaction runner so we can
 * deterministically test concurrent/sequential transactions and offline reconciliation
 * without ever touching live Firebase or production records.
 */
function createInMemoryFirestoreRunner(initialDocs: Record<string, Record<string, unknown>>) {
  const db = new Map<string, Record<string, unknown>>();
  for (const [k, v] of Object.entries(initialDocs)) {
    db.set(k, JSON.parse(JSON.stringify(v)));
  }

  const runner: TransactionRunner = async (fn) => {
    const stagedSets = new Map<string, Record<string, unknown>>();
    const txPort: TransactionContextPort = {
      async getDoc(collectionName: string, id: string) {
        const k = `${collectionName}/${id}`;
        const raw = stagedSets.has(k) ? stagedSets.get(k) : db.get(k);
        return raw ? (JSON.parse(JSON.stringify(raw)) as Record<string, any>) : null;
      },
      setDoc(collectionName: string, id: string, data: Record<string, unknown>) {
        stagedSets.set(`${collectionName}/${id}`, JSON.parse(JSON.stringify(data)));
      },
    };
    const result = await fn(txPort);
    for (const [k, v] of stagedSets.entries()) {
      db.set(k, v);
    }
    return result;
  };

  return { db, runner };
}

async function runPhase6QA() {
  const mockStorage = createMockLocalStorage();
  Object.defineProperty(globalThis, "localStorage", {
    value: mockStorage,
    configurable: true,
    writable: true,
  });

  // =========================================================================
  // SECTION 3: AUTHENTICATION, ROLES & SECURITY QA
  // =========================================================================
  await test("S3.1: 4-role RBAC matrix & inactive/null rejection", () => {
    assert.equal(resolveAuthoritativeRole(null), null);
    const disabledOwner: AuthUserRecord = {
      uid: "u1",
      email: "owner@test.com",
      displayName: "Owner",
      role: "Owner",
      active: false,
      createdAt: "",
      updatedAt: "",
    };
    assert.equal(resolveAuthoritativeRole(disabledOwner), null);
    assert.equal(resolveAuthoritativeRole({ ...disabledOwner, active: true }), "Owner");

    const staffPerms = getRolePermissions("Sales Staff");
    assert.equal(staffPerms.createSale, true);
    assert.equal(staffPerms.editOrCancelSale, false);
    assert.equal(staffPerms.editInventory, false);
    assert.equal(staffPerms.stockAdjust, false);
    assert.equal(staffPerms.createPurchase, false);
    assert.equal(staffPerms.editPurchase, false);
    assert.equal(staffPerms.deletePurchase, false);
    assert.equal(staffPerms.createOrEditExpense, false);
    assert.equal(staffPerms.exportBackup, false);
    assert.equal(staffPerms.restoreBackup, false);

    const managerPerms = getRolePermissions("Manager");
    assert.equal(managerPerms.editInventory, true);
    assert.equal(managerPerms.stockAdjust, true);
    assert.equal(managerPerms.editOrCancelSale, true);
    assert.equal(managerPerms.createPurchase, true);
    assert.equal(managerPerms.editPurchase, true);
    assert.equal(managerPerms.deletePurchase, false);
    assert.equal(managerPerms.deleteExpenseOrCategory, false);
    assert.equal(managerPerms.manageUsers, false);
    assert.equal(managerPerms.manageBranding, false);
    assert.equal(managerPerms.restoreBackup, false);

    const viewerPerms = getRolePermissions("Viewer");
    assert.equal(viewerPerms.viewDashboard, true);
    assert.equal(viewerPerms.viewInventory, true);
    assert.equal(viewerPerms.createSale, false);
    assert.equal(viewerPerms.exportBackup, false);

    assert.equal(reviewLegacyRoleMapping("Head - Manager").suggestedRole, "Manager");
    assert.equal(reviewLegacyRoleMapping("Stalwart").requiresOwnerVerification, true);
  });

  // =========================================================================
  // SECTION 4: INVENTORY & PURCHASES END-TO-END QA
  // =========================================================================
  await test("S4.1: Plant CRUD, duplicate canonical-key rejection, metadata edit preserves stock", () => {
    const startInv: InventoryItem[] = [];
    const add1 = applyInventoryAdd(startInv, {
      plantName: "Mango",
      variety: "Banganapalli",
      plantSize: "2 ft",
      quantityAvailable: 40,
      sellingPrice: 180,
    });
    assert.equal(add1.ok, true);
    const inv1 = add1.data!.nextInventory;
    assert.equal(inv1.length, 1);

    // Duplicate plant + variety + size (case/whitespace variation) rejected
    const dupAdd = applyInventoryAdd(inv1, {
      plantName: "  mango ",
      variety: "BANGANAPALLI",
      plantSize: "2 FT",
      quantityAvailable: 10,
      sellingPrice: 200,
    });
    assert.equal(dupAdd.ok, false);
    assert.match(dupAdd.error || "", /already exists/i);

    // Different variety is allowed
    const diffVar = applyInventoryAdd(inv1, {
      plantName: "Mango",
      variety: "Alphonso",
      plantSize: "2 ft",
      quantityAvailable: 15,
      sellingPrice: 240,
    });
    assert.equal(diffVar.ok, true);
    const inv2 = diffVar.data!.nextInventory;
    assert.equal(inv2.length, 2);

    // Metadata / selling price edit must reject silent stock modification and allow metadata-only edits
    const target = inv2[0];
    const silentStockOverride = applyInventoryUpdate(inv2, {
      ...target,
      sellingPrice: 195,
      quantityAvailable: 999,
    });
    assert.equal(silentStockOverride.ok, false);
    assert.match(silentStockOverride.error || "", /Stock Adjustment/i);

    const editRes = applyInventoryUpdate(inv2, {
      ...target,
      sellingPrice: 195,
    });
    assert.equal(editRes.ok, true);
    assert.equal(editRes.data!.updatedItem.sellingPrice, 195);
    assert.equal(editRes.data!.updatedItem.quantityAvailable, 40);
  });

  await test("S4.2: Purchase add -> partial credit payable -> edit -> safe delete & unsafe delete block", () => {
    let inv: InventoryItem[] = [];
    let purs: PurchaseRecord[] = [];
    let exps: ExpenseRecord[] = [];

    // Create purchase with partial payment
    const pAdd = applyPurchaseAdd(
      inv,
      purs,
      exps,
      {
        purchaseDate: "2026-04-01",
        supplierName: "Kadiyam Wholesale",
        plantName: "Guava",
        variety: "Taiwan Pink",
        plantSize: "1.5 ft",
        quantityPurchased: 50,
        costPerUnit: 60,
        totalPurchaseCost: 3000,
        amountPaid: 1200,
        paymentMode: "UPI",
      },
      120
    );
    assert.equal(pAdd.ok, true);
    inv = pAdd.data!.nextInventory;
    purs = pAdd.data!.nextPurchases;
    exps = pAdd.data!.nextExpenses;

    assert.equal(inv[0].quantityAvailable, 50);
    assert.equal(purs[0].balancePayable, 1800);
    assert.equal(purs[0].paymentStatus, "Partial");
    assert.equal(exps.length, 1);
    assert.equal(isLinkedPurchaseExpense(exps[0], purs), true);

    // Edit purchase qty 50 -> 45 while preserving variety & partial payment
    const pEdit = applyPurchaseUpdate(inv, purs, exps, {
      ...purs[0],
      quantityPurchased: 45,
      costPerUnit: 60,
      totalPurchaseCost: 2700,
      amountPaid: 1200,
    });
    assert.equal(pEdit.ok, true);
    inv = pEdit.data!.nextInventory;
    purs = pEdit.data!.nextPurchases;
    exps = pEdit.data!.nextExpenses;
    assert.equal(inv[0].quantityAvailable, 45);
    assert.equal(purs[0].balancePayable, 1500);
    assert.equal(exps[0].amount, 2700);

    // Sell 10 units -> stock drops to 35; now purchase delete MUST be blocked safely
    const sale1 = applySaleAdd(inv, [], {
      saleDate: "2026-04-02",
      customerName: "Raju",
      totalSaleValue: 1200,
      items: [
        {
          plantName: "Guava",
          variety: "Taiwan Pink",
          size: "1.5 ft",
          quantity: 10,
          sellingPrice: 120,
          mrpAtSale: 120,
        },
      ],
    });
    assert.equal(sale1.ok, true);
    inv = sale1.data!.nextInventory;
    assert.equal(inv[0].quantityAvailable, 35);

    const blockedDel = applyPurchaseDelete(inv, purs, exps, purs[0].id);
    assert.equal(blockedDel.ok, false);
    assert.match(blockedDel.error || "", /already been sold/i);

    // Cancel the sale to restore stock to 45 -> now purchase delete succeeds & removes linked expense
    const cancelRes = applySaleCancel(inv, sale1.data!.nextSales, sale1.data!.createdSale.id);
    assert.equal(cancelRes.ok, true);
    inv = cancelRes.data!.nextInventory;
    assert.equal(inv[0].quantityAvailable, 45);

    const safeDel = applyPurchaseDelete(inv, purs, exps, purs[0].id);
    assert.equal(safeDel.ok, true);
    assert.equal(safeDel.data!.nextInventory[0].quantityAvailable, 0);
    assert.equal(safeDel.data!.nextPurchases.length, 0);
    assert.equal(safeDel.data!.nextExpenses.length, 0);
  });

  await test("S4.3: Controlled stock adjustments, negative-stock block & bulk CSV import", () => {
    const startInv: InventoryItem[] = [
      { id: "i1", plantName: "Rose", variety: "Red", plantSize: "1 ft", quantityAvailable: 20, sellingPrice: 80 },
    ];
    let adjs: StockAdjustmentRecord[] = [];

    const adjDamaged = applyStockAdjustment(startInv, adjs, {
      inventoryId: "i1",
      adjustmentType: "Damaged",
      quantityChange: -4,
      reason: "Storm broken branches",
      date: "2026-04-03",
      operatorName: "Surendra",
    });
    assert.equal(adjDamaged.ok, true);
    assert.equal(adjDamaged.data!.nextInventory[0].quantityAvailable, 16);
    adjs = adjDamaged.data!.nextAdjustments;

    // Excessive reduction beyond available 16 must fail
    const adjOver = applyStockAdjustment(adjDamaged.data!.nextInventory, adjs, {
      inventoryId: "i1",
      adjustmentType: "Dead",
      quantityChange: -20,
      reason: "Bad batch",
      date: "2026-04-03",
      operatorName: "Surendra",
    });
    assert.equal(adjOver.ok, false);

    // Bulk import "add" mode adds quantity and creates audit adjustment
    const bulkAdd = applyInventoryBulkImport(
      adjDamaged.data!.nextInventory,
      adjs,
      [
        { plantName: "Rose", variety: "Red", plantSize: "1 ft", quantityAvailable: 10, sellingPrice: 85 },
        { plantName: "Jasmine", plantSize: "1 ft", quantityAvailable: 30, sellingPrice: 60 },
      ],
      { overwriteExisting: false, operatorName: "Sri Rama Satya", date: "2026-04-04" }
    );
    assert.equal(bulkAdd.ok, true);
    assert.equal(bulkAdd.data!.nextInventory[0].quantityAvailable, 26); // 16 + 10
    assert.equal(bulkAdd.data!.nextInventory[0].sellingPrice, 85);
    assert.equal(bulkAdd.data!.nextInventory[1].quantityAvailable, 30);
    assert.equal(bulkAdd.data!.createdAdjustments.length, 1); // existing Rose created an audit delta; Jasmine was new

    // Bulk import "overwrite" mode sets exact physical count and records delta
    const bulkOverwrite = applyInventoryBulkImport(
      bulkAdd.data!.nextInventory,
      bulkAdd.data!.nextAdjustments,
      [{ plantName: "Rose", variety: "Red", plantSize: "1 ft", quantityAvailable: 24, sellingPrice: 90 }],
      { overwriteExisting: true, operatorName: "Sri Rama Satya", date: "2026-04-04" }
    );
    assert.equal(bulkOverwrite.ok, true);
    assert.equal(bulkOverwrite.data!.nextInventory[0].quantityAvailable, 24);
    assert.equal(bulkOverwrite.data!.createdAdjustments[0].quantityChange, -2);
  });

  // =========================================================================
  // SECTION 5: SALES, INVOICES & OFFLINE RECONCILIATION QA
  // =========================================================================
  await test("S5.1: Multi-line duplicate SKU stock check, discount, partial payment, edit delta & idempotent cancel", () => {
    let inv: InventoryItem[] = [
      { id: "i1", plantName: "Hibiscus", variety: "Hybrid", plantSize: "1 ft", quantityAvailable: 10, sellingPrice: 90 },
      { id: "i2", plantName: "Tulsi", plantSize: "Small", quantityAvailable: 25, sellingPrice: 40 },
    ];
    let sales: SalesRecord[] = [];
    let counters: InvoiceCounterState = { id: "invoiceCounters", countersByYear: {}, updatedAt: "" };

    // Duplicate lines for Hibiscus totaling 7 + 5 = 12 (> 10 available) MUST fail!
    const overMulti = applySaleAdd(
      inv,
      sales,
      {
        saleDate: "2026-04-05",
        customerName: "Anil",
        totalSaleValue: 1080,
        items: [
          { plantName: "Hibiscus", variety: "Hybrid", size: "1 ft", quantity: 7, sellingPrice: 90, mrpAtSale: 90 },
          { plantName: "Hibiscus", variety: "Hybrid", size: "1 ft", quantity: 5, sellingPrice: 90, mrpAtSale: 90 },
        ],
      },
      "Shivaji",
      { invoiceCounters: counters }
    );
    assert.equal(overMulti.ok, false);
    assert.match(overMulti.error || "", /Insufficient stock/i);

    // Valid sale with discount + partial payment
    const okSale = applySaleAdd(
      inv,
      sales,
      {
        saleDate: "2026-04-05",
        customerName: "Anil",
        discountAmount: 50,
        amountReceived: 500,
        paymentMode: "UPI",
        totalSaleValue: 610, // 6*90 + 3*40 = 660 - 50 = 610
        items: [
          { plantName: "Hibiscus", variety: "Hybrid", size: "1 ft", quantity: 6, sellingPrice: 90, mrpAtSale: 90 },
          { plantName: "Tulsi", size: "Small", quantity: 3, sellingPrice: 40, mrpAtSale: 40 },
        ],
      },
      "Shivaji",
      { invoiceCounters: counters }
    );
    assert.equal(okSale.ok, true);
    inv = okSale.data!.nextInventory;
    sales = okSale.data!.nextSales;
    counters = okSale.data!.nextInvoiceCounters;

    assert.equal(inv[0].quantityAvailable, 4);
    assert.equal(inv[1].quantityAvailable, 22);
    assert.equal(okSale.data!.createdSale.invoiceNumber, "DS-INV-2026-001");
    assert.equal(okSale.data!.createdSale.balanceDue, 110);
    assert.equal(okSale.data!.createdSale.paymentStatus, "Partial");

    // Edit active sale (Hibiscus 6 -> 8, Tulsi removed) => Hibiscus stock 4 + 6 - 8 = 2; Tulsi stock 22 + 3 = 25
    const editRes = applySaleUpdate(inv, sales, {
      ...sales[0],
      discountAmount: 20,
      amountReceived: 700,
      items: [{ plantName: "Hibiscus", variety: "Hybrid", size: "1 ft", quantity: 8, sellingPrice: 90, mrpAtSale: 90 }],
    });
    assert.equal(editRes.ok, true);
    inv = editRes.data!.nextInventory;
    sales = editRes.data!.nextSales;
    assert.equal(inv[0].quantityAvailable, 2);
    assert.equal(inv[1].quantityAvailable, 25);
    assert.equal(editRes.data!.updatedSale.totalSaleValue, 700);
    assert.equal(editRes.data!.updatedSale.paymentStatus, "Paid");

    // Soft-cancel restores 8 units -> 10, preserves invoice number, prevents double cancel & edit after cancel
    const cancelRes = applySaleCancel(inv, sales, sales[0].id, { cancelledBy: "Owner", reason: "Returned" });
    assert.equal(cancelRes.ok, true);
    inv = cancelRes.data!.nextInventory;
    sales = cancelRes.data!.nextSales;
    assert.equal(inv[0].quantityAvailable, 10);
    assert.equal(sales[0].invoiceNumber, "DS-INV-2026-001");
    assert.equal(sales[0].status, "cancelled");
    assert.equal(applySaleCancel(inv, sales, sales[0].id).ok, false);
    assert.equal(applySaleUpdate(inv, sales, { ...sales[0], customerName: "Changed" }).ok, false);
  });

  await test("S5.2: Atomic online invoice sequence & offline provisional invoice collision reconciliation", async () => {
    const inv1: InventoryItem = {
      id: "inv-mango",
      plantName: "Mango",
      plantSize: "2 ft",
      quantityAvailable: 20,
      sellingPrice: 150,
    };
    const { db, runner } = createInMemoryFirestoreRunner({
      "inventory/inv-mango": inv1 as unknown as Record<string, unknown>,
      "settings/invoiceCounters": {
        id: "invoiceCounters",
        countersByYear: { "2026": 4 },
        updatedAt: "2026-04-01T00:00:00Z",
      },
    });

    // Online transaction 1 gets DS-INV-2026-005
    const draft1: SalesRecord = {
      id: "sale-online-1",
      invoiceNumber: "DS-INV-2026-001", // stale local guess intentionally lower than server 4
      saleDate: "2026-04-06",
      customerName: "Device A",
      totalSaleValue: 300,
      status: "active",
      items: [{ plantName: "Mango", size: "2 ft", quantity: 2, sellingPrice: 150, mrpAtSale: 150 }],
    };

    const res1 = await commitOnlineSaleTransaction({
      saleDraft: draft1,
      affectedInventoryItems: [inv1],
      existingSales: [],
      fallbackCounters: { id: "invoiceCounters", countersByYear: { "2026": 0 }, updatedAt: "" },
      runner,
    });
    assert.equal(res1.committedSale.invoiceNumber, "DS-INV-2026-005");
    assert.equal((db.get("inventory/inv-mango") as unknown as InventoryItem).quantityAvailable, 18);

    // Meanwhile Device B created an offline sale claiming colliding DS-INV-2026-005
    const offlineSaleB: SalesRecord = {
      id: "sale-offline-b",
      invoiceNumber: "DS-INV-2026-005", // collides with cloud sale-online-1!
      saleDate: "2026-04-06",
      customerName: "Device B (Offline)",
      totalSaleValue: 450,
      status: "active",
      offlinePendingSync: true,
      items: [{ plantName: "Mango", size: "2 ft", quantity: 3, sellingPrice: 150, mrpAtSale: 150 }],
    };

    const cloudSales = [res1.committedSale];
    const recRes = await reconcileOfflineInvoicesTransaction({
      offlineSales: [offlineSaleB],
      cloudSales,
      localInventory: [db.get("inventory/inv-mango") as unknown as InventoryItem],
      fallbackCounters: res1.nextCounters,
      runner,
    });

    assert.equal(recRes.reconciledSales.length, 1);
    assert.equal(recRes.reconciledSales[0].invoiceNumber, "DS-INV-2026-006");
    assert.equal(recRes.reconciledSales[0].offlinePendingSync, false);
    assert.equal(recRes.collisionsResolved.length, 1);
    assert.equal((db.get("inventory/inv-mango") as unknown as InventoryItem).quantityAvailable, 15); // 18 - 3 = 15
  });

  // =========================================================================
  // SECTION 6 & 7: FINANCIALS, COGS COVERAGE, EXPENSES & TIMEZONE BOUNDARIES
  // =========================================================================
  await test("S6.1: Financial accounting separates procurement from OpEx & marks incomplete COGS honestly", () => {
    const inv: InventoryItem[] = [
      { id: "i1", plantName: "Neem", plantSize: "3 ft", quantityAvailable: 10, sellingPrice: 100 }, // 10 closing
      { id: "i2", plantName: "Banyan", plantSize: "4 ft", quantityAvailable: 5, sellingPrice: 500 }, // NO purchase history -> uncosted!
    ];
    // Purchase 20 Neem @ 40 (total 800, paid 500, payable 300)
    const purchases: PurchaseRecord[] = [
      {
        id: "pur-1",
        purchaseDate: "2026-04-01",
        supplierName: "Forestry",
        plantName: "Neem",
        plantSize: "3 ft",
        quantityPurchased: 20,
        costPerUnit: 40,
        totalPurchaseCost: 800,
        amountPaid: 500,
        balancePayable: 300,
        paymentStatus: "Partial",
        paymentVerified: true,
      },
    ];
    // Linked purchase expense MUST NOT be double counted in operational expenses
    const expenses: ExpenseRecord[] = [
      {
        id: "exp-pur-1",
        date: "2026-04-01",
        category: "Stock Purchase",
        subcategory: "Procurement",
        description: "Linked",
        amount: 800,
        paymentMode: "Cash",
        paidTo: "Forestry",
        linkedPurchaseId: "pur-1",
        createdAt: "2026-04-01T00:00:00Z",
        updatedAt: "2026-04-01T00:00:00Z",
      },
      {
        id: "exp-op-1",
        date: "2026-04-02",
        category: "Labor",
        subcategory: "Wages",
        description: "Gardeners",
        amount: 250,
        paymentMode: "Cash",
        paidTo: "Staff",
        createdAt: "2026-04-02T00:00:00Z",
        updatedAt: "2026-04-02T00:00:00Z",
      },
    ];
    const sales: SalesRecord[] = [
      {
        id: "sal-1",
        invoiceNumber: "DS-INV-2026-001",
        saleDate: "2026-04-02",
        customerName: "Walk-in",
        subtotal: 1550,
        discountAmount: 50,
        totalSaleValue: 1500, // 10 Neem @ 100 (1000) + 1 Banyan @ 550 (550) - 50 disc = 1500
        amountReceived: 1000,
        balanceDue: 500,
        paymentStatus: "Partial",
        paymentVerified: true,
        status: "active",
        items: [
          { plantName: "Neem", size: "3 ft", quantity: 10, sellingPrice: 100, mrpAtSale: 100 },
          { plantName: "Banyan", size: "4 ft", quantity: 1, sellingPrice: 550, mrpAtSale: 550 },
        ],
      },
      {
        id: "sal-cancelled",
        invoiceNumber: "DS-INV-2026-002",
        saleDate: "2026-04-02",
        customerName: "Cancelled Buyer",
        totalSaleValue: 9999,
        status: "cancelled",
        items: [{ plantName: "Neem", size: "3 ft", quantity: 5, sellingPrice: 100, mrpAtSale: 100 }],
      },
    ];

    assert.equal(getOperationalExpenses(expenses, purchases).length, 1);
    assert.equal(getLinkedPurchaseExpenses(expenses, purchases).length, 1);

    const summary = calculateFinancialSummary({
      sales,
      purchases,
      expenses,
      inventory: inv,
      stockAdjustments: [],
    });

    assert.equal(summary.grossSales, 1550);
    assert.equal(summary.totalDiscounts, 50);
    assert.equal(summary.netSales, 1500); // cancelled sale excluded!
    assert.equal(summary.totalCashReceived, 1000);
    assert.equal(summary.customerReceivables, 500);
    assert.equal(summary.procurementTotal, 800);
    assert.equal(summary.procurementCashPaid, 500);
    assert.equal(summary.supplierPayables, 300);
    assert.equal(summary.operationalExpensesTotal, 250); // linked 800 NOT double counted
    assert.equal(summary.cogs.coverageStatus, "partial"); // Banyan lacked cost basis -> Partial, never invented!
    assert.equal(summary.cogs.knownCogs, 400); // 10 Neem * Rs.40
    assert.equal(summary.cogs.uncoveredSoldUnits, 1); // 1 Banyan uncosted
    assert.equal(summary.grossProfit, 1100); // 1500 - 400
    assert.equal(summary.netProfit, 850); // 1100 - 250
    assert.equal(summary.totalCashOutflow, 750); // 500 supplier cash + 250 opEx

    // Verify "complete" weighted-average COGS when 2 batches bought at different costs
    const multiBatchSummary = calculateFinancialSummary({
      inventory: [{ id: "i1", plantName: "Neem", plantSize: "3 ft", quantityAvailable: 20, sellingPrice: 100 }],
      purchases: [
        {
          id: "p1", purchaseDate: "2026-04-01", supplierName: "S1",
          plantName: "Neem", plantSize: "3 ft", quantityPurchased: 10, costPerUnit: 30, totalPurchaseCost: 300,
        },
        {
          id: "p2", purchaseDate: "2026-04-02", supplierName: "S2",
          plantName: "Neem", plantSize: "3 ft", quantityPurchased: 20, costPerUnit: 60, totalPurchaseCost: 1200,
        },
      ],
      sales: [
        {
          id: "s1", invoiceNumber: "DS-INV-2026-010", saleDate: "2026-04-03", customerName: "C",
          totalSaleValue: 1000, status: "active",
          items: [{ plantName: "Neem", size: "3 ft", quantity: 10, sellingPrice: 100, mrpAtSale: 100 }],
        },
      ],
      expenses: [],
      stockAdjustments: [],
    });
    assert.equal(multiBatchSummary.cogs.coverageStatus, "complete");
    assert.equal(multiBatchSummary.cogs.knownCogs, 500); // weighted avg (300+1200)/30 = 50 * 10 = 500
    assert.equal(multiBatchSummary.grossProfit, 500);

    // Verify "unavailable" COGS refuses to invent profit when zero cost history exists
    const uncostedOnly = calculateFinancialSummary({
      inventory: [{ id: "i2", plantName: "Banyan", plantSize: "4 ft", quantityAvailable: 4, sellingPrice: 500 }],
      purchases: [],
      sales: [
        {
          id: "s2", invoiceNumber: "DS-INV-2026-011", saleDate: "2026-04-03", customerName: "C2",
          totalSaleValue: 500, status: "active",
          items: [{ plantName: "Banyan", size: "4 ft", quantity: 1, sellingPrice: 500, mrpAtSale: 500 }],
        },
      ],
      expenses: [],
    });
    assert.equal(uncostedOnly.cogs.coverageStatus, "unavailable");
    assert.equal(uncostedOnly.grossProfit, null);
    assert.equal(uncostedOnly.netProfit, null);

    const cogsCheck = assessCogsAndCostCoverage({
      inventory: inv,
      purchases,
      activeSales: sales.filter((s) => s.status !== "cancelled"),
    });
    assert.equal(cogsCheck.missingCostItems.length, 1);
  });

  await test("S6.2: Local date key & same-day comparison avoids UTC midnight shift", () => {
    const sampleDate = new Date(2026, 3, 15, 0, 5, 0); // Apr 15 2026 00:05 local time
    const localKey = getLocalDateString(sampleDate);
    assert.equal(localKey, "2026-04-15");
    assert.equal(isSameLocalDay("2026-04-15", localKey), true);
    assert.equal(isSameLocalDay("2026-04-14", localKey), false);
  });

  // =========================================================================
  // SECTION 8: SAFE MIGRATION, BACKUP/RESTORE & DEMO SANDBOX QA
  // =========================================================================
  await test("S8.1: Safe v1-v4 -> v5 migration, tampered backup rejection, rollback & demo isolation", () => {
    mockStorage.clear();

    // Seed v2 legacy data + pre-existing IDs + legacy user PIN
    const legacyUsers: NurseryUser[] = [
      { id: "u-1", username: "Sri Rama Satya", role: "Stalwart", pin: "2004", avatarColor: "#5A5A40" },
    ];
    mockStorage.setItem(STORAGE_KEYS.schemaVersion, "2");
    mockStorage.setItem(STORAGE_KEYS.users, JSON.stringify(legacyUsers));
    mockStorage.setItem(
      STORAGE_KEYS.inventory,
      JSON.stringify([{ id: "legacy-inv-1", plantName: "Mango", plantSize: "2ft", quantityAvailable: 12, sellingPrice: 150 }])
    );
    mockStorage.setItem(
      STORAGE_KEYS.sales,
      JSON.stringify([
        {
          id: "legacy-sal-1",
          invoiceNumber: "DS-INV-2025-009",
          saleDate: "2025-12-20",
          customerName: "Old Customer",
          plantName: "Mango",
          plantSize: "2ft",
          quantitySold: 2,
          sellingPrice: 150,
          totalSaleValue: 300,
        },
      ])
    );

    const migReport = runSafeLocalMigration(mockStorage);
    assert.equal(migReport.status, "migrated");
    assert.equal(migReport.fromVersion, 2);
    assert.equal(migReport.toVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(mockStorage.getItem(STORAGE_KEYS.schemaVersion), String(CURRENT_SCHEMA_VERSION));

    // Verify IDs, invoice numbers, and PINs survived intact
    const migratedUsers = JSON.parse(mockStorage.getItem(STORAGE_KEYS.users) || "[]") as NurseryUser[];
    assert.equal(migratedUsers[0].pin, "2004");
    const migratedSales = JSON.parse(mockStorage.getItem(STORAGE_KEYS.sales) || "[]") as SalesRecord[];
    assert.equal(migratedSales[0].id, "legacy-sal-1");
    assert.equal(migratedSales[0].invoiceNumber, "DS-INV-2025-009");

    // Create backup bundle -> verify PIN stripped + checksum valid
    const bundle = createBackupBundle({
      inventory: JSON.parse(mockStorage.getItem(STORAGE_KEYS.inventory) || "[]"),
      purchases: [],
      sales: migratedSales,
      expenses: [],
      stockAdjustments: [],
      users: migratedUsers,
      expenseCategories: [],
      expenseSubcategories: [],
      invoiceCounters: { id: "invoiceCounters", countersByYear: { "2025": 9 }, updatedAt: "" },
      appLogo: "/logo.svg",
      language: "en",
      source: "production",
    });
    assert.equal(bundle.data.users[0].pin, undefined);
    assert.equal(sanitizeUserForBackup(legacyUsers[0]).pin, undefined);
    assert.equal(stripPinsFromUsers(legacyUsers)[0].pin, undefined);

    const validCheck = validateBackupFile(JSON.stringify(bundle));
    assert.equal(validCheck.valid, true);
    assert.equal(validCheck.checksumMatched, true);

    // Tampered checksum check MUST flag checksumMatched = false + warning; corrupt JSON/schema MUST set valid = false
    const tampered = { ...bundle, data: { ...bundle.data, inventory: [] } };
    const badCheck = validateBackupFile(JSON.stringify(tampered));
    assert.equal(badCheck.checksumMatched, false);
    assert.ok(badCheck.warnings.some((w) => /checksum/i.test(w)));

    const corruptCheck = validateBackupFile("{broken-json");
    assert.equal(corruptCheck.valid, false);

    // Restore then rollback recovers pre-restore production records
    const emptyRestoreBundle = createBackupBundle({
      inventory: [{ id: "restored-1", plantName: "Lotus", plantSize: "Pot", quantityAvailable: 5, sellingPrice: 200 }],
      purchases: [],
      sales: [],
      expenses: [],
      stockAdjustments: [],
      users: [],
      expenseCategories: [],
      expenseSubcategories: [],
      invoiceCounters: { id: "invoiceCounters", countersByYear: {}, updatedAt: "" },
      appLogo: "/logo.svg",
      language: "en",
      source: "production",
    });
    const resRestore = restoreBackupToLocalStorage(emptyRestoreBundle, mockStorage);
    assert.equal(resRestore.success, true);
    assert.equal(JSON.parse(mockStorage.getItem(STORAGE_KEYS.inventory) || "[]")[0].id, "restored-1");

    const rollbackOk = rollbackLastLocalRestore(mockStorage);
    assert.equal(rollbackOk, true);
    assert.equal(JSON.parse(mockStorage.getItem(STORAGE_KEYS.inventory) || "[]")[0].id, "legacy-inv-1");

    // Demo sandbox keys NEVER touch production keys
    mockStorage.setItem(STORAGE_KEYS.demoInventory, JSON.stringify(INITIAL_INVENTORY));
    mockStorage.setItem(STORAGE_KEYS.demoPurchases, JSON.stringify(INITIAL_PURCHASES));
    mockStorage.setItem(STORAGE_KEYS.demoSales, JSON.stringify(INITIAL_SALES));
    mockStorage.setItem(STORAGE_KEYS.demoExpenses, JSON.stringify(INITIAL_EXPENSES));
    assert.equal(JSON.parse(mockStorage.getItem(STORAGE_KEYS.inventory) || "[]")[0].id, "legacy-inv-1");
  });

  // =========================================================================
  // DATA NORMALIZATION EDGE CASE CHECKS
  // =========================================================================
  await test("S9: Record validators sanitize corrupt fields safely without throwing", () => {
    const invNorm = validateAndNormalizeInventoryRecord({
      id: "inv-bamboo",
      plantName: "Bamboo",
      plantSize: "3ft",
      quantityAvailable: -5 as unknown as number,
      sellingPrice: 120,
    });
    assert.equal(invNorm.quantityAvailable, 0);

    assert.throws(() => validateAndNormalizeInventoryRecord({ plantName: "NoId" }));
    assert.throws(() => validateAndNormalizePurchaseRecord({ supplierName: "X" }));
    assert.throws(() => validateAndNormalizeSalesRecord({ customerName: "Y" }));
    assert.throws(() => validateAndNormalizeExpenseRecord({ category: "Labor" }));
  });

  await test("S10: Variety, discount & partial credit metadata survive Dashboard-style purchase and legacy sale updates", () => {
    const inv: InventoryItem[] = [
      { id: "i-var", plantName: "Mango", variety: "Kesar", plantSize: "2 ft", quantityAvailable: 30, sellingPrice: 200 },
    ];
    const origPur: PurchaseRecord = {
      id: "pur-var-1",
      purchaseDate: "2026-04-01",
      supplierName: "Kadiyam Grafts",
      plantName: "Mango",
      variety: "Kesar",
      plantSize: "2 ft",
      quantityPurchased: 20,
      costPerUnit: 80,
      totalPurchaseCost: 1600,
      amountPaid: 600,
      balancePayable: 1000,
      paymentStatus: "Partial",
      paymentMode: "Bank",
      paymentVerified: true,
    };
    const purRes = applyPurchaseUpdate(inv, [origPur], [], {
      ...origPur,
      quantityPurchased: 25,
      totalPurchaseCost: 2000,
    });
    assert.equal(purRes.ok, true);
    assert.equal(purRes.data!.nextInventory.length, 1); // Did NOT create duplicate SKU without variety!
    assert.equal(purRes.data!.nextInventory[0].quantityAvailable, 35);
    assert.equal(purRes.data!.updatedPurchase.variety, "Kesar");
    assert.equal(purRes.data!.updatedPurchase.amountPaid, 600);
    assert.equal(purRes.data!.updatedPurchase.balancePayable, 1400);

    const legacySale: SalesRecord = {
      id: "sal-leg-1",
      invoiceNumber: "DS-INV-2026-009",
      saleDate: "2026-04-02",
      customerName: "Srinivas",
      plantName: "Mango",
      variety: "Kesar",
      plantSize: "2 ft",
      quantitySold: 4,
      sellingPrice: 200,
      subtotal: 800,
      discountAmount: 50,
      totalSaleValue: 750,
      amountReceived: 500,
      balanceDue: 250,
      paymentStatus: "Partial",
      paymentVerified: true,
      status: "active",
    };
    const saleRes = applySaleUpdate(purRes.data!.nextInventory, [legacySale], {
      ...legacySale,
      quantitySold: 5,
      totalSaleValue: 950,
    });
    assert.equal(saleRes.ok, true);
    assert.equal(saleRes.data!.nextInventory[0].quantityAvailable, 34); // 35 + 4 - 5 = 34
    assert.equal(saleRes.data!.updatedSale.variety, "Kesar");
    assert.equal(saleRes.data!.updatedSale.discountAmount, 50);
    assert.equal(saleRes.data!.updatedSale.amountReceived, 500);
    assert.equal(saleRes.data!.updatedSale.balanceDue, 450);
  });

  console.log(`\nALL ${passed} PHASE 6 END-TO-END QA & REGRESSION TESTS PASSED.`);
}

runPhase6QA().catch((err) => {
  console.error("Phase 6 QA suite failed:", err);
  process.exit(1);
});
