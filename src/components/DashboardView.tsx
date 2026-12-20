import React, { useState, useMemo } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  InventoryItem,
  PurchaseRecord,
  SalesRecord,
  ExpenseRecord,
  StockAdjustmentRecord,
  InventoryOperationResult,
} from "../types";
import {
  translateExpenseCategory,
  translatePaymentMode,
  useLanguage,
} from "../lib/LanguageContext";
import { findMatchingInventoryIndex } from "../lib/inventoryEngine";
import {
  getLocalDateString,
  parseLocalDate,
  isSameLocalDay,
  isWithinLocalRollingDays,
  isSameLocalMonth,
  isSameLocalYear,
  isLinkedPurchaseExpense,
  getOperationalExpenses,
  calculateFinancialSummary,
  roundCurrency,
} from "../lib/financeEngine";
import {
  AlertTriangle,
  Search,
  Edit2,
  Trash2,
  X,
  Save,
  ChevronDown,
  RotateCcw,
  ArrowUpRight,
  ArrowDownLeft,
  Banknote,
  Info,
} from "lucide-react";

interface DashboardViewProps {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  sales: SalesRecord[];
  expenses?: ExpenseRecord[];
  stockAdjustments?: StockAdjustmentRecord[];
  onDeleteSale?: (saleId: string, reason?: string) => InventoryOperationResult;
  onUpdateSale?: (sale: SalesRecord) => InventoryOperationResult<SalesRecord>;
  onDeletePurchase?: (purchaseId: string) => InventoryOperationResult;
  onUpdatePurchase?: (purchase: PurchaseRecord) => InventoryOperationResult<PurchaseRecord>;
  isReadOnly?: boolean;
  canEditOrCancelSale?: boolean;
  canEditPurchase?: boolean;
  canDeletePurchase?: boolean;
}

type DatePreset = "today" | "7days" | "month" | "year" | "all" | "custom";
type TxTypeFilter = "all" | "sale" | "purchase" | "expense";

const PILL_SPRING = {
  type: "spring" as const,
  stiffness: 440,
  damping: 34,
  mass: 0.78,
};

const PAGE_SIZE = 30;

export default function DashboardView({
  inventory,
  purchases,
  sales,
  expenses = [],
  stockAdjustments = [],
  onDeleteSale,
  onUpdateSale,
  onDeletePurchase,
  onUpdatePurchase,
  isReadOnly = false,
  canEditOrCancelSale = !isReadOnly,
  canEditPurchase = !isReadOnly,
  canDeletePurchase = !isReadOnly,
}: DashboardViewProps) {
  const { t, language } = useLanguage();

  // Unified Date Range Controls
  const todayStr = useMemo(() => getLocalDateString(), []);
  const [datePreset, setDatePreset] = useState<DatePreset>("month");
  const [anchorDateStr, setAnchorDateStr] = useState<string>(todayStr);
  const [customFromDate, setCustomFromDate] = useState<string>(() => {
    const d = parseLocalDate(getLocalDateString());
    d.setDate(1);
    return getLocalDateString(d);
  });
  const [customToDate, setCustomToDate] = useState<string>(todayStr);

  // Activity Filter Controls
  const [txFilter, setTxFilter] = useState<TxTypeFilter>("all");
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>("all");
  const [paymentModeFilter, setPaymentModeFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);

  // Collapsible Secondary Panels (hidden by default to keep dashboard calm)
  const [openDrawer, setOpenDrawer] = useState<"lowStock" | "profit" | null>(null);
  const [showCostGaps, setShowCostGaps] = useState(false);

  // Edit / Delete modal states
  const [editingTx, setEditingTx] = useState<{
    id: string;
    type: "sale" | "purchase" | "expense";
    date: string;
    personName: string;
    quantity: number;
    price: number;
    plantName: string;
    variety?: string;
    plantSize: string;
    isMultiItem?: boolean;
  } | null>(null);
  const [txActionError, setTxActionError] = useState<string | null>(null);
  const [deletingTx, setDeletingTx] = useState<{
    id: string;
    type: "sale" | "purchase" | "expense";
    description: string;
  } | null>(null);

  // Date matcher powering BOTH summary cards and activity table
  const matchesSelectedDate = useMemo(() => {
    return (dateStr: string): boolean => {
      if (datePreset === "all") return true;
      if (!dateStr) return false;
      if (datePreset === "today") return isSameLocalDay(dateStr, anchorDateStr);
      if (datePreset === "7days") return isWithinLocalRollingDays(dateStr, anchorDateStr, 6);
      if (datePreset === "month") return isSameLocalMonth(dateStr, anchorDateStr);
      if (datePreset === "year") return isSameLocalYear(dateStr, anchorDateStr);
      // Custom range
      const d = parseLocalDate(dateStr).getTime();
      if (Number.isNaN(d)) return false;
      const from = customFromDate ? parseLocalDate(customFromDate).getTime() : -Infinity;
      const to = customToDate ? parseLocalDate(customToDate).getTime() : Infinity;
      return d >= from && d <= to;
    };
  }, [datePreset, anchorDateStr, customFromDate, customToDate]);

  // Period records
  const periodSales = useMemo(
    () => sales.filter((s) => matchesSelectedDate(s.saleDate)),
    [sales, matchesSelectedDate]
  );
  const periodPurchases = useMemo(
    () => purchases.filter((p) => matchesSelectedDate(p.purchaseDate)),
    [purchases, matchesSelectedDate]
  );
  const periodExpenses = useMemo(
    () => expenses.filter((e) => matchesSelectedDate(e.date)),
    [expenses, matchesSelectedDate]
  );
  const periodOperationalExpenses = useMemo(
    () => getOperationalExpenses(periodExpenses, purchases),
    [periodExpenses, purchases]
  );

  // Financial Summary (strictly via financeEngine — zero double-counting, honest COGS coverage)
  const summary = useMemo(
    () =>
      calculateFinancialSummary({
        inventory,
        purchases: periodPurchases,
        sales: periodSales,
        expenses: periodExpenses,
        stockAdjustments,
        allPurchasesForCostBasis: purchases,
        allSalesForSupplyBasis: sales,
      }),
    [
      inventory,
      periodPurchases,
      periodSales,
      periodExpenses,
      stockAdjustments,
      purchases,
      sales,
    ]
  );

  // Low stock items (≤ 100 units)
  const lowStockItems = useMemo(
    () => inventory.filter((i) => i.quantityAvailable <= 100).sort((a, b) => a.quantityAvailable - b.quantityAvailable),
    [inventory]
  );

  // Distinct expense filter options from period operational expenses
  const expenseCategories = useMemo(() => {
    const set = new Set<string>();
    periodOperationalExpenses.forEach((e) => {
      if (e.category) set.add(e.category);
    });
    return Array.from(set).sort();
  }, [periodOperationalExpenses]);

  const paymentModes = useMemo(() => {
    const set = new Set<string>();
    periodOperationalExpenses.forEach((e) => {
      if (e.paymentMode) set.add(e.paymentMode);
    });
    return Array.from(set).sort();
  }, [periodOperationalExpenses]);

  // Unified activity rows for the selected date range
  const periodTransactions = useMemo(() => {
    return [
      ...periodSales.flatMap((s) => {
        const isCancelled = s.status === "cancelled";
        if (s.items && s.items.length > 0) {
          return s.items.map((item, idx) => ({
            id: `${s.id}-${idx}`,
            saleId: s.id,
            type: "sale" as const,
            date: s.saleDate,
            title: item.plantName,
            subtitle: `${item.size} · ${s.invoiceNumber}`,
            plantName: item.plantName,
            variety: item.variety,
            plantSize: item.size,
            personName: s.customerName,
            quantity: item.quantity,
            price: item.sellingPrice,
            total: item.quantity * item.sellingPrice,
            category: "",
            paymentMode: s.paymentMode || "",
            isMultiItem: true,
            isCancelled,
            isLinkedPurchase: false,
            offlinePendingSync: Boolean(s.offlinePendingSync),
          }));
        }
        return [
          {
            id: s.id,
            saleId: s.id,
            type: "sale" as const,
            date: s.saleDate,
            title: s.plantName || "Unknown",
            subtitle: `${s.plantSize || "General"} · ${s.invoiceNumber}`,
            plantName: s.plantName || "Unknown",
            variety: s.variety,
            plantSize: s.plantSize || "General",
            personName: s.customerName,
            quantity: s.quantitySold || 0,
            price: s.sellingPrice || 0,
            total: s.totalSaleValue,
            category: "",
            paymentMode: s.paymentMode || "",
            isMultiItem: false,
            isCancelled,
            isLinkedPurchase: false,
            offlinePendingSync: Boolean(s.offlinePendingSync),
          },
        ];
      }),
      ...periodPurchases.map((p) => ({
        id: p.id,
        saleId: p.id,
        type: "purchase" as const,
        date: p.purchaseDate,
        title: p.plantName,
        subtitle: p.plantSize,
        plantName: p.plantName,
        variety: p.variety,
        plantSize: p.plantSize,
        personName: p.supplierName,
        quantity: p.quantityPurchased,
        price: p.costPerUnit,
        total: p.totalPurchaseCost,
        category: "",
        paymentMode: p.paymentMode || "",
        isMultiItem: false,
        isCancelled: false,
        isLinkedPurchase: false,
        offlinePendingSync: false,
      })),
      ...periodExpenses.map((e) => ({
        id: e.id,
        saleId: e.id,
        type: "expense" as const,
        date: e.date,
        title: translateExpenseCategory(e.category, language),
        subtitle: [e.subcategory, e.description].filter(Boolean).join(" · "),
        plantName: e.category,
        variety: undefined,
        plantSize: e.paymentMode,
        personName: e.paidTo || "General",
        quantity: 1,
        price: Number(e.amount || 0),
        total: Number(e.amount || 0),
        category: e.category,
        paymentMode: e.paymentMode,
        isMultiItem: false,
        isCancelled: false,
        isLinkedPurchase: isLinkedPurchaseExpense(e, purchases),
        offlinePendingSync: false,
      })),
    ].sort((a, b) => {
      const tA = parseLocalDate(a.date).getTime();
      const tB = parseLocalDate(b.date).getTime();
      if (!Number.isNaN(tA) && !Number.isNaN(tB) && tA !== tB) return tB - tA;
      return (b.date || "").localeCompare(a.date || "");
    });
  }, [periodSales, periodPurchases, periodExpenses, purchases, language]);

  // Apply type, category, payment mode & text filters
  const filteredTransactions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return periodTransactions.filter((tx) => {
      if (txFilter !== "all" && tx.type !== txFilter) return false;
      if (txFilter === "expense" && tx.isLinkedPurchase) return false;
      if (expenseCategoryFilter !== "all") {
        if (tx.type !== "expense" || tx.category !== expenseCategoryFilter) return false;
      }
      if (paymentModeFilter !== "all") {
        if (tx.paymentMode !== paymentModeFilter) return false;
      }
      if (q) {
        const hay = `${tx.title} ${tx.subtitle} ${tx.personName} ${tx.category} ${tx.date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [periodTransactions, txFilter, expenseCategoryFilter, paymentModeFilter, searchQuery]);

  // Live filtered totals (excludes cancelled sales & linked purchase expenses)
  const filteredStats = useMemo(() => {
    let total = 0;
    let inTotal = 0;
    let outTotal = 0;
    let count = 0;
    filteredTransactions.forEach((tx) => {
      if (tx.isCancelled) return;
      if (tx.isLinkedPurchase) return;
      count += 1;
      if (tx.type === "sale") {
        inTotal += tx.total;
        total += tx.total;
      } else {
        outTotal += tx.total;
        total += tx.total;
      }
    });
    return {
      count,
      total: roundCurrency(total),
      inTotal: roundCurrency(inTotal),
      outTotal: roundCurrency(outTotal),
    };
  }, [filteredTransactions]);

  const visibleTransactions = filteredTransactions.slice(0, visibleLimit);
  const remainingCount = Math.max(0, filteredTransactions.length - visibleLimit);

  const hasExtraFilters =
    txFilter !== "all" ||
    expenseCategoryFilter !== "all" ||
    paymentModeFilter !== "all" ||
    searchQuery.trim().length > 0;

  const resetActivityFilters = () => {
    setTxFilter("all");
    setExpenseCategoryFilter("all");
    setPaymentModeFilter("all");
    setSearchQuery("");
    setVisibleLimit(PAGE_SIZE);
  };

  const handleToggleTypeFromCard = (target: TxTypeFilter) => {
    setTxFilter((prev) => (prev === target ? "all" : target));
    setExpenseCategoryFilter("all");
    setPaymentModeFilter("all");
    setVisibleLimit(PAGE_SIZE);
  };

  // Safe edit/delete helpers
  const getEditingSaleStockLimit = () => {
    if (!editingTx || editingTx.type !== "sale") return 9999;
    const idx = findMatchingInventoryIndex(inventory, {
      plantName: editingTx.plantName,
      variety: editingTx.variety,
      plantSize: editingTx.plantSize,
    });
    const available = idx !== -1 ? inventory[idx].quantityAvailable : 0;
    const originalSale = sales.find((s) => s.id === editingTx.id);
    const originalQty = originalSale ? originalSale.quantitySold || 0 : 0;
    return available + originalQty;
  };

  const handleEditSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;
    setTxActionError(null);

    if (editingTx.type === "sale") {
      const originalSale = sales.find((s) => s.id === editingTx.id);
      if (!originalSale) {
        setTxActionError(t("errOrigSaleNotFound"));
        return;
      }

      if (editingTx.isMultiItem && originalSale.items && originalSale.items.length > 0) {
        const res = onUpdateSale?.({
          ...originalSale,
          saleDate: editingTx.date,
          customerName: editingTx.personName,
        });
        if (res && !res.ok) {
          setTxActionError(res.error || t("errCouldNotUpdateInvoice"));
          return;
        }
      } else {
        const limit = getEditingSaleStockLimit();
        if (editingTx.quantity > limit) {
          setTxActionError(t("errInsufficientStockMax", { limit }));
          return;
        }
        const newSubtotal = roundCurrency(editingTx.quantity * editingTx.price);
        const existingDiscount = originalSale.discountAmount ?? 0;
        const res = onUpdateSale?.({
          ...originalSale,
          id: editingTx.id,
          invoiceNumber: originalSale.invoiceNumber || "",
          saleDate: editingTx.date,
          customerName: editingTx.personName,
          plantName: editingTx.plantName,
          variety: editingTx.variety ?? originalSale.variety,
          plantSize: editingTx.plantSize,
          quantitySold: editingTx.quantity,
          sellingPrice: editingTx.price,
          totalSaleValue: roundCurrency(Math.max(0, newSubtotal - existingDiscount)),
        });
        if (res && !res.ok) {
          setTxActionError(res.error || t("errCouldNotUpdateSale"));
          return;
        }
      }
    } else {
      const originalPurchase = purchases.find((p) => p.id === editingTx.id);
      if (!originalPurchase) {
        setTxActionError(t("errOrigPurchaseNotFound"));
        return;
      }
      const res = onUpdatePurchase?.({
        ...originalPurchase,
        id: editingTx.id,
        purchaseDate: editingTx.date,
        supplierName: editingTx.personName,
        plantName: editingTx.plantName,
        variety: editingTx.variety ?? originalPurchase.variety,
        plantSize: editingTx.plantSize,
        quantityPurchased: editingTx.quantity,
        costPerUnit: editingTx.price,
        totalPurchaseCost: roundCurrency(editingTx.quantity * editingTx.price),
      });
      if (res && !res.ok) {
        setTxActionError(res.error || t("errCouldNotUpdatePurchase"));
        return;
      }
    }
    setEditingTx(null);
  };

  const handleConfirmDelete = () => {
    if (!deletingTx) return;
    setTxActionError(null);
    if (deletingTx.type === "sale") {
      const res = onDeleteSale?.(deletingTx.id);
      if (res && !res.ok) {
        setTxActionError(res.error || t("errCouldNotDeleteSale"));
        return;
      }
    } else {
      const res = onDeletePurchase?.(deletingTx.id);
      if (res && !res.ok) {
        setTxActionError(res.error || t("errUnsafePurchaseDelete"));
        return;
      }
    }
    setDeletingTx(null);
  };

  const datePresets: { id: DatePreset; label: string }[] = [
    { id: "today", label: t("dashPresetToday") },
    { id: "7days", label: t("dashPreset7Days") },
    { id: "month", label: t("dashPresetMonth") },
    { id: "year", label: t("dashPresetYear") },
    { id: "all", label: t("dashPresetAll") },
    { id: "custom", label: t("dashPresetCustom") },
  ];

  const txTypeTabs: { id: TxTypeFilter; label: string }[] = [
    { id: "all", label: t("all") },
    { id: "sale", label: t("sales") },
    { id: "purchase", label: t("purchase") },
    { id: "expense", label: t("expenses") },
  ];

  return (
    <div className="space-y-5" id="dashboard-module">
      {/* 1. Compact Header & Date Range Filter Bar */}
      <div className="bg-white border border-stone-200/80 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <h2 className="text-2xl font-serif font-bold italic text-editorial-dark tracking-tight">
            {t("dashboard")}
          </h2>

          {/* Gliding Segmented Period Selector — horizontal swipe on phones */}
          <div
            role="tablist"
            aria-label="Date range"
            className="flex flex-nowrap sm:flex-wrap items-center gap-1 p-1 rounded-xl bg-stone-100/90 overflow-x-auto no-scrollbar touch-scroll max-w-full"
          >
            {datePresets.map((preset) => {
              const active = datePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setDatePreset(preset.id);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className={`relative min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-sans font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? "text-white" : "text-stone-600 hover:text-editorial-dark"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="dash-period-pill"
                      transition={PILL_SPRING}
                      className="absolute inset-0 rounded-lg bg-emerald-700 shadow-xs pointer-events-none"
                    />
                  )}
                  <span className="relative z-10">{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Contextual Date Picker Row (only when needed) */}
        <AnimatePresence initial={false}>
          {datePreset !== "all" && (
            <motion.div
              key={datePreset === "custom" ? "custom-dates" : "single-date"}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16 }}
              className="flex flex-wrap items-center gap-3 pt-2 border-t border-stone-100 text-xs font-sans"
            >
              {datePreset === "custom" ? (
                <>
                  <label className="flex items-center gap-2 text-stone-500 font-medium">
                    <span>{t("dashFrom")}</span>
                    <input
                      type="date"
                      value={customFromDate}
                      max={customToDate || undefined}
                      onChange={(e) => {
                        setCustomFromDate(e.target.value);
                        setVisibleLimit(PAGE_SIZE);
                      }}
                      className="font-mono text-xs text-editorial-dark bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500"
                    />
                  </label>
                  <label className="flex items-center gap-2 text-stone-500 font-medium">
                    <span>{t("dashTo")}</span>
                    <input
                      type="date"
                      value={customToDate}
                      min={customFromDate || undefined}
                      onChange={(e) => {
                        setCustomToDate(e.target.value);
                        setVisibleLimit(PAGE_SIZE);
                      }}
                      className="font-mono text-xs text-editorial-dark bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500"
                    />
                  </label>
                </>
              ) : (
                <input
                  type="date"
                  aria-label="Filter date"
                  value={anchorDateStr}
                  onChange={(e) => {
                    if (e.target.value) setAnchorDateStr(e.target.value);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className="font-mono text-xs text-editorial-dark bg-stone-50 border border-stone-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-emerald-500"
                />
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 2. Four Essential Summary Cards (click Sales / Purchases / Expenses to filter ledger) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <motion.button
          type="button"
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.985 }}
          onClick={() => handleToggleTypeFromCard("sale")}
          className={`text-left bg-white p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 ${
            txFilter === "sale"
              ? "border-emerald-500 ring-2 ring-emerald-500/15"
              : "border-stone-200/80 hover:border-emerald-300"
          }`}
        >
          <span className="text-xs font-sans font-medium text-stone-500 block">
            {t("sales")}
          </span>
          <span className="text-xl sm:text-2xl font-mono font-bold text-emerald-700 tabular-nums block mt-1.5">
            ₹{summary.netSales.toLocaleString("en-IN")}
          </span>
          <span className="text-xs font-sans text-stone-400 block mt-1">
            {t("dashInvoicesCount", { count: summary.activeSalesCount })}
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.985 }}
          onClick={() => handleToggleTypeFromCard("purchase")}
          className={`text-left bg-white p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 ${
            txFilter === "purchase"
              ? "border-amber-500 ring-2 ring-amber-500/15"
              : "border-stone-200/80 hover:border-amber-300"
          }`}
        >
          <span className="text-xs font-sans font-medium text-stone-500 block">
            {t("purchase")}
          </span>
          <span className="text-xl sm:text-2xl font-mono font-bold text-amber-700 tabular-nums block mt-1.5">
            ₹{summary.procurementTotal.toLocaleString("en-IN")}
          </span>
          <span className="text-xs font-sans text-stone-400 block mt-1">
            {t("dashOrdersCount", { count: periodPurchases.length })}
          </span>
        </motion.button>

        <motion.button
          type="button"
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.985 }}
          onClick={() => handleToggleTypeFromCard("expense")}
          className={`text-left bg-white p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 ${
            txFilter === "expense"
              ? "border-rose-500 ring-2 ring-rose-500/15"
              : "border-stone-200/80 hover:border-rose-300"
          }`}
        >
          <span className="text-xs font-sans font-medium text-stone-500 block">
            {t("expenses")}
          </span>
          <span className="text-xl sm:text-2xl font-mono font-bold text-rose-700 tabular-nums block mt-1.5">
            ₹{summary.operationalExpensesTotal.toLocaleString("en-IN")}
          </span>
          <span className="text-xs font-sans text-stone-400 block mt-1">
            {t("dashEntriesCount", { count: periodOperationalExpenses.length })}
          </span>
        </motion.button>

        <div className="bg-emerald-950 text-white p-4 sm:p-5 rounded-2xl flex flex-col justify-between">
          <div>
            <span className="text-xs font-sans font-medium text-emerald-200/80 block">
              {t("netCashLabel")}
            </span>
            <span
              className={`text-xl sm:text-2xl font-mono font-bold tabular-nums block mt-1.5 ${
                summary.netCashFlow >= 0 ? "text-emerald-300" : "text-rose-300"
              }`}
            >
              {summary.netCashFlow >= 0 ? "+" : ""}₹{summary.netCashFlow.toLocaleString("en-IN")}
            </span>
          </div>
          <span className="text-[11px] font-mono text-emerald-100/70 tabular-nums block mt-1 truncate">
            {t("dashInOutMeta", {
              inAmt: summary.totalCashReceived.toLocaleString("en-IN"),
              outAmt: summary.totalCashOutflow.toLocaleString("en-IN"),
            })}
          </span>
        </div>
      </div>

      {/* 3. Subtle Expandable Utility Strip (Low Stock, Dues, Profit — collapsed by default) */}
      {(lowStockItems.length > 0 ||
        summary.customerReceivables > 0 ||
        summary.supplierPayables > 0 ||
        periodSales.length > 0) && (
        <div className="bg-white border border-stone-200/80 rounded-2xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 px-4 sm:px-5 py-3 text-xs font-sans">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {lowStockItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOpenDrawer((d) => (d === "lowStock" ? null : "lowStock"))}
                  className="inline-flex items-center gap-1.5 font-semibold text-amber-800 hover:text-amber-950 transition-colors cursor-pointer"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>{t("dashLowStockToggle", { count: lowStockItems.length })}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform duration-200 ${
                      openDrawer === "lowStock" ? "rotate-180" : ""
                    }`}
                  />
                </button>
              )}

              {(summary.customerReceivables > 0 || summary.supplierPayables > 0) && (
                <span className="text-stone-600 font-mono text-[11px] tabular-nums">
                  {t("dashDuesLabel")}:{" "}
                  {t("dashRecvPayMeta", {
                    recv: summary.customerReceivables.toLocaleString("en-IN"),
                    pay: summary.supplierPayables.toLocaleString("en-IN"),
                  })}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setOpenDrawer((d) => (d === "profit" ? null : "profit"))}
              className="inline-flex items-center gap-1.5 font-semibold text-stone-700 hover:text-emerald-800 transition-colors cursor-pointer"
            >
              <span>
                {t("dashProfitToggle")}
                {summary.cogs.coverageStatus === "partial" ? ` ${t("partialTag")}` : ""}
                {summary.netProfit !== null && summary.cogs.coverageStatus !== "unavailable"
                  ? `: ₹${summary.netProfit.toLocaleString("en-IN")}`
                  : ""}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  openDrawer === "profit" ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          <AnimatePresence initial={false}>
            {openDrawer === "lowStock" && (
              <motion.div
                key="drawer-lowstock"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden border-t border-stone-100"
              >
                <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-56 overflow-y-auto">
                  {lowStockItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-stone-50 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-sans font-semibold text-editorial-dark block truncate">
                          {item.plantName}
                        </span>
                        <span className="text-[11px] font-mono text-stone-500">
                          {item.plantSize}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-red-700 tabular-nums whitespace-nowrap shrink-0">
                        {item.quantityAvailable} {t("units")}
                      </span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}

            {openDrawer === "profit" && (
              <motion.div
                key="drawer-profit"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.2 }}
                className="overflow-hidden border-t border-stone-100"
              >
                <div className="p-4 space-y-3 text-xs font-sans">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="bg-stone-50 rounded-xl p-3">
                      <span className="text-stone-500 block">{t("knownCogs")}</span>
                      <span className="font-mono font-bold text-editorial-dark text-sm tabular-nums block mt-0.5">
                        {summary.cogs.coverageStatus === "unavailable"
                          ? t("coverageUnavailable")
                          : `₹${summary.cogs.knownCogs.toLocaleString("en-IN")}`}
                      </span>
                      <span className="text-[11px] font-mono text-stone-400">
                        {t("coveredUnitsRatio", {
                          covered: summary.cogs.coveredSoldUnits,
                          total: summary.cogs.totalSoldUnits,
                        })}
                      </span>
                    </div>

                    <div className="bg-stone-50 rounded-xl p-3">
                      <span className="text-stone-500 block">
                        {t("grossProfit")}{" "}
                        {summary.cogs.coverageStatus === "partial" ? t("partialTag") : ""}
                      </span>
                      <span
                        className={`font-mono font-bold text-sm tabular-nums block mt-0.5 ${
                          summary.grossProfit === null
                            ? "text-stone-400 italic"
                            : summary.grossProfit >= 0
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {summary.grossProfit === null
                          ? t("coverageUnavailable")
                          : `₹${summary.grossProfit.toLocaleString("en-IN")}`}
                      </span>
                    </div>

                    <div className="bg-stone-50 rounded-xl p-3">
                      <span className="text-stone-500 block">
                        {t("netProfit")}{" "}
                        {summary.cogs.coverageStatus === "partial" ? t("partialTag") : ""}
                      </span>
                      <span
                        className={`font-mono font-bold text-sm tabular-nums block mt-0.5 ${
                          summary.netProfit === null
                            ? "text-stone-400 italic"
                            : summary.netProfit >= 0
                            ? "text-emerald-700"
                            : "text-rose-700"
                        }`}
                      >
                        {summary.netProfit === null
                          ? t("coverageUnavailable")
                          : `₹${summary.netProfit.toLocaleString("en-IN")}`}
                      </span>
                    </div>
                  </div>

                  {summary.cogs.missingCostItems.length > 0 && (
                    <div className="rounded-xl bg-amber-50/70 border border-amber-200/80 p-3 space-y-2 text-[11px]">
                      <div className="flex items-center justify-between gap-2 text-amber-900 font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <Info className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                          <span>
                            {t("uncoveredUnitsNotice", {
                              units: summary.cogs.uncoveredSoldUnits,
                              plants: summary.cogs.missingCostItems.length,
                            })}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowCostGaps((v) => !v)}
                          className="font-semibold text-amber-800 hover:underline shrink-0 cursor-pointer"
                        >
                          {showCostGaps ? t("hideDetails") : t("inspectGaps")}
                        </button>
                      </div>

                      {showCostGaps && (
                        <div className="max-h-32 overflow-y-auto space-y-1 border-t border-amber-200/60 pt-2 font-mono text-[10px] text-amber-900">
                          {summary.cogs.missingCostItems.map((item) => (
                            <div
                              key={item.key}
                              className="flex flex-col sm:flex-row sm:justify-between gap-1 bg-white/80 px-2 py-1 rounded"
                            >
                              <span className="font-bold">{item.plantLabel}</span>
                              <span>
                                {t("uncoveredSummaryLine", {
                                  uncovered: item.uncoveredQty,
                                  sold: item.soldQty,
                                  reason: item.reason,
                                })}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* 4. Interactive Date-Wise Activity & Expenses Ledger */}
      <div className="bg-white border border-stone-200/80 rounded-2xl overflow-hidden" id="transactions-ledger">
        {/* Filter Toolbar */}
        <div className="p-4 sm:p-5 border-b border-stone-100 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <h3 className="text-base font-serif font-bold text-editorial-dark">
                {t("dashActivityHeading")}
              </h3>
              <div
                role="tablist"
                aria-label="Activity type"
                className="flex sm:inline-flex flex-nowrap items-center gap-1 p-1 rounded-xl bg-stone-100/90 overflow-x-auto no-scrollbar touch-scroll w-full sm:w-auto"
              >
                {txTypeTabs.map((tab) => {
                  const active = txFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setTxFilter(tab.id);
                        if (tab.id !== "expense" && tab.id !== "all") {
                          setExpenseCategoryFilter("all");
                        }
                        setVisibleLimit(PAGE_SIZE);
                      }}
                      className={`relative flex-1 sm:flex-none min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-sans font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active ? "text-editorial-dark" : "text-stone-500 hover:text-editorial-dark"
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="dash-tx-type-pill"
                          transition={PILL_SPRING}
                          className="absolute inset-0 rounded-lg bg-white shadow-xs pointer-events-none"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              {(txFilter === "expense" || txFilter === "all") && expenseCategories.length > 0 && (
                <select
                  aria-label={t("category")}
                  value={expenseCategoryFilter}
                  onChange={(e) => {
                    setExpenseCategoryFilter(e.target.value);
                    if (e.target.value !== "all") setTxFilter("expense");
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className="text-xs font-sans bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-editorial-dark focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="all">{t("dashAllCategories")}</option>
                  {expenseCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {translateExpenseCategory(cat, language)}
                    </option>
                  ))}
                </select>
              )}

              {(txFilter === "expense" || txFilter === "all") && paymentModes.length > 0 && (
                <select
                  aria-label={t("paymentMode")}
                  value={paymentModeFilter}
                  onChange={(e) => {
                    setPaymentModeFilter(e.target.value);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  className="text-xs font-sans bg-stone-50 border border-stone-200 rounded-xl px-3 py-2 text-editorial-dark focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="all">{t("dashAllModes")}</option>
                  {paymentModes.map((mode) => (
                    <option key={mode} value={mode}>
                      {translatePaymentMode(mode, language)}
                    </option>
                  ))}
                </select>
              )}

              <div className="relative col-span-2 sm:col-span-1 sm:flex-none min-w-0">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setVisibleLimit(PAGE_SIZE);
                  }}
                  placeholder={t("dashSearchPlaceholder")}
                  className="w-full sm:w-48 min-h-[40px] pl-8 pr-3 py-2 rounded-xl bg-stone-50 border border-stone-200 text-xs font-sans focus:bg-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {hasExtraFilters && (
                <button
                  type="button"
                  onClick={resetActivityFilters}
                  className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1 min-h-[40px] px-3 py-2 rounded-xl text-xs font-sans font-semibold text-stone-600 hover:text-editorial-dark hover:bg-stone-100 border border-stone-200/70 sm:border-0 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t("dashResetFilters")}</span>
                </button>
              )}
            </div>
          </div>

          {/* Quiet Live Filtered Summary Line */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-stone-500 tabular-nums pt-1">
            <span>{t("dashEntriesCount", { count: filteredStats.count })}</span>
            {txFilter === "all" && expenseCategoryFilter === "all" ? (
              <span className="text-editorial-dark font-semibold">
                {t("dashInOutMeta", {
                  inAmt: filteredStats.inTotal.toLocaleString("en-IN"),
                  outAmt: filteredStats.outTotal.toLocaleString("en-IN"),
                })}
              </span>
            ) : (
              <span className="text-editorial-dark font-bold">
                {t("dashFilteredTotal")}: ₹{filteredStats.total.toLocaleString("en-IN")}
              </span>
            )}
          </div>
        </div>

        {/* Empty State */}
        {filteredTransactions.length === 0 ? (
          <div className="py-16 px-4 text-center text-sm font-sans text-stone-400">
            {t("noMatchingTxFound")}
          </div>
        ) : (
          <>
            {/* Desktop Clean Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs font-sans border-collapse">
                <thead>
                  <tr className="border-b border-stone-100 text-[11px] font-semibold text-stone-400">
                    <th className="py-3 px-5">{t("thDate")}</th>
                    <th className="py-3 px-4">{t("thType")}</th>
                    <th className="py-3 px-4">{t("thBotanicalDescSize")}</th>
                    <th className="py-3 px-4">{t("thClientSupplierName")}</th>
                    <th className="py-3 px-4 text-right">{t("thTotalNet")}</th>
                    {!isReadOnly && <th className="py-3 px-5 text-right">{t("actions")}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {visibleTransactions.map((tx) => {
                    const amountColor = tx.isCancelled
                      ? "text-stone-400 line-through"
                      : tx.type === "sale"
                      ? "text-emerald-700"
                      : tx.type === "purchase"
                      ? "text-amber-700"
                      : "text-rose-700";

                    return (
                      <tr
                        key={tx.id}
                        className={`hover:bg-stone-50/70 transition-colors ${
                          tx.isCancelled ? "opacity-60" : ""
                        }`}
                      >
                        <td className="py-3 px-5 font-mono text-stone-600 tabular-nums whitespace-nowrap">
                          {tx.date}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              tx.isCancelled
                                ? "text-stone-400 line-through"
                                : tx.type === "sale"
                                ? "text-emerald-700"
                                : tx.type === "purchase"
                                ? "text-amber-700"
                                : "text-rose-700"
                            }`}
                          >
                            {tx.type === "sale" ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : tx.type === "purchase" ? (
                              <ArrowDownLeft className="w-3.5 h-3.5" />
                            ) : (
                              <Banknote className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {tx.isCancelled
                                ? t("badgeCancelled")
                                : tx.type === "sale"
                                ? t("sales")
                                : tx.type === "purchase"
                                ? t("purchase")
                                : tx.isLinkedPurchase
                                ? t("badgeLinkedPur")
                                : t("expenses")}
                            </span>
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div
                            className={`font-semibold text-editorial-dark ${
                              tx.isCancelled ? "line-through" : ""
                            }`}
                          >
                            {tx.title}
                          </div>
                          <div className="text-[11px] text-stone-400 font-mono truncate max-w-[260px]">
                            {[
                              tx.subtitle,
                              tx.type !== "expense" ? `Qty ${tx.quantity}` : "",
                              tx.type === "expense" && tx.paymentMode
                                ? translatePaymentMode(tx.paymentMode, language)
                                : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-stone-700">{tx.personName}</td>
                        <td
                          className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${amountColor}`}
                        >
                          {tx.type === "sale" ? "+" : "-"}₹{tx.total.toLocaleString("en-IN")}
                        </td>
                        {!isReadOnly && (
                          <td className="py-3 px-5 text-right whitespace-nowrap">
                            {tx.type !== "expense" && !tx.isCancelled ? (
                              <div className="inline-flex items-center gap-1.5">
                                {((tx.type === "sale" && canEditOrCancelSale) ||
                                  (tx.type === "purchase" && canEditPurchase)) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTxActionError(null);
                                      setEditingTx({
                                        id: tx.type === "sale" ? tx.saleId : tx.id,
                                        type: tx.type,
                                        date: tx.date,
                                        personName: tx.personName,
                                        quantity: tx.quantity,
                                        price: tx.price,
                                        plantName: tx.plantName,
                                        variety: tx.variety,
                                        plantSize: tx.plantSize,
                                        isMultiItem: tx.isMultiItem,
                                      });
                                    }}
                                    className="p-1.5 rounded-lg text-stone-500 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                                    title={t("edit")}
                                  >
                                    <Edit2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {((tx.type === "sale" && canEditOrCancelSale) ||
                                  (tx.type === "purchase" && canDeletePurchase)) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setTxActionError(null);
                                      setDeletingTx({
                                        id: tx.type === "sale" ? tx.saleId : tx.id,
                                        type: tx.type,
                                        description: `"${tx.plantName} (${tx.plantSize})" (${tx.date}, ₹${tx.total})`,
                                      });
                                    }}
                                    className="p-1.5 rounded-lg text-stone-500 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
                                    title={t("cancel")}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] text-stone-400">
                                {tx.isCancelled
                                  ? t("stockRestored")
                                  : tx.isLinkedPurchase
                                  ? t("inPurchasesTab")
                                  : "—"}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Clean List Rows */}
            <div className="md:hidden divide-y divide-stone-100">
              {visibleTransactions.map((tx) => {
                const amountColor = tx.isCancelled
                  ? "text-stone-400 line-through"
                  : tx.type === "sale"
                  ? "text-emerald-700"
                  : tx.type === "purchase"
                  ? "text-amber-700"
                  : "text-rose-700";

                return (
                  <div
                    key={tx.id}
                    className={`p-4 flex items-start justify-between gap-3 ${
                      tx.isCancelled ? "opacity-60" : ""
                    }`}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-sm font-sans font-semibold text-editorial-dark truncate">
                        {tx.title}
                      </div>
                      <div className="text-xs font-sans text-stone-500 truncate">
                        {tx.personName}
                        {tx.type === "expense" && tx.paymentMode
                          ? ` · ${translatePaymentMode(tx.paymentMode, language)}`
                          : ""}
                      </div>
                      <div className="text-[11px] font-mono text-stone-400 tabular-nums">
                        {tx.date} ·{" "}
                        {tx.isCancelled
                          ? t("badgeCancelled")
                          : tx.type === "sale"
                          ? t("sales")
                          : tx.type === "purchase"
                          ? t("purchase")
                          : t("expenses")}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <div className={`font-mono text-sm font-bold tabular-nums ${amountColor}`}>
                        {tx.type === "sale" ? "+" : "-"}₹{tx.total.toLocaleString("en-IN")}
                      </div>
                      {!isReadOnly && tx.type !== "expense" && !tx.isCancelled && (
                        <div className="inline-flex items-center gap-1 justify-end">
                          {((tx.type === "sale" && canEditOrCancelSale) ||
                            (tx.type === "purchase" && canEditPurchase)) && (
                            <button
                              type="button"
                              onClick={() => {
                                setTxActionError(null);
                                setEditingTx({
                                  id: tx.type === "sale" ? tx.saleId : tx.id,
                                  type: tx.type,
                                  date: tx.date,
                                  personName: tx.personName,
                                  quantity: tx.quantity,
                                  price: tx.price,
                                  plantName: tx.plantName,
                                  variety: tx.variety,
                                  plantSize: tx.plantSize,
                                  isMultiItem: tx.isMultiItem,
                                });
                              }}
                              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-stone-500 hover:text-emerald-700 active:bg-emerald-50 cursor-pointer"
                              aria-label={t("edit")}
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                          )}
                          {((tx.type === "sale" && canEditOrCancelSale) ||
                            (tx.type === "purchase" && canDeletePurchase)) && (
                            <button
                              type="button"
                              onClick={() => {
                                setTxActionError(null);
                                setDeletingTx({
                                  id: tx.type === "sale" ? tx.saleId : tx.id,
                                  type: tx.type,
                                  description: `"${tx.plantName} (${tx.plantSize})" (${tx.date}, ₹${tx.total})`,
                                });
                              }}
                              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-stone-500 hover:text-red-700 active:bg-red-50 cursor-pointer"
                              aria-label={t("cancel")}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Load More Button */}
            {remainingCount > 0 && (
              <div className="p-3 border-t border-stone-100 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                  className="px-4 py-2 rounded-xl text-xs font-sans font-semibold text-emerald-800 hover:bg-emerald-50 transition-colors cursor-pointer"
                >
                  {t("dashShowMore", { remaining: remainingCount })}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Edit Transaction Modal */}
      <AnimatePresence>
        {editingTx && (
          <motion.div
            key="dash-edit-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-editorial-dark/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 z-50"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 20 }}
              transition={{ type: "spring", stiffness: 380, damping: 30 }}
              className="bg-white w-full max-w-md max-h-[92dvh] overflow-y-auto touch-scroll rounded-t-3xl sm:rounded-2xl border border-stone-200 shadow-2xl pb-safe"
            >
              <div className="bg-emerald-950 text-white px-5 py-4 flex items-center justify-between">
                <span className="font-sans text-xs font-bold flex items-center gap-1.5">
                  <Edit2 className="w-3.5 h-3.5 text-emerald-300" />
                  {editingTx.type === "sale"
                    ? t("editSaleInvoiceHeading")
                    : t("editSupplierProcHeading")}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingTx(null)}
                  className="hover:bg-white/10 p-1 rounded-full transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleEditSaveSubmit} className="p-5 space-y-4">
                {txActionError && (
                  <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl p-3 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{txActionError}</span>
                  </div>
                )}

                {editingTx.type === "purchase" ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-sans font-semibold text-stone-600 block mb-1">
                        {t("plantName")}
                      </label>
                      <input
                        type="text"
                        required
                        value={editingTx.plantName}
                        onChange={(e) => setEditingTx({ ...editingTx, plantName: e.target.value })}
                        className="w-full text-xs font-sans bg-stone-50 border border-stone-200 rounded-xl p-2.5 text-editorial-dark"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-sans font-semibold text-stone-600 block mb-1">
                        {t("plantSize")}
                      </label>
                      <input
                        type="text"
                        required
                        value={editingTx.plantSize}
                        onChange={(e) => setEditingTx({ ...editingTx, plantSize: e.target.value })}
                        className="w-full text-xs font-mono bg-stone-50 border border-stone-200 rounded-xl p-2.5 text-editorial-dark"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="font-sans font-semibold text-sm text-editorial-dark bg-stone-50 p-3 rounded-xl">
                    {editingTx.plantName} ({editingTx.plantSize})
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-sans font-semibold text-stone-600 block mb-1">
                      {t("transactionDate")}
                    </label>
                    <input
                      type="date"
                      required
                      value={editingTx.date}
                      onChange={(e) => setEditingTx({ ...editingTx, date: e.target.value })}
                      className="w-full text-xs font-mono bg-stone-50 border border-stone-200 rounded-xl p-2.5 text-editorial-dark"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-sans font-semibold text-stone-600 block mb-1">
                      {editingTx.type === "sale"
                        ? t("buyerCustomerLabel")
                        : t("wholesaleSupplierLabel")}
                    </label>
                    <input
                      type="text"
                      required
                      value={editingTx.personName}
                      onChange={(e) => setEditingTx({ ...editingTx, personName: e.target.value })}
                      className="w-full text-xs font-sans bg-stone-50 border border-stone-200 rounded-xl p-2.5 text-editorial-dark"
                    />
                  </div>
                </div>

                {!editingTx.isMultiItem ? (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <span className="flex justify-between gap-1 mb-1">
                        <label className="text-[11px] font-sans font-semibold text-stone-600">
                          {t("quantityLabel")}
                        </label>
                        {editingTx.type === "sale" && (
                          <span className="text-[10px] text-emerald-700 font-medium">
                            {t("maxLimitLabel", { limit: getEditingSaleStockLimit() })}
                          </span>
                        )}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        required
                        value={editingTx.quantity || ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "" || /^\d+$/.test(val)) {
                            setEditingTx({
                              ...editingTx,
                              quantity: val === "" ? 0 : parseInt(val, 10),
                            });
                          }
                        }}
                        className="w-full text-xs font-mono bg-stone-50 border border-stone-200 rounded-xl p-2.5 text-editorial-dark"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-sans font-semibold text-stone-600 block mb-1">
                        {t("pricePerUnitLabel")}
                      </label>
                      <input
                        type="text"
                        inputMode="decimal"
                        required
                        value={editingTx.price || ""}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === "" || /^\d*\.?\d*$/.test(val)) {
                            setEditingTx({
                              ...editingTx,
                              price: val === "" ? 0 : parseFloat(val),
                            });
                          }
                        }}
                        className="w-full text-xs font-mono bg-stone-50 border border-stone-200 rounded-xl p-2.5 text-editorial-dark"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-stone-600 bg-stone-50 border border-stone-200 rounded-xl p-3">
                    {t("multiLinePreservedNote")}
                  </div>
                )}

                <div className="bg-stone-50 px-4 py-3 rounded-xl flex justify-between items-center text-xs">
                  <span className="text-stone-500">{t("recomputedBillValue")}</span>
                  <span className="text-base font-mono font-bold text-editorial-dark tabular-nums">
                    ₹{(editingTx.quantity * editingTx.price).toLocaleString("en-IN")}
                  </span>
                </div>

                <div className="flex gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingTx(null)}
                    className="flex-1 py-2.5 px-4 rounded-xl font-sans font-semibold text-stone-600 bg-stone-100 hover:bg-stone-200 text-xs transition cursor-pointer"
                  >
                    {t("discard")}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-950 hover:bg-emerald-900 text-white font-sans font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{t("saveChanges")}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}

        {/* Delete Confirmation Modal */}
        {deletingTx && (
          <motion.div
            key="dash-delete-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-editorial-dark/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 z-50"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 24 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 20 }}
              transition={{ type: "spring", stiffness: 380, damping: 30 }}
              className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-2xl border border-stone-200 p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5 shadow-2xl"
            >
              <div className="text-center space-y-2">
                <div className="w-11 h-11 bg-red-50 rounded-full flex items-center justify-center mx-auto text-red-600">
                  <Trash2 className="w-5 h-5" />
                </div>
                <h3 className="font-serif font-bold text-lg text-editorial-dark">
                  {t("cancelDeleteTxHeading")}
                </h3>
                <p className="text-xs text-stone-500 font-sans leading-relaxed">
                  {t("cancelDeleteTxBody", { desc: deletingTx.description })}
                </p>
              </div>

              {txActionError && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl p-3 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{txActionError}</span>
                </div>
              )}

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setDeletingTx(null)}
                  className="flex-1 py-2.5 rounded-xl hover:bg-stone-100 text-stone-600 font-sans font-semibold text-xs border border-stone-200 cursor-pointer"
                >
                  {t("goBack")}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDelete}
                  className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-sans font-bold text-xs cursor-pointer"
                >
                  {t("yesDeleteRec")}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
