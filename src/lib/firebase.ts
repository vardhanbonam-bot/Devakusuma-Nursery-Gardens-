import { initializeApp, getApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import {
  getFirestore,
  collection,
  getDocs,
  getDoc,
  getDocFromServer,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  writeBatch,
  onSnapshot,
  runTransaction,
} from "firebase/firestore";
import config from "../../firebase-applet-config.json";
import type {
  InventoryItem,
  InvoiceCounterState,
  NurseryUser,
  SalesRecord,
} from "../types";
import {
  advanceInvoiceCounters,
  aggregateSaleDemand,
  extractInvoiceSequence,
  findMatchingInventoryIndex,
  getSaleLines,
} from "./inventoryEngine";

// Initialize Firebase
const firebaseConfig = {
  apiKey: config.apiKey,
  authDomain: config.authDomain,
  projectId: config.projectId,
  storageBucket: config.storageBucket,
  messagingSenderId: config.messagingSenderId,
  appId: config.appId,
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Connect to the specific custom database ID provided in config
export const db = getFirestore(app, config.firestoreDatabaseId || "(default)");
export const auth = getAuth(app);

// Startup Firestore connection validation (required by Firebase integration guidelines)
export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration (Firestore client is offline).");
    }
  }
}

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errMessage = error instanceof Error ? error.message : String(error);
  const current = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: errMessage,
    authInfo: {
      userId: current?.uid ?? null,
      email: current?.email ?? null,
      emailVerified: current?.emailVerified ?? null,
      isAnonymous: current?.isAnonymous ?? null,
      tenantId: current?.tenantId ?? null,
      providerInfo:
        current?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error details: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// ============================================================================
// OPERATOR PROFILE & PIN DIRECTORY HELPERS (NO GOOGLE AUTH)
// ============================================================================

export async function fetchOperatorDirectory(): Promise<NurseryUser[]> {
  try {
    const querySnapshot = await getDocs(collection(db, "users"));
    const items: NurseryUser[] = [];
    querySnapshot.forEach((d) => {
      items.push({ id: d.id, ...d.data() } as NurseryUser);
    });
    return items;
  } catch (error) {
    console.warn("Could not load operator profiles from Firestore; falling back to local cache:", error);
    return [];
  }
}

export async function upsertOperatorProfile(user: NurseryUser): Promise<void> {
  const path = `users/${user.id}`;
  try {
    const cleanData = JSON.parse(JSON.stringify(user));
    delete cleanData.id;
    await setDoc(doc(db, "users", user.id), cleanData);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateOperatorPinCredentials(params: {
  userId: string;
  pinHash: string;
  pinSalt: string;
  clearLegacyPin?: boolean;
}): Promise<void> {
  const path = `users/${params.userId}`;
  try {
    const payload: Record<string, unknown> = {
      pinHash: params.pinHash,
      pinSalt: params.pinSalt,
      migrationStatus: "verified_migrated",
      authTestedAt: new Date().toISOString(),
    };
    if (params.clearLegacyPin) {
      payload.pin = deleteField();
    }
    await updateDoc(doc(db, "users", params.userId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOperatorProfile(userId: string): Promise<void> {
  const path = `users/${userId}`;
  try {
    await deleteDoc(doc(db, "users", userId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateOperatorAvatar(
  user: NurseryUser,
  avatarImage: string | null
): Promise<void> {
  const path = `users/${user.id}`;
  try {
    const ref = doc(db, "users", user.id);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, { avatarImage });
    } else {
      const cleanData = JSON.parse(JSON.stringify({ ...user, avatarImage }));
      delete cleanData.id;
      await setDoc(ref, cleanData);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// ============================================================================
// GENERIC FIRESTORE SYNC HELPERS (AUTH-GATED & BOUNDED)
// ============================================================================

export async function fetchCollection<T>(collectionName: string): Promise<T[]> {
  try {
    const querySnapshot = await getDocs(collection(db, collectionName));
    const items: T[] = [];
    querySnapshot.forEach((d) => {
      items.push({ id: d.id, ...d.data() } as T);
    });
    return items;
  } catch (error) {
    console.error(`Error loading collection ${collectionName} from Firestore:`, error);
    handleFirestoreError(error, OperationType.LIST, collectionName);
  }
}

export async function saveItem(collectionName: string, id: string, data: any): Promise<void> {
  const path = `${collectionName}/${id}`;
  try {
    const cleanData = JSON.parse(JSON.stringify(data));
    if (cleanData.id) delete cleanData.id;
    await setDoc(doc(db, collectionName, id), cleanData);
  } catch (error) {
    console.error(`Error saving item ${id} to collection ${collectionName}:`, error);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeItem(collectionName: string, id: string): Promise<void> {
  const path = `${collectionName}/${id}`;
  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (error) {
    console.error(`Error removing item ${id} from collection ${collectionName}:`, error);
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchDocSafe<T>(collectionName: string, id: string): Promise<T | null> {
  const path = `${collectionName}/${id}`;
  try {
    const snap = await getDoc(doc(db, collectionName, id));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() } as T;
  } catch (error) {
    console.warn(`Could not read document ${path}:`, error);
    return null;
  }
}

export async function clearCollection(collectionName: string, ids: string[]): Promise<void> {
  try {
    const CHUNK_SIZE = 450;
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      ids.slice(i, i + CHUNK_SIZE).forEach((id) => {
        batch.delete(doc(db, collectionName, id));
      });
      await batch.commit();
    }
  } catch (error) {
    console.error(`Error clearing collection ${collectionName}:`, error);
    handleFirestoreError(error, OperationType.DELETE, collectionName);
  }
}

export function subscribeCollection<T>(
  collectionName: string,
  onUpdate: (items: T[]) => void,
  onError?: (error: any) => void
): () => void {
  return onSnapshot(
    collection(db, collectionName),
    (snapshot) => {
      const items: T[] = [];
      snapshot.forEach((d) => {
        items.push({ id: d.id, ...d.data() } as T);
      });
      onUpdate(items);
    },
    (error) => {
      console.error(`Error subscribing to ${collectionName}:`, error);
      if (onError) onError(error);
    }
  );
}

export function subscribeDocument<T>(
  collectionName: string,
  docId: string,
  onUpdate: (item: T | null) => void,
  onError?: (error: any) => void
): () => void {
  return onSnapshot(
    doc(db, collectionName, docId),
    (snapshot) => {
      if (!snapshot.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate({ id: snapshot.id, ...snapshot.data() } as T);
    },
    (error) => {
      console.error(`Error subscribing to ${collectionName}/${docId}:`, error);
      if (onError) onError(error);
    }
  );
}

export interface AtomicBatchOperation {
  type: "set" | "delete";
  collectionName: string;
  id: string;
  data?: unknown;
}

export async function commitAtomicBatch(operations: AtomicBatchOperation[]): Promise<void> {
  if (operations.length === 0) return;
  const CHUNK_SIZE = 450;
  try {
    for (let i = 0; i < operations.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const chunk = operations.slice(i, i + CHUNK_SIZE);
      for (const op of chunk) {
        const ref = doc(db, op.collectionName, op.id);
        if (op.type === "delete") {
          batch.delete(ref);
        } else {
          const cleanData = JSON.parse(JSON.stringify(op.data ?? {}));
          if (cleanData.id) delete cleanData.id;
          batch.set(ref, cleanData);
        }
      }
      await batch.commit();
    }
  } catch (error) {
    console.error("Error committing atomic Firestore batch:", error);
    handleFirestoreError(
      error,
      OperationType.WRITE,
      operations.map((o) => `${o.collectionName}/${o.id}`).join(",")
    );
  }
}

// ============================================================================
// ATOMIC INVOICE COUNTER + STOCK FIRESTORE TRANSACTION & OFFLINE RECONCILER
// ============================================================================

export interface TransactionContextPort {
  getDoc: (collectionName: string, id: string) => Promise<Record<string, any> | null>;
  setDoc: (collectionName: string, id: string, data: Record<string, any>) => void;
}

export type TransactionRunner = <T>(fn: (tx: TransactionContextPort) => Promise<T>) => Promise<T>;

export const defaultFirestoreTransactionRunner: TransactionRunner = async <T>(
  fn: (tx: TransactionContextPort) => Promise<T>
): Promise<T> => {
  return runTransaction(db, async (firestoreTx) => {
    const port: TransactionContextPort = {
      async getDoc(collectionName: string, id: string) {
        const snap = await firestoreTx.get(doc(db, collectionName, id));
        return snap.exists() ? (snap.data() as Record<string, any>) : null;
      },
      setDoc(collectionName: string, id: string, data: Record<string, any>) {
        const cleanData = JSON.parse(JSON.stringify(data));
        if (cleanData.id) delete cleanData.id;
        firestoreTx.set(doc(db, collectionName, id), cleanData);
      },
    };
    return fn(port);
  });
};

function getYearKeyFromDate(saleDate?: string): string {
  if (saleDate && /^\d{4}/.test(saleDate)) {
    return saleDate.slice(0, 4);
  }
  return String(new Date().getFullYear());
}

function getMaxSeqFromSalesForYear(sales: SalesRecord[], yearKey: string): number {
  let maxSeq = 0;
  for (const s of sales) {
    const parsed = extractInvoiceSequence(s.invoiceNumber);
    if (parsed && parsed.year === yearKey && parsed.seq > maxSeq) {
      maxSeq = parsed.seq;
    }
  }
  return maxSeq;
}

export function isBusinessStockError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.startsWith("INSUFFICIENT_CLOUD_STOCK:") || msg.startsWith("MISSING_CLOUD_ITEM:");
}

export function extractBusinessStockErrorMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/^INSUFFICIENT_CLOUD_STOCK:\s*/, "").replace(/^MISSING_CLOUD_ITEM:\s*/, "");
}

export async function commitOnlineSaleTransaction(params: {
  saleDraft: SalesRecord;
  affectedInventoryItems: InventoryItem[];
  existingSales?: SalesRecord[];
  fallbackCounters?: InvoiceCounterState;
  runner?: TransactionRunner;
}): Promise<{
  committedSale: SalesRecord;
  mutatedInventoryItems: InventoryItem[];
  nextCounters: InvoiceCounterState;
}> {
  const {
    saleDraft,
    affectedInventoryItems,
    existingSales = [],
    fallbackCounters,
    runner = defaultFirestoreTransactionRunner,
  } = params;

  const yearKey = getYearKeyFromDate(saleDraft.saleDate);
  const lines = getSaleLines(saleDraft);
  const demands = aggregateSaleDemand(lines);

  return runner(async (tx) => {
    const counterData = await tx.getDoc("settings", "invoiceCounters");
    const invSnaps = await Promise.all(
      demands.map(async (demand) => {
        const localIdx = findMatchingInventoryIndex(affectedInventoryItems, {
          plantName: demand.plantName,
          variety: demand.variety,
          plantSize: demand.size,
        });
        const localItem = localIdx !== -1 ? affectedInventoryItems[localIdx] : undefined;
        if (!localItem) {
          throw new Error(`MISSING_CLOUD_ITEM: "${demand.label}" could not be matched to an inventory ID.`);
        }
        const cloudInv = await tx.getDoc("inventory", localItem.id);
        return { demand, localItem, cloudInv };
      })
    );

    const updatedItems: InventoryItem[] = [];
    for (const { demand, localItem, cloudInv } of invSnaps) {
      const liveQty = cloudInv
        ? Number(cloudInv.quantityAvailable ?? 0)
        : localItem.quantityAvailable;

      if (liveQty < demand.totalQuantity) {
        throw new Error(
          `INSUFFICIENT_CLOUD_STOCK: Insufficient live stock for ${demand.label}: requested ${demand.totalQuantity} units, but only ${liveQty} units remain in synchronized cloud inventory.`
        );
      }

      const nextInvItem: InventoryItem = {
        ...(cloudInv ? ({ id: localItem.id, ...cloudInv } as InventoryItem) : localItem),
        quantityAvailable: liveQty - demand.totalQuantity,
      };
      updatedItems.push(nextInvItem);
    }

    const cloudByYear: Record<string, number> =
      counterData && typeof counterData.countersByYear === "object" && counterData.countersByYear !== null
        ? { ...counterData.countersByYear }
        : {};

    const cloudFloor =
      typeof cloudByYear[yearKey] === "number" && Number.isInteger(cloudByYear[yearKey])
        ? cloudByYear[yearKey]
        : 0;
    const localCounterFloor = fallbackCounters?.countersByYear?.[yearKey] ?? 0;
    const knownSalesFloor = getMaxSeqFromSalesForYear(existingSales, yearKey);

    const nextSeq = Math.max(cloudFloor, localCounterFloor, knownSalesFloor) + 1;
    const assignedInvoiceNumber = `DS-INV-${yearKey}-${String(nextSeq).padStart(3, "0")}`;
    const nowIso = new Date().toISOString();

    const nextByYear: Record<string, number> = {
      ...cloudByYear,
      [yearKey]: nextSeq,
    };

    const committedSale: SalesRecord = {
      ...saleDraft,
      invoiceNumber: assignedInvoiceNumber,
      offlinePendingSync: false,
      updatedAt: nowIso,
    };

    tx.setDoc("settings", "invoiceCounters", {
      countersByYear: nextByYear,
      updatedAt: nowIso,
    });

    for (const inv of updatedItems) {
      tx.setDoc("inventory", inv.id, inv);
    }

    tx.setDoc("sales", committedSale.id, committedSale);

    return {
      committedSale,
      mutatedInventoryItems: updatedItems,
      nextCounters: {
        id: "invoiceCounters",
        countersByYear: nextByYear,
        updatedAt: nowIso,
      },
    };
  });
}

export async function reconcileOfflineInvoicesTransaction(params: {
  offlineSales: SalesRecord[];
  cloudSales: SalesRecord[];
  localInventory: InventoryItem[];
  fallbackCounters?: InvoiceCounterState;
  runner?: TransactionRunner;
}): Promise<{
  reconciledSales: SalesRecord[];
  collisionsResolved: { saleId: string; oldInvoiceNumber: string; newInvoiceNumber: string }[];
  nextCounters: InvoiceCounterState;
  warnings: string[];
}> {
  const {
    offlineSales,
    cloudSales,
    localInventory,
    fallbackCounters,
    runner = defaultFirestoreTransactionRunner,
  } = params;

  const pending = offlineSales.filter((s) => s.offlinePendingSync === true);
  if (pending.length === 0) {
    return {
      reconciledSales: [],
      collisionsResolved: [],
      nextCounters: fallbackCounters ?? { id: "invoiceCounters", countersByYear: {}, updatedAt: "" },
      warnings: [],
    };
  }

  let latestCounters: InvoiceCounterState = fallbackCounters
    ? {
        id: "invoiceCounters",
        countersByYear: { ...fallbackCounters.countersByYear },
        updatedAt: fallbackCounters.updatedAt,
      }
    : { id: "invoiceCounters", countersByYear: {}, updatedAt: "" };

  const reconciledSales: SalesRecord[] = [];
  const collisionsResolved: { saleId: string; oldInvoiceNumber: string; newInvoiceNumber: string }[] = [];
  const warnings: string[] = [];

  const claimedNumbers = new Set<string>(
    cloudSales.filter((s) => !s.offlinePendingSync).map((s) => s.invoiceNumber)
  );

  for (const draft of pending) {
    try {
      const result = await runner(async (tx) => {
        const counterData = await tx.getDoc("settings", "invoiceCounters");
        const existingSaleDoc = await tx.getDoc("sales", draft.id);

        const cloudByYear: Record<string, number> =
          counterData && typeof counterData.countersByYear === "object" && counterData.countersByYear !== null
            ? { ...counterData.countersByYear }
            : {};

        const yearKey = getYearKeyFromDate(draft.saleDate);
        const parsedDraft = extractInvoiceSequence(draft.invoiceNumber);

        const lines = getSaleLines(draft);
        const demands = aggregateSaleDemand(lines);
        const invReads = !existingSaleDoc
          ? await Promise.all(
              demands.map(async (demand) => {
                const idx = findMatchingInventoryIndex(localInventory, {
                  plantName: demand.plantName,
                  variety: demand.variety,
                  plantSize: demand.size,
                });
                const localItem = idx !== -1 ? localInventory[idx] : undefined;
                if (!localItem) return { demand, localItem: undefined, cloudInv: null };
                const cloudInv = await tx.getDoc("inventory", localItem.id);
                return { demand, localItem, cloudInv };
              })
            )
          : [];

        const hasCollision = claimedNumbers.has(draft.invoiceNumber);
        const cloudSeqFloor =
          typeof cloudByYear[yearKey] === "number" && Number.isInteger(cloudByYear[yearKey])
            ? cloudByYear[yearKey]
            : 0;
        const localSeqFloor = latestCounters.countersByYear[yearKey] ?? 0;
        const cloudSalesSeqFloor = getMaxSeqFromSalesForYear(cloudSales, yearKey);

        let finalInvoiceNumber = draft.invoiceNumber;
        let finalSeq = Math.max(cloudSeqFloor, localSeqFloor, cloudSalesSeqFloor);

        if (hasCollision) {
          finalSeq = finalSeq + 1;
          finalInvoiceNumber = `DS-INV-${yearKey}-${String(finalSeq).padStart(3, "0")}`;
        } else if (parsedDraft && parsedDraft.year === yearKey) {
          finalSeq = Math.max(finalSeq, parsedDraft.seq);
        }

        const nowIso = new Date().toISOString();
        const nextByYear: Record<string, number> = {
          ...cloudByYear,
          [yearKey]: finalSeq,
        };

        const syncedSale: SalesRecord = {
          ...draft,
          invoiceNumber: finalInvoiceNumber,
          offlinePendingSync: false,
          updatedAt: nowIso,
        };

        const localWarnings: string[] = [];
        for (const { demand, localItem, cloudInv } of invReads) {
          if (!localItem || !cloudInv) continue;
          const cloudQty = Number(cloudInv.quantityAvailable ?? 0);
          const nextQty = Math.max(0, cloudQty - demand.totalQuantity);
          if (cloudQty < demand.totalQuantity) {
            localWarnings.push(
              `Offline sync note for ${finalInvoiceNumber} (${demand.label}): cloud stock was ${cloudQty} vs ${demand.totalQuantity} sold offline; stock clamped to 0 for manual review.`
            );
          }
          tx.setDoc("inventory", localItem.id, {
            ...cloudInv,
            quantityAvailable: nextQty,
          });
        }

        tx.setDoc("settings", "invoiceCounters", {
          countersByYear: nextByYear,
          updatedAt: nowIso,
        });
        tx.setDoc("sales", syncedSale.id, syncedSale);

        return {
          syncedSale,
          collided: hasCollision,
          nextCounters: {
            id: "invoiceCounters",
            countersByYear: nextByYear,
            updatedAt: nowIso,
          },
          localWarnings,
        };
      });

      claimedNumbers.add(result.syncedSale.invoiceNumber);
      latestCounters = advanceInvoiceCounters(result.nextCounters, result.syncedSale.invoiceNumber);
      reconciledSales.push(result.syncedSale);
      warnings.push(...result.localWarnings);

      if (result.collided) {
        collisionsResolved.push({
          saleId: draft.id,
          oldInvoiceNumber: draft.invoiceNumber,
          newInvoiceNumber: result.syncedSale.invoiceNumber,
        });
      }
    } catch (err) {
      warnings.push(
        `Could not reconcile offline invoice ${draft.invoiceNumber}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return {
    reconciledSales,
    collisionsResolved,
    nextCounters: latestCounters,
    warnings,
  };
}
