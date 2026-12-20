import assert from "node:assert/strict";
import {
  createPinCredentials,
  getRolePermissions,
  isValidPinFormat,
  reviewLegacyRoleMapping,
  resolveAuthoritativeRole,
  resolveProfileRole,
  sanitizeUserForBackup,
  stripPinsFromUsers,
  verifyProfilePin,
} from "../src/lib/authRbac";
import {
  CURRENT_SCHEMA_VERSION,
  STORAGE_KEYS,
  runSafeLocalMigration,
} from "../src/lib/migration";
import {
  createBackupBundle,
  validateBackupFile,
  restoreBackupToLocalStorage,
  rollbackLastLocalRestore,
} from "../src/lib/backup";
import {
  applyInventoryAdd,
  applySaleAdd,
  applySaleCancel,
} from "../src/lib/inventoryEngine";
import {
  commitOnlineSaleTransaction,
  reconcileOfflineInvoicesTransaction,
  TransactionContextPort,
  TransactionRunner,
} from "../src/lib/firebase";
import type { AuthUserRecord, InventoryItem, NurseryUser, SalesRecord } from "../src/types";

// Minimal in-memory LocalStorage polyfill for Node verification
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
function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  return Promise.resolve(fn()).then(() => {
    passed += 1;
    console.log(`PASS [${passed}]: ${name}`);
  });
}

async function run() {
  const mockStorage = createMockLocalStorage();
  Object.defineProperty(globalThis, "localStorage", {
    value: mockStorage,
    configurable: true,
    writable: true,
  });

  await test("4-role permission matrix enforces strict least privilege", () => {
    const owner = getRolePermissions("Owner");
    const manager = getRolePermissions("Manager");
    const salesStaff = getRolePermissions("Sales Staff");
    const viewer = getRolePermissions("Viewer");

    assert.equal(owner.manageUsers, true);
    assert.equal(owner.manageBranding, true);
    assert.equal(owner.restoreBackup, true);
    assert.equal(owner.deletePurchase, true);

    assert.equal(manager.editInventory, true);
    assert.equal(manager.stockAdjust, true);
    assert.equal(manager.editOrCancelSale, true);
    assert.equal(manager.exportBackup, true);
    assert.equal(manager.deletePurchase, false);
    assert.equal(manager.deleteExpenseOrCategory, false);
    assert.equal(manager.manageUsers, false);
    assert.equal(manager.restoreBackup, false);

    assert.equal(salesStaff.createSale, true);
    assert.equal(salesStaff.editOrCancelSale, false);
    assert.equal(salesStaff.editInventory, false);
    assert.equal(salesStaff.createPurchase, false);
    assert.equal(salesStaff.createOrEditExpense, false);
    assert.equal(salesStaff.exportBackup, false);

    assert.equal(viewer.viewDashboard, true);
    assert.equal(viewer.viewInventory, true);
    assert.equal(viewer.createSale, false);
    assert.equal(viewer.editInventory, false);
  });

  await test("Legacy role review never auto-promotes unverified/manager roles to Owner", () => {
    const headManager = reviewLegacyRoleMapping("Head - Manager");
    assert.equal(headManager.suggestedRole, "Manager");
    assert.equal(headManager.requiresOwnerVerification, true);

    const stalwart = reviewLegacyRoleMapping("Stalwart");
    assert.equal(stalwart.suggestedRole, "Owner");
    assert.equal(stalwart.requiresOwnerVerification, true);

    const asst = reviewLegacyRoleMapping("Assistant Manager");
    assert.equal(asst.suggestedRole, "Sales Staff");

    const unknown = reviewLegacyRoleMapping("CustomLegacyTitle");
    assert.equal(unknown.suggestedRole, "Viewer");
  });

  await test("Authoritative runtime role rejects disabled or null auth records", () => {
    const disabledOwner: AuthUserRecord = {
      uid: "u1",
      email: "a@b.com",
      displayName: "A",
      role: "Owner",
      active: false,
    };
    assert.equal(resolveAuthoritativeRole(disabledOwner), null);
    assert.equal(resolveAuthoritativeRole(null), null);
    assert.equal(resolveAuthoritativeRole({ ...disabledOwner, active: true }), "Owner");
  });

  await test("Profile + PIN auth hashes new PINs, verifies legacy PINs, and enforces active profile roles", async () => {
    assert.equal(isValidPinFormat("1234"), true);
    assert.equal(isValidPinFormat("12345678"), true);
    assert.equal(isValidPinFormat("123"), false);
    assert.equal(isValidPinFormat("12ab"), false);

    const creds = await createPinCredentials("4321");
    assert.ok(creds.pinHash.length >= 16);
    assert.ok(creds.pinSalt.length >= 12);

    const hashedProfile: NurseryUser = {
      id: "u-hashed",
      username: "Owner Profile",
      role: "Owner",
      canonicalRole: "Owner",
      pinHash: creds.pinHash,
      pinSalt: creds.pinSalt,
      active: true,
      avatarColor: "#1B4332",
    };

    assert.equal(await verifyProfilePin(hashedProfile, "4321"), true);
    assert.equal(await verifyProfilePin(hashedProfile, "0000"), false);
    assert.equal(await verifyProfilePin({ ...hashedProfile, active: false }, "4321"), false);

    const legacyProfile: NurseryUser = {
      id: "u-legacy",
      username: "Sri Rama Satya",
      role: "Stalwart",
      pin: "2004",
      avatarColor: "#5A5A40",
    };
    assert.equal(await verifyProfilePin(legacyProfile, "2004"), true);
    assert.equal(await verifyProfilePin(legacyProfile, "9999"), false);

    assert.equal(resolveProfileRole(legacyProfile), "Owner");
    assert.equal(resolveProfileRole({ ...legacyProfile, role: "Salesman" }), "Sales Staff");
    assert.equal(resolveProfileRole({ ...hashedProfile, active: false }), null);

    const sanitizedHashed = sanitizeUserForBackup(hashedProfile);
    assert.equal("pinHash" in sanitizedHashed, false);
    assert.equal("pinSalt" in sanitizedHashed, false);
  });

  await test("v4 -> v5 safe migration preserves all historical collections, IDs, and legacy PINs until verified", () => {
    mockStorage.clear();
    const legacyInv: InventoryItem[] = [
      { id: "inv-1", plantName: "Mango", variety: "Banganapalli", plantSize: "2ft", quantityAvailable: 40, sellingPrice: 150 },
    ];
    const legacyUsers: NurseryUser[] = [
      { id: "u-1", username: "Sri Rama Satya", role: "Stalwart", pin: "2004", avatarColor: "#5A5A40" },
      { id: "u-2", username: "Surendra Bonam", role: "Head - Manager", pin: "7890", avatarColor: "#3D405B" },
    ];
    mockStorage.setItem(STORAGE_KEYS.schemaVersion, "4");
    mockStorage.setItem(STORAGE_KEYS.inventory, JSON.stringify(legacyInv));
    mockStorage.setItem(STORAGE_KEYS.users, JSON.stringify(legacyUsers));

    const report = runSafeLocalMigration(mockStorage);
    assert.equal(report.status, "migrated");
    assert.equal(report.toVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(report.toVersion, 5);

    const migratedInv = JSON.parse(mockStorage.getItem(STORAGE_KEYS.inventory)!) as InventoryItem[];
    assert.equal(migratedInv.length, 1);
    assert.equal(migratedInv[0].id, "inv-1");

    const migratedUsers = JSON.parse(mockStorage.getItem(STORAGE_KEYS.users)!) as NurseryUser[];
    assert.equal(migratedUsers.length, 2);
    assert.equal(migratedUsers[0].pin, "2004");
    assert.equal(migratedUsers[1].pin, "7890");
  });

  await test("Backup bundle creation & sanitization strip all plaintext PINs while keeping user profiles", () => {
    const usersWithPins: NurseryUser[] = [
      { id: "u-1", username: "Sri Rama Satya", role: "Stalwart", pin: "2004", avatarColor: "#5A5A40" },
      { id: "u-4", username: "Shivaji Bonam", role: "Assistant Manager", pin: "1111", avatarColor: "#A3B18A" },
    ];

    const sanitized = sanitizeUserForBackup(usersWithPins[0]);
    assert.equal("pin" in sanitized, false);
    assert.equal(stripPinsFromUsers(usersWithPins).every((u) => !("pin" in u)), true);

    const bundle = createBackupBundle({
      inventory: [{ id: "inv-1", plantName: "Rose", plantSize: "1ft", quantityAvailable: 10, sellingPrice: 50 }],
      purchases: [],
      sales: [],
      expenses: [],
      expenseCategories: [],
      expenseSubcategories: [],
      users: usersWithPins,
      appLogo: "/logo.svg",
      language: "en",
      source: "production",
    });

    const serialized = JSON.stringify(bundle);
    assert.equal(serialized.includes("2004"), false);
    assert.equal(serialized.includes("1111"), false);

    const validation = validateBackupFile(serialized);
    assert.equal(validation.valid, true);
    assert.equal(validation.bundle?.data.users.length, 2);
    assert.equal("pin" in validation.bundle!.data.users[0], false);

    // Verify local restore + rollback cleanly
    const restoreRes = restoreBackupToLocalStorage(validation.bundle!, mockStorage);
    assert.equal(restoreRes.success, true);
    const rollbackOk = rollbackLastLocalRestore(mockStorage);
    assert.equal(rollbackOk, true);
  });

  await test("Regression: inventory, atomic sales, invoice numbering, soft-cancel, and offline reconciliation remain intact", async () => {
    const addInv = applyInventoryAdd([], {
      plantName: "Hibiscus",
      variety: "Red",
      plantSize: "Medium",
      quantityAvailable: 20,
      sellingPrice: 60,
    });
    assert.equal(addInv.ok, true);
    const invList = addInv.data!.nextInventory;

    // Mock Firestore transaction store
    const cloudStore = new Map<string, Record<string, any>>();
    cloudStore.set(`inventory/${invList[0].id}`, { ...invList[0] });
    cloudStore.set("settings/invoiceCounters", { countersByYear: { "2026": 10 }, updatedAt: "" });

    const runner: TransactionRunner = async (fn) => {
      const staged: { key: string; val: Record<string, any> }[] = [];
      const tx: TransactionContextPort = {
        async getDoc(col, id) {
          const v = cloudStore.get(`${col}/${id}`);
          return v ? JSON.parse(JSON.stringify(v)) : null;
        },
        setDoc(col, id, data) {
          staged.push({ key: `${col}/${id}`, val: JSON.parse(JSON.stringify(data)) });
        },
      };
      const out = await fn(tx);
      for (const s of staged) cloudStore.set(s.key, s.val);
      return out;
    };

    const draftRes = applySaleAdd(
      invList,
      [],
      {
        saleDate: "2026-04-10",
        customerName: "Kadiyam Buyer",
        items: [{ plantName: "Hibiscus", variety: "Red", size: "Medium", quantity: 4, sellingPrice: 60, mrpAtSale: 60 }],
        totalSaleValue: 240,
      },
      "Shivaji Bonam",
      { invoiceCounters: { id: "invoiceCounters", countersByYear: { "2026": 10 }, updatedAt: "" } }
    );
    assert.equal(draftRes.ok, true);

    const onlineRes = await commitOnlineSaleTransaction({
      saleDraft: draftRes.data!.createdSale,
      affectedInventoryItems: invList,
      runner,
    });
    assert.equal(onlineRes.committedSale.invoiceNumber, "DS-INV-2026-011");
    assert.equal(onlineRes.mutatedInventoryItems[0].quantityAvailable, 16);

    // Offline invoice collision reconciliation
    const offlineSale: SalesRecord = {
      id: "sale-offline-1",
      invoiceNumber: "DS-INV-2026-011",
      saleDate: "2026-04-10",
      customerName: "Offline Customer",
      items: [{ plantName: "Hibiscus", variety: "Red", size: "Medium", quantity: 2, sellingPrice: 60, mrpAtSale: 60 }],
      totalSaleValue: 120,
      offlinePendingSync: true,
    };
    const reconRes = await reconcileOfflineInvoicesTransaction({
      offlineSales: [offlineSale],
      cloudSales: [onlineRes.committedSale],
      localInventory: onlineRes.mutatedInventoryItems,
      fallbackCounters: onlineRes.nextCounters,
      runner,
    });
    assert.equal(reconRes.reconciledSales.length, 1);
    assert.equal(reconRes.reconciledSales[0].invoiceNumber, "DS-INV-2026-012");
    assert.equal(reconRes.collisionsResolved.length, 1);

    // Cancel restores stock once
    const cancelRes = applySaleCancel(
      [cloudStore.get(`inventory/${invList[0].id}`) as InventoryItem],
      [onlineRes.committedSale],
      onlineRes.committedSale.id,
      { cancelledBy: "Surendra Bonam", reason: "Customer return" }
    );
    assert.equal(cancelRes.ok, true);
    assert.equal(cancelRes.data!.mutatedInventoryItems[0].quantityAvailable, 18);
  });

  console.log(`\nALL ${passed} PHASE 5 AUTH/RBAC & REGRESSION TESTS PASSED.`);
}

run().catch((err) => {
  console.error("Phase 5 test suite failed:", err);
  process.exit(1);
});
