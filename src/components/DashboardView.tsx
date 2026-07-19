import React, { useState, useMemo } from "react";
import { InventoryItem, PurchaseRecord, SalesRecord, ExpenseRecord } from "../types";
import { PLANT_PEAK_SEASONS } from "../sampleData";
import { useLanguage } from "../lib/LanguageContext";
import {
  TrendingUp,
  AlertTriangle,
  Activity,
  Award,
  Calendar,
  Trees,
  BarChart2,
  Lightbulb,
  Search,
  Edit2,
  Trash2,
  ArrowUpRight,
  ArrowDownLeft,
  X,
  CheckCircle,
  Save,
  Banknote
} from "lucide-react";

interface DashboardViewProps {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  sales: SalesRecord[];
  expenses?: ExpenseRecord[];
  onDeleteSale?: (saleId: string) => void;
  onUpdateSale?: (sale: SalesRecord) => void;
  onDeletePurchase?: (purchaseId: string) => void;
  onUpdatePurchase?: (purchase: PurchaseRecord) => void;
  isReadOnly?: boolean;
}

export default function DashboardView({
  inventory,
  purchases,
  sales,
  expenses = [],
  onDeleteSale,
  onUpdateSale,
  onDeletePurchase,
  onUpdatePurchase,
  isReadOnly = false
}: DashboardViewProps) {
  const { t, language } = useLanguage();

  // Fix Today's Revenue Glitch: default target date to the actual current system date dynamically!
  const [targetDateStr, setTargetDateStr] = useState(() => {
    return new Date().toISOString().split("T")[0];
  });

  // Recent Transactions filtering and search states
  const [txFilter, setTxFilter] = useState<"all" | "sale" | "purchase" | "expense">("all");
  const [searchQuery, setSearchQuery] = useState("");

  // Interactive Chart state controls
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [selectedMonthIdx, setSelectedMonthIdx] = useState<number | null>(null);
  const [showSalesSeries, setShowSalesSeries] = useState(true);
  const [showPurchasesSeries, setShowPurchasesSeries] = useState(true);
  const [showExpensesSeries, setShowExpensesSeries] = useState(true);

  // Editing state
  const [editingTx, setEditingTx] = useState<{
    id: string;
    type: "sale" | "purchase" | "expense";
    date: string;
    personName: string; // customerName or supplierName
    quantity: number;
    price: number;
    plantName: string;
    plantSize: string;
  } | null>(null);

  // Deleting state
  const [deletingTx, setDeletingTx] = useState<{
    id: string;
    type: "sale" | "purchase" | "expense";
    description: string;
  } | null>(null);

  const parseLocalDate = (dateStr: string) => {
    if (!dateStr) return new Date();
    const parts = dateStr.split("-").map(Number);
    if (parts.length === 3) {
      return new Date(parts[0], parts[1] - 1, parts[2]);
    }
    return new Date(dateStr);
  };

  // Helper date parsing
  const getDashboardMetrics = () => {
    const today = parseLocalDate(targetDateStr);
    const todayStr = targetDateStr;

    // Last 7 days boundary
    const sevenDaysAgo = parseLocalDate(targetDateStr);
    sevenDaysAgo.setDate(today.getDate() - 7);

    // Current month/year
    const currMonth = today.getMonth();
    const currYear = today.getFullYear();

    let revenueToday = 0;
    let revenueWeek = 0;
    let revenueMonth = 0;
    let revenueYear = 0;

    sales.forEach((s) => {
      if (!s.saleDate) return;
      const saleDateObj = parseLocalDate(s.saleDate);
      const val = s.totalSaleValue;

      // Today
      if (s.saleDate === todayStr) {
        revenueToday += val;
      }

      // Week
      const compareDate = new Date(saleDateObj.getFullYear(), saleDateObj.getMonth(), saleDateObj.getDate());
      const startDate = new Date(sevenDaysAgo.getFullYear(), sevenDaysAgo.getMonth(), sevenDaysAgo.getDate());
      const endDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());

      if (compareDate >= startDate && compareDate <= endDate) {
        revenueWeek += val;
      }

      // Month
      if (saleDateObj.getMonth() === currMonth && saleDateObj.getFullYear() === currYear) {
        revenueMonth += val;
      }

      // Year
      if (saleDateObj.getFullYear() === currYear) {
        revenueYear += val;
      }
    });

    let expensesToday = 0;
    let expensesWeek = 0;
    let expensesMonth = 0;
    let expensesYear = 0;

    expenses.forEach((e) => {
      if (!e.date) return;
      const expDateObj = parseLocalDate(e.date);
      const val = Number(e.amount || 0);

      // Today
      if (e.date === todayStr) {
        expensesToday += val;
      }

      // Week
      const compareDate = new Date(expDateObj.getFullYear(), expDateObj.getMonth(), expDateObj.getDate());
      const startDate = new Date(sevenDaysAgo.getFullYear(), sevenDaysAgo.getMonth(), sevenDaysAgo.getDate());
      const endDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());

      if (compareDate >= startDate && compareDate <= endDate) {
        expensesWeek += val;
      }

      // Month
      if (expDateObj.getMonth() === currMonth && expDateObj.getFullYear() === currYear) {
        expensesMonth += val;
      }

      // Year
      if (expDateObj.getFullYear() === currYear) {
        expensesYear += val;
      }
    });

    return { 
      revenueToday, 
      revenueWeek, 
      revenueMonth, 
      revenueYear,
      expensesToday,
      expensesWeek,
      expensesMonth,
      expensesYear
    };
  };

  const { 
    revenueToday, 
    revenueWeek, 
    revenueMonth, 
    revenueYear,
    expensesToday,
    expensesWeek,
    expensesMonth,
    expensesYear
  } = getDashboardMetrics();

  // 1. Calculate Best Sellers by Qty & Revenue
  const plantSummaries: { [key: string]: { qty: number; rev: number } } = {};
  sales.forEach((s) => {
    if (s.items && s.items.length > 0) {
      s.items.forEach((item) => {
        const key = `${item.plantName} (${item.size})`;
        if (!plantSummaries[key]) {
          plantSummaries[key] = { qty: 0, rev: 0 };
        }
        plantSummaries[key].qty += item.quantity;
        plantSummaries[key].rev += item.quantity * item.sellingPrice;
      });
    } else if (s.plantName && s.plantSize && s.quantitySold) {
      const key = `${s.plantName} (${s.plantSize})`;
      if (!plantSummaries[key]) {
        plantSummaries[key] = { qty: 0, rev: 0 };
      }
      plantSummaries[key].qty += s.quantitySold;
      plantSummaries[key].rev += s.totalSaleValue;
    }
  });

  const bestSellersByQty = Object.entries(plantSummaries)
    .map(([key, data]) => {
      const idx = key.lastIndexOf(" (");
      const plantName = idx !== -1 ? key.substring(0, idx) : key;
      const plantSize = idx !== -1 ? key.substring(idx + 2, key.length - 1) : "1 ft";
      return {
        plantName,
        plantSize,
        qty: data.qty,
        rev: data.rev,
        price: data.qty > 0 ? Math.round(data.rev / data.qty) : 0,
      };
    })
    .sort((a, b) => b.qty - a.qty)
    .slice(0, 5);

  // 2. Identify Fast-Movers & Slow-Movers
  const fastMovers = bestSellersByQty.slice(0, 3);

  const plantSalesQty: { [key: string]: number } = {};
  sales.forEach((s) => {
    if (s.items && s.items.length > 0) {
      s.items.forEach((item) => {
        plantSalesQty[item.plantName] = (plantSalesQty[item.plantName] || 0) + item.quantity;
      });
    } else if (s.plantName && s.quantitySold) {
      plantSalesQty[s.plantName] = (plantSalesQty[s.plantName] || 0) + s.quantitySold;
    }
  });

  const slowMovers = inventory
    .filter((inv) => inv.quantityAvailable > 0)
    .map((inv) => ({
      plantName: inv.plantName,
      plantSize: inv.plantSize,
      sold: plantSalesQty[inv.plantName] || 0,
      stock: inv.quantityAvailable,
      sellingPrice: inv.sellingPrice,
      totalValue: inv.quantityAvailable * inv.sellingPrice,
    }))
    .sort((a, b) => a.sold - b.sold) // lowest sales first
    .slice(0, 4);

  // 3. Monthly Financial Trends grouped dynamically by selected target year
  const targetYear = parseLocalDate(targetDateStr).getFullYear();
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  
  const monthlyTotals = Array(12).fill(0);      // Sales Revenue
  const monthlyPurchases = Array(12).fill(0);   // Stock Procurement Cost
  const monthlyExpenses = Array(12).fill(0);    // Standalone Operational Costs

  sales.forEach((s) => {
    if (!s.saleDate) return;
    const date = parseLocalDate(s.saleDate);
    if (date.getFullYear() === targetYear) {
      monthlyTotals[date.getMonth()] += s.totalSaleValue;
    }
  });

  purchases.forEach((p) => {
    if (!p.purchaseDate) return;
    const date = parseLocalDate(p.purchaseDate);
    if (date.getFullYear() === targetYear) {
      monthlyPurchases[date.getMonth()] += p.totalPurchaseCost;
    }
  });

  expenses.forEach((e) => {
    if (!e.date) return;
    const date = parseLocalDate(e.date);
    if (date.getFullYear() === targetYear) {
      monthlyExpenses[date.getMonth()] += Number(e.amount || 0);
    }
  });

  const maxMonthValue = Math.max(...monthlyTotals, ...monthlyPurchases, ...monthlyExpenses, 1000);

  // 4. Seasonal Performance Analysis
  const seasonStats: { [key: string]: number } = {
    "Summer": 0,
    "Monsoon": 0,
    "Winter": 0,
    "Spring": 0,
  };

  sales.forEach((s) => {
    if (s.items && s.items.length > 0) {
      s.items.forEach((item) => {
        const peakSeason = PLANT_PEAK_SEASONS[item.plantName];
        if (peakSeason) {
          const val = item.quantity * item.sellingPrice;
          if (peakSeason.includes("Summer")) seasonStats["Summer"] += val;
          if (peakSeason.includes("Monsoon")) seasonStats["Monsoon"] += val;
          if (peakSeason.includes("Winter")) seasonStats["Winter"] += val;
          if (peakSeason.includes("Spring")) seasonStats["Spring"] += val;
        }
      });
    } else if (s.plantName) {
      const peakSeason = PLANT_PEAK_SEASONS[s.plantName];
      if (peakSeason) {
        if (peakSeason.includes("Summer")) seasonStats["Summer"] += s.totalSaleValue;
        if (peakSeason.includes("Monsoon")) seasonStats["Monsoon"] += s.totalSaleValue;
        if (peakSeason.includes("Winter")) seasonStats["Winter"] += s.totalSaleValue;
        if (peakSeason.includes("Spring")) seasonStats["Spring"] += s.totalSaleValue;
      }
    }
  });

  const lowStockItems = inventory.filter((i) => i.quantityAvailable <= 100);

  // Today's expenses sorted in descending order of amount, capped at top 10
  const todaysTopExpenses = useMemo(() => {
    return expenses
      .filter((e) => e.date === targetDateStr)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10);
  }, [expenses, targetDateStr]);

  // Assemble unified recent transactions listing
  const allTransactions = [
    ...sales.flatMap((s) => {
      if (s.items && s.items.length > 0) {
        return s.items.map((item, idx) => ({
          id: `${s.id}-${idx}`,
          saleId: s.id,
          type: "sale" as const,
          date: s.saleDate,
          plantName: item.plantName,
          plantSize: item.size,
          personName: s.customerName,
          quantity: item.quantity,
          price: item.sellingPrice,
          total: item.quantity * item.sellingPrice,
          invoiceOrCode: s.invoiceNumber,
          isMultiItem: true,
        }));
      } else {
        return [{
          id: s.id,
          saleId: s.id,
          type: "sale" as const,
          date: s.saleDate,
          plantName: s.plantName || "Unknown",
          plantSize: s.plantSize || "General",
          personName: s.customerName,
          quantity: s.quantitySold || 0,
          price: s.sellingPrice || 0,
          total: s.totalSaleValue,
          invoiceOrCode: s.invoiceNumber,
          isMultiItem: false,
        }];
      }
    }),
    ...purchases.map((p) => ({
      id: p.id,
      saleId: p.id,
      type: "purchase" as const,
      date: p.purchaseDate,
      plantName: p.plantName,
      plantSize: p.plantSize,
      personName: p.supplierName,
      quantity: p.quantityPurchased,
      price: p.costPerUnit,
      total: p.totalPurchaseCost,
      invoiceOrCode: "SUP-PURCHASE",
      isMultiItem: false,
    })),
    ...expenses
      .filter((e) => e.date === targetDateStr)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10)
      .map((e) => ({
        id: e.id,
        type: "expense" as const,
        date: e.date,
        plantName: `EXPENSE: ${e.category} (${e.subcategory})`,
        plantSize: e.paymentMode,
        personName: e.paidTo || "General",
        quantity: 1,
        price: e.amount,
        total: e.amount,
        invoiceOrCode: e.description || "No description",
      })),
  ].sort((a, b) => {
    return new Date(b.date).getTime() - new Date(a.date).getTime();
  });

  // Filter transactions based on type filter and text search query
  const filteredTransactions = allTransactions.filter((tx) => {
    const matchesFilter = txFilter === "all" || tx.type === txFilter;
    const matchesSearch =
      tx.personName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tx.plantName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tx.invoiceOrCode.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  // Safe checks for item editing limit boundaries
  const getEditingSaleStockLimit = () => {
    if (!editingTx || editingTx.type !== "sale") return 9999;
    const invItem = inventory.find(
      (item) =>
        item.plantName.toLowerCase() === editingTx.plantName.toLowerCase() &&
        item.plantSize === editingTx.plantSize
    );
    const available = invItem ? invItem.quantityAvailable : 0;
    const originalSale = sales.find((s) => s.id === editingTx.id);
    const originalQty = originalSale ? originalSale.quantitySold : 0;
    return available + originalQty;
  };

  const handleEditSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTx) return;

    if (editingTx.type === "sale") {
      const limit = getEditingSaleStockLimit();
      if (editingTx.quantity > limit) {
        alert(`⛔ Insufficient stock! The maximum allowed sale quantity for this transaction is ${limit} units based on current live inventory.`);
        return;
      }
      onUpdateSale?.({
        id: editingTx.id,
        invoiceNumber: sales.find((s) => s.id === editingTx.id)?.invoiceNumber || "",
        saleDate: editingTx.date,
        customerName: editingTx.personName,
        plantName: editingTx.plantName,
        plantSize: editingTx.plantSize,
        quantitySold: editingTx.quantity,
        sellingPrice: editingTx.price,
        totalSaleValue: editingTx.quantity * editingTx.price
      });
    } else {
      onUpdatePurchase?.({
        id: editingTx.id,
        purchaseDate: editingTx.date,
        supplierName: editingTx.personName,
        plantName: editingTx.plantName,
        plantSize: editingTx.plantSize,
        quantityPurchased: editingTx.quantity,
        costPerUnit: editingTx.price,
        totalPurchaseCost: editingTx.quantity * editingTx.price
      });
    }
    setEditingTx(null);
  };

  const handleConfirmDelete = () => {
    if (!deletingTx) return;
    if (deletingTx.type === "sale") {
      onDeleteSale?.(deletingTx.id);
    } else {
      onDeletePurchase?.(deletingTx.id);
    }
    setDeletingTx(null);
  };

  return (
    <div className="space-y-8" id="dashboard-module">
      {/* Editorial Title / Header Block */}
      <div className="border border-editorial-primary/10 bg-white p-6 md:p-8 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-sans uppercase tracking-[0.2em] font-semibold text-editorial-primary">
              {language === "en" ? "Management Portal" : "నిర్వహణ పోర్టల్"}
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-editorial-accent"></span>
            <span className="text-[10px] font-mono uppercase tracking-wider text-editorial-primary/70">
              {language === "en" ? "Live Stock Ledger" : "లైవ్ స్టాక్ లెడ్జర్"}
            </span>
          </div>
          <h2 className="text-3xl font-serif font-semibold text-editorial-dark tracking-tight">
            {t("dashboardOverview")}
          </h2>
          <p className="text-sm text-editorial-primary/80 max-w-2xl font-serif italic">
            {language === "en" 
              ? "This analytical dashboard aggregates nursery purchase ledgers, retail sale receipts, and crop metrics to monitor cashflow." 
              : "ఈ విశ్లేషణాత్మక డాష్‌బోర్డ్ నగదు ప్రవాహాన్ని పర్యవేక్షించడానికి నర్సరీ కొనుగోలు లెడ్జర్‌లు, రిటైల్ విక్రయాల రశీదులు మరియు పంట కొలమానాలను సమూహపరుస్తుంది."}
          </p>
        </div>

        {/* Target simulation day selector in Editorial Style */}
        <div className="flex flex-col gap-1.5 bg-editorial-bg p-4 rounded-xl border border-editorial-primary/10 select-none">
          <label className="text-[9px] font-sans uppercase tracking-[0.15em] font-bold text-editorial-primary">
            {language === "en" ? "Target Analytics Date (Today)" : "విశ్లేషణల లక్ష్య తేదీ (ఈరోజు)"}
          </label>
          <input
            type="date"
            value={targetDateStr}
            onChange={(e) => setTargetDateStr(e.target.value)}
            className="text-editorial-dark text-xs bg-white border border-editorial-primary/20 outline-none font-bold rounded-lg p-2 font-mono"
          />
        </div>
      </div>

      {/* Revenue Grid KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
        <div className="bg-white border border-editorial-primary/10 p-6 rounded-2xl shadow-xs transition hover:border-editorial-primary/25">
          <div className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold mb-2">{t("todaySales")}</div>
          <div className="text-3xl font-serif font-medium text-editorial-dark">₹{revenueToday.toLocaleString("en-IN")}</div>
          <div className="text-[9px] text-editorial-primary/80 font-semibold mt-2.5 flex items-center gap-1 font-sans">
            <TrendingUp className="w-3 h-3 text-editorial-accent" />
            <span>{language === "en" ? "Updated instantly" : "తక్షణమే నవీకరించబడింది"}</span>
          </div>
        </div>

        <div className="bg-white border border-editorial-primary/10 p-6 rounded-2xl shadow-xs transition hover:border-editorial-primary/25">
          <div className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold mb-2">{t("sevenDayRevenue")}</div>
          <div className="text-3xl font-serif font-medium text-editorial-dark">₹{revenueWeek.toLocaleString("en-IN")}</div>
          <div className="text-[9px] text-editorial-primary/60 font-mono mt-2.5">{language === "en" ? "Last 7 days from target" : "లక్ష్య తేదీ నుండి గత 7 రోజులు"}</div>
        </div>

        <div className="bg-white border border-editorial-primary/10 p-6 rounded-2xl shadow-xs transition hover:border-editorial-primary/25">
          <div className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold mb-2">{t("monthlyEarnings")}</div>
          <div className="text-3xl font-serif font-medium text-editorial-dark">₹{revenueMonth.toLocaleString("en-IN")}</div>
          <div className="text-[9px] text-editorial-primary font-medium mt-2.5">
            <span className="bg-editorial-accent/20 text-editorial-dark px-2 py-0.5 rounded-full font-sans text-[9px] uppercase tracking-wider font-semibold">{language === "en" ? "Active Cycle" : "సక్రియ చక్రం"}</span>
          </div>
        </div>

        <div className="bg-editorial-primary text-[#F5F5F0] p-6 rounded-2xl shadow-xs flex flex-col justify-between hover:bg-opacity-95 transition">
          <div>
            <div className="text-[10px] font-sans uppercase tracking-widest text-editorial-accent-light/80 font-bold mb-2">{t("annualRevenue")} ({targetYear})</div>
            <div className="text-3xl font-serif font-medium">₹{revenueYear.toLocaleString("en-IN")}</div>
          </div>
          <span className="text-[9px] text-editorial-accent-light/70 font-mono mt-4 uppercase tracking-[0.1em]">{language === "en" ? "Ledger Totals" : "లెడ్జర్ మొత్తాలు"}</span>
        </div>
      </div>

      {/* Standalone Expenses Ledger Summary */}
      <div className="bg-[#FFF5F5] border border-rose-200/40 p-5 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-5 shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-rose-800 text-[10px] font-sans uppercase tracking-[0.1em] font-extrabold">
            <Banknote className="w-4 h-4 text-rose-700" />
            Standalone Business Expenses Ledger
          </div>
          <p className="text-xs text-stone-600 font-serif italic">
            This module operates as a separate pocket purely for tracking costs. It does not affect your core retail revenue numbers.
          </p>
        </div>
        <div className="flex items-center gap-4 flex-wrap w-full md:w-auto">
          <div className="bg-white border border-rose-200/20 px-4 py-2.5 rounded-xl min-w-[120px] text-center shadow-[0_1px_2px_rgba(0,0,0,0.025)]">
            <span className="text-[9px] font-sans uppercase tracking-wider text-stone-500 font-semibold block mb-0.5">Today</span>
            <span className="font-mono text-stone-800 text-sm font-bold">₹{expensesToday.toLocaleString("en-IN")}</span>
          </div>
          <div className="bg-white border border-rose-200/20 px-4 py-2.5 rounded-xl min-w-[120px] text-center shadow-[0_1px_2px_rgba(0,0,0,0.025)]">
            <span className="text-[9px] font-sans uppercase tracking-wider text-stone-500 font-semibold block mb-0.5">This Month</span>
            <span className="font-mono text-stone-800 text-sm font-bold">₹{expensesMonth.toLocaleString("en-IN")}</span>
          </div>
          <div className="bg-white border border-rose-200/20 px-4 py-2.5 rounded-xl min-w-[120px] text-center shadow-[0_1px_2px_rgba(0,0,0,0.025)]">
            <span className="text-[9px] font-sans uppercase tracking-wider text-stone-500 font-semibold block mb-0.5">Annual Cost</span>
            <span className="font-mono text-rose-800 text-sm font-bold">₹{expensesYear.toLocaleString("en-IN")}</span>
          </div>
        </div>
      </div>

      {/* Today's Top 10 Expenses Box in Editorial Style */}
      <div className="bg-white border border-rose-200/30 p-6 rounded-2xl shadow-xs space-y-4">
        <div className="flex items-center justify-between border-b border-stone-100 pb-3">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse"></span>
            <h3 className="text-xs uppercase tracking-wider font-bold text-stone-800 font-sans">
              Today's High-Value Expenses (Top 10)
            </h3>
          </div>
          <span className="text-[10px] font-mono text-rose-700 bg-rose-50/80 px-2 py-0.5 rounded-md border border-rose-100 uppercase tracking-wider font-semibold">
            {targetDateStr}
          </span>
        </div>

        {todaysTopExpenses.length === 0 ? (
          <p className="text-xs text-stone-400 italic font-serif py-4 text-center">
            No expenses registered for today ({targetDateStr}).
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {todaysTopExpenses.map((e, idx) => (
              <div key={e.id} className="flex justify-between items-center bg-stone-50/50 hover:bg-rose-50/20 p-3.5 rounded-xl border border-stone-200/40 transition">
                <div className="space-y-1 pr-3 overflow-hidden">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[9px] bg-stone-200/60 text-stone-700 font-sans px-2 py-0.5 rounded font-bold uppercase tracking-wider">
                      #{idx + 1} {e.category}
                    </span>
                    <span className="text-[9px] bg-rose-50 text-rose-700 font-sans px-2 py-0.5 rounded font-semibold border border-rose-200/30">
                      {e.subcategory}
                    </span>
                  </div>
                  <div className="font-serif italic text-stone-900 text-xs truncate max-w-[240px]" title={e.description}>
                    {e.description || "No description provided"}
                  </div>
                  <div className="text-[9px] font-mono text-stone-500 mt-0.5">
                    Paid to: <span className="font-medium text-stone-700">{e.paidTo || "N/A"}</span> &bull; Mode: <span className="font-semibold text-stone-700">{e.paymentMode}</span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono font-bold text-[14px] text-rose-700">
                    ₹{Number(e.amount).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Middle charts portion (Monthly Trends and Seasonal Performance) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6" id="analytics-charts-panel">
        {/* Monthly Sales & Expenses Dual-Series Interactive Chart */}
        <div className="bg-white border border-editorial-primary/10 p-6 md:p-8 rounded-2xl shadow-xs lg:col-span-2 flex flex-col justify-between">
          <div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700">
                    <BarChart2 className="w-4 h-4" />
                  </span>
                  <h3 className="text-sm uppercase tracking-wider font-bold text-editorial-dark font-sans">
                    Interactive Financial Performance ({targetYear})
                  </h3>
                </div>
                <p className="text-xs text-editorial-primary/70 font-serif italic">
                  Compare incoming revenue, stock procurements, and standalone expenses side-by-side.
                </p>
              </div>

              {/* Dynamic Series Legend & Controls */}
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowSalesSeries(prev => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold border transition cursor-pointer select-none ${
                    showSalesSeries 
                      ? "bg-emerald-50 text-emerald-800 border-emerald-300 shadow-[0_1px_2px_rgba(16,185,129,0.1)]" 
                      : "bg-stone-50 text-stone-400 border-stone-200 line-through"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  Sales (Out)
                </button>
                <button
                  type="button"
                  onClick={() => setShowPurchasesSeries(prev => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold border transition cursor-pointer select-none ${
                    showPurchasesSeries 
                      ? "bg-amber-50 text-amber-800 border-amber-300 shadow-[0_1px_2px_rgba(245,158,11,0.1)]" 
                      : "bg-stone-50 text-stone-400 border-stone-200 line-through"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-amber-500"></span>
                  Procurement (In)
                </button>
                <button
                  type="button"
                  onClick={() => setShowExpensesSeries(prev => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-semibold border transition cursor-pointer select-none ${
                    showExpensesSeries 
                      ? "bg-rose-50 text-rose-800 border-rose-300 shadow-[0_1px_2px_rgba(244,63,94,0.1)]" 
                      : "bg-stone-50 text-stone-400 border-stone-200 line-through"
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-rose-500"></span>
                  Expenses (Out)
                </button>
              </div>
            </div>

            {/* Financial Grid Canvas */}
            <div className="relative pt-6 pb-2">
              {/* Dynamic Y-Axis Labels & Guideline Markers */}
              <div className="absolute inset-x-0 top-6 bottom-8 flex flex-col justify-between pointer-events-none select-none">
                {[1, 0.75, 0.5, 0.25, 0].map((ratio, index) => {
                  const val = Math.round(maxMonthValue * ratio);
                  return (
                    <div key={index} className="w-full flex items-center gap-2">
                      <span className="text-[9px] font-mono text-stone-400 w-12 text-right">
                        ₹{val >= 1000 ? `${(val / 1000).toFixed(0)}k` : val}
                      </span>
                      <div className="flex-1 border-t border-dashed border-stone-200/50"></div>
                    </div>
                  );
                })}
              </div>

              {/* Responsive Columns Container */}
              <div className="h-56 relative z-10 flex items-end justify-between gap-1 sm:gap-2 lg:gap-3 pt-2 pl-10 sm:pl-12 md:pl-14 w-full overflow-hidden">
                {monthNames.map((name, idx) => {
                  const salesVal = monthlyTotals[idx];
                  const purchaseVal = monthlyPurchases[idx];
                  const expenseVal = monthlyExpenses[idx];

                  // Calculated Heights
                  const hSales = maxMonthValue > 0 ? (salesVal / maxMonthValue) * 100 : 0;
                  const hPurchases = maxMonthValue > 0 ? (purchaseVal / maxMonthValue) * 100 : 0;
                  const hExpenses = maxMonthValue > 0 ? (expenseVal / maxMonthValue) * 100 : 0;

                  const isHovered = hoveredMonthIdx === idx;
                  const isSelected = selectedMonthIdx === idx;

                  return (
                    <div
                      key={idx}
                      className={`flex-1 h-full flex flex-col justify-end items-center relative group transition-all duration-200 ${
                        isHovered ? "scale-[1.02]" : ""
                      }`}
                      onMouseEnter={() => setHoveredMonthIdx(idx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      onClick={() => setSelectedMonthIdx(selectedMonthIdx === idx ? null : idx)}
                    >
                      {/* Interactive click indicator highlight */}
                      {isSelected && (
                        <div className="absolute -inset-x-1 -top-2 -bottom-2 bg-stone-100/60 rounded-xl border border-editorial-primary/15 -z-10 pointer-events-none shadow-xs" />
                      )}

                      {/* Grouped Columns Side-By-Side */}
                      <div className="w-full flex items-end justify-center gap-0.5 sm:gap-1 flex-1 max-w-[60px]">
                        {showSalesSeries && (
                          <div
                            style={{ height: `${Math.max(hSales, salesVal > 0 ? 3 : 0)}%` }}
                            className={`w-1 sm:w-2 lg:w-2.5 xl:w-3 rounded-t-xs sm:rounded-t-md transition-all duration-300 cursor-pointer bg-gradient-to-t ${
                              isHovered 
                                ? "from-emerald-500 to-teal-300 shadow-[0_0_12px_rgba(16,185,129,0.5)] scale-x-110" 
                                : "from-emerald-600 to-teal-400/90 shadow-[0_2px_6px_rgba(16,185,129,0.15)]"
                            }`}
                            title={`Revenue: ₹${salesVal}`}
                          />
                        )}
                        {showPurchasesSeries && (
                          <div
                            style={{ height: `${Math.max(hPurchases, purchaseVal > 0 ? 3 : 0)}%` }}
                            className={`w-1 sm:w-2 lg:w-2.5 xl:w-3 rounded-t-xs sm:rounded-t-md transition-all duration-300 cursor-pointer bg-gradient-to-t ${
                              isHovered 
                                ? "from-amber-500 to-orange-300 shadow-[0_0_12px_rgba(245,158,11,0.5)] scale-x-110" 
                                : "from-amber-600 to-orange-400/90 shadow-[0_2px_6px_rgba(245,158,11,0.15)]"
                            }`}
                            title={`Procurement: ₹${purchaseVal}`}
                          />
                        )}
                        {showExpensesSeries && (
                          <div
                            style={{ height: `${Math.max(hExpenses, expenseVal > 0 ? 3 : 0)}%` }}
                            className={`w-1 sm:w-2 lg:w-2.5 xl:w-3 rounded-t-xs sm:rounded-t-md transition-all duration-300 cursor-pointer bg-gradient-to-t ${
                              isHovered 
                                ? "from-rose-500 to-pink-300 shadow-[0_0_12px_rgba(244,63,94,0.5)] scale-x-110" 
                                : "from-rose-600 to-pink-400/90 shadow-[0_2px_6px_rgba(244,63,94,0.15)]"
                            }`}
                            title={`Expenses: ₹${expenseVal}`}
                          />
                        )}
                      </div>

                      {/* Month Label */}
                      <span className={`text-[8px] sm:text-[10px] font-mono mt-2.5 select-none transition-colors duration-150 shrink-0 ${
                        isHovered || isSelected ? "text-editorial-dark font-extrabold" : "text-stone-400"
                      }`}>
                        {name}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Hover Tooltip - Positioned stably inside the card */}
            <div className="mt-4 border border-stone-100 bg-stone-50/75 p-3 rounded-xl min-h-[60px] flex items-center justify-between transition-all">
              {hoveredMonthIdx !== null ? (
                (() => {
                  const s = monthlyTotals[hoveredMonthIdx];
                  const p = monthlyPurchases[hoveredMonthIdx];
                  const e = monthlyExpenses[hoveredMonthIdx];
                  const cashflow = s - p - e;
                  return (
                    <div className="flex items-center justify-between w-full animate-fadeIn">
                      <div className="flex items-center gap-3">
                        <span className="text-xs font-bold text-stone-800 font-sans uppercase tracking-wider">
                          {monthNames[hoveredMonthIdx]} Details:
                        </span>
                        <div className="flex items-center gap-3 text-[11px] font-mono">
                          <span className="text-emerald-700">Sales: <strong>₹{s.toLocaleString("en-IN")}</strong></span>
                          <span className="text-stone-300">|</span>
                          <span className="text-amber-700">Procure: <strong>₹{p.toLocaleString("en-IN")}</strong></span>
                          <span className="text-stone-300">|</span>
                          <span className="text-rose-700">Operate: <strong>₹{e.toLocaleString("en-IN")}</strong></span>
                        </div>
                      </div>
                      <span className={`text-xs font-sans px-2.5 py-0.5 rounded-md font-bold uppercase tracking-wide border ${
                        cashflow >= 0 
                          ? "bg-emerald-50 text-emerald-800 border-emerald-100" 
                          : "bg-rose-50 text-rose-800 border-rose-100"
                      }`}>
                        Net: {cashflow >= 0 ? "+" : ""}₹{cashflow.toLocaleString("en-IN")}
                      </span>
                    </div>
                  );
                })()
              ) : (
                <div className="flex items-center gap-2 text-stone-400 text-xs italic font-serif mx-auto">
                  <Activity className="w-4 h-4 text-stone-300 shrink-0" />
                  Hover over columns to analyze monthly incoming/outgoing ledger balances.
                </div>
              )}
            </div>
          </div>

          {/* Drilldown Section for Selected Month */}
          {selectedMonthIdx !== null && (
            <div className="mt-4 p-4 border border-editorial-primary/10 bg-editorial-bg/30 rounded-xl space-y-3 animate-slideDown">
              <div className="flex items-center justify-between border-b border-stone-200/50 pb-2">
                <span className="text-xs font-sans font-bold uppercase tracking-wider text-stone-700">
                  Transaction Audit &bull; {monthNames[selectedMonthIdx]} {targetYear}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedMonthIdx(null)}
                  className="text-stone-400 hover:text-stone-700 transition cursor-pointer text-xs"
                >
                  Clear filter
                </button>
              </div>

              {(() => {
                const selMonth = selectedMonthIdx;
                const filteredSales = sales.filter(s => {
                  if (!s.saleDate) return false;
                  const date = parseLocalDate(s.saleDate);
                  return date.getMonth() === selMonth && date.getFullYear() === targetYear;
                });

                const filteredPurchases = purchases.filter(p => {
                  if (!p.purchaseDate) return false;
                  const date = parseLocalDate(p.purchaseDate);
                  return date.getMonth() === selMonth && date.getFullYear() === targetYear;
                });

                const filteredExpenses = expenses.filter(e => {
                  if (!e.date) return false;
                  const date = parseLocalDate(e.date);
                  return date.getMonth() === selMonth && date.getFullYear() === targetYear;
                });

                const totalSales = filteredSales.reduce((acc, curr) => acc + curr.totalSaleValue, 0);
                const totalExpenses = filteredExpenses.reduce((acc, curr) => acc + Number(curr.amount || 0), 0) + filteredPurchases.reduce((acc, curr) => acc + curr.totalPurchaseCost, 0);

                if (filteredSales.length === 0 && filteredPurchases.length === 0 && filteredExpenses.length === 0) {
                  return <p className="text-xs text-stone-400 italic text-center py-2 font-serif">No transaction receipts recorded in this month.</p>;
                }

                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[11px] font-sans">
                    <div className="space-y-1.5 bg-white p-3 rounded-lg border border-stone-200/30">
                      <span className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">Month Sales Receipts ({filteredSales.length})</span>
                      <div className="max-h-[100px] overflow-y-auto divide-y divide-stone-100 pr-1 space-y-1">
                        {filteredSales.map(s => (
                          <div key={s.id} className="flex justify-between py-1 text-stone-600 font-serif">
                            <span className="truncate">{s.customerName} ({s.plantName || "Multiple Items"})</span>
                            <span className="font-mono font-bold text-stone-800">₹{s.totalSaleValue.toLocaleString("en-IN")}</span>
                          </div>
                        ))}
                      </div>
                      <div className="border-t border-stone-100 pt-1.5 flex justify-between font-bold text-stone-800">
                        <span>Sum Total Sales:</span>
                        <span className="font-mono text-emerald-700">₹{totalSales.toLocaleString("en-IN")}</span>
                      </div>
                    </div>

                    <div className="space-y-1.5 bg-white p-3 rounded-lg border border-stone-200/30">
                      <span className="text-[10px] font-bold text-rose-800 uppercase tracking-wider">Month Expenses & Buy Orders ({filteredExpenses.length + filteredPurchases.length})</span>
                      <div className="max-h-[100px] overflow-y-auto divide-y divide-stone-100 pr-1 space-y-1">
                        {filteredPurchases.map(p => (
                          <div key={p.id} className="flex justify-between py-1 text-amber-800 font-serif">
                            <span className="truncate">Buy: {p.plantName}</span>
                            <span className="font-mono font-bold">₹{p.totalPurchaseCost.toLocaleString("en-IN")}</span>
                          </div>
                        ))}
                        {filteredExpenses.map(e => (
                          <div key={e.id} className="flex justify-between py-1 text-rose-800 font-serif">
                            <span className="truncate">{e.category}: {e.subcategory}</span>
                            <span className="font-mono font-bold">₹{Number(e.amount).toLocaleString("en-IN")}</span>
                          </div>
                        ))}
                      </div>
                      <div className="border-t border-stone-100 pt-1.5 flex justify-between font-bold text-stone-800">
                        <span>Sum Total Spent:</span>
                        <span className="font-mono text-rose-700">₹{totalExpenses.toLocaleString("en-IN")}</span>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
        </div>

        {/* Dynamic Concentric Rings Seasonal Performance Indicator */}
        <div className="bg-white border border-editorial-primary/10 p-6 md:p-8 rounded-2xl shadow-xs flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3">
              <span className="p-1.5 rounded-lg bg-blue-50 text-blue-700">
                <Calendar className="w-4 h-4" />
              </span>
              <h3 className="text-sm uppercase tracking-wider font-bold text-editorial-dark font-sans">
                Seasonal Crop Inflow
              </h3>
            </div>
            <p className="text-xs text-editorial-primary/70 mb-6 font-serif italic leading-relaxed">
              Real customer demand split by botanical peak harvest cycles.
            </p>

            {/* Premium Concentric Circle Gauge */}
            <div className="flex justify-center items-center py-4 relative">
              <svg className="w-32 h-32 transform -rotate-90 filter drop-shadow-[0_2px_4px_rgba(0,0,0,0.05)]" viewBox="0 0 100 100">
                {/* Background tracks */}
                <circle cx="50" cy="50" r="40" stroke="#f1f5f9" strokeWidth="4.5" fill="transparent" />
                <circle cx="50" cy="50" r="32" stroke="#f1f5f9" strokeWidth="4.5" fill="transparent" />
                <circle cx="50" cy="50" r="24" stroke="#f1f5f9" strokeWidth="4.5" fill="transparent" />
                <circle cx="50" cy="50" r="16" stroke="#f1f5f9" strokeWidth="4.5" fill="transparent" />

                {(() => {
                  const total = Object.values(seasonStats).reduce((acc, val) => acc + val, 0) || 1;
                  const order = ["Summer", "Monsoon", "Winter", "Spring"];
                  const colors = ["#F59E0B", "#10B981", "#3B82F6", "#EC4899"];
                  const radii = [40, 32, 24, 16];

                  return order.map((season, i) => {
                    const value = seasonStats[season] || 0;
                    const percent = value / total;
                    const r = radii[i];
                    const circ = 2 * Math.PI * r;
                    const strokeOffset = circ - (percent * circ);

                    return (
                      <circle
                        key={season}
                        cx="50"
                        cy="50"
                        r={r}
                        stroke={colors[i]}
                        strokeWidth="4.5"
                        strokeLinecap="round"
                        strokeDasharray={circ}
                        strokeDashoffset={strokeOffset}
                        fill="transparent"
                        className="transition-all duration-1000 ease-out"
                        title={`${season}: ${Math.round(percent * 100)}%`}
                      />
                    );
                  });
                })()}
              </svg>
              {/* Central Leaf Badge inside gauge */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <Trees className="w-6 h-6 text-emerald-600/60" />
              </div>
            </div>

            {/* Detailed Seasonal Bento Legends */}
            <div className="grid grid-cols-2 gap-3 mt-6">
              {Object.entries(seasonStats).map(([season, rev], index) => {
                const total = Object.values(seasonStats).reduce((acc, val) => acc + val, 0) || 1;
                const percentage = Math.round((rev / total) * 100);
                const colors = [
                  { bg: "bg-amber-50/50", border: "border-amber-200/30", text: "text-amber-800", dot: "bg-amber-500" },
                  { bg: "bg-emerald-50/50", border: "border-emerald-200/30", text: "text-emerald-800", dot: "bg-emerald-500" },
                  { bg: "bg-blue-50/50", border: "border-blue-200/30", text: "text-blue-800", dot: "bg-blue-500" },
                  { bg: "bg-rose-50/50", border: "border-rose-200/30", text: "text-rose-800", dot: "bg-rose-500" }
                ];
                const activeStyle = colors[index % colors.length];

                return (
                  <div key={season} className={`p-2.5 rounded-xl border ${activeStyle.bg} ${activeStyle.border} flex flex-col justify-between hover:scale-[1.01] transition-transform`}>
                    <div className="flex items-center gap-1.5">
                      <span className={`w-1.5 h-1.5 rounded-full ${activeStyle.dot}`} />
                      <span className="font-serif font-bold text-stone-800 text-[11px]">{season}</span>
                    </div>
                    <div className="mt-1.5 text-right">
                      <span className={`font-mono text-[11px] font-extrabold ${activeStyle.text}`}>₹{rev.toLocaleString("en-IN")}</span>
                      <span className="text-[9px] text-stone-500 font-mono block">Contribution: {percentage}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 p-4 bg-editorial-bg rounded-xl flex items-start gap-3 border border-editorial-primary/5 select-none">
            <Lightbulb className="w-4 h-4 text-editorial-accent shrink-0 mt-0.5" />
            <p className="text-[11px] text-editorial-primary/80 leading-relaxed font-serif italic">
              <strong>Seasonal Tip:</strong> Plan ahead to double seedlings for high-yield species with short bloom cycles.
            </p>
          </div>
        </div>
      </div>

      {/* Bottom Section: Low stock alerts & movers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Low Stock Alerts */}
        <div className="bg-white border border-editorial-primary/10 p-6 md:p-8 rounded-2xl shadow-xs">
          <div className="flex items-center justify-between border-b border-editorial-primary/10 pb-4 mb-4">
            <h3 className="text-sm uppercase tracking-wider font-bold text-editorial-dark font-sans flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-700/80" />
              Depleted / Low Stock Warnings (≤ 100)
            </h3>
            <span className="bg-red-50 text-red-700 border border-red-200/40 text-[10px] font-sans uppercase tracking-wider px-2.5 py-0.5 rounded-full font-bold">
              {lowStockItems.length} alerts
            </span>
          </div>

          <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
            {lowStockItems.length === 0 ? (
              <p className="text-xs text-editorial-primary/60 italic text-center py-12 font-serif">
                All plant storage shelves are adequately stocked!
              </p>
            ) : (
              lowStockItems.map((item) => (
                <div key={item.id} className="flex justify-between items-center text-xs p-3 rounded-xl bg-red-50/20 border border-red-150 transition hover:bg-red-50/40 gap-2">
                  <div className="space-y-0.5">
                    <span className="font-serif font-bold text-editorial-dark text-[13px]">{item.plantName}</span>
                    <span className="text-editorial-primary/70 font-mono block text-[10px]">
                      Size: {item.plantSize} &bull; ₹{item.sellingPrice}/ea &bull; Value: ₹{(item.sellingPrice * item.quantityAvailable).toLocaleString("en-IN")}
                    </span>
                  </div>
                  <span className="font-bold text-red-700 bg-red-100/60 px-2 py-1 rounded text-[11px] whitespace-nowrap shrink-0">
                    {item.quantityAvailable} units
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Fast & Slow Movers */}
        <div className="bg-white border border-editorial-primary/10 p-6 md:p-8 rounded-2xl shadow-xs space-y-6">
          {/* Fast Moving */}
          <div>
            <h3 className="text-[10px] uppercase tracking-[0.15em] font-bold text-editorial-primary/60 flex items-center gap-1.5 mb-3">
              <Award className="w-4 h-4 text-editorial-accent" />
              Fast Movers (Best Sellers)
            </h3>
            <div className="grid grid-cols-1 gap-2">
              {fastMovers.length === 0 ? (
                <p className="text-xs text-editorial-primary/50 italic font-serif">No sales tracked yet.</p>
              ) : (
                fastMovers.map((m, idx) => (
                  <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between bg-editorial-bg p-3 rounded-xl text-xs hover:bg-editorial-primary/5 transition gap-1.5">
                    <div>
                      <span className="font-serif font-semibold text-editorial-dark">{m.plantName}</span>
                      <span className="text-[10px] text-editorial-primary/70 font-mono block">Size: {m.plantSize} &bull; Avg Rate: ₹{m.price}/ea</span>
                    </div>
                    <span className="text-editorial-primary font-bold font-mono text-[11px] whitespace-nowrap">
                      {m.qty} sold &bull; Sum: ₹{m.rev.toLocaleString("en-IN")}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Slow Moving */}
          <div>
            <h3 className="text-[10px] uppercase tracking-[0.15em] font-bold text-editorial-primary/60 flex items-center gap-1.5 mb-3">
              <Activity className="w-4 h-4 text-editorial-primary/50" />
              Slow Movers (Low Sales Activity)
            </h3>
            <div className="grid grid-cols-1 gap-2">
              {slowMovers.length === 0 ? (
                <p className="text-xs text-editorial-primary/50 italic font-serif">No catalog entries registered.</p>
              ) : (
                slowMovers.map((m, idx) => (
                  <div key={idx} className="flex flex-col sm:flex-row sm:items-center justify-between bg-white p-3 rounded-xl text-xs border border-editorial-primary/5 hover:border-editorial-primary/20 transition gap-1.5">
                    <div>
                      <span className="font-serif text-editorial-primary font-medium">{m.plantName}</span>
                      <span className="text-[10px] text-editorial-primary/60 font-mono block">
                        Size: {m.plantSize} &bull; Rate: ₹{m.sellingPrice}/ea &bull; Asset: ₹{m.totalValue.toLocaleString("en-IN")}
                      </span>
                    </div>
                    <span className="text-editorial-primary/70 font-mono text-[10px] whitespace-nowrap font-medium">
                      {m.sold} sold &bull; stock: {m.stock}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 5. Master Recent Transactions Ledger */}
      <div className="bg-white border border-editorial-primary/10 p-6 md:p-8 rounded-2xl shadow-xs" id="transactions-ledger">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between border-b border-editorial-primary/10 pb-5 mb-6 gap-4">
          <div className="space-y-1">
            <h3 className="text-sm uppercase tracking-wider font-bold text-editorial-dark font-sans flex items-center gap-2">
              <Activity className="w-4 h-4 text-editorial-primary" />
              {language === "en" ? "Recent Transactions Master Ledger" : "ఇటీవలి లావాదేవీల మాస్టర్ లెడ్జర్"}
            </h3>
            <p className="text-xs text-editorial-primary/70 font-serif italic">
              {language === "en" 
                ? "Review, edit figures, or cancel (delete) mistaken receipts which recalculates inventory level automatically." 
                : "లావాదేవీలను సమీక్షించండి, సవరించండి లేదా తప్పుగా నమోదైన రశీదులను తొలగించండి, ఇది ఇన్వెంటరీ స్థాయిలను స్వయంచాలకంగా లెక్కిస్తుంది."}
            </p>
          </div>

          {/* Filters and Search Bar combo */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Filter buttons */}
            <div className="inline-flex bg-editorial-bg p-1 rounded-xl border border-editorial-primary/10 text-xs font-sans">
              <button
                type="button"
                onClick={() => setTxFilter("all")}
                className={`px-3 py-1.5 rounded-lg transition-colors tracking-wider uppercase text-[9px] font-bold ${
                  txFilter === "all" ? "bg-white text-editorial-dark shadow-xs border border-editorial-primary/5" : "text-editorial-primary/70 hover:text-editorial-dark hover:bg-stone-50"
                }`}
              >
                {language === "en" ? "All Receipts" : "అన్ని రశీదులు"}
              </button>
              <button
                type="button"
                onClick={() => setTxFilter("sale")}
                className={`px-3 py-1.5 rounded-lg transition-colors tracking-wider uppercase text-[9px] font-bold ${
                  txFilter === "sale" ? "bg-white text-editorial-dark shadow-xs border border-editorial-primary/5" : "text-editorial-primary/70 hover:text-editorial-dark hover:bg-stone-50"
                }`}
              >
                {language === "en" ? "Sales (Out)" : "అమ్మకాలు (అవుట్)"}
              </button>
              <button
                type="button"
                onClick={() => setTxFilter("purchase")}
                className={`px-3 py-1.5 rounded-lg transition-colors tracking-wider uppercase text-[9px] font-bold ${
                  txFilter === "purchase" ? "bg-white text-editorial-dark shadow-xs border border-editorial-primary/5" : "text-editorial-primary/70 hover:text-editorial-dark hover:bg-stone-50"
                }`}
              >
                {language === "en" ? "Purchases (In)" : "కొనుగోళ్లు (ఇన్)"}
              </button>
              <button
                type="button"
                onClick={() => setTxFilter("expense")}
                className={`px-3 py-1.5 rounded-lg transition-colors tracking-wider uppercase text-[9px] font-bold ${
                  txFilter === "expense" ? "bg-white text-editorial-dark shadow-xs border border-editorial-primary/5" : "text-editorial-primary/70 hover:text-editorial-dark hover:bg-stone-50"
                }`}
              >
                {language === "en" ? "Expenses (Out)" : "ఖర్చులు (అవుట్)"}
              </button>
            </div>

            {/* Simple Search Input */}
            <div className="relative">
              <Search className="absolute left-3 top-2.5 w-3.5 h-3.5 text-editorial-primary/40" />
              <input
                type="text"
                placeholder="Search Buyer, Supplier, Plant..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 bg-editorial-bg border border-editorial-primary/10 rounded-xl text-xs outline-none focus:border-editorial-primary/30 w-44 md:w-56"
              />
            </div>
          </div>
        </div>

        {/* Dynamic Ledger table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-sans border-collapse">
            <thead>
              <tr className="border-b border-editorial-primary/5 text-[9px] uppercase tracking-wider text-editorial-primary/60 font-bold">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Botanical Description & Size</th>
                <th className="py-3 px-4">Client / Supplier Name</th>
                <th className="py-3 px-4 text-center">Qty</th>
                <th className="py-3 px-4 text-right">Unit Rate</th>
                <th className="py-3 px-4 text-right">Total Net</th>
                {!isReadOnly && <th className="py-3 px-4 text-center w-36">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-editorial-primary/5">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-editorial-primary/40 italic font-serif">
                    No matching botanical transactions found in active ledger records.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-editorial-primary/5 transition duration-150 rounded">
                    <td className="py-3.5 px-4 font-mono text-editorial-dark whitespace-nowrap">{tx.date}</td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      {tx.type === "sale" ? (
                        <span className="inline-flex items-center gap-1 bg-green-50 text-green-800 border border-green-200/40 text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider select-none">
                          <ArrowUpRight className="w-3 h-3 text-green-700 font-bold" />
                          Sale Rec
                        </span>
                      ) : tx.type === "purchase" ? (
                        <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-900 border border-amber-200/40 text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider select-none">
                          <ArrowDownLeft className="w-3 h-3 text-amber-800 font-bold" />
                          Purchase
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-900 border border-rose-200/40 text-[9px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider select-none">
                          <Banknote className="w-3 h-3 text-rose-800 font-bold" />
                          Expense
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-serif font-bold text-editorial-dark text-[13px]">{tx.plantName}</div>
                      <div className="text-[10px] text-editorial-primary/60 font-mono mt-0.5">Size: {tx.plantSize} &bull; {tx.invoiceOrCode}</div>
                    </td>
                    <td className="py-3.5 px-4 font-serif italic text-editorial-dark">{tx.personName}</td>
                    <td className="py-3.5 px-4 text-center font-mono font-bold text-editorial-dark">{tx.quantity}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-editorial-primary">₹{tx.price.toLocaleString("en-IN")}</td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold text-editorial-dark text-[13px]">₹{tx.total.toLocaleString("en-IN")}</td>
                    {!isReadOnly && (
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-center gap-2">
                          {tx.type !== "expense" ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingTx({
                                    id: tx.id,
                                    type: tx.type,
                                    date: tx.date,
                                    personName: tx.personName,
                                    quantity: tx.quantity,
                                    price: tx.price,
                                    plantName: tx.plantName,
                                    plantSize: tx.plantSize,
                                  })
                                }
                                className="p-1 px-2.5 rounded-lg hover:bg-editorial-primary/10 text-editorial-primary transition cursor-pointer flex items-center gap-1 font-bold text-[9px] uppercase tracking-wider bg-editorial-bg border border-editorial-primary/5 hover:border-editorial-primary/15"
                                title="Edit this entry"
                              >
                                <Edit2 className="w-3 h-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeletingTx({
                                    id: tx.id,
                                    type: tx.type,
                                    description: `"${tx.plantName} (${tx.plantSize})" recorded on ${tx.date} for ₹${tx.total}`,
                                  })
                                }
                                className="p-1 px-2.5 rounded-lg hover:bg-red-50 text-red-700 transition cursor-pointer flex items-center gap-1 font-bold text-[9px] uppercase tracking-wider bg-red-50/10 border border-red-200/20"
                                title="Delete entry"
                              >
                                <Trash2 className="w-3 h-3" />
                                Cancel
                              </button>
                            </>
                          ) : (
                            <span className="text-[10px] text-stone-400 font-sans uppercase tracking-[0.1em] italic font-bold">
                              Go to Expenses Tab
                            </span>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* EDIT MODAL POPUP */}
      {editingTx && (
        <div className="fixed inset-0 bg-editorial-dark/60 backdrop-blur-sm flex items-center justify-center p-4 z-50 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-2xl border border-editorial-primary/10 overflow-hidden shadow-2xl flex flex-col animate-fadeIn">
            <div className="bg-editorial-primary text-white px-6 py-4 flex items-center justify-between">
              <span className="font-sans uppercase tracking-wider text-xs font-bold flex items-center gap-1.5">
                <Edit2 className="w-4 h-4 text-editorial-accent-light" />
                Edit {editingTx.type === "sale" ? "Retail Sales Invoice" : "Supplier Procurement"}
              </span>
              <button
                onClick={() => setEditingTx(null)}
                className="hover:bg-editorial-dark/40 p-1.5 rounded-full transition cursor-pointer"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>

            <form onSubmit={handleEditSaveSubmit} className="p-6 md:p-8 space-y-5">
              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">Botanical Product (Type)</label>
                <div className="font-serif font-bold text-editorial-dark bg-editorial-bg p-3 rounded-lg border border-editorial-primary/5">
                  {editingTx.plantName} ({editingTx.plantSize})
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">Transaction Date</label>
                  <input
                    type="date"
                    required
                    value={editingTx.date}
                    onChange={(e) => setEditingTx({ ...editingTx, date: e.target.value })}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">
                    {editingTx.type === "sale" ? "Buyer / Customer" : "Wholesale Supplier"}
                  </label>
                  <input
                    type="text"
                    required
                    value={editingTx.personName}
                    onChange={(e) => setEditingTx({ ...editingTx, personName: e.target.value })}
                    className="w-full text-xs font-serif bg-editorial-bg border border-editorial-primary/10 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="flex justify-between">
                    <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">Quantity</label>
                    {editingTx.type === "sale" && (
                      <span className="text-[9px] text-editorial-accent font-semibold">Max Limit: {getEditingSaleStockLimit()}</span>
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
                        setEditingTx({ ...editingTx, quantity: val === "" ? 0 : parseInt(val, 10) });
                      }
                    }}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">Price Per Unit (₹)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={editingTx.price || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setEditingTx({ ...editingTx, price: val === "" ? 0 : parseFloat(val) });
                      }
                    }}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
              </div>

              <div className="bg-editorial-bg p-4 rounded-xl border border-editorial-primary/10 flex justify-between items-center">
                <span className="text-xs font-serif italic text-editorial-primary">Recomputed Bill Value:</span>
                <span className="text-lg font-mono font-bold text-editorial-dark">₹{(editingTx.quantity * editingTx.price).toLocaleString("en-IN")}</span>
              </div>

              <div className="pt-2 flex gap-3">
                <button
                  type="button"
                  onClick={() => setEditingTx(null)}
                  className="flex-1 py-3 px-4 rounded-full font-serif font-bold text-stone-500 hover:text-stone-700 bg-stone-100 hover:bg-stone-200 text-xs transition uppercase tracking-wider"
                >
                  Discard
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 px-4 rounded-full bg-editorial-primary hover:bg-editorial-dark text-white font-bold text-xs uppercase tracking-widest transition flex items-center justify-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {deletingTx && (
        <div className="fixed inset-0 bg-editorial-dark/60 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-white w-full max-w-sm rounded-2xl border border-editorial-primary/10 p-6 space-y-6 shadow-2xl animate-scaleIn">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto text-red-600 mb-2">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="font-serif font-bold text-[17px] text-stone-800">Cancel & Delete transaction?</h3>
              <p className="text-xs text-stone-500 leading-relaxed font-serif italic">
                You are deleting receipt context for <strong className="text-stone-700">{deletingTx.description}</strong>. Live catalog inventories will adjust to reverse this item automatically. This cannot be undone.
              </p>
            </div>

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDeletingTx(null)}
                className="flex-1 py-3 rounded-full hover:bg-stone-100 text-stone-500 font-bold font-sans text-xs uppercase tracking-wide border border-stone-200/60"
              >
                Go Back
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 py-3 rounded-full bg-red-600 hover:bg-red-700 text-white font-bold font-sans text-xs uppercase tracking-wider"
              >
                Yes, Delete Rec
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
