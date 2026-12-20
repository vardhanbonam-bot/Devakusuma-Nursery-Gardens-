import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  runTransaction,
} from "firebase/firestore";

const PROJECT_ID = "devakusuma-security-test";
const RULES_FILE_NAME = process.env.RULES_FILE || "firestore.rules";
const RULES_PATH = path.resolve(process.cwd(), RULES_FILE_NAME);

async function seedBaseline(testEnv: RulesTestEnvironment) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();

    await setDoc(doc(db, "test", "connection"), { ok: true });

    await setDoc(doc(db, "users", "u-1"), {
      username: "Sri Rama Satya",
      role: "Owner",
      canonicalRole: "Owner",
      pinHash: "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4",
      pinSalt: "salt123456",
      migrationStatus: "verified_migrated",
      active: true,
      avatarColor: "#1B4332",
    });

    await setDoc(doc(db, "inventory", "inv-rose"), {
      plantName: "Rose Plant (Red)",
      plantSize: "Medium",
      quantityAvailable: 50,
      sellingPrice: 85,
    });

    await setDoc(doc(db, "purchases", "pur-1"), {
      purchaseDate: "2026-04-01",
      supplierName: "Venkata Wholesalers",
      plantName: "Rose Plant (Red)",
      plantSize: "Medium",
      quantityPurchased: 50,
      costPerUnit: 40,
      totalPurchaseCost: 2000,
    });

    await setDoc(doc(db, "sales", "sale-active-1"), {
      invoiceNumber: "DS-INV-2026-001",
      saleDate: "2026-04-02",
      customerName: "Raju Farms",
      totalSaleValue: 850,
      status: "active",
      items: [
        { plantName: "Rose Plant (Red)", size: "Medium", quantity: 10, sellingPrice: 85, mrpAtSale: 85 },
      ],
    });

    await setDoc(doc(db, "sales", "sale-cancelled-1"), {
      invoiceNumber: "DS-INV-2026-002",
      saleDate: "2026-04-02",
      customerName: "Cancelled Buyer",
      totalSaleValue: 170,
      status: "cancelled",
      stockRestored: true,
      cancelledBy: "Surendra Bonam",
      cancelledAt: "2026-04-02T12:00:00.000Z",
      items: [
        { plantName: "Rose Plant (Red)", size: "Medium", quantity: 2, sellingPrice: 85, mrpAtSale: 85 },
      ],
    });

    await setDoc(doc(db, "expenses", "exp-1"), {
      date: "2026-04-02",
      category: "Utilities",
      subcategory: "Electricity",
      description: "Pump power",
      amount: 1200,
      paymentMode: "UPI",
      paidTo: "EPDCL",
      createdAt: "2026-04-02T10:00:00.000Z",
      updatedAt: "2026-04-02T10:00:00.000Z",
    });

    await setDoc(doc(db, "stockAdjustments", "adj-1"), {
      inventoryId: "inv-rose",
      plantName: "Rose Plant (Red)",
      plantSize: "Medium",
      adjustmentType: "Damaged",
      quantityChange: -2,
      previousStock: 52,
      newStock: 50,
      reason: "Transit damage",
      date: "2026-04-02",
      operatorName: "Surendra Bonam",
      createdAt: "2026-04-02T09:00:00.000Z",
    });

    await setDoc(doc(db, "settings", "invoiceCounters"), {
      countersByYear: { "2026": 5 },
      updatedAt: "2026-04-02T10:00:00.000Z",
    });

    await setDoc(doc(db, "settings", "branding"), {
      logoUrl: null,
    });
  });
}

async function runTests() {
  const rules = fs.readFileSync(RULES_PATH, "utf8");
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: "127.0.0.1",
      port: 8080,
    },
  });

  let passed = 0;
  async function check(name: string, fn: () => Promise<void>) {
    await testEnv.clearFirestore();
    await fn();
    passed += 1;
    console.log(`PASS [${passed}]: ${name}`);
  }

  try {
    await check("Allows Profile+PIN directory/business reads & rejects unknown/legacy collections", async () => {
      await seedBaseline(testEnv);
      const db = testEnv.unauthenticatedContext().firestore();

      await assertSucceeds(getDoc(doc(db, "test", "connection")));
      await assertSucceeds(getDocs(collection(db, "users")));
      await assertSucceeds(getDocs(collection(db, "inventory")));
      await assertSucceeds(getDocs(collection(db, "stockAdjustments")));
      await assertSucceeds(getDoc(doc(db, "settings", "branding")));
      await assertSucceeds(getDoc(doc(db, "settings", "invoiceCounters")));

      // Legacy Google auth collections and arbitrary paths are denied
      await assertFails(getDoc(doc(db, "authUsers", "owner-uid-1")));
      await assertFails(getDoc(doc(db, "operatorInvites", "a@b.com")));
      await assertFails(getDoc(doc(db, "settings", "ownerBootstrap")));
      await assertFails(setDoc(doc(db, "unknownCollection", "doc1"), { foo: "bar" }));
    });

    await check("Enforces strict schemas, rejects shadow fields, and supports hashed PIN profiles", async () => {
      await seedBaseline(testEnv);
      const db = testEnv.unauthenticatedContext().firestore();

      await assertSucceeds(
        setDoc(doc(db, "users", "u-staff-1"), {
          username: "Shivaji Bonam",
          role: "Sales Staff",
          canonicalRole: "Sales Staff",
          pinHash: "f1e2d3c4b5a6",
          pinSalt: "randomsalt12",
          migrationStatus: "verified_migrated",
          active: true,
          avatarColor: "#3D405B",
        })
      );

      // Shadow field rejected
      await assertFails(
        setDoc(doc(db, "inventory", "inv-bad"), {
          plantName: "Mango",
          plantSize: "2ft",
          quantityAvailable: 10,
          sellingPrice: 120,
          shadowField: "bad",
        })
      );

      // Negative stock rejected
      await assertFails(
        setDoc(doc(db, "inventory", "inv-neg"), {
          plantName: "Mango",
          plantSize: "2ft",
          quantityAvailable: -5,
          sellingPrice: 120,
        })
      );
    });

    await check("Enforces atomic sales, monotonic counters, cancelled invoice lock, and append-only audit logs", async () => {
      await seedBaseline(testEnv);
      const db = testEnv.unauthenticatedContext().firestore();

      // Atomic online sale transaction
      await assertSucceeds(
        runTransaction(db, async (tx) => {
          const counterSnap = await tx.get(doc(db, "settings", "invoiceCounters"));
          const invSnap = await tx.get(doc(db, "inventory", "inv-rose"));
          const nextSeq = Number(counterSnap.data()?.countersByYear?.["2026"] ?? 0) + 1;
          const nextQty = Number(invSnap.data()?.quantityAvailable ?? 0) - 5;

          tx.set(doc(db, "settings", "invoiceCounters"), {
            countersByYear: { "2026": nextSeq },
            updatedAt: new Date().toISOString(),
          });
          tx.set(doc(db, "inventory", "inv-rose"), {
            ...invSnap.data(),
            quantityAvailable: nextQty,
          });
          tx.set(doc(db, "sales", "sale-new-1"), {
            invoiceNumber: `DS-INV-2026-00${nextSeq}`,
            saleDate: "2026-04-03",
            customerName: "Walk-in Buyer",
            totalSaleValue: 425,
            status: "active",
            items: [{ plantName: "Rose Plant (Red)", size: "Medium", quantity: 5, sellingPrice: 85, mrpAtSale: 85 }],
          });
        })
      );

      // Counter rollback rejected
      await assertFails(
        setDoc(doc(db, "settings", "invoiceCounters"), {
          countersByYear: { "2026": 2 },
          updatedAt: new Date().toISOString(),
        })
      );

      // Cancelled sales cannot be reactivated or deleted
      await assertFails(updateDoc(doc(db, "sales", "sale-cancelled-1"), { status: "active" }));
      await assertFails(deleteDoc(doc(db, "sales", "sale-active-1")));

      // Append-only stockAdjustments cannot be updated or deleted
      await assertFails(updateDoc(doc(db, "stockAdjustments", "adj-1"), { quantityChange: 0 }));
      await assertFails(deleteDoc(doc(db, "stockAdjustments", "adj-1")));
    });

    console.log(`\nALL ${passed} FIRESTORE SECURITY TEST GROUPS PASSED.`);
  } finally {
    await testEnv.cleanup();
  }
}

runTests().catch((err) => {
  console.error("Security test suite failed:", err);
  process.exit(1);
});
