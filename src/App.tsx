import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  InventoryItem,
  PurchaseRecord,
  SalesRecord,
  NurseryUser,
  ExpenseRecord,
  ExpenseCategory,
  ExpenseSubcategory,
  StockAdjustmentRecord,
  StockAdjustmentType,
  InventoryOperationResult,
  InvoiceCounterState,
  CanonicalRole,
} from "./types";
import { INITIAL_INVENTORY, INITIAL_PURCHASES, INITIAL_SALES, INITIAL_EXPENSES } from "./sampleData";
import { motion, AnimatePresence, MotionConfig, type Variants } from "motion/react";
import {
  testConnection,
  fetchCollection,
  fetchDocSafe,
  saveItem,
  removeItem,
  subscribeCollection,
  subscribeDocument,
  fetchOperatorDirectory,
  upsertOperatorProfile,
  updateOperatorPinCredentials,
  deleteOperatorProfile,
  updateOperatorAvatar,
  commitAtomicBatch,
  AtomicBatchOperation,
  commitOnlineSaleTransaction,
  reconcileOfflineInvoicesTransaction,
  isBusinessStockError,
  extractBusinessStockErrorMessage,
} from "./lib/firebase";
import {
  createPinCredentials,
  getRolePermissions,
  isValidPinFormat,
  resolveProfileRole,
  verifyProfilePin,
} from "./lib/authRbac";
import {
  Language,
  clearEntryLanguageConfirmation,
  confirmEntryLanguage,
  getGlobalSavedLanguage,
  hasGlobalSavedLanguage,
  isEntryLanguageConfirmed,
  translateRole,
  useLanguage,
} from "./lib/LanguageContext";
import {
  STORAGE_KEYS,
  MigrationReport,
  runSafeLocalMigration,
  safeReadLocalArray,
  safeReadInvoiceCounters,
  normalizeFirestoreCollectionInMemory,
  validateAndNormalizeInventoryRecord,
  validateAndNormalizePurchaseRecord,
  validateAndNormalizeSalesRecord,
  validateAndNormalizeExpenseRecord,
  validateAndNormalizeStockAdjustmentRecord,
  validateAndNormalizeCategoryRecord,
  validateAndNormalizeSubcategoryRecord,
  validateAndNormalizeUserRecord,
} from "./lib/migration";
import {
  applyInventoryAdd,
  applyInventoryUpdate,
  applyInventoryDelete,
  applyInventoryBulkImport,
  applyStockAdjustment,
  applyPurchaseAdd,
  applyPurchaseUpdate,
  applyPurchaseDelete,
  applySaleAdd,
  applySaleUpdate,
  applySaleCancel,
  advanceInvoiceCounters,
} from "./lib/inventoryEngine";
import { isLinkedPurchaseExpense } from "./lib/financeEngine";
import { NurseryBackupBundle, restoreBackupToLocalStorage } from "./lib/backup";

// Components
import DashboardView from "./components/DashboardView";
import InventoryView from "./components/InventoryView";
import PurchaseView from "./components/PurchaseView";
import SalesView from "./components/SalesView";
import ExpensesView from "./components/ExpensesView";
import SignInView from "./components/SignInView";
import LanguageSelectionView from "./components/LanguageSelectionView";
import BrandingModal from "./components/BrandingModal";
import NeonPlantLogo from "./components/NeonPlantLogo";
import { OfflineIndicator } from "./components/MobilePwaWidgets";

// Icons
import { Sprout, LayoutDashboard, Trees, ShoppingCart, ShoppingBag, Leaf, LogOut, User, AlertTriangle, Landmark } from "lucide-react";

type AppTabId = "dashboard" | "inventory" | "purchase" | "sales" | "expenses";

const NAV_TABS: {
  id: AppTabId;
  desktopId: string;
  mobileId: string;
  labelKey: "dashboard" | "inventory" | "purchase" | "sales" | "expenses";
  Icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "dashboard", desktopId: "tab-dashboard", mobileId: "mobile-tab-dashboard", labelKey: "dashboard", Icon: LayoutDashboard },
  { id: "inventory", desktopId: "tab-inventory", mobileId: "mobile-tab-inventory", labelKey: "inventory", Icon: Trees },
  { id: "purchase", desktopId: "tab-purchase", mobileId: "mobile-tab-purchase", labelKey: "purchase", Icon: ShoppingCart },
  { id: "sales", desktopId: "tab-sales", mobileId: "mobile-tab-sales", labelKey: "sales", Icon: ShoppingBag },
  { id: "expenses", desktopId: "tab-expenses", mobileId: "mobile-tab-expenses", labelKey: "expenses", Icon: Landmark },
];

const TAB_ORDER: AppTabId[] = NAV_TABS.map((tab) => tab.id);

const TAB_INDICATOR_SPRING = {
  type: "spring" as const,
  stiffness: 430,
  damping: 35,
  mass: 0.78,
};

const TAB_PANEL_VARIANTS: Variants = {
  enter: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? 32 : -32,
    y: 4,
    scale: 0.992,
  }),
  center: {
    opacity: 1,
    x: 0,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.34,
      ease: [0.22, 1, 0.36, 1],
    },
  },
  exit: (direction: number) => ({
    opacity: 0,
    x: direction >= 0 ? -24 : 24,
    y: -2,
    scale: 0.994,
    transition: {
      duration: 0.18,
      ease: [0.4, 0, 1, 1],
    },
  }),
};

const SCREEN_TRANSITION = {
  duration: 0.38,
  ease: [0.22, 1, 0.36, 1] as const,
};

const MODAL_BACKDROP_TRANSITION = {
  duration: 0.22,
  ease: [0.22, 1, 0.36, 1] as const,
};

const MODAL_CARD_SPRING = {
  type: "spring" as const,
  stiffness: 380,
  damping: 30,
  mass: 0.85,
};

export default function App() {
  const { language, setLanguage, t } = useLanguage();

  // Animation splash intro state
  const [showSplash, setShowSplash] = useState(true);

  // Entry Language Gate & Profile + PIN Session State (No Google Auth)
  const SESSION_PROFILE_KEY = "devakusuma_active_profile_id";
  const [entryLangConfirmed, setEntryLangConfirmed] = useState<boolean>(() => isEntryLanguageConfirmed());
  const [profilesLoading, setProfilesLoading] = useState<boolean>(true);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(SESSION_PROFILE_KEY);
    } catch {
      return null;
    }
  });
  const [authError, setAuthError] = useState<string | null>(null);

  // Modal confirmation states
  const [showSignOutModal, setShowSignOutModal] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(() => {
    return localStorage.getItem(STORAGE_KEYS.demoMode) === "true";
  });
  const [migrationReport, setMigrationReport] = useState<MigrationReport | null>(null);
  const [showMigrationBanner, setShowMigrationBanner] = useState(true);

  // State variables synchronized with localStorage / Firestore
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [sales, setSales] = useState<SalesRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [stockAdjustments, setStockAdjustments] = useState<StockAdjustmentRecord[]>([]);
  const [invoiceCounters, setInvoiceCounters] = useState<InvoiceCounterState>({
    id: "invoiceCounters",
    countersByYear: {},
    updatedAt: "",
  });
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [subcategories, setSubcategories] = useState<ExpenseSubcategory[]>([]);
  const [usersList, setUsersList] = useState<NurseryUser[]>([]);
  const [appLogo, setAppLogo] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEYS.logoUrl) || "/logo.svg";
  });
  const [showBrandingModal, setShowBrandingModal] = useState(false);

  // Ref-backed latest state mirrors to protect sequential / rapid concurrent operations from stale closures
  const inventoryRef = useRef<InventoryItem[]>([]);
  const purchasesRef = useRef<PurchaseRecord[]>([]);
  const salesRef = useRef<SalesRecord[]>([]);
  const expensesRef = useRef<ExpenseRecord[]>([]);
  const stockAdjustmentsRef = useRef<StockAdjustmentRecord[]>([]);
  const categoriesRef = useRef<ExpenseCategory[]>([]);
  const subcategoriesRef = useRef<ExpenseSubcategory[]>([]);
  const invoiceCountersRef = useRef<InvoiceCounterState>({
    id: "invoiceCounters",
    countersByYear: {},
    updatedAt: "",
  });

  useEffect(() => {
    inventoryRef.current = inventory;
  }, [inventory]);
  useEffect(() => {
    purchasesRef.current = purchases;
  }, [purchases]);
  useEffect(() => {
    salesRef.current = sales;
  }, [sales]);
  useEffect(() => {
    expensesRef.current = expenses;
  }, [expenses]);
  useEffect(() => {
    stockAdjustmentsRef.current = stockAdjustments;
  }, [stockAdjustments]);
  useEffect(() => {
    categoriesRef.current = categories;
  }, [categories]);
  useEffect(() => {
    subcategoriesRef.current = subcategories;
  }, [subcategories]);
  useEffect(() => {
    invoiceCountersRef.current = invoiceCounters;
  }, [invoiceCounters]);

  // Navigation tab tracker with directional slide memory
  const [activeTab, setActiveTab] = useState<AppTabId>("dashboard");
  const [tabDirection, setTabDirection] = useState<number>(1);

  const switchTab = useCallback(
    (nextTab: AppTabId) => {
      setActiveTab((prevTab) => {
        if (prevTab === nextTab) return prevTab;
        const prevIdx = TAB_ORDER.indexOf(prevTab);
        const nextIdx = TAB_ORDER.indexOf(nextTab);
        setTabDirection(nextIdx >= prevIdx ? 1 : -1);
        return nextTab;
      });
      if (typeof window !== "undefined" && window.scrollY > 80) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    },
    []
  );

  // Prefilled purchase state for seamless cross-tab operations
  const [prefilledPurchase, setPrefilledPurchase] = useState<{ plantName: string; plantSize: string } | null>(null);

  const handleRestockTrigger = (plantName: string, plantSize: string) => {
    setPrefilledPurchase({ plantName, plantSize });
    switchTab("purchase");
  };

  // Inactivity Security Constants
  const INACTIVITY_TIMEOUT_MS = 60 * 60 * 1000; // 1 hour
  const LAST_ACTIVE_KEY = "devakusuma_last_active_time";

  const matchedProfile = useMemo<NurseryUser | null>(
    () => (activeProfileId ? usersList.find((u) => u.id === activeProfileId) ?? null : null),
    [usersList, activeProfileId]
  );

  const authoritativeRole = useMemo(
    () => resolveProfileRole(matchedProfile),
    [matchedProfile]
  );
  const isAuthorized = matchedProfile !== null && authoritativeRole !== null;
  const permissions = useMemo(
    () => getRolePermissions(authoritativeRole),
    [authoritativeRole]
  );

  // Derive operator display profile cleanly from verified NurseryUser directory profile
  const currentUser = useMemo<NurseryUser | null>(() => {
    if (!isAuthorized || !matchedProfile || !authoritativeRole) return null;
    return {
      ...matchedProfile,
      canonicalRole: authoritativeRole,
      active: matchedProfile.active !== false,
      avatarColor: matchedProfile.avatarColor || "#1B4332",
      avatarImage: matchedProfile.avatarImage ?? null,
    };
  }, [isAuthorized, matchedProfile, authoritativeRole]);

  const isReadOnly = !permissions.editInventory;
  const canEditBranding = permissions.manageBranding;

  const mergeUsersPreservingLocal = useCallback((cloudUsers: NurseryUser[]): NurseryUser[] => {
    const localExisting = safeReadLocalArray<NurseryUser>(undefined, STORAGE_KEYS.users).items;
    const byId = new Map<string, NurseryUser>();
    for (const localUser of localExisting) {
      byId.set(localUser.id, localUser);
    }
    for (const cloudUser of cloudUsers) {
      byId.set(cloudUser.id, cloudUser);
    }
    return Array.from(byId.values());
  }, []);

  // Splash animation timer
  useEffect(() => {
    const timer = setTimeout(() => {
      setShowSplash(false);
    }, 1500);
    return () => clearTimeout(timer);
  }, []);

  // Safe local schema migration + operator directory bootstrap (preserves all existing profiles & PINs)
  useEffect(() => {
    const report = runSafeLocalMigration();
    setMigrationReport(report);
    localStorage.setItem(LAST_ACTIVE_KEY, Date.now().toString());
    void testConnection();

    const localUsers = safeReadLocalArray<NurseryUser>(undefined, STORAGE_KEYS.users).items;
    if (localUsers.length > 0) {
      setUsersList(localUsers);
    }

    let cancelled = false;
    const loadDirectory = async () => {
      setProfilesLoading(true);
      try {
        const cloudUsers = await fetchOperatorDirectory();
        if (cancelled) return;
        if (cloudUsers.length > 0) {
          const normalized = normalizeFirestoreCollectionInMemory(
            "users",
            cloudUsers,
            validateAndNormalizeUserRecord
          );
          const merged = mergeUsersPreservingLocal(normalized.items);
          setUsersList(merged);
          localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(merged));
        }
      } catch (err) {
        console.warn("Could not fetch operator directory from Firestore; retaining local profiles:", err);
      } finally {
        if (!cancelled) {
          setProfilesLoading(false);
        }
      }
    };

    void loadDirectory();
    return () => {
      cancelled = true;
    };
  }, [mergeUsersPreservingLocal]);

  // Inactivity timeout monitor (1 hour) — returns to Home Language Selection + Profile PIN Sign-In cleanly
  useEffect(() => {
    if (!isAuthorized || !currentUser) return;

    const checkInactivity = () => {
      const lastActive = localStorage.getItem(LAST_ACTIVE_KEY);
      const now = Date.now();
      if (lastActive) {
        const lastActiveTime = parseInt(lastActive, 10);
        if (now - lastActiveTime > INACTIVITY_TIMEOUT_MS) {
          setAuthError(t("inactivitySignedOut"));
          clearEntryLanguageConfirmation();
          try {
            window.sessionStorage.removeItem(SESSION_PROFILE_KEY);
          } catch {
            // Ignore
          }
          setActiveProfileId(null);
          setEntryLangConfirmed(false);
          setInventory([]);
          setPurchases([]);
          setSales([]);
          setExpenses([]);
          setStockAdjustments([]);
          setCategories([]);
          setSubcategories([]);
          return true;
        }
      }
      localStorage.setItem(LAST_ACTIVE_KEY, now.toString());
      return false;
    };

    const recordActivity = () => {
      localStorage.setItem(LAST_ACTIVE_KEY, Date.now().toString());
    };

    window.addEventListener("focus", checkInactivity);
    window.addEventListener("mousedown", recordActivity);
    window.addEventListener("keydown", recordActivity);
    window.addEventListener("touchstart", recordActivity);
    window.addEventListener("scroll", recordActivity);

    return () => {
      window.removeEventListener("focus", checkInactivity);
      window.removeEventListener("mousedown", recordActivity);
      window.removeEventListener("keydown", recordActivity);
      window.removeEventListener("touchstart", recordActivity);
      window.removeEventListener("scroll", recordActivity);
    };
  }, [isAuthorized, currentUser, INACTIVITY_TIMEOUT_MS, t]);

  // Storage key resolver so Demo Sandbox never modifies production keys
  const storageKey = useCallback(
    (prodKey: string, demoKey: string) => (isDemoMode ? demoKey : prodKey),
    [isDemoMode]
  );

  // Profile+PIN-gated data loader: NEVER fetches or exposes business collections before operator signs in
  useEffect(() => {
    if (!isAuthorized || !currentUser) {
      return;
    }

    if (isDemoMode && permissions.restoreBackup) {
      const demoInv = safeReadLocalArray<InventoryItem>(undefined, STORAGE_KEYS.demoInventory);
      const demoPur = safeReadLocalArray<PurchaseRecord>(undefined, STORAGE_KEYS.demoPurchases);
      const demoSal = safeReadLocalArray<SalesRecord>(undefined, STORAGE_KEYS.demoSales);
      const demoExp = safeReadLocalArray<ExpenseRecord>(undefined, STORAGE_KEYS.demoExpenses);
      const demoAdj = safeReadLocalArray<StockAdjustmentRecord>(undefined, STORAGE_KEYS.demoStockAdjustments);
      const demoCounters = safeReadInvoiceCounters(undefined, STORAGE_KEYS.demoInvoiceCounters);
      const demoCat = safeReadLocalArray<ExpenseCategory>(undefined, STORAGE_KEYS.demoCategories);
      const demoSub = safeReadLocalArray<ExpenseSubcategory>(undefined, STORAGE_KEYS.demoSubcategories);

      const invData = demoInv.items.length > 0 ? demoInv.items : INITIAL_INVENTORY;
      const purData = demoPur.items.length > 0 ? demoPur.items : INITIAL_PURCHASES;
      const salData = demoSal.items.length > 0 ? demoSal.items : INITIAL_SALES;
      const expData = demoExp.items.length > 0 ? demoExp.items : INITIAL_EXPENSES;

      inventoryRef.current = invData;
      purchasesRef.current = purData;
      salesRef.current = salData;
      expensesRef.current = expData;
      stockAdjustmentsRef.current = demoAdj.items;
      invoiceCountersRef.current = demoCounters;

      setInventory(invData);
      setPurchases(purData);
      setSales(salData);
      setExpenses(expData);
      setStockAdjustments(demoAdj.items);
      setInvoiceCounters(demoCounters);
      setCategories(demoCat.items);
      setSubcategories(demoSub.items);
      return;
    }

    if (isDemoMode && !permissions.restoreBackup) {
      localStorage.removeItem(STORAGE_KEYS.demoMode);
      setIsDemoMode(false);
    }

    // Production Mode (Authorized Only): strictly preserve existing LocalStorage records
    const invRead = safeReadLocalArray<InventoryItem>(undefined, STORAGE_KEYS.inventory);
    const purRead = safeReadLocalArray<PurchaseRecord>(undefined, STORAGE_KEYS.purchases);
    const salRead = safeReadLocalArray<SalesRecord>(undefined, STORAGE_KEYS.sales);
    const expRead = safeReadLocalArray<ExpenseRecord>(undefined, STORAGE_KEYS.expenses);
    const adjRead = safeReadLocalArray<StockAdjustmentRecord>(undefined, STORAGE_KEYS.stockAdjustments);
    const countersRead = safeReadInvoiceCounters(undefined, STORAGE_KEYS.invoiceCounters);
    const catRead = safeReadLocalArray<ExpenseCategory>(undefined, STORAGE_KEYS.categories);
    const subRead = safeReadLocalArray<ExpenseSubcategory>(undefined, STORAGE_KEYS.subcategories);
    const usrRead = safeReadLocalArray<NurseryUser>(undefined, STORAGE_KEYS.users);

    inventoryRef.current = invRead.items;
    purchasesRef.current = purRead.items;
    salesRef.current = salRead.items;
    expensesRef.current = expRead.items;
    stockAdjustmentsRef.current = adjRead.items;
    invoiceCountersRef.current = countersRead;

    setInventory(invRead.items);
    setPurchases(purRead.items);
    setSales(salRead.items);
    setExpenses(expRead.items);
    setStockAdjustments(adjRead.items);
    setInvoiceCounters(countersRead);
    categoriesRef.current = catRead.items;
    subcategoriesRef.current = subRead.items;
    setCategories(catRead.items);
    setSubcategories(subRead.items);
    if (usrRead.items.length > 0) {
      setUsersList((prev) => (prev.length >= usrRead.items.length ? prev : usrRead.items));
    }

    // Helper that preserves unsynced local offline invoices while merging incoming cloud sales snapshots
    const mergeCloudAndOfflineSales = (cloudItems: SalesRecord[]): SalesRecord[] => {
      const cloudIds = new Set(cloudItems.map((c) => c.id));
      const pendingOffline = salesRef.current.filter(
        (localSale) => localSale.offlinePendingSync === true && !cloudIds.has(localSale.id)
      );
      return [...cloudItems, ...pendingOffline];
    };

    const mergeMonotonicCounters = (incoming?: InvoiceCounterState | null): InvoiceCounterState => {
      const merged: Record<string, number> = { ...invoiceCountersRef.current.countersByYear };
      if (incoming?.countersByYear) {
        for (const [yr, seq] of Object.entries(incoming.countersByYear)) {
          if (/^\d{4}$/.test(yr) && typeof seq === "number" && Number.isInteger(seq)) {
            merged[yr] = Math.max(merged[yr] ?? 0, seq);
          }
        }
      }
      return {
        id: "invoiceCounters",
        countersByYear: merged,
        updatedAt: incoming?.updatedAt || invoiceCountersRef.current.updatedAt || "",
      };
    };

    let cancelled = false;
    let isReconciling = false;
    const unsubscribes: (() => void)[] = [];

    const runOfflineReconciliation = async (cloudSalesList: SalesRecord[]) => {
      if (
        !permissions.createSale ||
        isReconciling ||
        (typeof navigator !== "undefined" && !navigator.onLine)
      ) {
        return;
      }
      const pendingLocal = salesRef.current.filter((s) => s.offlinePendingSync === true);
      if (pendingLocal.length === 0) return;

      isReconciling = true;
      try {
        const res = await reconcileOfflineInvoicesTransaction({
          offlineSales: salesRef.current,
          cloudSales: cloudSalesList,
          localInventory: inventoryRef.current,
          fallbackCounters: invoiceCountersRef.current,
        });
        if (cancelled) return;
        if (res.reconciledSales.length > 0) {
          const reconciledById = new Map(res.reconciledSales.map((s) => [s.id, s]));
          const nextSales = salesRef.current.map((s) => reconciledById.get(s.id) ?? s);
          salesRef.current = nextSales;
          setSales(nextSales);
          localStorage.setItem(STORAGE_KEYS.sales, JSON.stringify(nextSales));

          invoiceCountersRef.current = res.nextCounters;
          setInvoiceCounters(res.nextCounters);
          localStorage.setItem(STORAGE_KEYS.invoiceCounters, JSON.stringify(res.nextCounters));
        }
        if (res.warnings.length > 0) {
          console.warn("[Devakusuma Offline Invoice Reconciliation]", res.warnings);
        }
      } catch (err) {
        console.warn("Offline invoice reconciliation deferred until connection stabilizes:", err);
      } finally {
        isReconciling = false;
      }
    };

    const handleOnlineReconnect = () => {
      void runOfflineReconciliation(salesRef.current.filter((s) => !s.offlinePendingSync));
    };
    window.addEventListener("online", handleOnlineReconnect);

    const syncFromFirestore = async () => {
      try {
        const [
          invRes,
          purRes,
          salRes,
          expRes,
          adjRes,
          catRes,
          subRes,
          brandingRes,
          counterRes,
        ] = await Promise.allSettled([
          fetchCollection<InventoryItem>("inventory"),
          fetchCollection<PurchaseRecord>("purchases"),
          fetchCollection<SalesRecord>("sales"),
          fetchCollection<ExpenseRecord>("expenses"),
          fetchCollection<StockAdjustmentRecord>("stockAdjustments"),
          fetchCollection<ExpenseCategory>("expenseCategories"),
          fetchCollection<ExpenseSubcategory>("expenseSubcategories"),
          fetchDocSafe<{ id: string; logoUrl?: string | null }>("settings", "branding"),
          fetchDocSafe<InvoiceCounterState>("settings", "invoiceCounters"),
        ]);

        if (cancelled) return;

        if (brandingRes.status === "fulfilled" && brandingRes.value) {
          if (brandingRes.value.logoUrl) {
            setAppLogo(brandingRes.value.logoUrl);
            localStorage.setItem(STORAGE_KEYS.logoUrl, brandingRes.value.logoUrl);
          } else if (brandingRes.value.logoUrl === null) {
            setAppLogo("/logo.svg");
            localStorage.removeItem(STORAGE_KEYS.logoUrl);
          }
        }
        if (counterRes.status === "fulfilled" && counterRes.value) {
          const mergedCounters = mergeMonotonicCounters(counterRes.value);
          invoiceCountersRef.current = mergedCounters;
          setInvoiceCounters(mergedCounters);
          localStorage.setItem(STORAGE_KEYS.invoiceCounters, JSON.stringify(mergedCounters));
        }
        if (invRes.status === "fulfilled" && invRes.value.length > 0) {
          const normalized = normalizeFirestoreCollectionInMemory("inventory", invRes.value, validateAndNormalizeInventoryRecord);
          inventoryRef.current = normalized.items;
          setInventory(normalized.items);
          localStorage.setItem(STORAGE_KEYS.inventory, JSON.stringify(normalized.items));
        }
        if (purRes.status === "fulfilled" && purRes.value.length > 0) {
          const normalized = normalizeFirestoreCollectionInMemory("purchases", purRes.value, validateAndNormalizePurchaseRecord);
          purchasesRef.current = normalized.items;
          setPurchases(normalized.items);
          localStorage.setItem(STORAGE_KEYS.purchases, JSON.stringify(normalized.items));
        }
        if (salRes.status === "fulfilled" && salRes.value.length > 0) {
          const normalized = normalizeFirestoreCollectionInMemory("sales", salRes.value, validateAndNormalizeSalesRecord);
          const mergedSales = mergeCloudAndOfflineSales(normalized.items);
          salesRef.current = mergedSales;
          setSales(mergedSales);
          localStorage.setItem(STORAGE_KEYS.sales, JSON.stringify(mergedSales));
          void runOfflineReconciliation(normalized.items);
        }
        if (expRes.status === "fulfilled" && expRes.value.length > 0) {
          const normalized = normalizeFirestoreCollectionInMemory("expenses", expRes.value, validateAndNormalizeExpenseRecord);
          expensesRef.current = normalized.items;
          setExpenses(normalized.items);
          localStorage.setItem(STORAGE_KEYS.expenses, JSON.stringify(normalized.items));
        }
        if (adjRes.status === "fulfilled" && adjRes.value.length > 0) {
          const normalized = normalizeFirestoreCollectionInMemory("stockAdjustments", adjRes.value, validateAndNormalizeStockAdjustmentRecord);
          stockAdjustmentsRef.current = normalized.items;
          setStockAdjustments(normalized.items);
          localStorage.setItem(STORAGE_KEYS.stockAdjustments, JSON.stringify(normalized.items));
        }
        if (catRes.status === "fulfilled" && catRes.value.length > 0) {
          const normalized = normalizeFirestoreCollectionInMemory("expenseCategories", catRes.value, validateAndNormalizeCategoryRecord);
          categoriesRef.current = normalized.items;
          setCategories(normalized.items);
          localStorage.setItem(STORAGE_KEYS.categories, JSON.stringify(normalized.items));
        }
        if (subRes.status === "fulfilled" && subRes.value.length > 0) {
          const normalized = normalizeFirestoreCollectionInMemory("expenseSubcategories", subRes.value, validateAndNormalizeSubcategoryRecord);
          subcategoriesRef.current = normalized.items;
          setSubcategories(normalized.items);
          localStorage.setItem(STORAGE_KEYS.subcategories, JSON.stringify(normalized.items));
        }

        // Real-time subscribers for business collections
        const u1 = subscribeCollection<InventoryItem>("inventory", (items) => {
          if (items) {
            const normalized = normalizeFirestoreCollectionInMemory("inventory", items, validateAndNormalizeInventoryRecord);
            inventoryRef.current = normalized.items;
            setInventory(normalized.items);
            localStorage.setItem(STORAGE_KEYS.inventory, JSON.stringify(normalized.items));
          }
        });
        const u2 = subscribeCollection<PurchaseRecord>("purchases", (items) => {
          if (items) {
            const normalized = normalizeFirestoreCollectionInMemory("purchases", items, validateAndNormalizePurchaseRecord);
            purchasesRef.current = normalized.items;
            setPurchases(normalized.items);
            localStorage.setItem(STORAGE_KEYS.purchases, JSON.stringify(normalized.items));
          }
        });
        const u3 = subscribeCollection<SalesRecord>("sales", (items) => {
          if (items) {
            const normalized = normalizeFirestoreCollectionInMemory("sales", items, validateAndNormalizeSalesRecord);
            const mergedSales = mergeCloudAndOfflineSales(normalized.items);
            salesRef.current = mergedSales;
            setSales(mergedSales);
            localStorage.setItem(STORAGE_KEYS.sales, JSON.stringify(mergedSales));
          }
        });
        const u4 = subscribeCollection<ExpenseRecord>("expenses", (items) => {
          if (items) {
            const normalized = normalizeFirestoreCollectionInMemory("expenses", items, validateAndNormalizeExpenseRecord);
            expensesRef.current = normalized.items;
            setExpenses(normalized.items);
            localStorage.setItem(STORAGE_KEYS.expenses, JSON.stringify(normalized.items));
          }
        });
        const u9 = subscribeCollection<StockAdjustmentRecord>("stockAdjustments", (items) => {
          if (items) {
            const normalized = normalizeFirestoreCollectionInMemory("stockAdjustments", items, validateAndNormalizeStockAdjustmentRecord);
            stockAdjustmentsRef.current = normalized.items;
            setStockAdjustments(normalized.items);
            localStorage.setItem(STORAGE_KEYS.stockAdjustments, JSON.stringify(normalized.items));
          }
        });
        const u5 = subscribeCollection<ExpenseCategory>("expenseCategories", (items) => {
          if (items) {
            const normalized = normalizeFirestoreCollectionInMemory("expenseCategories", items, validateAndNormalizeCategoryRecord);
            categoriesRef.current = normalized.items;
            setCategories(normalized.items);
            localStorage.setItem(STORAGE_KEYS.categories, JSON.stringify(normalized.items));
          }
        });
        const u8 = subscribeCollection<ExpenseSubcategory>("expenseSubcategories", (items) => {
          if (items) {
            const normalized = normalizeFirestoreCollectionInMemory("expenseSubcategories", items, validateAndNormalizeSubcategoryRecord);
            subcategoriesRef.current = normalized.items;
            setSubcategories(normalized.items);
            localStorage.setItem(STORAGE_KEYS.subcategories, JSON.stringify(normalized.items));
          }
        });
        // Single-document subscriptions on settings/branding & settings/invoiceCounters (least privilege; list is denied)
        const uBranding = subscribeDocument<{ id: string; logoUrl?: string | null }>(
          "settings",
          "branding",
          (brandingDoc) => {
            if (brandingDoc && brandingDoc.logoUrl) {
              setAppLogo(brandingDoc.logoUrl);
              localStorage.setItem(STORAGE_KEYS.logoUrl, brandingDoc.logoUrl);
            } else if (brandingDoc && brandingDoc.logoUrl === null) {
              setAppLogo("/logo.svg");
              localStorage.removeItem(STORAGE_KEYS.logoUrl);
            }
          }
        );
        const uCounters = subscribeDocument<InvoiceCounterState>(
          "settings",
          "invoiceCounters",
          (counterDoc) => {
            if (counterDoc && counterDoc.countersByYear) {
              const merged = mergeMonotonicCounters(counterDoc);
              invoiceCountersRef.current = merged;
              setInvoiceCounters(merged);
              localStorage.setItem(STORAGE_KEYS.invoiceCounters, JSON.stringify(merged));
            }
          }
        );

        unsubscribes.push(u1, u2, u3, u4, u5, u8, u9, uBranding, uCounters);

        // Operator Directory real-time sync (Owner syncs full directory; operator also monitors own profile)
        if (permissions.manageUsers) {
          const usrRes = await fetchCollection<NurseryUser>("users").catch(() => null);
          if (!cancelled && usrRes) {
            const normalized = normalizeFirestoreCollectionInMemory("users", usrRes, validateAndNormalizeUserRecord);
            const mergedUsers = mergeUsersPreservingLocal(normalized.items);
            setUsersList(mergedUsers);
            localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(mergedUsers));
          }

          const uUsers = subscribeCollection<NurseryUser>("users", (items) => {
            if (items) {
              const normalized = normalizeFirestoreCollectionInMemory("users", items, validateAndNormalizeUserRecord);
              const mergedUsers = mergeUsersPreservingLocal(normalized.items);
              setUsersList(mergedUsers);
              localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(mergedUsers));
            }
          });
          unsubscribes.push(uUsers);
        } else {
          const uOwnProfile = subscribeDocument<NurseryUser>("users", currentUser.id, (docVal) => {
            if (docVal) {
              try {
                const normalized = validateAndNormalizeUserRecord({ ...docVal, id: currentUser.id });
                setUsersList((prev) => {
                  const next = prev.some((u) => u.id === normalized.id)
                    ? prev.map((u) => (u.id === normalized.id ? normalized : u))
                    : [...prev, normalized];
                  localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(next));
                  return next;
                });
              } catch {
                // Ignore invalid profile snapshot cleanly
              }
            }
          });
          unsubscribes.push(uOwnProfile);
        }
      } catch (err) {
        console.warn("Could not sync records from Firestore, keeping LocalStorage intact:", err);
      }
    };

    void syncFromFirestore();

    return () => {
      cancelled = true;
      window.removeEventListener("online", handleOnlineReconnect);
      unsubscribes.forEach((unsub) => unsub());
    };
  }, [isDemoMode, isAuthorized, currentUser?.id, permissions.manageUsers, permissions.createSale, permissions.restoreBackup, mergeUsersPreservingLocal]);

  // Helper guards so Demo Sandbox mutations stay isolated from live Firestore & production LocalStorage
  const persistSave = (collectionName: string, id: string, data: unknown) => {
    if (!isDemoMode) {
      saveItem(collectionName, id, data).catch(console.error);
    }
  };
  const persistRemove = (collectionName: string, id: string) => {
    if (!isDemoMode) {
      removeItem(collectionName, id).catch(console.error);
    }
  };
  const persistBatch = (operations: AtomicBatchOperation[]) => {
    if (!isDemoMode && operations.length > 0) {
      commitAtomicBatch(operations).catch(console.error);
    }
  };

  // System Handler: Manual Adding of Single Plant (prevents accidental duplicate records)
  const handleAddPlant = (item: Omit<InventoryItem, "id">): InventoryOperationResult<InventoryItem> => {
    if (!permissions.editInventory) {
      return { ok: false, error: "Permission denied: your role cannot modify inventory." };
    }
    const result = applyInventoryAdd(inventoryRef.current, item);
    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, createdItem } = result.data;
    inventoryRef.current = nextInventory;
    setInventory(nextInventory);
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));
    persistSave("inventory", createdItem.id, createdItem);

    return { ok: true, data: createdItem };
  };

  // System Handler: Excel Bulk Imports (audit-logged Physical Corrections on stock overwrites/additions)
  const handleBulkImport = (
    newItems: Omit<InventoryItem, "id">[],
    overwriteExisting: boolean = true
  ): InventoryOperationResult<{ count: number; adjustmentsCount: number }> => {
    if (!permissions.editInventory) {
      return { ok: false, error: "Permission denied: your role cannot import inventory." };
    }
    const result = applyInventoryBulkImport(
      inventoryRef.current,
      stockAdjustmentsRef.current,
      newItems,
      {
        overwriteExisting,
        operatorName: currentUser?.username || "Operator",
      }
    );

    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, nextAdjustments, mutatedInventoryItems, createdAdjustments } = result.data;
    inventoryRef.current = nextInventory;
    stockAdjustmentsRef.current = nextAdjustments;

    setInventory(nextInventory);
    setStockAdjustments(nextAdjustments);
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));
    localStorage.setItem(
      storageKey(STORAGE_KEYS.stockAdjustments, STORAGE_KEYS.demoStockAdjustments),
      JSON.stringify(nextAdjustments)
    );

    const batchOps: AtomicBatchOperation[] = [
      ...mutatedInventoryItems.map((inv) => ({
        type: "set" as const,
        collectionName: "inventory",
        id: inv.id,
        data: inv,
      })),
      ...createdAdjustments.map((adj) => ({
        type: "set" as const,
        collectionName: "stockAdjustments",
        id: adj.id,
        data: adj,
      })),
    ];
    persistBatch(batchOps);

    return {
      ok: true,
      data: {
        count: newItems.length,
        adjustmentsCount: createdAdjustments.length,
      },
    };
  };

  // System Handler: Update/Edit Plant details (rejects duplicate collision or silent stock mutation)
  const handleUpdatePlant = (updatedItem: InventoryItem): InventoryOperationResult<InventoryItem> => {
    if (!permissions.editInventory) {
      return { ok: false, error: "Permission denied: your role cannot edit inventory." };
    }
    const result = applyInventoryUpdate(inventoryRef.current, updatedItem);
    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, updatedItem: cleanItem } = result.data;
    inventoryRef.current = nextInventory;
    setInventory(nextInventory);
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));
    persistSave("inventory", cleanItem.id, cleanItem);

    return { ok: true, data: cleanItem };
  };

  // System Handler: Delete Plant from Inventory (guards against wiping active non-zero stock)
  const handleDeletePlant = (id: string): InventoryOperationResult => {
    if (!permissions.editInventory) {
      return { ok: false, error: "Permission denied: your role cannot delete inventory." };
    }
    const result = applyInventoryDelete(inventoryRef.current, [id]);
    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory } = result.data;
    inventoryRef.current = nextInventory;
    setInventory(nextInventory);
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));
    persistRemove("inventory", id);

    return { ok: true };
  };

  // System Handler: Mass Delete Plants from Inventory
  const handleMassDeletePlants = (ids: string[]): InventoryOperationResult => {
    if (!permissions.editInventory) {
      return { ok: false, error: "Permission denied: your role cannot delete inventory." };
    }
    const result = applyInventoryDelete(inventoryRef.current, ids);
    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, deletedIds } = result.data;
    inventoryRef.current = nextInventory;
    setInventory(nextInventory);
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));
    persistBatch(
      deletedIds.map((id) => ({
        type: "delete",
        collectionName: "inventory",
        id,
      }))
    );

    return { ok: true };
  };

  // System Handler: Controlled Stock Adjustment (Damaged, Dead, Missing, Physical Correction, Other)
  const handleStockAdjustment = (input: {
    inventoryId: string;
    adjustmentType: StockAdjustmentType;
    quantityChange: number;
    reason: string;
    date: string;
  }): InventoryOperationResult<StockAdjustmentRecord> => {
    if (!permissions.stockAdjust) {
      return { ok: false, error: "Permission denied: your role cannot adjust stock." };
    }
    const result = applyStockAdjustment(inventoryRef.current, stockAdjustmentsRef.current, {
      ...input,
      operatorName: currentUser?.username || "Operator",
    });

    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, nextAdjustments, mutatedInventoryItem, createdAdjustment } = result.data;
    inventoryRef.current = nextInventory;
    stockAdjustmentsRef.current = nextAdjustments;

    setInventory(nextInventory);
    setStockAdjustments(nextAdjustments);
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));
    localStorage.setItem(
      storageKey(STORAGE_KEYS.stockAdjustments, STORAGE_KEYS.demoStockAdjustments),
      JSON.stringify(nextAdjustments)
    );

    persistBatch([
      { type: "set", collectionName: "inventory", id: mutatedInventoryItem.id, data: mutatedInventoryItem },
      { type: "set", collectionName: "stockAdjustments", id: createdAdjustment.id, data: createdAdjustment },
    ]);

    return { ok: true, data: createdAdjustment };
  };

  // System Handlers: Language Entry Gate, Profile+PIN Sign-In & Operator Profile Management
  const handleConfirmEntryLanguage = (chosenLang: Language) => {
    confirmEntryLanguage(chosenLang);
    setLanguage(chosenLang, activeProfileId);
    setEntryLangConfirmed(true);
  };

  const handleReturnToLanguageSelection = () => {
    clearEntryLanguageConfirmation();
    setEntryLangConfirmed(false);
    setAuthError(null);
  };

  const handleSignInSuccess = (user: NurseryUser) => {
    try {
      window.sessionStorage.setItem(SESSION_PROFILE_KEY, user.id);
    } catch {
      // Ignore sessionStorage restrictions cleanly
    }
    localStorage.setItem(LAST_ACTIVE_KEY, Date.now().toString());
    setAuthError(null);
    setActiveProfileId(user.id);
    setLanguage(language, user.id);
    setTabDirection(1);
    setActiveTab("dashboard");
  };

  const handleCreateFirstOwner = async (params: {
    username: string;
    pin: string;
  }): Promise<{ ok: boolean; user?: NurseryUser; error?: string }> => {
    const cleanName = params.username.trim();
    if (!cleanName) {
      return { ok: false, error: t("errOwnerNameRequired") };
    }
    if (!isValidPinFormat(params.pin)) {
      return { ok: false, error: t("errPinFormat") };
    }
    const { pinHash, pinSalt } = await createPinCredentials(params.pin);
    const newOwner: NurseryUser = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      username: cleanName,
      role: "Owner",
      canonicalRole: "Owner",
      pinHash,
      pinSalt,
      migrationStatus: "verified_migrated",
      authTestedAt: new Date().toISOString(),
      active: true,
      avatarColor: "#1B4332",
      avatarImage: null,
    };
    const nextUsers = [...usersList, newOwner];
    setUsersList(nextUsers);
    localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));
    try {
      await upsertOperatorProfile(newOwner);
    } catch (err) {
      console.warn("Saved first Owner locally; Firestore sync deferred:", err);
    }
    handleSignInSuccess(newOwner);
    return { ok: true, user: newOwner };
  };

  const handleSignOut = () => {
    setShowSignOutModal(true);
  };

  const confirmSignOut = () => {
    setShowSignOutModal(false);
    setAuthError(null);
    clearEntryLanguageConfirmation();
    try {
      window.sessionStorage.removeItem(SESSION_PROFILE_KEY);
    } catch {
      // Ignore
    }
    setActiveProfileId(null);
    setEntryLangConfirmed(false);
    setInventory([]);
    setPurchases([]);
    setSales([]);
    setExpenses([]);
    setStockAdjustments([]);
    setCategories([]);
    setSubcategories([]);
  };

  const handleCreateOperatorProfile = async (params: {
    username: string;
    role: CanonicalRole;
    pin: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!permissions.manageUsers) {
      return { ok: false, error: "Only the Owner can create operator profiles." };
    }
    const cleanName = params.username.trim();
    if (!cleanName) {
      return { ok: false, error: t("errOwnerNameRequired") };
    }
    if (!isValidPinFormat(params.pin)) {
      return { ok: false, error: t("errPinFormat") };
    }
    try {
      const { pinHash, pinSalt } = await createPinCredentials(params.pin);
      const palette = ["#1B4332", "#3D405B", "#6B705C", "#8C5E3C", "#2A6F68"];
      const created: NurseryUser = {
        id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        username: cleanName,
        role: params.role,
        canonicalRole: params.role,
        pinHash,
        pinSalt,
        migrationStatus: "verified_migrated",
        authTestedAt: new Date().toISOString(),
        active: true,
        avatarColor: palette[usersList.length % palette.length],
        avatarImage: null,
      };
      const nextUsers = [...usersList, created];
      setUsersList(nextUsers);
      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));
      await upsertOperatorProfile(created);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const handleUpdateOperatorProfile = async (params: {
    userId: string;
    role: CanonicalRole;
    active: boolean;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!permissions.manageUsers) {
      return { ok: false, error: "Only the Owner can update operator profiles." };
    }
    if (params.userId === currentUser?.id && (params.role !== "Owner" || !params.active)) {
      return { ok: false, error: "Owner cannot demote or disable their own active Owner profile." };
    }
    const target = usersList.find((u) => u.id === params.userId);
    if (!target) {
      return { ok: false, error: "Operator profile not found." };
    }
    try {
      const updated: NurseryUser = {
        ...target,
        role: params.role,
        canonicalRole: params.role,
        active: params.active,
      };
      const nextUsers = usersList.map((u) => (u.id === params.userId ? updated : u));
      setUsersList(nextUsers);
      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));
      await upsertOperatorProfile(updated);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const handleResetOperatorPin = async (params: {
    userId: string;
    newPin: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!permissions.manageUsers) {
      return { ok: false, error: "Only the Owner can reset operator PINs." };
    }
    if (!isValidPinFormat(params.newPin)) {
      return { ok: false, error: t("errPinFormat") };
    }
    const target = usersList.find((u) => u.id === params.userId);
    if (!target) {
      return { ok: false, error: "Operator profile not found." };
    }
    try {
      const { pinHash, pinSalt } = await createPinCredentials(params.newPin);
      const updated: NurseryUser = {
        ...target,
        pinHash,
        pinSalt,
        migrationStatus: "verified_migrated",
        authTestedAt: new Date().toISOString(),
      };
      delete updated.pin;

      const nextUsers = usersList.map((u) => (u.id === params.userId ? updated : u));
      setUsersList(nextUsers);
      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));

      try {
        await updateOperatorPinCredentials({
          userId: params.userId,
          pinHash,
          pinSalt,
          clearLegacyPin: true,
        });
      } catch {
        await upsertOperatorProfile(updated);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const handleDeleteOperatorProfile = async (
    userId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!permissions.manageUsers) {
      return { ok: false, error: "Only the Owner can delete operator profiles." };
    }
    if (userId === currentUser?.id) {
      return { ok: false, error: "You cannot delete the currently signed-in profile." };
    }
    const activeOwners = usersList.filter(
      (u) => u.id !== userId && u.active !== false && resolveProfileRole(u) === "Owner"
    );
    const target = usersList.find((u) => u.id === userId);
    if (target && resolveProfileRole(target) === "Owner" && activeOwners.length === 0) {
      return { ok: false, error: "At least one active Owner profile must remain." };
    }
    try {
      const nextUsers = usersList.filter((u) => u.id !== userId);
      setUsersList(nextUsers);
      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));
      await deleteOperatorProfile(userId);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const handleChangeOwnPin = async (params: {
    currentPin: string;
    newPin: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!isAuthorized || !currentUser) {
      return { ok: false, error: "Not signed in." };
    }
    if (!isValidPinFormat(params.newPin)) {
      return { ok: false, error: t("errPinFormat") };
    }
    const verified = await verifyProfilePin(currentUser, params.currentPin);
    if (!verified) {
      return { ok: false, error: t("errCurrentPinWrong") };
    }
    try {
      const { pinHash, pinSalt } = await createPinCredentials(params.newPin);
      const updated: NurseryUser = {
        ...currentUser,
        pinHash,
        pinSalt,
        migrationStatus: "verified_migrated",
        authTestedAt: new Date().toISOString(),
      };
      delete updated.pin;

      const nextUsers = usersList.map((u) => (u.id === currentUser.id ? updated : u));
      setUsersList(nextUsers);
      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));

      try {
        await updateOperatorPinCredentials({
          userId: currentUser.id,
          pinHash,
          pinSalt,
          clearLegacyPin: true,
        });
      } catch {
        await upsertOperatorProfile(updated);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const handleUpdateAvatar = async (
    user: NurseryUser,
    avatarImage: string | null
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!isAuthorized) {
      return { ok: false, error: "Not signed in." };
    }
    if (!permissions.manageUsers && user.id !== currentUser?.id) {
      return { ok: false, error: "You can only update your own display picture." };
    }
    try {
      await updateOperatorAvatar(user, avatarImage);
      const updatedUser: NurseryUser = { ...user, avatarImage };
      const nextUsers = usersList.map((u) => (u.id === user.id ? updatedUser : u));
      setUsersList(nextUsers);
      localStorage.setItem(STORAGE_KEYS.users, JSON.stringify(nextUsers));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  // System Handler: Purchasing (Buy Records) — Atomic batch for purchase + expense + inventory
  const handleAddPurchase = (
    record: Omit<PurchaseRecord, "id">,
    targetSellingPriceForNew: number
  ): InventoryOperationResult<PurchaseRecord> => {
    if (!permissions.createPurchase) {
      return { ok: false, error: "Permission denied: your role cannot create purchases." };
    }
    const result = applyPurchaseAdd(
      inventoryRef.current,
      purchasesRef.current,
      expensesRef.current,
      record,
      targetSellingPriceForNew
    );

    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, nextPurchases, nextExpenses, createdPurchase, createdExpense, mutatedInventoryItem } =
      result.data;

    inventoryRef.current = nextInventory;
    purchasesRef.current = nextPurchases;
    expensesRef.current = nextExpenses;

    setPurchases(nextPurchases);
    setExpenses(nextExpenses);
    setInventory(nextInventory);

    localStorage.setItem(storageKey(STORAGE_KEYS.purchases, STORAGE_KEYS.demoPurchases), JSON.stringify(nextPurchases));
    localStorage.setItem(storageKey(STORAGE_KEYS.expenses, STORAGE_KEYS.demoExpenses), JSON.stringify(nextExpenses));
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));

    persistBatch([
      { type: "set", collectionName: "purchases", id: createdPurchase.id, data: createdPurchase },
      { type: "set", collectionName: "expenses", id: createdExpense.id, data: createdExpense },
      { type: "set", collectionName: "inventory", id: mutatedInventoryItem.id, data: mutatedInventoryItem },
    ]);

    return { ok: true, data: createdPurchase };
  };

  // System Handler: Sales Transaction & Atomic Firestore Sequence + Stock Commit (with clean offline fallback)
  const handleAddSale = async (
    record: Omit<SalesRecord, "id" | "invoiceNumber">
  ): Promise<InventoryOperationResult<SalesRecord>> => {
    if (!permissions.createSale) {
      return { ok: false, error: "Permission denied: your role cannot create sales or invoices." };
    }
    const isBrowserOffline = typeof navigator !== "undefined" && navigator.onLine === false;

    const validationResult = applySaleAdd(
      inventoryRef.current,
      salesRef.current,
      record,
      currentUser?.username,
      {
        invoiceCounters: invoiceCountersRef.current,
        offlinePendingSync: !isDemoMode && isBrowserOffline,
      }
    );
    if (!validationResult.ok || !validationResult.data) {
      return { ok: false, error: validationResult.error };
    }

    // Demo mode or explicit browser offline -> commit locally immediately (flagging pending sync in production)
    if (isDemoMode || isBrowserOffline) {
      const { nextInventory, nextSales, createdSale, nextInvoiceCounters } = validationResult.data;
      inventoryRef.current = nextInventory;
      salesRef.current = nextSales;
      invoiceCountersRef.current = nextInvoiceCounters;

      setSales(nextSales);
      setInventory(nextInventory);
      setInvoiceCounters(nextInvoiceCounters);

      localStorage.setItem(storageKey(STORAGE_KEYS.sales, STORAGE_KEYS.demoSales), JSON.stringify(nextSales));
      localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));
      localStorage.setItem(
        storageKey(STORAGE_KEYS.invoiceCounters, STORAGE_KEYS.demoInvoiceCounters),
        JSON.stringify(nextInvoiceCounters)
      );
      return { ok: true, data: createdSale };
    }

    // Online production mode -> Atomic Firestore Transaction guarantees unique multi-device invoice number & live cloud stock
    try {
      const txResult = await commitOnlineSaleTransaction({
        saleDraft: validationResult.data.createdSale,
        affectedInventoryItems: inventoryRef.current,
        existingSales: salesRef.current,
        fallbackCounters: invoiceCountersRef.current,
      });

      const updatedById = new Map(txResult.mutatedInventoryItems.map((i) => [i.id, i]));
      const nextInventory = inventoryRef.current.map((item) => updatedById.get(item.id) ?? item);
      const nextSales = [...salesRef.current, txResult.committedSale];
      const nextCounters = advanceInvoiceCounters(
        txResult.nextCounters,
        txResult.committedSale.invoiceNumber
      );

      inventoryRef.current = nextInventory;
      salesRef.current = nextSales;
      invoiceCountersRef.current = nextCounters;

      setSales(nextSales);
      setInventory(nextInventory);
      setInvoiceCounters(nextCounters);

      localStorage.setItem(STORAGE_KEYS.sales, JSON.stringify(nextSales));
      localStorage.setItem(STORAGE_KEYS.inventory, JSON.stringify(nextInventory));
      localStorage.setItem(STORAGE_KEYS.invoiceCounters, JSON.stringify(nextCounters));

      return { ok: true, data: txResult.committedSale };
    } catch (err) {
      if (isBusinessStockError(err)) {
        return { ok: false, error: extractBusinessStockErrorMessage(err) };
      }

      // Network interruption during commit -> preserve provisional offline invoice for reconciliation on reconnect
      console.warn("Firestore online transaction unavailable; recording provisional offline invoice:", err);
      const offlineSale: SalesRecord = {
        ...validationResult.data.createdSale,
        offlinePendingSync: true,
      };
      const nextInventory = validationResult.data.nextInventory;
      const nextSales = [...salesRef.current, offlineSale];
      const nextCounters = validationResult.data.nextInvoiceCounters;

      inventoryRef.current = nextInventory;
      salesRef.current = nextSales;
      invoiceCountersRef.current = nextCounters;

      setSales(nextSales);
      setInventory(nextInventory);
      setInvoiceCounters(nextCounters);

      localStorage.setItem(STORAGE_KEYS.sales, JSON.stringify(nextSales));
      localStorage.setItem(STORAGE_KEYS.inventory, JSON.stringify(nextInventory));
      localStorage.setItem(STORAGE_KEYS.invoiceCounters, JSON.stringify(nextCounters));

      return { ok: true, data: offlineSale };
    }
  };

  // System Handler: Soft-Cancel Sale (preserves historical invoice & number, restores stock strictly once)
  const handleDeleteSale = (saleId: string, reason?: string): InventoryOperationResult => {
    if (!permissions.editOrCancelSale) {
      return { ok: false, error: "Permission denied: only Owner or Manager can cancel invoices." };
    }
    const result = applySaleCancel(inventoryRef.current, salesRef.current, saleId, {
      cancelledBy: currentUser?.username || "Operator",
      reason: reason || "Cancelled invoice",
    });
    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, nextSales, cancelledSale, mutatedInventoryItems } = result.data;
    inventoryRef.current = nextInventory;
    salesRef.current = nextSales;

    setSales(nextSales);
    setInventory(nextInventory);

    localStorage.setItem(storageKey(STORAGE_KEYS.sales, STORAGE_KEYS.demoSales), JSON.stringify(nextSales));
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));

    persistBatch([
      { type: "set", collectionName: "sales", id: cancelledSale.id, data: cancelledSale },
      ...mutatedInventoryItems.map((inv) => ({
        type: "set" as const,
        collectionName: "inventory",
        id: inv.id,
        data: inv,
      })),
    ]);

    return { ok: true };
  };

  // System Handler: Update / Edit Sale
  const handleUpdateSale = (updatedSale: SalesRecord): InventoryOperationResult<SalesRecord> => {
    if (!permissions.editOrCancelSale) {
      return { ok: false, error: "Permission denied: only Owner or Manager can edit invoices." };
    }
    const result = applySaleUpdate(inventoryRef.current, salesRef.current, updatedSale);
    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, nextSales, updatedSale: cleanSale, mutatedInventoryItems } = result.data;
    inventoryRef.current = nextInventory;
    salesRef.current = nextSales;

    setSales(nextSales);
    setInventory(nextInventory);

    localStorage.setItem(storageKey(STORAGE_KEYS.sales, STORAGE_KEYS.demoSales), JSON.stringify(nextSales));
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));

    persistBatch([
      { type: "set", collectionName: "sales", id: cleanSale.id, data: cleanSale },
      ...mutatedInventoryItems.map((inv) => ({
        type: "set" as const,
        collectionName: "inventory",
        id: inv.id,
        data: inv,
      })),
    ]);

    return { ok: true, data: cleanSale };
  };

  // System Handler: Delete Purchase (rejects unsafe deletion if purchased stock has already been sold)
  const handleDeletePurchase = (purchaseId: string): InventoryOperationResult => {
    if (!permissions.deletePurchase) {
      return { ok: false, error: "Permission denied: only the Owner can delete purchases." };
    }
    const result = applyPurchaseDelete(
      inventoryRef.current,
      purchasesRef.current,
      expensesRef.current,
      purchaseId
    );

    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, nextPurchases, nextExpenses, deletedExpenseId, mutatedInventoryItem } = result.data;
    inventoryRef.current = nextInventory;
    purchasesRef.current = nextPurchases;
    expensesRef.current = nextExpenses;

    setPurchases(nextPurchases);
    setExpenses(nextExpenses);
    setInventory(nextInventory);

    localStorage.setItem(storageKey(STORAGE_KEYS.purchases, STORAGE_KEYS.demoPurchases), JSON.stringify(nextPurchases));
    localStorage.setItem(storageKey(STORAGE_KEYS.expenses, STORAGE_KEYS.demoExpenses), JSON.stringify(nextExpenses));
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));

    persistBatch([
      { type: "delete", collectionName: "purchases", id: purchaseId },
      { type: "delete", collectionName: "expenses", id: deletedExpenseId },
      { type: "set", collectionName: "inventory", id: mutatedInventoryItem.id, data: mutatedInventoryItem },
    ]);

    return { ok: true };
  };

  // System Handler: Update Purchase (atomically reverses old contribution, validates, and applies updated contribution)
  const handleUpdatePurchase = (updatedPurchase: PurchaseRecord): InventoryOperationResult<PurchaseRecord> => {
    if (!permissions.editPurchase) {
      return { ok: false, error: "Permission denied: your role cannot edit purchases." };
    }
    const result = applyPurchaseUpdate(
      inventoryRef.current,
      purchasesRef.current,
      expensesRef.current,
      updatedPurchase
    );

    if (!result.ok || !result.data) {
      return { ok: false, error: result.error };
    }

    const { nextInventory, nextPurchases, nextExpenses, updatedPurchase: cleanPurchase, updatedExpense, mutatedInventoryItems } =
      result.data;

    inventoryRef.current = nextInventory;
    purchasesRef.current = nextPurchases;
    expensesRef.current = nextExpenses;

    setPurchases(nextPurchases);
    setExpenses(nextExpenses);
    setInventory(nextInventory);

    localStorage.setItem(storageKey(STORAGE_KEYS.purchases, STORAGE_KEYS.demoPurchases), JSON.stringify(nextPurchases));
    localStorage.setItem(storageKey(STORAGE_KEYS.expenses, STORAGE_KEYS.demoExpenses), JSON.stringify(nextExpenses));
    localStorage.setItem(storageKey(STORAGE_KEYS.inventory, STORAGE_KEYS.demoInventory), JSON.stringify(nextInventory));

    persistBatch([
      { type: "set", collectionName: "purchases", id: cleanPurchase.id, data: cleanPurchase },
      { type: "set", collectionName: "expenses", id: updatedExpense.id, data: updatedExpense },
      ...mutatedInventoryItems.map((inv) => ({
        type: "set" as const,
        collectionName: "inventory",
        id: inv.id,
        data: inv,
      })),
    ]);

    return { ok: true, data: cleanPurchase };
  };

  // Expense Handler: Add new Expense
  const handleAddExpense = (newExpData: Omit<ExpenseRecord, "id" | "createdAt" | "updatedAt">) => {
    if (!permissions.createOrEditExpense) return;
    const newExpense: ExpenseRecord = {
      id: `exp-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      ...newExpData,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const updatedExpenses = [...expensesRef.current, newExpense];
    expensesRef.current = updatedExpenses;
    setExpenses(updatedExpenses);
    localStorage.setItem(storageKey(STORAGE_KEYS.expenses, STORAGE_KEYS.demoExpenses), JSON.stringify(updatedExpenses));
    persistSave("expenses", newExpense.id, newExpense);
  };

  // Expense Handler: Update Expense (blocks direct edits to purchase-linked expenses to prevent procurement accounting desync)
  const handleUpdateExpense = (updatedExpense: ExpenseRecord): InventoryOperationResult => {
    if (!permissions.createOrEditExpense) {
      return { ok: false, error: "Permission denied: your role cannot edit expenses." };
    }
    const existing = expensesRef.current.find((e) => e.id === updatedExpense.id);
    if (existing && isLinkedPurchaseExpense(existing, purchasesRef.current)) {
      return {
        ok: false,
        error: "This record is automatically linked to a Stock Purchase. Edit the source entry in the Purchases tab instead.",
      };
    }
    const updatedExpenses = expensesRef.current.map((e) => (e.id === updatedExpense.id ? updatedExpense : e));
    expensesRef.current = updatedExpenses;
    setExpenses(updatedExpenses);
    localStorage.setItem(storageKey(STORAGE_KEYS.expenses, STORAGE_KEYS.demoExpenses), JSON.stringify(updatedExpenses));
    persistSave("expenses", updatedExpense.id, updatedExpense);
    return { ok: true };
  };

  // Expense Handler: Delete Expense (blocks direct deletion of purchase-linked expenses to preserve integrity)
  const handleDeleteExpense = (id: string): InventoryOperationResult => {
    if (!permissions.deleteExpenseOrCategory) {
      return { ok: false, error: "Permission denied: only the Owner can delete expenses." };
    }
    const existing = expensesRef.current.find((e) => e.id === id);
    if (existing && isLinkedPurchaseExpense(existing, purchasesRef.current)) {
      return {
        ok: false,
        error: "Linked Stock Purchase entries cannot be deleted directly from Expenses. Manage them from the Purchases tab.",
      };
    }
    const updatedExpenses = expensesRef.current.filter((e) => e.id !== id);
    expensesRef.current = updatedExpenses;
    setExpenses(updatedExpenses);
    localStorage.setItem(storageKey(STORAGE_KEYS.expenses, STORAGE_KEYS.demoExpenses), JSON.stringify(updatedExpenses));
    persistRemove("expenses", id);
    return { ok: true };
  };

  // Expense Handler: Add Custom Category (ref-backed to prevent stale-closure drops during bulk import)
  const handleAddCategory = (categoryName: string) => {
    if (!permissions.createOrEditExpense) return;
    const cleanName = categoryName.trim();
    if (!cleanName) return;
    if (categoriesRef.current.some((c) => c.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      return;
    }
    const newCategory: ExpenseCategory = {
      id: `cat-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      name: cleanName,
    };
    const updatedCategories = [...categoriesRef.current, newCategory];
    categoriesRef.current = updatedCategories;
    setCategories(updatedCategories);
    localStorage.setItem(storageKey(STORAGE_KEYS.categories, STORAGE_KEYS.demoCategories), JSON.stringify(updatedCategories));
    persistSave("expenseCategories", newCategory.id, newCategory);
  };

  // Expense Handler: Add Custom Subcategory (ref-backed)
  const handleAddSubcategory = (categoryName: string, name: string) => {
    if (!permissions.createOrEditExpense) return;
    const cleanCat = categoryName.trim();
    const cleanName = name.trim();
    if (!cleanCat || !cleanName) return;
    if (
      subcategoriesRef.current.some(
        (s) =>
          s.categoryName.trim().toLowerCase() === cleanCat.toLowerCase() &&
          s.name.trim().toLowerCase() === cleanName.toLowerCase()
      )
    ) {
      return;
    }
    const newSub: ExpenseSubcategory = {
      id: `sub-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      categoryName: cleanCat,
      name: cleanName,
    };
    const updated = [...subcategoriesRef.current, newSub];
    subcategoriesRef.current = updated;
    setSubcategories(updated);
    localStorage.setItem(storageKey(STORAGE_KEYS.subcategories, STORAGE_KEYS.demoSubcategories), JSON.stringify(updated));
    persistSave("expenseSubcategories", newSub.id, newSub);
  };

  // Expense Handler: Delete Subcategory
  const handleDeleteSubcategory = (id: string) => {
    if (!permissions.deleteExpenseOrCategory) return;
    const updated = subcategoriesRef.current.filter((s) => s.id !== id);
    subcategoriesRef.current = updated;
    setSubcategories(updated);
    localStorage.setItem(storageKey(STORAGE_KEYS.subcategories, STORAGE_KEYS.demoSubcategories), JSON.stringify(updated));
    persistRemove("expenseSubcategories", id);
  };

  // Isolated Demo Sandbox Launch / Reset (NEVER wipes or clears live production LocalStorage or Firestore)
  const handleResetData = () => {
    if (!permissions.restoreBackup) return;
    setShowResetModal(true);
  };

  const confirmResetData = () => {
    if (!permissions.restoreBackup) return;
    localStorage.setItem(STORAGE_KEYS.demoMode, "true");
    localStorage.setItem(STORAGE_KEYS.demoInventory, JSON.stringify(INITIAL_INVENTORY));
    localStorage.setItem(STORAGE_KEYS.demoPurchases, JSON.stringify(INITIAL_PURCHASES));
    localStorage.setItem(STORAGE_KEYS.demoSales, JSON.stringify(INITIAL_SALES));
    localStorage.setItem(STORAGE_KEYS.demoExpenses, JSON.stringify(INITIAL_EXPENSES));
    localStorage.setItem(STORAGE_KEYS.demoStockAdjustments, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.demoCategories, JSON.stringify([]));
    localStorage.setItem(STORAGE_KEYS.demoSubcategories, JSON.stringify([]));

    inventoryRef.current = INITIAL_INVENTORY;
    purchasesRef.current = INITIAL_PURCHASES;
    salesRef.current = INITIAL_SALES;
    expensesRef.current = INITIAL_EXPENSES;
    stockAdjustmentsRef.current = [];
    categoriesRef.current = [];
    subcategoriesRef.current = [];

    setIsDemoMode(true);
    setInventory(INITIAL_INVENTORY);
    setPurchases(INITIAL_PURCHASES);
    setSales(INITIAL_SALES);
    setExpenses(INITIAL_EXPENSES);
    setStockAdjustments([]);
    setCategories([]);
    setSubcategories([]);
    setShowResetModal(false);
  };

  const handleExitDemoSandbox = () => {
    localStorage.removeItem(STORAGE_KEYS.demoMode);
    setIsDemoMode(false);
  };

  const handleRestoreLocalBackup = (bundle: NurseryBackupBundle): { success: boolean; error?: string } => {
    if (!permissions.restoreBackup) {
      return { success: false, error: "Permission denied: only the Owner can restore backups." };
    }
    if (isDemoMode) {
      localStorage.removeItem(STORAGE_KEYS.demoMode);
      setIsDemoMode(false);
    }
    const result = restoreBackupToLocalStorage(bundle);
    if (!result.success) return result;

    const restoredAdj = bundle.data.stockAdjustments ?? [];
    inventoryRef.current = bundle.data.inventory;
    purchasesRef.current = bundle.data.purchases;
    salesRef.current = bundle.data.sales;
    expensesRef.current = bundle.data.expenses;
    stockAdjustmentsRef.current = restoredAdj;
    categoriesRef.current = bundle.data.expenseCategories;
    subcategoriesRef.current = bundle.data.expenseSubcategories;

    setInventory(bundle.data.inventory);
    setPurchases(bundle.data.purchases);
    setSales(bundle.data.sales);
    setExpenses(bundle.data.expenses);
    setStockAdjustments(restoredAdj);
    setCategories(bundle.data.expenseCategories);
    setSubcategories(bundle.data.expenseSubcategories);
    if (bundle.data.users.length > 0) {
      setUsersList(bundle.data.users);
    }
    setAppLogo(bundle.data.settings.branding.logoUrl || "/logo.svg");
    return { success: true };
  };

  const appScreenKey = showSplash
    ? "splash-screen"
    : !entryLangConfirmed
      ? "language-selection-home"
      : !isAuthorized || !currentUser
        ? "sign-in-screen"
        : "main-workspace";

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence mode="wait">
        {appScreenKey === "splash-screen" && (
          <motion.div
            key="splash-screen"
            onClick={() => setShowSplash(false)}
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 1.015 }}
            transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0C120E] text-[#FAFAF8] overflow-hidden select-none font-sans cursor-pointer"
          >
            {/* Soft ambient glow in brand colors */}
            <motion.div
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: [0.14, 0.28, 0.18], scale: [1, 1.22, 1.1] }}
              transition={{
                duration: 4,
                repeat: Infinity,
                repeatType: "mirror",
                ease: "easeInOut",
              }}
              className="absolute w-[420px] h-[420px] rounded-full bg-gradient-to-tr from-[#1B382B] to-[#D4AF37] filter blur-[120px] pointer-events-none"
            />

            <div className="relative z-10 flex flex-col items-center text-center max-w-sm px-6">
              <div className="w-40 h-40 mb-5 flex items-center justify-center relative">
                <motion.div
                  initial={{ opacity: 0, rotate: 0 }}
                  animate={{ opacity: 0.45, rotate: 360 }}
                  transition={{ duration: 14, repeat: Infinity, ease: "linear" }}
                  className="absolute -inset-2 border border-dashed border-[#72E088]/30 rounded-full pointer-events-none"
                />
                <motion.div
                  initial={{ opacity: 0, scale: 0.75, y: 12 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ type: "spring", stiffness: 110, damping: 15, delay: 0.05 }}
                  className="relative flex items-center justify-center w-32 h-32 border border-[#4A5D4E]/40 rounded-full bg-[#111A13]/90 shadow-2xl backdrop-blur-sm p-3"
                >
                  <NeonPlantLogo className="w-22 h-22" />
                </motion.div>
              </div>

              <motion.h1
                initial={{ opacity: 0, letterSpacing: "0.06em", y: 10 }}
                animate={{ opacity: 1, letterSpacing: "0.14em", y: 0 }}
                transition={{ delay: 0.2, duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                className="font-serif italic text-3xl sm:text-4xl font-extrabold text-white"
              >
                Devakusuma
              </motion.h1>

              <div className="w-28 h-[1.5px] bg-white/10 mt-6 relative overflow-hidden rounded-full">
                <motion.div
                  initial={{ left: "-100%" }}
                  animate={{ left: "100%" }}
                  transition={{ duration: 1.25, ease: "easeInOut", delay: 0.1 }}
                  className="absolute inset-0 bg-gradient-to-r from-transparent via-[#D4AF37] to-transparent"
                />
              </div>
            </div>
          </motion.div>
        )}

        {/* Step 1: Home Language Selection Gate FIRST (English or తెలుగు) */}
        {appScreenKey === "language-selection-home" && (
          <motion.div
            key="language-selection-home"
            initial={{ opacity: 0, y: 14, scale: 0.992 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.994 }}
            transition={SCREEN_TRANSITION}
            className="min-h-dvh"
          >
            <LanguageSelectionView
              initialLanguage={getGlobalSavedLanguage()}
              hasSavedPreference={hasGlobalSavedLanguage()}
              onConfirmLanguage={handleConfirmEntryLanguage}
            />
          </motion.div>
        )}

        {/* Step 2: Profile + PIN Sign-In Gate ONLY (No Google Auth), rendered in selected language */}
        {appScreenKey === "sign-in-screen" && (
          <motion.div
            key="sign-in-screen"
            initial={{ opacity: 0, y: 14, scale: 0.992 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -12, scale: 0.994 }}
            transition={SCREEN_TRANSITION}
            className="min-h-dvh"
          >
            <SignInView
              profiles={usersList}
              profilesLoading={profilesLoading}
              authError={authError}
              onSignInSuccess={handleSignInSuccess}
              onCreateFirstOwner={handleCreateFirstOwner}
              onChangeLanguage={handleReturnToLanguageSelection}
            />
          </motion.div>
        )}

        {appScreenKey === "main-workspace" && currentUser && (
          <motion.div
            key="main-workspace"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={SCREEN_TRANSITION}
            className="min-h-dvh bg-editorial-bg text-editorial-text flex flex-col font-serif overflow-x-clip"
            id="devakusuma-root"
          >
      {/* Editorial Navigation Toolbar — Compact 56px + Safe Area on Mobile */}
      <nav className="pt-safe px-safe border-b border-editorial-primary/20 bg-white/80 backdrop-blur-md sticky top-0 z-20 shrink-0">
        <div className="h-14 md:h-20 px-3 sm:px-4 md:px-6 lg:px-10 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 md:gap-3 min-w-0">
          {canEditBranding ? (
            <div 
              className="relative group cursor-pointer shrink-0" 
              onClick={() => setShowBrandingModal(true)}
              title={t("clickEditPicturesTitle")}
            >
              <NeonPlantLogo className="w-9 h-9 md:w-14 md:h-14 transition-all group-hover:scale-105 group-hover:brightness-95" />
              <div className="absolute -bottom-1 -right-1 bg-editorial-primary text-white p-1 rounded-full shadow-xs opacity-80 group-hover:opacity-100 transition-opacity">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                </svg>
              </div>
            </div>
          ) : (
            <NeonPlantLogo className="w-10 h-10 md:w-14 md:h-14 shrink-0" />
          )}
          <div className="min-w-0">
            <span className="text-sm md:text-lg lg:text-2xl font-bold tracking-tight text-editorial-dark font-serif italic truncate inline-block align-middle max-w-[180px] md:max-w-[170px] lg:max-w-none">{t("nurseryTitle")}</span>
            <span className="hidden lg:inline-block text-[10px] font-sans uppercase tracking-widest text-editorial-primary/70 ml-2 font-medium">{t("farmOs")}</span>
          </div>
        </div>

        {/* Dynamic Navigation Tabs menu in Editorial Style - Hidden on Mobile */}
        <div className="hidden md:flex items-center gap-2 lg:gap-4 min-w-0" id="desktop-tabs">
          <div className="relative flex gap-1 overflow-x-auto p-1 rounded-full bg-editorial-primary/[0.04]" role="tablist" aria-label="Workspace Sections">
            {NAV_TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <motion.button
                  key={tab.id}
                  id={tab.desktopId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => switchTab(tab.id)}
                  whileTap={{ scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                  className={`relative px-3 lg:px-5 py-2 rounded-full text-xs font-sans font-bold transition-colors duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-editorial-primary/50 ${
                    language === "en" ? "uppercase tracking-widest" : "tracking-normal"
                  } ${
                    isActive
                      ? "text-white"
                      : "text-editorial-text/80 hover:text-editorial-dark"
                  }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="desktop-active-tab-pill"
                      transition={TAB_INDICATOR_SPRING}
                      className="absolute inset-0 rounded-full bg-editorial-primary shadow-sm shadow-editorial-primary/25 pointer-events-none"
                    />
                  )}
                  <span className="relative z-10">{t(tab.labelKey)}</span>
                </motion.button>
              );
            })}
          </div>

          <div className="h-6 w-[1px] bg-editorial-primary/20" />

          {/* Operator Badge and Sign-Out in Header */}
          <div className="flex items-center gap-2.5 lg:gap-3">
            <div 
              className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold font-sans shadow-xs shrink-0 select-none overflow-hidden cursor-pointer hover:ring-2 hover:ring-editorial-primary/45 transition-all"
              style={{ backgroundColor: currentUser.avatarImage ? undefined : currentUser.avatarColor }}
              title={`${currentUser.username} (${translateRole(currentUser.role, language)}) - ${t("profileAndSettings")}`}
              onClick={() => setShowBrandingModal(true)}
            >
              {currentUser.avatarImage ? (
                <img src={currentUser.avatarImage} alt={currentUser.username} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                currentUser.username.slice(0, 2).toUpperCase()
              )}
            </div>
            <div className="text-left shrink-0">
              <span className="block text-[11px] font-sans font-bold text-editorial-dark leading-none">
                {currentUser.username}
              </span>
              <span className="block text-[9px] font-sans uppercase tracking-wider text-editorial-primary/70 font-semibold mt-0.5">
                {translateRole(currentUser.role, language)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowBrandingModal(true)}
              className="p-1.5 rounded-lg border border-editorial-primary/15 hover:border-editorial-primary hover:bg-stone-50 text-editorial-primary/70 transition cursor-pointer"
              title={t("profileAndSettings")}
            >
              <User className="w-3.5 h-3.5 text-editorial-primary" />
            </button>
            <button
               type="button"
               id="desktop-sign-out-btn"
               onClick={handleSignOut}
               className="p-1.5 rounded-lg border border-editorial-primary/15 hover:border-red-200 hover:bg-red-50 text-editorial-primary/70 hover:text-red-700 transition cursor-pointer"
               title={t("switchOperator")}
             >
               <LogOut className="w-3.5 h-3.5" />
             </button>
           </div>
         </div>
 
         {/* Mobile logout/user indicator — >= 40px accessible touch targets */}
         <div className="flex md:hidden items-center gap-1 shrink-0">
           <button
             type="button"
             className="min-w-[40px] min-h-[40px] rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition"
             title={`${currentUser.username} - ${t("profileAndSettings")}`}
             aria-label={t("profileAndSettings")}
             onClick={() => setShowBrandingModal(true)}
           >
             <span
               className="w-8 h-8 rounded-full flex items-center justify-center text-white text-[11px] font-bold font-sans shadow-xs shrink-0 select-none overflow-hidden ring-1 ring-editorial-primary/20"
               style={{ backgroundColor: currentUser.avatarImage ? undefined : currentUser.avatarColor }}
             >
               {currentUser.avatarImage ? (
                 <img src={currentUser.avatarImage} alt={currentUser.username} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
               ) : (
                 currentUser.username.slice(0, 2).toUpperCase()
               )}
             </span>
           </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-editorial-primary/15 bg-white/70 active:bg-red-50 text-editorial-primary/80 active:text-red-700 transition cursor-pointer"
            title={t("switchOperator")}
            aria-label={t("switchOperator")}
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
        </div>
      </nav>

      {/* Migration Safety Alert (shown only if a local migration failed and rolled back) */}
      {migrationReport?.status === "failed" && showMigrationBanner && (
        <div className="bg-amber-50 border-b border-amber-200 px-6 py-3 text-xs text-amber-900 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              <strong>{t("safeMigrationNoticeTitle")}</strong>{" "}
              {t("safeMigrationNoticeBody", { error: migrationReport.error || "" })}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowMigrationBanner(false)}
            className="text-[10px] font-sans font-bold uppercase tracking-wider px-2.5 py-1 rounded border border-amber-300 hover:bg-amber-100 cursor-pointer shrink-0"
          >
            {t("dismiss")}
          </button>
        </div>
      )}

      {/* Isolated Demo Sandbox Banner */}
      {isDemoMode && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2.5 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-sans font-semibold">
            <Sprout className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{t("demoSandboxActiveBanner")}</span>
          </div>
          <button
            type="button"
            id="exit-demo-sandbox-btn"
            onClick={handleExitDemoSandbox}
            className="px-3 py-1 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer transition"
          >
            {t("returnToLiveLedger")}
          </button>
        </div>
      )}

      {/* Main Container Section — Directional GPU-Composited Tab Transitions */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 pt-3 sm:p-4 pb-[calc(5.25rem+env(safe-area-inset-bottom))] md:p-10 md:pb-10 overflow-x-clip">
        <AnimatePresence mode="wait" initial={false} custom={tabDirection}>
          <motion.div
            key={activeTab}
            custom={tabDirection}
            variants={TAB_PANEL_VARIANTS}
            initial="enter"
            animate="center"
            exit="exit"
            role="tabpanel"
            className="space-y-8 tab-panel-gpu"
          >
            {activeTab === "dashboard" && (
              <DashboardView
                inventory={inventory}
                purchases={purchases}
                sales={sales}
                expenses={expenses}
                stockAdjustments={stockAdjustments}
                onDeleteSale={handleDeleteSale}
                onUpdateSale={handleUpdateSale}
                onDeletePurchase={handleDeletePurchase}
                onUpdatePurchase={handleUpdatePurchase}
                isReadOnly={isReadOnly}
                canEditOrCancelSale={permissions.editOrCancelSale}
                canEditPurchase={permissions.editPurchase}
                canDeletePurchase={permissions.deletePurchase}
              />
            )}

            {activeTab === "inventory" && (
              <InventoryView
                inventory={inventory}
                stockAdjustments={stockAdjustments}
                onAddPlant={handleAddPlant}
                onBulkImport={handleBulkImport}
                onUpdatePlant={handleUpdatePlant}
                onDeletePlant={handleDeletePlant}
                onMassDeletePlants={handleMassDeletePlants}
                onStockAdjustment={handleStockAdjustment}
                isReadOnly={!permissions.editInventory}
                onRestockTrigger={handleRestockTrigger}
              />
            )}

            {activeTab === "purchase" && (
              <PurchaseView
                inventory={inventory}
                purchases={purchases}
                onAddPurchase={handleAddPurchase}
                onDeletePurchase={handleDeletePurchase}
                onUpdatePurchase={handleUpdatePurchase}
                isReadOnly={!permissions.createPurchase}
                canDeletePurchase={permissions.deletePurchase}
                prefilledPurchase={prefilledPurchase}
                onClearPrefilled={() => setPrefilledPurchase(null)}
              />
            )}

            {activeTab === "sales" && (
              <SalesView
                inventory={inventory}
                sales={sales}
                onAddSale={handleAddSale}
                onDeleteSale={handleDeleteSale}
                onUpdateSale={handleUpdateSale}
                isReadOnly={!permissions.createSale}
                canEditOrCancelSale={permissions.editOrCancelSale}
              />
            )}

            {activeTab === "expenses" && (
              <ExpensesView
                expenses={expenses}
                categories={categories}
                subcategories={subcategories}
                onAddExpense={handleAddExpense}
                onUpdateExpense={handleUpdateExpense}
                onDeleteExpense={handleDeleteExpense}
                onAddCategory={handleAddCategory}
                onAddSubcategory={handleAddSubcategory}
                onDeleteSubcategory={handleDeleteSubcategory}
                isReadOnly={!permissions.createOrEditExpense}
                canDeleteExpense={permissions.deleteExpenseOrCategory}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Editorial Footer */}
      <footer className="py-6 px-4 md:py-8 md:px-10 flex flex-col md:flex-row items-center justify-between border-t border-editorial-primary/10 bg-white/20 mt-8 md:mt-12 shrink-0 gap-4 mb-[calc(4.5rem+env(safe-area-inset-bottom))] md:mb-0">
        <div className="flex flex-col items-center md:items-start gap-1">
          <div className="flex items-center gap-2 text-xs md:text-sm uppercase tracking-[0.2em] font-sans font-extrabold text-editorial-primary/95">
            <Leaf className="w-4 h-4 text-editorial-primary font-bold fill-editorial-accent/15" />
            <span>{t("nurseryTitle")}</span>
          </div>
          <div className="text-xs font-serif italic text-stone-500 mt-0.5 flex items-center justify-center md:justify-start gap-1.5">
            <span>{t("operator")}:</span>
            <span className="font-sans font-extrabold text-[#D4AF37] not-italic uppercase tracking-wider text-[11.5px]">{currentUser.username}</span>
          </div>
        </div>
        
        <div className="flex items-center justify-center md:justify-end text-[10px] uppercase tracking-[0.15em] text-editorial-primary/75 font-sans">
          {permissions.restoreBackup && (
            <button
              id="reset-db-btn"
              onClick={handleResetData}
              className="font-bold text-red-600 hover:text-red-800 hover:underline transition-all uppercase cursor-pointer"
              title="Restores original stock catalog for demo review"
            >
              {t("resetDemo")}
            </button>
          )}
        </div>
      </footer>

      {/* Dynamic Navigation Tabs menu in Editorial Style - Sticky / Permanent Bottom Bar on Mobile with Safe Area */}
      <div 
        id="mobile-bottom-tabs" 
        role="tablist"
        aria-label="Workspace Sections"
        className="fixed bottom-0 left-0 right-0 md:hidden bg-white/95 backdrop-blur-md border-t border-editorial-primary/15 px-1 pb-safe z-40 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] shrink-0"
      >
        <div className="flex items-stretch justify-around h-[60px]">
        {NAV_TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          const IconComponent = tab.Icon;
          return (
            <motion.button
              key={tab.id}
              id={tab.mobileId}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => switchTab(tab.id)}
              whileTap={{ scale: 0.92 }}
              transition={{ duration: 0.14 }}
              className={`relative flex flex-col items-center justify-center flex-1 min-w-0 py-1.5 px-0.5 text-center transition-colors duration-200 cursor-pointer focus-visible:outline-none ${
                isActive
                  ? "text-editorial-primary font-bold"
                  : "text-editorial-text/50 font-medium"
              }`}
            >
              {isActive && (
                <>
                  <motion.span
                    layoutId="mobile-active-tab-indicator"
                    transition={TAB_INDICATOR_SPRING}
                    className="absolute top-0 left-3 right-3 h-[2.5px] rounded-full bg-editorial-primary pointer-events-none"
                  />
                  <motion.span
                    layoutId="mobile-active-tab-bg"
                    transition={TAB_INDICATOR_SPRING}
                    className="absolute inset-x-1 inset-y-1.5 rounded-xl bg-editorial-primary/8 pointer-events-none"
                  />
                </>
              )}
              <motion.span
                animate={{
                  y: isActive ? -1.5 : 0,
                  scale: isActive ? 1.08 : 1,
                }}
                transition={{ type: "spring", stiffness: 460, damping: 28 }}
                className="relative z-10 mb-0.5 shrink-0"
              >
                <IconComponent className="w-5 h-5" />
              </motion.span>
              <span className="relative z-10 text-[10px] font-sans font-semibold leading-tight truncate max-w-full">
                {t(tab.labelKey)}
              </span>
            </motion.button>
          );
        })}
        </div>
      </div>

      {/* Confirmation Overlay Modals */}
      <AnimatePresence>
        {/* Sign Out Modal */}
        {showSignOutModal && (
          <motion.div
            key="signout-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MODAL_BACKDROP_TRANSITION}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-editorial-dark/60 backdrop-blur-xs select-none"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 20 }}
              transition={MODAL_CARD_SPRING}
              className="w-full max-w-sm bg-white border border-editorial-primary/15 rounded-t-3xl sm:rounded-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-xl"
            >
              <div className="w-10 h-1.5 rounded-full bg-stone-200 mx-auto mb-4 sm:hidden" />
              <div className="text-center">
                <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-4">
                  <LogOut className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-serif font-bold text-editorial-dark">
                  {t("signOutModalTitle")}
                </h3>
                <p className="text-xs text-stone-500 font-serif italic mt-1.5">
                  {t("signOutModalBody", { name: currentUser.username })}
                </p>
              </div>

              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowSignOutModal(false)}
                  className="flex-1 py-3 px-2 text-[11px] font-sans font-bold rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700 transition cursor-pointer"
                >
                  {t("staySignedIn")}
                </button>
                <button
                  type="button"
                  onClick={confirmSignOut}
                  id="modal-confirm-signout"
                  className="flex-1 py-3 px-2 text-[11px] font-sans font-bold rounded-xl bg-red-600 hover:bg-red-700 text-white transition cursor-pointer shadow-xs"
                >
                  {t("yesLogOut")}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* Isolated Demo Sandbox Launch / Reset Modal */}
        {showResetModal && (
          <motion.div
            key="reset-modal-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MODAL_BACKDROP_TRANSITION}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-editorial-dark/60 backdrop-blur-xs select-none"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 20 }}
              transition={MODAL_CARD_SPRING}
              className="w-full max-w-md bg-white border border-editorial-primary/15 rounded-t-3xl sm:rounded-3xl p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-xl"
            >
              <div className="w-10 h-1.5 rounded-full bg-stone-200 mx-auto mb-4 sm:hidden" />
              <div className="text-center">
                <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-4">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <h3 className="text-lg font-serif font-bold text-editorial-dark">
                  {isDemoMode ? t("resetSandboxTitle") : t("openSandboxTitle")}
                </h3>
                <p className="text-xs text-stone-500 font-serif italic mt-1.5 px-2">
                  {t("sandboxModalDesc")}
                </p>
                <p className="text-[11px] text-emerald-700 font-sans font-bold mt-3">
                  {t("sandboxModalLiveSafe")}
                </p>
              </div>

              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={() => setShowResetModal(false)}
                  className="flex-1 py-3 px-2 text-[11px] font-sans font-bold rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-700 transition cursor-pointer"
                >
                  {t("cancel")}
                </button>
                <button
                  type="button"
                  onClick={confirmResetData}
                  className="flex-1 py-3 px-2 text-[11px] font-sans font-bold rounded-xl bg-editorial-dark hover:bg-black text-white transition cursor-pointer shadow-xs"
                >
                  {isDemoMode ? t("resetSandboxSeeds") : t("launchDemoSandbox")}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}

        {/* Branding & Profile Customization Modal */}
        {showBrandingModal && currentUser && (
          <BrandingModal
            isOpen={showBrandingModal}
            onClose={() => setShowBrandingModal(false)}
            currentUser={currentUser}
            usersList={usersList}
            appLogo={appLogo}
            onResetData={handleResetData}
            isReadOnly={isReadOnly}
            permissions={permissions}
            onCreateOperatorProfile={handleCreateOperatorProfile}
            onUpdateOperatorProfile={handleUpdateOperatorProfile}
            onResetOperatorPin={handleResetOperatorPin}
            onDeleteOperatorProfile={handleDeleteOperatorProfile}
            onChangeOwnPin={handleChangeOwnPin}
            onUpdateAvatar={handleUpdateAvatar}
            inventory={inventory}
            purchases={purchases}
            sales={sales}
            expenses={expenses}
            stockAdjustments={stockAdjustments}
            invoiceCounters={invoiceCounters}
            categories={categories}
            subcategories={subcategories}
            isDemoMode={isDemoMode}
            onExitDemoSandbox={handleExitDemoSandbox}
            onRestoreLocalBackup={handleRestoreLocalBackup}
            migrationReport={migrationReport}
          />
        )}
      </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
      <OfflineIndicator />
    </MotionConfig>
  );
}
