import React, { useState, useMemo, useRef, useEffect } from "react";
import { ExpenseRecord, ExpenseCategory, ExpenseSubcategory, InventoryOperationResult } from "../types";
import * as XLSX from "xlsx";
import { useLanguage, translateExpenseCategory, translatePaymentMode } from "../lib/LanguageContext";
import {
  getLocalDateString,
  isSameLocalDay,
  isWithinLocalRollingDays,
  isSameLocalMonth,
  isSameLocalYear,
  isLinkedPurchaseExpense,
  getOperationalExpenses,
  roundCurrency,
} from "../lib/financeEngine";
import { 
  Plus, 
  Trash2, 
  Edit3, 
  Search, 
  Calendar, 
  User, 
  CreditCard, 
  PlusCircle, 
  Filter, 
  Tag, 
  Check, 
  X, 
  TrendingDown, 
  Layers,
  Banknote,
  PiggyBank,
  Upload,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  AlertCircle,
  HelpCircle,
  Lock
} from "lucide-react";

interface ExpensesViewProps {
  expenses: ExpenseRecord[];
  categories: ExpenseCategory[];
  subcategories: ExpenseSubcategory[];
  onAddExpense: (expense: Omit<ExpenseRecord, "id" | "createdAt" | "updatedAt">) => void;
  onUpdateExpense: (expense: ExpenseRecord) => InventoryOperationResult | void;
  onDeleteExpense: (id: string) => InventoryOperationResult | void;
  onAddCategory: (categoryName: string) => void;
  onAddSubcategory: (categoryName: string, name: string) => void;
  onDeleteSubcategory: (id: string) => void;
  isReadOnly?: boolean;
  canDeleteExpense?: boolean;
}

const DEFAULT_SUBCATEGORIES_BY_CAT: Record<string, string[]> = {
  "Home": ["Rent/EMI", "Electricity", "Water bill", "Maintenance", "Groceries", "Household items", "Internet/Wi-Fi", "Other Home"],
  "Soil & growing medium": ["Red Soil", "Coco Peat", "Vermi Compost", "River Sand", "Manure", "Clay Soil", "Mixing Labour", "Other Soil"],
  "Labour wages": ["Daily Wages", "Monthly Salaries", "Contract Labour", "Overtime", "Bonus/Festive Pay", "Other Wages"],
  "Electricity": ["Pump Set Power", "Office Power", "Greenhouse Lighting", "Backup Generator Diesel", "Solar Maintenance", "Other Electricity"],
  "Fertilizers & pesticides": ["Organic Fertilizers", "Chemical Fertilizers", "Insecticides", "Fungicides", "Weedicides", "Growth Promoters", "Other Chemicals"],
  "Pots & bags": ["Plastic Pots", "Ceramic Pots", "Grow Bags", "Seedling Trays", "Cement Pots", "Clay Pots", "Other Containers"],
  "Plant maintenance": ["Pruning Tools", "Watering Cans & Hoses", "Shade Nets", "Weeding", "Grafting Tape & Wax", "Staking Sticks", "Other Maintenance"],
  "Transportation": ["Tractor Fuel & Repair", "Lorry Freight", "Auto Fare", "Delivery Charges", "Loading/Unloading", "Staff Travel", "Other Transport"],
  "Rent": ["Land Lease", "Office Rent", "Shop Rent", "Equipment Rental", "Warehouse Rent", "Other Rent"],
  "Miscellaneous": ["Office Stationery", "Tea & Snacks", "Mobile/Internet Bill", "Safety Gear", "Emergency Repairs", "General Expenses"]
};

export default function ExpensesView({
  expenses,
  categories,
  subcategories = [],
  onAddExpense,
  onUpdateExpense,
  onDeleteExpense,
  onAddCategory,
  onAddSubcategory,
  onDeleteSubcategory,
  isReadOnly = false,
  canDeleteExpense = !isReadOnly,
}: ExpensesViewProps) {
  const { t, language } = useLanguage();
  // Local form states (using local calendar date to avoid UTC day shift)
  const [date, setDate] = useState(() => getLocalDateString());
  const [category, setCategory] = useState("Soil & growing medium");
  const [subcategory, setSubcategory] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentMode, setPaymentMode] = useState("Cash");
  const [paidTo, setPaidTo] = useState("");
  const [actionBanner, setActionBanner] = useState<{ type: "error" | "success"; text: string } | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  // Subcategory management local states
  const [newSubcategoryName, setNewSubcategoryName] = useState("");
  const [manageSubcatCategory, setManageSubcatCategory] = useState("Home");
  const [showSubcategoryManager, setShowSubcategoryManager] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  
  // Subcategory sort kind filter option ("value-desc" | "value-asc" | "name-asc")
  const [subcatSortKind, setSubcatSortKind] = useState<"value-desc" | "value-asc" | "name-asc">("value-desc");

  // Sorting state for subcategories within the creation form ("asc" | "desc")
  const [formSubcatSort, setFormSubcatSort] = useState<"asc" | "desc">("asc");

  // Default hardcoded categories for backup, combined with Firestore-saved custom categories
  const defaultCategories = useMemo(() => [
    "Home",
    "Soil & growing medium",
    "Labour wages",
    "Electricity",
    "Fertilizers & pesticides",
    "Pots & bags",
    "Plant maintenance",
    "Transportation",
    "Rent",
    "Miscellaneous"
  ], []);

  // Merge default categories with custom database categories, unique by name
  const allCategoriesList = useMemo(() => {
    const list = [...defaultCategories];
    categories.forEach(cat => {
      if (cat.name && !list.some(item => item.toLowerCase() === cat.name.toLowerCase())) {
        list.push(cat.name);
      }
    });
    return list;
  }, [categories, defaultCategories]);

  // Combine custom DB subcategories with comprehensive system-wide default subcategories
  const allSubcategories = useMemo(() => {
    const list = [...subcategories];
    
    // Add default subcategories for our standard categories
    Object.entries(DEFAULT_SUBCATEGORIES_BY_CAT).forEach(([catName, subNames]) => {
      subNames.forEach((name, subIdx) => {
        const alreadyExists = list.some(
          s => s.categoryName.toLowerCase() === catName.toLowerCase() &&
               s.name.toLowerCase() === name.toLowerCase()
        );
        if (!alreadyExists) {
          list.push({
            id: `default-sub-${catName}-${subIdx}`,
            categoryName: catName,
            name
          });
        }
      });
    });

    // To ensure no category is ever completely empty, add a default "General" subcategory 
    // for any category currently represented in allCategoriesList that doesn't have any subcategories.
    allCategoriesList.forEach(catName => {
      const hasAny = list.some(s => s.categoryName.toLowerCase() === catName.toLowerCase());
      if (!hasAny) {
        list.push({
          id: `default-sub-general-${catName}`,
          categoryName: catName,
          name: "General"
        });
      }
    });

    return list;
  }, [subcategories, allCategoriesList]);

  // Filter subcategories matching selected Category and sort them based on formSubcatSort state
  const filteredSubcategories = useMemo(() => {
    const list = allSubcategories.filter(sub => sub.categoryName.toLowerCase() === category.toLowerCase());
    return [...list].sort((a, b) => {
      return formSubcatSort === "asc"
        ? a.name.localeCompare(b.name)
        : b.name.localeCompare(a.name);
    });
  }, [allSubcategories, category, formSubcatSort]);

  // Sync subcategory on category change - always default to empty choice to prompt explicit selection
  useEffect(() => {
    setSubcategory("");
  }, [category]);

  // Manage subcategory insertion handler
  const handleAddSub = () => {
    const trimmed = newSubcategoryName.trim();
    if (!trimmed) return;
    const isDuplicate = allSubcategories.some(
      s => s.categoryName.toLowerCase() === manageSubcatCategory.toLowerCase() &&
           s.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (isDuplicate) {
      setActionBanner({ type: "error", text: t("errSubcatDuplicate") });
      return;
    }
    onAddSubcategory(manageSubcatCategory, trimmed);
    setNewSubcategoryName("");
  };

  const toggleCategoryExpand = (catName: string) => {
    const next = new Set(expandedCategories);
    if (next.has(catName)) {
      next.delete(catName);
    } else {
      next.add(catName);
    }
    setExpandedCategories(next);
  };

  // Custom Category prompt state
  const [showCustomCategoryInput, setShowCustomCategoryInput] = useState(false);
  const [customCategoryName, setCustomCategoryName] = useState("");

  // Main UI / Filter states
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState("All");
  const [filterSubcategory, setFilterSubcategory] = useState("All");
  const [filterPaidTo, setFilterPaidTo] = useState("All");
  const [filterPaymentMode, setFilterPaymentMode] = useState("All");
  const [filterTimeframe, setFilterTimeframe] = useState<"all" | "today" | "week" | "month" | "year" | "custom">("all");
  const [customStartDate, setCustomStartDate] = useState("");
  const [customEndDate, setCustomEndDate] = useState("");

  // Reset subcategory filter when category filter changes
  useEffect(() => {
    setFilterSubcategory("All");
  }, [filterCategory]);

  // Edit Expense modal state
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);

  // Bulk Import States
  const [entryMode, setEntryMode] = useState<"manual" | "bulk">("manual");
  const [rawPasteData, setRawPasteData] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [importPreview, setImportPreview] = useState<Omit<ExpenseRecord, "id" | "createdAt" | "updatedAt">[]>([]);
  const [importError, setImportError] = useState("");
  const [sheetHeaders, setSheetHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<any[][]>([]);
  const [columnMappings, setColumnMappings] = useState<{ [key: string]: number }>({
    date: -1,
    category: -1,
    subcategory: -1,
    description: -1,
    amount: -1,
    paymentMode: -1,
    paidTo: -1,
  });
  const [isImportingProgress, setIsImportingProgress] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Handle addition of custom category
  const handleAddNewCategorySubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customCategoryName.trim();
    if (!trimmed) return;

    if (allCategoriesList.some(item => item.toLowerCase() === trimmed.toLowerCase())) {
      setActionBanner({ type: "error", text: t("errCatExists") });
      return;
    }

    onAddCategory(trimmed);
    setCategory(trimmed);
    setCustomCategoryName("");
    setShowCustomCategoryInput(false);
    setActionBanner(null);
  };

  // Main Submit handler (Add Expense Record)
  const handleSubmitExpense = (e: React.FormEvent) => {
    e.preventDefault();
    setActionBanner(null);
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setActionBanner({ type: "error", text: t("errValidExpenseAmt") });
      return;
    }

    if (!subcategory.trim()) {
      setActionBanner({
        type: "error",
        text: t("errSubcatMandatory"),
      });
      return;
    }

    onAddExpense({
      date,
      category,
      subcategory: subcategory,
      description: description.trim(),
      amount: roundCurrency(parsedAmount),
      paymentMode,
      paidTo: paidTo.trim(),
    });

    // Reset fields
    setDescription("");
    setAmount("");
    setPaidTo("");
    setSubcategory("");
    setActionBanner({ type: "success", text: t("msgExpenseRecordedSuccess") });
  };

  // ==========================================
  // BULK IMPORT SHEET PROCESSING SECTION (XLS, XLSX, CSV, TSV)
  // ==========================================

  // Process data from raw text string or ArrayBuffer
  const parseSpreadsheetData = (dataInput: ArrayBuffer | string) => {
    try {
      setImportError("");
      const workbook = typeof dataInput === "string" 
        ? XLSX.read(dataInput, { type: "string" })
        : XLSX.read(dataInput, { type: "array" });

      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setImportError(t("errNoSheetsInFile"));
        setImportPreview([]);
        return;
      }

      const worksheet = workbook.Sheets[firstSheetName];
      // Convert to 2D array of raw values
      const rows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
      if (rows.length === 0) {
        setImportError(t("errEmptySpreadsheet"));
        setImportPreview([]);
        return;
      }

      let headerIndex = 0;
      let headers: string[] = [];

      // Scan first 10 rows for a heading row containing recognizable headers
      for (let i = 0; i < Math.min(rows.length, 10); i++) {
        const row = rows[i];
        if (row && row.length > 0) {
          const hasIdentifiableKeywords = row.some(cell => {
            const str = String(cell || "").toLowerCase();
            return (
              str.includes("date") || 
              str.includes("amount") || 
              str.includes("cost") || 
              str.includes("category") || 
              str.includes("description") || 
              str.includes("paid")
            );
          });
          if (hasIdentifiableKeywords) {
            headerIndex = i;
            headers = row.map(cell => String(cell || "").trim());
            break;
          }
        }
      }

      // Fallback: If no keywords identified, use the first row with at least 2 non-empty values
      if (headers.length === 0) {
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          if (r && r.filter(c => String(c || "").trim() !== "").length >= 2) {
            headerIndex = i;
            headers = r.map(c => String(c || "").trim());
            break;
          }
        }
      }

      if (headers.length === 0) {
        setImportError(t("errNoReadableColsExp"));
        setImportPreview([]);
        return;
      }

      // Initial automatic header matcher configuration based on column labels
      const mappings: { [key: string]: number } = {
        date: -1,
        category: -1,
        description: -1,
        amount: -1,
        paymentMode: -1,
        paidTo: -1,
      };

      headers.forEach((header, colIndex) => {
        const lower = header.toLowerCase();
        if (lower.includes("date") || lower.includes("dt") || lower === "when" || lower === "day") {
          mappings.date = colIndex;
        } else if (lower.includes("cat") || lower === "classification" || lower === "type" || lower === "group") {
          mappings.category = colIndex;
        } else if (
          lower.includes("desc") || 
          lower.includes("detail") || 
          lower.includes("note") || 
          lower.includes("particular") || 
          lower.includes("item") ||
          lower.includes("purpose")
        ) {
          mappings.description = colIndex;
        } else if (
          lower.includes("amount") || 
          lower.includes("cost") || 
          lower.includes("rupee") || 
          lower === "rs" || 
          lower === "val" || 
          lower === "price" || 
          lower === "spent" || 
          lower === "inr" ||
          lower.includes("outflow")
        ) {
          mappings.amount = colIndex;
        } else if (lower.includes("mode") || lower.includes("payment") || lower === "pay" || lower === "mop" || lower === "instrument") {
          mappings.paymentMode = colIndex;
        } else if (
          lower.includes("paid") || 
          lower.includes("to") || 
          lower.includes("vendor") || 
          lower.includes("recipient") || 
          lower === "supplier" || 
          lower === "party" ||
          lower.includes("person")
        ) {
          mappings.paidTo = colIndex;
        }
      });

      // Quick fallback matching based on default order if crucial columns weren't matched
      if (mappings.amount === -1) {
        if (headers.length >= 4) {
          mappings.date = 0;
          mappings.category = 1;
          mappings.description = 2;
          mappings.amount = 3;
          if (headers.length >= 5) mappings.paymentMode = 4;
          if (headers.length >= 6) mappings.paidTo = 5;
        } else {
          setImportError(t("errNoAmountCol"));
          setImportPreview([]);
          return;
        }
      }

      setSheetHeaders(headers);
      setParsedRows(rows.slice(headerIndex + 1));
      setColumnMappings(mappings);
      
      // Calculate preview states
      generatePreview(rows.slice(headerIndex + 1), mappings);

    } catch (err) {
      console.error(err);
      setImportError(t("errProcessingSpreadsheet"));
      setImportPreview([]);
    }
  };

  // Convert 2D cells representing spreadsheet lines into structured ExpenseRecords
  const generatePreview = (rows: any[][], currentMappings: typeof columnMappings) => {
    const list: Omit<ExpenseRecord, "id" | "createdAt" | "updatedAt">[] = [];

    for (const r of rows) {
      if (!r || r.length === 0) continue;

      // Filter out entirely empty blank spacer rows
      const isRowBlank = r.every(cell => cell === undefined || cell === null || String(cell).trim() === "");
      if (isRowBlank) continue;

      const rawDate = currentMappings.date >= 0 ? r[currentMappings.date] : undefined;
      const rawCategory = currentMappings.category >= 0 ? r[currentMappings.category] : undefined;
      const rawSubcategory = currentMappings.subcategory >= 0 ? r[currentMappings.subcategory] : undefined;
      const rawDesc = currentMappings.description >= 0 ? r[currentMappings.description] : undefined;
      const rawAmount = currentMappings.amount >= 0 ? r[currentMappings.amount] : undefined;
      const rawPaymentMode = currentMappings.paymentMode >= 0 ? r[currentMappings.paymentMode] : undefined;
      const rawPaidTo = currentMappings.paidTo >= 0 ? r[currentMappings.paidTo] : undefined;

      // 1. Process Date with multi-format and serial converters (local timezone safe)
      let finalDate = getLocalDateString();
      if (rawDate !== undefined && rawDate !== null && String(rawDate).trim() !== "") {
        if (typeof rawDate === "number" && rawDate > 30000 && rawDate < 60000) {
          const utcDays = Math.floor(rawDate - 25569);
          const dateObj = new Date(utcDays * 86400 * 1000);
          const tzOffset = dateObj.getTimezoneOffset() * 60000;
          const localDate = new Date(dateObj.getTime() + tzOffset);
          finalDate = getLocalDateString(localDate);
        } else {
          const dStr = String(rawDate).trim();
          const isoMatch = dStr.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
          if (isoMatch) {
            finalDate = `${isoMatch[1]}-${isoMatch[2].padStart(2, "0")}-${isoMatch[3].padStart(2, "0")}`;
          } else {
            // Check manual DMY formats e.g. 18-06-2026 or 18/06/2026
            const dmyMatch = dStr.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
            if (dmyMatch) {
              const day = parseInt(dmyMatch[1], 10);
              const month = parseInt(dmyMatch[2], 10) - 1;
              const year = parseInt(dmyMatch[3], 10);
              const dObj = new Date(year, month, day);
              if (!isNaN(dObj.getTime())) {
                finalDate = getLocalDateString(dObj);
              }
            } else {
              const parsedD = new Date(dStr);
              if (!isNaN(parsedD.getTime())) {
                finalDate = getLocalDateString(parsedD);
              }
            }
          }
        }
      }

      // 2. Process Category with fallback
      let finalCategory = "Miscellaneous";
      if (rawCategory !== undefined && rawCategory !== null && String(rawCategory).trim() !== "") {
        finalCategory = String(rawCategory).trim();
      }

      // 2.1 Process Subcategory with fallback to General
      let finalSubcategory = "General";
      if (rawSubcategory !== undefined && rawSubcategory !== null && String(rawSubcategory).trim() !== "") {
        finalSubcategory = String(rawSubcategory).trim();
      }

      // 3. Process Amount (stripping characters)
      let finalAmount = 0;
      if (rawAmount !== undefined && rawAmount !== null) {
        const cleanedAmt = String(rawAmount).replace(/[^\d.-]/g, "");
        const parsedAmt = parseFloat(cleanedAmt);
        if (!isNaN(parsedAmt)) {
          finalAmount = parsedAmt;
        }
      }

      // 4. Process Payment Mode selection
      let finalMode = "Cash";
      if (rawPaymentMode !== undefined && rawPaymentMode !== null && String(rawPaymentMode).trim() !== "") {
        const modeStr = String(rawPaymentMode).trim();
        const modeLower = modeStr.toLowerCase();
        if (modeLower.includes("cash")) finalMode = "Cash";
        else if (modeLower.includes("upi") || modeLower.includes("phone") || modeLower.includes("paytm") || modeLower.includes("gpay")) finalMode = "UPI";
        else if (modeLower.includes("bank") || modeLower.includes("transfer") || modeLower.includes("neft") || modeLower.includes("imps")) finalMode = "Bank transfer";
        else finalMode = "Other";
      }

      const finalDesc = rawDesc !== undefined && rawDesc !== null ? String(rawDesc).trim() : "";
      const finalPaidTo = rawPaidTo !== undefined && rawPaidTo !== null ? String(rawPaidTo).trim() : "";

      list.push({
        date: finalDate,
        category: finalCategory,
        subcategory: finalSubcategory,
        description: finalDesc,
        amount: finalAmount,
        paymentMode: finalMode,
        paidTo: finalPaidTo,
      });
    }

    setImportPreview(list);
  };

  const handleManualMappingChange = (field: string, columnIndex: number) => {
    const updated = {
      ...columnMappings,
      [field]: columnIndex
    };
    setColumnMappings(updated);
    generatePreview(parsedRows, updated);
  };

  // Drag handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    
    const file = e.dataTransfer.files?.[0];
    if (!file) return;

    const extension = file.name.split(".").pop()?.toLowerCase();
    const isSupported = ["xlsx", "xls", "csv", "txt", "tsv"].includes(extension || "");
    if (!isSupported) {
      setImportError(t("errUnsupportedExpFormat"));
      return;
    }

    const reader = new FileReader();
    if (extension === "xlsx" || extension === "xls") {
      reader.onload = (event) => {
        const buffer = event.target?.result as ArrayBuffer;
        parseSpreadsheetData(buffer);
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = (event) => {
        const text = event.target?.result as string;
        setRawPasteData(text);
        parseSpreadsheetData(text);
      };
      reader.readAsText(file);
    }
  };

  const handlePasteChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setRawPasteData(val);
    parseSpreadsheetData(val);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const extension = file.name.split(".").pop()?.toLowerCase();
    const reader = new FileReader();

    if (extension === "xlsx" || extension === "xls") {
      reader.onload = (event) => {
        const buffer = event.target?.result as ArrayBuffer;
        parseSpreadsheetData(buffer);
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = (event) => {
        const text = event.target?.result as string;
        setRawPasteData(text);
        parseSpreadsheetData(text);
      };
      reader.readAsText(file);
    }
    e.target.value = ""; // let users re-upload same file
  };

  const handleDeletePreviewRow = (idx: number) => {
    const updated = [...importPreview];
    updated.splice(idx, 1);
    setImportPreview(updated);
  };

  const handleSetAllPaymentModes = (mode: string) => {
    const updated = importPreview.map(item => ({
      ...item,
      paymentMode: mode
    }));
    setImportPreview(updated);
  };

  const handleConfirmBulkImport = async () => {
    if (importPreview.length === 0) return;
    setImportError("");

    const invalidRowIdx = importPreview.findIndex(
      (item) =>
        !Number.isFinite(item.amount) ||
        item.amount <= 0 ||
        !item.category.trim() ||
        !item.date.trim()
    );
    if (invalidRowIdx !== -1) {
      setImportError(t("errBulkRowInvalid", { row: invalidRowIdx + 1 }));
      return;
    }

    try {
      setIsImportingProgress(true);

      // Extract new categories dynamically from sheet and save first
      const newCatsFound: string[] = [];
      importPreview.forEach(item => {
        const catName = item.category.trim();
        if (catName && !allCategoriesList.some(c => c.toLowerCase() === catName.toLowerCase())) {
          if (!newCatsFound.some(c => c.toLowerCase() === catName.toLowerCase())) {
            newCatsFound.push(catName);
          }
        }
      });

      for (const cat of newCatsFound) {
        onAddCategory(cat);
      }

      for (const item of importPreview) {
        onAddExpense({
          ...item,
          amount: roundCurrency(item.amount),
        });
      }

      setActionBanner({
        type: "success",
        text: t("msgImportedExpensesCount", { count: importPreview.length }),
      });

      // Reset Import view
      setImportPreview([]);
      setParsedRows([]);
      setSheetHeaders([]);
      setRawPasteData("");
      setEntryMode("manual");
    } catch (err) {
      console.error(err);
      setImportError(t("errBulkImportFailed"));
    } finally {
      setIsImportingProgress(false);
    }
  };

  // Main Submit handler (Update Expense)
  const handleUpdateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingExpense) return;
    setActionBanner(null);

    const parsedAmount = parseFloat(String(editingExpense.amount));
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      setActionBanner({ type: "error", text: t("errValidExpenseAmt") });
      return;
    }

    if (!editingExpense.subcategory || !editingExpense.subcategory.trim()) {
      setActionBanner({
        type: "error",
        text: t("errSubcatMandatoryEdit"),
      });
      return;
    }

    const res = onUpdateExpense({
      ...editingExpense,
      amount: roundCurrency(parsedAmount),
      updatedAt: new Date().toISOString(),
    });

    if (res && !res.ok) {
      setActionBanner({
        type: "error",
        text: res.error || t("errCouldNotUpdateExp"),
      });
      setEditingExpense(null);
      return;
    }

    setEditingExpense(null);
    setActionBanner({ type: "success", text: t("msgExpenseUpdated") });
  };

  // Helper formatting currency
  const formatRupees = (val: number) => {
    return "₹" + val.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  };

  // Separate operational expenses from linked stock purchase entries (exp-pur-*) to prevent double-counting
  const operationalExpenses = useMemo(() => getOperationalExpenses(expenses), [expenses]);
  const linkedPurchaseExpenseCount = expenses.length - operationalExpenses.length;

  // Calculate Operational Expense Metrics using local calendar timezone
  const metrics = useMemo(() => {
    const todayStr = getLocalDateString();

    let spentToday = 0;
    let spentWeek = 0;
    let spentMonth = 0;
    let spentYear = 0;

    operationalExpenses.forEach((item) => {
      if (!item.date) return;
      const expAmt = Number(item.amount || 0);

      if (isSameLocalDay(item.date, todayStr)) {
        spentToday += expAmt;
      }
      if (isWithinLocalRollingDays(item.date, todayStr, 7)) {
        spentWeek += expAmt;
      }
      if (isSameLocalMonth(item.date, todayStr)) {
        spentMonth += expAmt;
      }
      if (isSameLocalYear(item.date, todayStr)) {
        spentYear += expAmt;
      }
    });

    return {
      spentToday: roundCurrency(spentToday),
      spentWeek: roundCurrency(spentWeek),
      spentMonth: roundCurrency(spentMonth),
      spentYear: roundCurrency(spentYear),
    };
  }, [operationalExpenses]);

  // Unique subcategories for the filter dropdown based on selected category (if not 'All')
  const uniqueSubcategoriesForFilter = useMemo(() => {
    const fromDefs = allSubcategories;
    const filteredDefs = filterCategory !== "All"
      ? fromDefs.filter(s => s.categoryName.toLowerCase() === filterCategory.toLowerCase()).map(s => s.name)
      : fromDefs.map(s => s.name);
      
    const fromExpenses = expenses
      .filter(e => filterCategory === "All" || e.category.toLowerCase() === filterCategory.toLowerCase())
      .map(e => e.subcategory)
      .filter(Boolean);

    return Array.from(new Set([...filteredDefs, ...fromExpenses])).sort();
  }, [allSubcategories, expenses, filterCategory]);

  // Unique Paid To (Person/Vendor) names from all expenses for suggestion and filtering
  const uniquePaidToNames = useMemo(() => {
    const names = expenses
      .map(e => e.paidTo?.trim())
      .filter(Boolean);
    return Array.from(new Set(names)).sort((a, b) => a.localeCompare(b));
  }, [expenses]);

  // Compute filtered expenses, sorted by date descending (includes all filter dependencies)
  const filteredExpenses = useMemo(() => {
    let list = [...expenses];

    // Text Search
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(item => 
        (item.description && item.description.toLowerCase().includes(q)) ||
        (item.paidTo && item.paidTo.toLowerCase().includes(q)) ||
        item.category.toLowerCase().includes(q)
      );
    }

    // Category Filter
    if (filterCategory !== "All") {
      list = list.filter(item => item.category === filterCategory);
    }

    // Subcategory Filter
    if (filterSubcategory !== "All") {
      list = list.filter(item => item.subcategory === filterSubcategory);
    }

    // Paid To (Person/Vendor) Filter
    if (filterPaidTo !== "All") {
      list = list.filter(item => item.paidTo === filterPaidTo);
    }

    // Payment Mode Filter
    if (filterPaymentMode !== "All") {
      list = list.filter(item => item.paymentMode === filterPaymentMode);
    }

    // Timeframe Filter (local timezone safe)
    if (filterTimeframe !== "all") {
      const todayStr = getLocalDateString();
      if (filterTimeframe === "today") {
        list = list.filter(item => isSameLocalDay(item.date, todayStr));
      } else if (filterTimeframe === "week") {
        list = list.filter(item => isWithinLocalRollingDays(item.date, todayStr, 7));
      } else if (filterTimeframe === "month") {
        list = list.filter(item => isSameLocalMonth(item.date, todayStr));
      } else if (filterTimeframe === "year") {
        list = list.filter(item => isSameLocalYear(item.date, todayStr));
      } else if (filterTimeframe === "custom" && customStartDate) {
        list = list.filter(item => {
          if (customEndDate) {
            return item.date >= customStartDate && item.date <= customEndDate;
          }
          return item.date >= customStartDate;
        });
      }
    }

    // Return sorted descending
    return list.sort((a, b) => b.date.localeCompare(a.date));
  }, [
    expenses,
    searchQuery,
    filterCategory,
    filterSubcategory,
    filterPaidTo,
    filterPaymentMode,
    filterTimeframe,
    customStartDate,
    customEndDate,
  ]);

  // Exclude linked purchase expenses from Operational Budget Allocation charts & sums
  const filteredOperationalExpenses = useMemo(
    () => getOperationalExpenses(filteredExpenses),
    [filteredExpenses]
  );

  // Aggregate Category breakdown data for visual progress metrics chart (operational only)
  const categoryChartData = useMemo(() => {
    const map: { [key: string]: number } = {};

    filteredOperationalExpenses.forEach(item => {
      map[item.category] = (map[item.category] || 0) + Number(item.amount || 0);
    });

    const totalFiltered = filteredOperationalExpenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);

    return Object.entries(map)
      .map(([name, value]) => ({
        name,
        value: roundCurrency(value),
        percentage: totalFiltered > 0 ? (value / totalFiltered) * 100 : 0
      }))
      .sort((a, b) => b.value - a.value);
  }, [filteredOperationalExpenses]);

  // Compute subcategories matching the editing expense category (alphabetized A-Z)
  const editingCategorySubcategories = useMemo(() => {
    if (!editingExpense) return [];
    const filtered = allSubcategories.filter(sub => sub.categoryName.toLowerCase() === editingExpense.category.toLowerCase());
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name));
  }, [editingExpense, allSubcategories]);

  // Group and calculate detailed subcategory breakdowns for expanded category view (operational only)
  const subcategoryBreakdowns = useMemo(() => {
    const breakdowns: { [category: string]: { name: string; value: number; percentage: number }[] } = {};

    filteredOperationalExpenses.forEach(item => {
      const cat = item.category;
      const sub = item.subcategory || "Other/General";
      const amt = Number(item.amount || 0);

      if (!breakdowns[cat]) {
        breakdowns[cat] = [];
      }

      const existing = breakdowns[cat].find(b => b.name === sub);
      if (existing) {
        existing.value += amt;
      } else {
        breakdowns[cat].push({ name: sub, value: amt, percentage: 0 });
      }
    });

    Object.keys(breakdowns).forEach(cat => {
      const catTotal = breakdowns[cat].reduce((sum, b) => sum + b.value, 0);
      let list = breakdowns[cat].map(b => ({
        ...b,
        value: roundCurrency(b.value),
        percentage: catTotal > 0 ? (b.value / catTotal) * 100 : 0
      }));

      if (subcatSortKind === "value-desc") {
        list.sort((a, b) => b.value - a.value);
      } else if (subcatSortKind === "value-asc") {
        list.sort((a, b) => a.value - b.value);
      } else if (subcatSortKind === "name-asc") {
        list.sort((a, b) => a.name.localeCompare(b.name));
      }

      breakdowns[cat] = list;
    });

    return breakdowns;
  }, [filteredOperationalExpenses, subcatSortKind]);

  // Total filtered operational expense summary
  const totalFilteredSum = useMemo(() => {
    return roundCurrency(
      filteredOperationalExpenses.reduce((sum, item) => sum + Number(item.amount || 0), 0)
    );
  }, [filteredOperationalExpenses]);

  return (
    <div className="space-y-8" id="expenses-module">
      {/* 1. Header Banner & Big Indicators */}
      <div className="border border-editorial-primary/10 bg-white p-6 md:p-8 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-xs">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-sans uppercase tracking-[0.2em] font-semibold text-editorial-primary">
              {t("financialLedgerBadge")}
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-editorial-accent"></span>
            <span className="text-[10px] font-mono uppercase tracking-wider text-editorial-primary/70">
              {t("outflowTrackerBadge")}
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-serif font-semibold text-editorial-dark tracking-tight">
            {t("nurseryBusinessExpenses")}
          </h2>
          <p className="text-sm text-editorial-primary/80 max-w-2xl font-serif italic">
            {t("expensesSubtitle")}
          </p>
        </div>
      </div>

      {/* Action feedback banner */}
      {actionBanner && (
        <div
          className={`p-4 rounded-xl border text-xs font-sans flex items-center justify-between gap-3 ${
            actionBanner.type === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {actionBanner.type === "error" ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{actionBanner.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionBanner(null)}
            className="text-current opacity-60 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 2. Top Expenses Info Scoreboard (Operational Costs only) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4" id="expenses-scoreboard">
        <div className="bg-white border border-editorial-primary/10 rounded-2xl p-5 shadow-xs hover:border-editorial-primary/20 transition-all">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[11px] font-sans font-bold uppercase tracking-wider text-stone-500">{t("todaysCostCard")}</span>
            <TrendingDown className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <p className="text-xl md:text-2xl font-sans font-extrabold mt-3 text-editorial-dark">
            {formatRupees(metrics.spentToday)}
          </p>
          <span className="text-[9px] font-sans uppercase tracking-widest text-stone-400 block mt-1">{t("liveTrackingTag")}</span>
        </div>

        <div className="bg-white border border-editorial-primary/10 rounded-2xl p-5 shadow-xs hover:border-editorial-primary/20 transition-all">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[11px] font-sans font-bold uppercase tracking-wider text-stone-500">{t("thisWeekCard")}</span>
            <TrendingDown className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <p className="text-xl md:text-2xl font-sans font-extrabold mt-3 text-editorial-dark">
            {formatRupees(metrics.spentWeek)}
          </p>
          <span className="text-[9px] font-sans uppercase tracking-widest text-stone-400 block mt-1">{t("last7DaysRolling")}</span>
        </div>

        <div className="bg-white border border-editorial-primary/10 rounded-2xl p-5 shadow-xs hover:border-editorial-primary/20 transition-all">
          <div className="flex justify-between items-start gap-2">
            <span className="text-[11px] font-sans font-bold uppercase tracking-wider text-stone-500">{t("thisMonthCard")}</span>
            <TrendingDown className="w-4 h-4 text-rose-500 shrink-0" />
          </div>
          <p className="text-xl md:text-2xl font-sans font-extrabold mt-3 text-editorial-dark">
            {formatRupees(metrics.spentMonth)}
          </p>
          <span className="text-[9px] font-sans uppercase tracking-widest text-stone-400 block mt-1">{t("currentCalendarMonth")}</span>
        </div>

        <div className="bg-white border border-editorial-primary/10 rounded-2xl p-5 shadow-xs hover:border-editorial-primary/20 transition-all relative overflow-hidden group">
          <div className="absolute right-0 bottom-0 pointer-events-none translate-x-5 translate-y-5 opacity-5">
            <PiggyBank className="w-24 h-24 text-editorial-primary" />
          </div>
          <div className="flex justify-between items-start gap-2">
            <span className="text-[11px] font-sans font-bold uppercase tracking-wider text-stone-500">{t("yearlyLedgerCard")}</span>
            <TrendingDown className="w-4 h-4 text-[#D4AF37] shrink-0" />
          </div>
          <p className="text-xl md:text-2xl font-sans font-extrabold mt-3 text-editorial-dark">
            {formatRupees(metrics.spentYear)}
          </p>
          <span className="text-[9px] font-sans uppercase tracking-widest text-[#D4AF37] block mt-1 font-bold">{t("annualAccumulate")}</span>
        </div>
      </div>

      {/* 3. Columns: Form & Custom Categories (Left) vs Category Breakdown Visuals (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* LEFT COLUMN: Ledger Addition Form */}
        <div className="lg:col-span-2 space-y-6">
          {isReadOnly ? (
            <div className="bg-stone-50 border border-stone-200 p-8 rounded-2xl shadow-xs text-center py-16 space-y-3">
              <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center mx-auto text-stone-400">
                <Layers className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-[15px] font-bold text-stone-800">{t("expenseDisabledTitle")}</h3>
              <p className="text-xs text-stone-500 max-w-sm mx-auto leading-relaxed font-serif italic">
                {t("expenseDisabledDesc")}
              </p>
            </div>
          ) : (
            <div className="bg-white p-6 md:p-8 border border-editorial-primary/10 rounded-2xl shadow-sm space-y-6">
              {/* Double Tab Entry Selector */}
              <div className="flex flex-wrap border-b border-stone-100 pb-3 items-center justify-between gap-3">
                <div className="flex flex-wrap gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setEntryMode("manual");
                      setImportPreview([]);
                      setParsedRows([]);
                      setSheetHeaders([]);
                      setRawPasteData("");
                    }}
                    className={`font-serif text-[15px] font-bold transition-all relative pb-2 -mb-3.5 cursor-pointer ${
                      entryMode === "manual" 
                        ? "text-editorial-primary border-b-2 border-editorial-primary font-extrabold" 
                        : "text-stone-400 hover:text-stone-600"
                    }`}
                  >
                    {t("recordExpenditureTab")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEntryMode("bulk")}
                    className={`font-serif text-[15px] font-bold transition-all relative pb-2 -mb-3.5 cursor-pointer flex items-center gap-1.5 ${
                      entryMode === "bulk" 
                        ? "text-editorial-primary border-b-2 border-editorial-primary font-extrabold" 
                        : "text-stone-400 hover:text-stone-600"
                    }`}
                  >
                    {t("bulkImportTab")}
                    <span className="bg-emerald-100 text-emerald-800 text-[9px] px-1.5 py-0.5 rounded-full font-sans uppercase font-extrabold tracking-wider">{t("newBadge")}</span>
                  </button>
                </div>
                <span className="text-[10px] font-mono text-stone-400 font-semibold">{t("ledgerFormVersion")}</span>
              </div>

              {/* ----------------- MANUAL ENTRY MODE ----------------- */}
              {entryMode === "manual" && (
                <>
                  {/* Toggle new category input or general expense form */}
                  {showCustomCategoryInput ? (
                    <form onSubmit={handleAddNewCategorySubmit} className="bg-stone-50 p-4 border border-editorial-primary/15 rounded-xl space-y-4">
                      <div className="flex items-center gap-1.5 text-xs text-editorial-dark font-bold font-sans uppercase tracking-wider">
                        <PlusCircle className="w-4 h-4 text-editorial-primary" />
                        <span>{t("createCustomCategory")}</span>
                      </div>
                      <p className="text-xs text-stone-500 font-serif italic">
                        {t("customCatHelp")}
                      </p>
                      <div className="space-y-1.5">
                        <input
                          required
                          type="text"
                          placeholder={t("customCatPh")}
                          value={customCategoryName}
                          onChange={(e) => setCustomCategoryName(e.target.value)}
                          className="w-full text-xs font-mono bg-white border border-editorial-primary/15 rounded-lg p-3 text-editorial-dark focus:outline-none"
                        />
                      </div>
                      <div className="flex justify-end gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setShowCustomCategoryInput(false)}
                          className="px-3 py-2 rounded-lg border border-stone-200 text-stone-600 font-bold hover:bg-stone-100 transition cursor-pointer"
                        >
                          {t("cancel")}
                        </button>
                        <button
                          type="submit"
                          className="px-4 py-2 bg-editorial-primary hover:bg-editorial-dark text-white rounded-lg font-bold transition cursor-pointer"
                        >
                          {t("saveCategoryBtn")}
                        </button>
                      </div>
                    </form>
                  ) : null}

                  {showSubcategoryManager && !showCustomCategoryInput ? (
                    <div className="bg-stone-50 p-5 border border-editorial-primary/15 rounded-xl space-y-4 animate-fade-in text-editorial-dark mb-4">
                      <div className="flex justify-between items-center">
                        <div className="flex items-center gap-1.5 text-xs text-editorial-dark font-bold font-sans uppercase tracking-wider">
                          <Layers className="w-4 h-4 text-editorial-primary" />
                          <span>{t("manageSubcategoriesTitle")}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setShowSubcategoryManager(false)}
                          className="text-stone-400 hover:text-stone-600 transition"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      
                      <p className="text-xs text-stone-500 font-serif italic">
                        {t("manageSubcategoriesHelp")}
                      </p>

                      <div className="space-y-3">
                        {/* Parent Category selector within manager */}
                        <div className="space-y-1">
                          <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/70">{t("parentCategoryLabel")}</label>
                          <select
                            value={manageSubcatCategory}
                            onChange={(e) => setManageSubcatCategory(e.target.value)}
                            className="w-full text-xs font-mono bg-white border border-editorial-primary/10 rounded-lg p-2.5 text-editorial-dark focus:outline-none"
                          >
                            {allCategoriesList.map((catName) => (
                              <option key={catName} value={catName}>
                                {translateExpenseCategory(catName, language)}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* List of current subcategories */}
                        <div className="space-y-2">
                          <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/70">
                            {t("subcategoriesOfLabel", { cat: translateExpenseCategory(manageSubcatCategory, language) })}
                          </label>
                          
                          {allSubcategories.filter(s => s.categoryName.toLowerCase() === manageSubcatCategory.toLowerCase()).length === 0 ? (
                            <p className="text-xs text-stone-400 italic">{t("noSubcategoriesDefined")}</p>
                          ) : (
                            <div className="max-h-36 overflow-y-auto space-y-1 pr-1 border border-stone-200/60 rounded-lg p-2 bg-white/70">
                              {allSubcategories
                                .filter(s => s.categoryName.toLowerCase() === manageSubcatCategory.toLowerCase())
                                .map((sub) => {
                                  const isDefault = sub.id.startsWith("default-sub-");
                                  return (
                                    <div key={sub.id} className="flex justify-between items-center bg-stone-100/50 hover:bg-stone-100 rounded-md py-1 px-2.5 text-xs font-mono">
                                      <span>{sub.name}</span>
                                      {isDefault ? (
                                        <span className="text-[8px] font-sans font-bold text-stone-400 bg-stone-200/50 px-1.5 py-0.5 rounded uppercase">
                                          {t("defaultBadge")}
                                        </span>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => onDeleteSubcategory(sub.id)}
                                          className="text-red-500 hover:text-red-700 p-1 rounded-full transition cursor-pointer"
                                          title={t("deleteSubcatTooltip")}
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                        </div>

                        {/* Add subcategory input */}
                        <div className="pt-2 border-t border-stone-200 flex gap-2">
                          <input
                            type="text"
                            placeholder={t("addSubcatPlaceholder")}
                            value={newSubcategoryName}
                            onChange={(e) => setNewSubcategoryName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddSub();
                              }
                            }}
                            className="flex-1 text-xs font-mono bg-white border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleAddSub}
                            className="px-3 py-2 bg-editorial-primary hover:bg-editorial-dark text-white rounded-lg font-bold transition flex items-center gap-1 text-xs cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>{t("addBtn")}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}

                  {!showCustomCategoryInput && (
                    <form onSubmit={handleSubmitExpense} className="space-y-5" id="add-expense-form">
                      {/* Row 1: Date & Category */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        
                        {/* Date picker */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("expenseDateReq")}</label>
                          <div className="relative">
                            <Calendar className="absolute left-3 top-3 h-4 w-4 text-editorial-primary/40" />
                            <input
                              type="date"
                              required
                              value={date}
                              onChange={(e) => setDate(e.target.value)}
                              className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg pl-10 pr-3 py-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                            />
                          </div>
                        </div>

                        {/* Expense Category Dropdown */}
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap justify-between items-center gap-2">
                            <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("expenseCategoryReq")}</label>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setManageSubcatCategory(category);
                                  setShowSubcategoryManager(!showSubcategoryManager);
                                  setShowCustomCategoryInput(false);
                                }}
                                className="text-[10px] font-sans font-extrabold text-stone-500 hover:underline hover:text-stone-700 flex items-center gap-0.5 cursor-pointer"
                              >
                                <Layers className="w-3 h-3" />
                                <span>{t("manageSubsBtn")}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setShowCustomCategoryInput(true);
                                  setShowSubcategoryManager(false);
                                }}
                                className="text-[10px] font-sans font-extrabold text-editorial-primary hover:underline hover:text-editorial-dark flex items-center gap-0.5 cursor-pointer"
                              >
                                <PlusCircle className="w-3 h-3" />
                                <span>{t("customCategoryBtn")}</span>
                              </button>
                            </div>
                          </div>
                          <select
                            value={category}
                            onChange={(e) => setCategory(e.target.value)}
                            className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                          >
                            {allCategoriesList.map((catName) => (
                              <option key={catName} value={catName}>
                                {translateExpenseCategory(catName, language)}
                              </option>
                            ))}
                          </select>
                        </div>

                      </div>

                      {/* Row 2: Subcategory & Amount Spent */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        
                        {/* Subcategory Selection */}
                        <div className="space-y-1.5">
                          <div className="flex justify-between items-center gap-2">
                            <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("subcategoryReq")}</label>
                            <button
                              type="button"
                              onClick={() => setFormSubcatSort(prev => prev === "asc" ? "desc" : "asc")}
                              className="text-[8px] font-sans font-extrabold text-editorial-primary hover:text-editorial-dark hover:underline flex items-center gap-1 bg-stone-100 px-2 py-0.5 rounded-md border border-stone-200 cursor-pointer"
                              title={t("sortAlphabetical")}
                            >
                              <span>{t("sortLabel")} {formSubcatSort === "asc" ? "A → Z" : "Z → A"}</span>
                            </button>
                          </div>
                          {filteredSubcategories.length > 0 ? (
                            <select
                              value={subcategory}
                              required
                              onChange={(e) => setSubcategory(e.target.value)}
                              className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                            >
                              <option value="">{t("chooseSubcategoryOpt")}</option>
                              {filteredSubcategories.map((sub) => (
                                <option key={sub.id} value={sub.name}>
                                  {sub.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <div className="p-3 bg-red-50 text-[11px] text-red-700 rounded-lg border border-red-200/60 font-sans">
                              ⚠️ {t("noSubcatWarning")}
                            </div>
                          )}
                        </div>

                        {/* Amount field */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("amountSpentReq")}</label>
                          <div className="relative">
                            <span className="absolute left-3.5 top-3.5 text-xs text-editorial-primary/50 font-bold">₹</span>
                            <input
                              required
                              type="text"
                              inputMode="decimal"
                              placeholder="e.g. 5000"
                              value={amount}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                  setAmount(val);
                                }
                              }}
                              className="w-full text-xs font-mono font-bold bg-editorial-bg border border-editorial-primary/10 rounded-lg pl-8 pr-3 py-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                            />
                          </div>
                        </div>

                      </div>

                      {/* Row 3: Payment Mode & Paid To (Vendor / Person) */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        
                        {/* Payment mode select dropdown */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("paymentModeReq")}</label>
                          <select
                            value={paymentMode}
                            onChange={(e) => setPaymentMode(e.target.value)}
                            className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                          >
                            <option value="Cash">{translatePaymentMode("Cash", language)}</option>
                            <option value="UPI">{translatePaymentMode("UPI", language)} (PhonePe, GPay, Paytm)</option>
                            <option value="Bank transfer">{translatePaymentMode("Bank transfer", language)} (NEFT, IMPS)</option>
                            <option value="Other">{translatePaymentMode("Other", language)}</option>
                          </select>
                        </div>

                        {/* Paid To (vendor Name) */}
                        <div className="space-y-1.5">
                          <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("paidToVendorPerson")}</label>
                          <div className="relative">
                            <User className="absolute left-3 top-3 h-4 w-4 text-editorial-primary/40" />
                            <input
                              type="text"
                              list="payees-datalist"
                              placeholder={t("paidToPh")}
                              value={paidTo}
                              onChange={(e) => setPaidTo(e.target.value)}
                              className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg pl-10 pr-3 py-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                            />
                          </div>
                        </div>

                      </div>

                      {/* Row 4: Description */}
                      <div className="space-y-1.5">
                        <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("descriptionLedgerNotes")}</label>
                        <textarea
                          placeholder={t("expDescPh")}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          rows={3}
                          className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white resize-y"
                        />
                      </div>

                      <div className="pt-2">
                        <button
                          type="submit"
                          className="w-full bg-editorial-primary hover:bg-editorial-dark text-white font-bold text-xs uppercase tracking-widest py-3.5 rounded-full transition flex items-center justify-center gap-2 cursor-pointer shadow-sm hover:shadow-md font-sans"
                        >
                          <Plus className="w-4 h-4" />
                          {t("addExpenseEntryBtn")}
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}

              {/* ----------------- BULK IMPORT MODE ----------------- */}
              {entryMode === "bulk" && (
                <div className="space-y-6">
                  {/* Help guideline boxes */}
                  <div className="p-4 bg-stone-50 rounded-xl border border-stone-200 text-xs font-sans text-stone-605 leading-relaxed space-y-2">
                    <p className="font-extrabold text-stone-700 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4 text-emerald-650" />
                      {t("spreadsheetGuidelinesTitle")}
                    </p>
                    <p>
                      {t("spreadsheetGuidelinesDesc")}
                    </p>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2 font-mono text-[10px] pl-2 text-stone-550">
                      <li className="flex items-center gap-1">⏱️ <strong>{t("date")}</strong> (YYYY-MM-DD / DD-MM-YYYY)</li>
                      <li className="flex items-center gap-1">🏷️ <strong>{t("category")}</strong></li>
                      <li className="flex items-center gap-1">💸 <strong>{t("amount")}</strong></li>
                      <li className="flex items-center gap-1">📝 <strong>{t("description")}</strong></li>
                      <li className="flex items-center gap-1">💳 <strong>{t("thMode")}</strong> (Cash, UPI, Bank transfer)</li>
                      <li className="flex items-center gap-1">👤 <strong>{t("thPaidTo")}</strong></li>
                    </ul>
                  </div>

                  {/* Drag-and-upload plus Paste Split row */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Drag & drop upload box */}
                    <div
                      onDragOver={handleDragOver}
                      onDragLeave={handleDragLeave}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all flex flex-col items-center justify-center min-h-[140px] ${
                        isDragging
                          ? "border-emerald-600 bg-emerald-50/40"
                          : "border-stone-200 hover:border-editorial-primary hover:bg-stone-50/50"
                      }`}
                    >
                      <input
                        type="file"
                        ref={fileInputRef}
                        className="hidden"
                        accept=".xlsx,.xls,.csv,.txt,.tsv"
                        onChange={handleFileUpload}
                      />
                      <Upload className="w-8 h-8 text-stone-400 mb-2" />
                      <p className="text-xs font-sans font-extrabold text-stone-800">
                        {t("dragDropSheetHere")}
                      </p>
                      <p className="text-[10px] text-stone-400 mt-1">
                        {t("orBrowseSheet")}
                      </p>
                    </div>

                    {/* Copy and paste direct cells */}
                    <div className="space-y-1">
                      <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-stone-500">
                        {t("orPasteTableDirectly")}
                      </label>
                      <textarea
                        rows={5}
                        placeholder={t("pasteCellsPh")}
                        value={rawPasteData}
                        onChange={handlePasteChange}
                        className="w-full text-[11px] font-mono p-3 bg-stone-50 border border-stone-200 rounded-xl focus:bg-white focus:outline-none leading-relaxed"
                      />
                    </div>
                  </div>

                  {/* Error display if is invalid */}
                  {importError && (
                    <div className="p-3 bg-rose-50 text-rose-800 border-2 border-rose-100 rounded-xl flex items-center gap-2 text-xs font-sans font-semibold">
                      <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                      <span>{importError}</span>
                    </div>
                  )}

                  {/* Manual column indices overrides (Only if headers found) */}
                  {sheetHeaders.length > 0 && (
                    <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] uppercase font-bold tracking-widest text-[#5C6E5C] font-sans">
                          ⚙️ {t("configureColumnMapping")}
                        </span>
                        <span className="text-[10px] text-stone-400 italic">
                          {t("columnMappingHint")}
                        </span>
                      </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
                          {[
                            { key: "date", label: `${t("date")} *` },
                            { key: "category", label: t("categoryReq") },
                            { key: "subcategory", label: t("subcategoryReq") },
                            { key: "description", label: t("description") },
                            { key: "amount", label: t("amountReq") },
                            { key: "paymentMode", label: t("thMode") },
                            { key: "paidTo", label: t("paidToLabel") }
                          ].map(field => (
                          <div key={field.key} className="space-y-1">
                            <span className="block text-[9px] uppercase tracking-wider text-stone-500 font-bold font-sans">
                              {field.label}
                            </span>
                            <select
                              value={columnMappings[field.key]}
                              onChange={(e) => handleManualMappingChange(field.key, Number(e.target.value))}
                              className="w-full p-2 text-[10px] font-mono bg-white border border-stone-200 rounded-lg outline-none font-semibold text-editorial-dark"
                            >
                              <option value="-1">{t("unmappedOpt")}</option>
                              {sheetHeaders.map((header, idx) => (
                                <option key={idx} value={idx}>
                                  {t("colPrefix", { num: idx + 1 })} {header.length > 20 ? header.substring(0,18) + ".." : header}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Import preview list of records */}
                  {importPreview.length > 0 && (
                    <div className="space-y-4 animate-fadeIn">
                      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-light pb-2">
                        <span className="text-xs uppercase font-serif tracking-widest font-extrabold text-editorial-primary">
                          🔍 {t("preparedImportPreview", { count: importPreview.length })}
                        </span>
                        
                        {/* Quick Action Payment Mode Batch Overrides */}
                        <div className="flex items-center gap-1.5 text-xs text-stone-600">
                          <label className="text-[10px] uppercase tracking-wider font-sans font-bold">{t("setAllPaymentsTo")}</label>
                          <select
                            onChange={(e) => {
                              if (e.target.value) handleSetAllPaymentModes(e.target.value);
                            }}
                            className="p-1 text-[11px] font-semibold bg-stone-100 border border-stone-200 rounded-md outline-none"
                            defaultValue=""
                          >
                            <option value="" disabled>{t("chooseOverrideOpt")}</option>
                            <option value="Cash">{translatePaymentMode("Cash", language)}</option>
                            <option value="UPI">{translatePaymentMode("UPI", language)}</option>
                            <option value="Bank transfer">{translatePaymentMode("Bank transfer", language)}</option>
                            <option value="Other">{translatePaymentMode("Other", language)}</option>
                          </select>
                        </div>
                      </div>

                      {/* Preview Rows Table list */}
                      <div className="overflow-x-auto max-h-[280px] border border-stone-200 rounded-xl shadow-inner">
                        <table className="w-full text-left border-collapse text-[11px] font-sans">
                          <thead>
                            <tr className="bg-stone-50 text-stone-500 border-b border-stone-200 font-extrabold text-[9px] uppercase tracking-wider">
                              <th className="py-2.5 px-3">#</th>
                              <th className="py-2.5 px-3">{t("date")}</th>
                              <th className="py-2.5 px-3">{t("thCategoryClassification")}</th>
                              <th className="py-2.5 px-3">{t("thSubcategory")}</th>
                              <th className="py-2.5 px-3">{t("thLedgerDetails")}</th>
                              <th className="py-2.5 px-3">{t("thReceiptPaidTo")}</th>
                              <th className="py-2.5 px-3">{t("thMode")}</th>
                              <th className="py-2.5 px-3 text-right">{t("thAmountOutflow")}</th>
                              <th className="py-2.5 px-3 text-center">{t("delete")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {importPreview.map((item, idx) => {
                              const isUnidentifiedCategory = !allCategoriesList.some(
                                c => c.toLowerCase() === item.category.toLowerCase()
                              );
                              const isAmountInvalid = isNaN(item.amount) || item.amount <= 0;

                              return (
                                <tr key={idx} className="border-b border-stone-100 hover:bg-stone-50/55 transition-colors">
                                  <td className="py-2 px-3 text-stone-400 font-mono text-[9px]">
                                    {idx + 1}
                                  </td>
                                  <td className="py-2 px-3 font-mono">
                                    {item.date}
                                  </td>
                                  <td className="py-2 px-3 font-medium">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span>{translateExpenseCategory(item.category, language)}</span>
                                      {isUnidentifiedCategory && item.category.trim() !== "" && (
                                        <span className="bg-amber-50 text-amber-800 border border-amber-200 text-[8px] font-extrabold uppercase px-1 py-0.5 rounded-sm shrink-0">
                                          {t("newCatBadge")}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3">
                                    <span className="inline-flex items-center text-[9px] font-semibold text-stone-600 bg-stone-100 px-1.5 py-0.5 rounded uppercase border border-stone-200">
                                      {item.subcategory || "General"}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-stone-605 max-w-[150px] truncate" title={item.description}>
                                    {item.description || <span className="text-stone-300 italic font-serif">{t("noNotesLabel")}</span>}
                                  </td>
                                  <td className="py-2 px-3 text-stone-550 max-w-[110px] truncate" title={item.paidTo}>
                                    {item.paidTo || <span className="text-stone-300 italic font-serif">--</span>}
                                  </td>
                                  <td className="py-2 px-3">
                                    <span className="font-mono bg-stone-100/70 border border-stone-200/50 px-1.5 py-0.5 rounded text-[9px] font-bold">
                                      {translatePaymentMode(item.paymentMode, language)}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-right font-mono font-bold">
                                    <span className={isAmountInvalid ? "text-rose-600 bg-rose-50 px-1 py-0.5 rounded" : "text-editorial-dark"}>
                                      ₹{item.amount.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
                                    </span>
                                  </td>
                                  <td className="py-2 px-3 text-center">
                                    <button
                                      type="button"
                                      onClick={() => handleDeletePreviewRow(idx)}
                                      className="p-1 rounded hover:bg-rose-50 text-stone-400 hover:text-rose-600 transition cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Cumulative visual indicators */}
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 p-4 bg-stone-50 border border-stone-200 rounded-xl">
                        <div className="flex flex-wrap items-center gap-4 text-xs font-serif italic text-stone-600">
                          <p>
                            {t("importSummaryCount", { count: importPreview.length })}
                          </p>
                          <p>
                            {t("totalOutflowLabel")} <strong className="font-sans text-editorial-dark font-extrabold">
                              {formatRupees(importPreview.reduce((acc, current) => acc + (current.amount || 0), 0))}
                            </strong>
                          </p>
                        </div>

                        <div className="flex items-center gap-2 w-full sm:w-auto">
                          <button
                            type="button"
                            onClick={() => {
                              setImportPreview([]);
                              setParsedRows([]);
                              setSheetHeaders([]);
                              setRawPasteData("");
                              setEntryMode("manual");
                            }}
                            className="px-4 py-2 text-xs border border-stone-300 text-stone-600 font-extrabold hover:bg-stone-100 rounded-full transition cursor-pointer font-sans"
                          >
                            {t("resetUploadBtn")}
                          </button>
                          
                          <button
                            type="button"
                            disabled={isImportingProgress || importPreview.length === 0}
                            onClick={handleConfirmBulkImport}
                            className="px-6 py-2 bg-editorial-primary text-white font-extrabold text-xs uppercase tracking-wider rounded-full transition hover:bg-editorial-dark cursor-pointer shadow-sm hover:shadow-md flex items-center justify-center gap-1.5 flex-1 sm:flex-none"
                          >
                            {isImportingProgress ? (
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Check className="w-3.5 h-3.5" />
                            )}
                            {t("importLiveToLedgerBtn")}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Budget Consumed Statistics & Visual Chart */}
        <div className="space-y-6">
          <div className="bg-white border border-editorial-primary/10 rounded-2xl p-6 shadow-xs relative overflow-hidden flex flex-col h-full min-h-[380px]">
            <div className="absolute top-0 right-0 p-4 opacity-5">
              <Banknote className="w-16 h-16 text-editorial-primary" />
            </div>
            
            <div className="space-y-1">
              <h3 className="text-sm font-sans font-extrabold uppercase text-stone-500 tracking-wider">{t("budgetAllocationTitle")}</h3>
              <p className="text-xs text-stone-400 font-serif italic border-b border-light pb-2">{t("budgetAllocationSub")}</p>
            </div>

            {/* Total Filtered summation display (Operational Expenses only) */}
            <div className="mt-4 bg-stone-50 border border-editorial-primary/5 p-4 rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="block text-[8px] uppercase tracking-wider text-stone-400 font-serif">{t("operationalFilteredTotal")}</span>
                <span className="font-sans font-extrabold text-editorial-dark text-lg">{formatRupees(totalFilteredSum)}</span>
                {linkedPurchaseExpenseCount > 0 && (
                  <span className="block text-[9px] font-sans text-amber-700 mt-0.5">
                    {t("excludesLinkedPurchasesNote", { count: linkedPurchaseExpenseCount })}
                  </span>
                )}
              </div>
              <span className="text-[9px] font-mono text-stone-400 uppercase tracking-widest font-semibold bg-white px-2 py-1 border border-stone-200 rounded-md shadow-xs shrink-0">
                {t("opsRecordsCount", { count: filteredOperationalExpenses.length })}
              </span>
            </div>

            {/* Simple Visual horizontal list progress bar charts */}
            <div className="mt-5 space-y-4 flex-1">
              {categoryChartData.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full py-12 text-center text-stone-400 font-serif italic text-xs">
                  <p>{t("noRecordsFitFilters")}</p>
                  <p className="text-[10px] text-stone-300 mt-1">{t("adjustFiltersHint")}</p>
                </div>
              ) : (
                categoryChartData.slice(0, 7).map((cat, idx) => (
                  <div key={idx} className="space-y-1.5 text-editorial-dark border-b border-stone-100/40 pb-2 last:border-0 last:pb-0">
                    <button
                      type="button"
                      onClick={() => toggleCategoryExpand(cat.name)}
                      className="w-full text-left focus:outline-none"
                    >
                      <div className="flex justify-between items-center text-xs hover:opacity-80 transition-opacity gap-2">
                        <span className="font-sans font-bold text-[11px] text-stone-700 truncate max-w-[170px] flex items-center gap-1 cursor-pointer">
                          <span className="inline-block text-[8px] font-mono text-stone-400 font-extrabold w-3 text-center">
                            {expandedCategories.has(cat.name) ? "▼" : "▶"}
                          </span>
                          <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: `hsl(140, 15%, ${40 + (idx * 6)}%)` }} />
                          <span className="truncate">{translateExpenseCategory(cat.name, language)}</span>
                        </span>
                        <span className="font-mono text-stone-500 text-[10px] cursor-pointer shrink-0">
                          <strong>{formatRupees(cat.value)}</strong> ({cat.percentage.toFixed(0)}%)
                        </span>
                      </div>
                    </button>
                    {/* Visual flat bar container */}
                    <div className="h-2 w-full bg-stone-100 rounded-full overflow-hidden cursor-pointer" onClick={() => toggleCategoryExpand(cat.name)}>
                      <div 
                        className="h-full rounded-full transition-all duration-500" 
                        style={{ 
                          width: `${cat.percentage}%`,
                          backgroundColor: `hsl(140, 15%, ${35 + (idx * 6)}%)`
                        }}
                      />
                    </div>

                    {/* Expandable subcategory breakdown list */}
                    {expandedCategories.has(cat.name) && (
                      <div className="pl-4 pr-1 py-1.5 mt-1 border-l-2 border-stone-200 bg-stone-50/50 rounded-r-lg space-y-2 text-[10px] animate-fade-in">
                        <div className="flex flex-wrap justify-between items-center gap-1 bg-stone-100/40 p-1.5 rounded-md mb-1 border border-stone-200/50">
                          <span className="block font-sans text-[8px] uppercase tracking-wider text-stone-400 font-bold">{t("subcategoryBreakdownHeading")}</span>
                          <div className="flex items-center gap-1 text-[8.5px] text-stone-500 font-sans">
                            <span>{t("sortLabel")}</span>
                            <select
                              value={subcatSortKind}
                              onChange={(e) => setSubcatSortKind(e.target.value as any)}
                              className="bg-transparent border-0 font-semibold text-editorial-primary outline-none focus:ring-0 uppercase cursor-pointer text-[8px]"
                            >
                              <option value="value-desc">{t("sortHighestFirst")}</option>
                              <option value="value-asc">{t("sortLowestFirst")}</option>
                              <option value="name-asc">{t("sortAlphabetical")}</option>
                            </select>
                          </div>
                        </div>
                        {(!subcategoryBreakdowns[cat.name] || subcategoryBreakdowns[cat.name].length === 0) ? (
                          <span className="text-stone-400 italic block">{t("noSubcatRecordsFound")}</span>
                        ) : (
                          subcategoryBreakdowns[cat.name].map((subBreakdown, subIdx) => (
                            <div key={subIdx} className="space-y-1">
                              <div className="flex justify-between items-center font-mono">
                                <span className="text-stone-600 font-bold max-w-[140px] truncate">{subBreakdown.name}</span>
                                <span className="text-stone-500 font-medium">
                                  {formatRupees(subBreakdown.value)} ({subBreakdown.percentage.toFixed(0)}%)
                                </span>
                              </div>
                              <div className="h-1 w-full bg-stone-200/60 rounded-full overflow-hidden">
                                <div 
                                  className="h-full bg-editorial-primary/70 rounded-full transition-all duration-500"
                                  style={{ width: `${subBreakdown.percentage}%` }}
                                />
                              </div>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {categoryChartData.length > 7 && (
              <p className="text-[9px] font-sans uppercase tracking-[0.12em] text-center text-stone-400 italic mt-3 pt-2 border-t border-stone-100">
                {t("moreSpentTypesHidden", { count: categoryChartData.length - 7 })}
              </p>
            )}
          </div>
        </div>

      </div>

      {/* 4. EXPENSE ENTRIES LIST & SEARCH + FILTER VIEW PANEL */}
      <div className="bg-white border border-editorial-primary/10 rounded-2xl shadow-sm overflow-hidden" id="expenses-ledger-list">
        
        {/* Top filter section */}
        <div className="p-5 md:p-6 bg-stone-50/60 border-b border-light flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
          
          <div className="flex flex-wrap items-center gap-3">
            {/* Search inputs */}
            <div className="relative min-w-[200px] md:min-w-[260px] flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-editorial-primary/40" />
              <input
                type="text"
                placeholder={t("searchDescOrRecipient")}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs font-mono bg-white border border-editorial-primary/10 rounded-lg pl-9 pr-3 py-2.5 focus:outline-none"
              />
            </div>

            {/* Category dropdown filters */}
            <div className="flex items-center gap-2">
              <Tag className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="text-xs font-mono bg-white border border-editorial-primary/10 rounded-lg p-2.5 outline-none font-semibold text-editorial-dark"
              >
                <option value="All">{t("allCategoriesOpt")}</option>
                {allCategoriesList.map(name => (
                  <option key={name} value={name}>{translateExpenseCategory(name, language)}</option>
                ))}
              </select>
            </div>

            {/* Subcategory dropdown filter */}
            <div className="flex items-center gap-2">
              <Layers className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <select
                value={filterSubcategory}
                onChange={(e) => setFilterSubcategory(e.target.value)}
                className="text-xs font-mono bg-white border border-editorial-primary/10 rounded-lg p-2.5 outline-none font-semibold text-editorial-dark"
              >
                <option value="All">{t("allSubcategoriesOpt")}</option>
                {uniqueSubcategoriesForFilter.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>

            {/* Paid To / Person dropdown filter */}
            <div className="flex items-center gap-2">
              <User className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <select
                value={filterPaidTo}
                onChange={(e) => setFilterPaidTo(e.target.value)}
                className="text-xs font-mono bg-white border border-editorial-primary/10 rounded-lg p-2.5 outline-none font-semibold text-editorial-dark"
              >
                <option value="All">{t("allPaidToOpt")}</option>
                {uniquePaidToNames.map(name => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </div>

            {/* Mode dropdown filter */}
            <div className="flex items-center gap-2">
              <CreditCard className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <select
                value={filterPaymentMode}
                onChange={(e) => setFilterPaymentMode(e.target.value)}
                className="text-xs font-mono bg-white border border-editorial-primary/10 rounded-lg p-2.5 outline-none font-semibold text-editorial-dark"
              >
                <option value="All">{t("allModesOpt")}</option>
                <option value="Cash">{translatePaymentMode("Cash", language)}</option>
                <option value="UPI">{translatePaymentMode("UPI", language)}</option>
                <option value="Bank transfer">{translatePaymentMode("Bank transfer", language)}</option>
                <option value="Other">{translatePaymentMode("Other", language)}</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 lg:justify-end">
            {/* Timeframe choices */}
            <div className="inline-flex flex-wrap rounded-lg border border-editorial-primary/10 bg-white p-1 gap-1">
              {[
                { id: "all", label: t("tfAll") },
                { id: "today", label: t("tfToday") },
                { id: "week", label: t("tfWeekly") },
                { id: "month", label: t("tfMonthly") },
                { id: "year", label: t("tfYearly") },
                { id: "custom", label: t("tfCustom") }
              ].map((time) => (
                <button
                  key={time.id}
                  type="button"
                  onClick={() => setFilterTimeframe(time.id as any)}
                  className={`text-[10px] font-sans font-bold uppercase px-3 py-1.5 rounded-md transition-colors cursor-pointer ${
                    filterTimeframe === time.id
                      ? "bg-editorial-primary text-white"
                      : "text-stone-500 hover:bg-stone-100"
                  }`}
                >
                  {time.label}
                </button>
              ))}
            </div>
          </div>

        </div>

        {/* Custom date range selectors if Custom selected */}
        {filterTimeframe === "custom" && (
          <div className="p-4 bg-stone-100 border-b border-light flex flex-wrap items-center gap-4 text-xs font-sans text-stone-600 animate-fadeIn">
            <div className="flex items-center gap-2">
              <span>{t("startDateLabel")}</span>
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="bg-white border border-stone-200 rounded p-1.5 text-xs font-mono focus:outline-none"
              />
            </div>
            <div className="flex items-center gap-2">
              <span>{t("endDateLabel")}</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="bg-white border border-stone-200 rounded p-1.5 text-xs font-mono focus:outline-none"
              />
            </div>
            {(customStartDate || customEndDate) && (
              <button
                type="button"
                onClick={() => {
                  setCustomStartDate("");
                  setCustomEndDate("");
                }}
                className="text-[10px] uppercase font-bold text-red-600 hover:underline hover:text-red-800 flex items-center gap-0.5 cursor-pointer ml-auto"
              >
                {t("clearRangeBtn")}
              </button>
            )}
          </div>
        )}

        {/* Grid-based list or spreadsheet view of the database ledger lines */}
        <div className="overflow-x-auto touch-scroll">
          <table className="w-full min-w-[720px] text-left border-collapse text-editorial-dark" id="expenses-table">
            <thead>
              <tr className="border-b border-editorial-primary/10 bg-stone-50/40 text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/70">
                <th className="py-4 px-6">{t("thExpenseDate")}</th>
                <th className="py-4 px-6">{t("thCategoryClassification")}</th>
                <th className="py-4 px-6">{t("thSubcategory")}</th>
                <th className="py-4 px-6">{t("thLedgerDetails")}</th>
                <th className="py-4 px-6">{t("thPaidTo")}</th>
                <th className="py-4 px-6">{t("thMode")}</th>
                <th className="py-4 px-6 text-right">{t("thAmountOutflow")}</th>
                <th className="py-4 px-6 text-center">{t("actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-editorial-primary/5 text-xs">
              {filteredExpenses.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-stone-400 italic font-serif">
                    {t("noExpensesMatchingParams")}
                  </td>
                </tr>
              ) : (
                filteredExpenses.map((exp) => {
                  const isLinkedPurchase = isLinkedPurchaseExpense(exp);
                  const isConfirmingDelete = pendingDeleteId === exp.id;
                  return (
                    <tr 
                      key={exp.id} 
                      className={`hover:bg-editorial-primary/[0.01] transition-all ${
                        isLinkedPurchase ? "bg-amber-50/30" : ""
                      }`}
                    >
                      {/* Date */}
                      <td className="py-4 px-6 font-mono text-[11px] shrink-0 whitespace-nowrap">
                        {exp.date}
                      </td>

                      {/* Category */}
                      <td className="py-4 px-6 shrink-0 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-sans font-bold uppercase tracking-wider bg-editorial-accent/10 text-editorial-primary border border-editorial-accent/15">
                            {translateExpenseCategory(exp.category, language)}
                          </span>
                          {isLinkedPurchase && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-sans font-bold uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-200">
                              <Lock className="w-2.5 h-2.5" />
                              {t("linkedStockPurchaseBadge")}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Subcategory */}
                      <td className="py-4 px-6 shrink-0 whitespace-nowrap">
                        {exp.subcategory ? (
                          <span className="inline-flex items-center text-[9px] font-sans font-bold text-stone-700 bg-stone-100 px-2 py-0.5 rounded uppercase border border-stone-200">
                            {exp.subcategory}
                          </span>
                        ) : (
                          <span className="text-stone-300 italic font-serif text-[10px]">--</span>
                        )}
                      </td>

                      {/* Details Description */}
                      <td className="py-4 px-6 font-serif italic text-stone-600">
                        {exp.description || <span className="text-stone-300 font-sans not-italic text-[10px] uppercase">{t("noNotesAdded")}</span>}
                      </td>

                      {/* Recipient */}
                      <td className="py-4 px-6 font-sans font-semibold text-stone-700">
                        {exp.paidTo || <span className="text-stone-300 font-sans font-normal text-[10px] uppercase">&bull;&bull;&bull;</span>}
                      </td>

                      {/* Mode tag */}
                      <td className="py-4 px-6">
                        <span className={`inline-flex items-center text-[10px] font-mono font-bold uppercase tracking-wider ${
                          exp.paymentMode === "Cash" ? "text-emerald-700 font-extrabold" :
                          exp.paymentMode === "UPI" ? "text-violet-700" :
                          exp.paymentMode === "Bank transfer" ? "text-blue-700" : "text-stone-600"
                        }`}>
                          {translatePaymentMode(exp.paymentMode, language)}
                        </span>
                      </td>

                      {/* Amount */}
                      <td className="py-4 px-6 text-right font-sans font-extrabold text-[13px] text-editorial-dark whitespace-nowrap">
                        {formatRupees(exp.amount)}
                      </td>

                      {/* Edit Delete trigger buttons (locked for linked purchase entries) */}
                      <td className="py-4 px-6 text-center">
                        {isLinkedPurchase ? (
                          <span
                            className="inline-flex items-center gap-1 text-[9px] font-sans font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-1 rounded"
                            title={t("editInPurchasesTooltip")}
                          >
                            <Lock className="w-3 h-3" />
                            {t("editInPurchasesBadge")}
                          </span>
                        ) : isConfirmingDelete ? (
                          <div className="inline-flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const res = onDeleteExpense(exp.id);
                                setPendingDeleteId(null);
                                if (res && !res.ok) {
                                  setActionBanner({
                                    type: "error",
                                    text: res.error || t("errCouldNotDeleteExp"),
                                  });
                                } else {
                                  setActionBanner({
                                    type: "success",
                                    text: t("msgExpenseDeleted"),
                                  });
                                }
                              }}
                              className="px-2 py-1 rounded bg-red-600 text-white text-[9px] font-bold uppercase cursor-pointer"
                            >
                              {t("confirm")}
                            </button>
                            <button
                              type="button"
                              onClick={() => setPendingDeleteId(null)}
                              className="px-2 py-1 rounded border border-stone-200 bg-white text-stone-600 text-[9px] font-bold uppercase cursor-pointer"
                            >
                              {t("no")}
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setActionBanner(null);
                                setEditingExpense(exp);
                              }}
                              disabled={isReadOnly}
                              className="p-1 px-1.5 rounded border border-stone-200 bg-stone-50 hover:bg-stone-100 hover:border-editorial-primary text-stone-600 hover:text-editorial-primary transition cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
                              title={t("modifyLedgerItemTooltip")}
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {canDeleteExpense && (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteId(exp.id)}
                                disabled={isReadOnly}
                                className="p-1 px-1.5 rounded border border-stone-200 bg-stone-50 hover:bg-red-50 hover:border-red-500 text-stone-600 hover:text-red-700 transition cursor-pointer disabled:opacity-30 disabled:pointer-events-none"
                                title={t("eraseEntryTooltip")}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        
        {/* Foot table details count */}
        <div className="p-4 bg-stone-50 border-t border-light text-[10px] font-mono text-stone-400 font-semibold uppercase flex flex-wrap justify-between gap-2">
          <span>{t("activeSessionDataStream")}</span>
          <span>{t("filteredCountFooter", { count: filteredExpenses.length })}</span>
        </div>

      </div>

      {/* 5. MODAL WINDOW: EDIT RECORD FORM */}
      {editingExpense && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-editorial-dark/60 backdrop-blur-xs select-none">
          <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto touch-scroll bg-white border border-editorial-primary/15 rounded-t-3xl sm:rounded-3xl p-5 sm:p-8 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-8 shadow-xl text-editorial-dark">
            
            <div className="flex justify-between items-center border-b border-stone-100 pb-3 mb-5">
              <div className="flex items-center gap-2">
                <Edit3 className="w-4 h-4 text-editorial-primary animate-pulse" />
                <h3 className="text-lg font-serif font-bold">
                  {t("editExpenseLineTitle")}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="p-1.5 rounded-full hover:bg-stone-100 text-stone-400 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUpdateSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* Date */}
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("expenseDateReq")}</label>
                  <input
                    type="date"
                    required
                    value={editingExpense.date}
                    onChange={(e) => setEditingExpense({ ...editingExpense, date: e.target.value })}
                    className="w-full text-xs font-mono bg-stone-50 border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:outline-none focus:bg-white"
                  />
                </div>

                {/* Category select */}
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("categoryReq")}</label>
                  <select
                    value={editingExpense.category}
                    onChange={(e) => {
                      const newCat = e.target.value;
                      setEditingExpense({
                        ...editingExpense,
                        category: newCat,
                        subcategory: ""
                      });
                    }}
                    className="w-full text-xs font-mono bg-stone-50 border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:outline-none"
                  >
                    {allCategoriesList.map((name) => (
                      <option key={name} value={name}>{translateExpenseCategory(name, language)}</option>
                    ))}
                  </select>
                </div>

              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* Subcategory */}
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("subcategoryReq")}</label>
                  {editingCategorySubcategories.length > 0 ? (
                    <select
                      value={editingExpense.subcategory || ""}
                      required
                      onChange={(e) => setEditingExpense({ ...editingExpense, subcategory: e.target.value })}
                      className="w-full text-xs font-mono bg-stone-50 border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:outline-none focus:bg-white"
                    >
                      <option value="">{t("chooseSubcategoryOpt")}</option>
                      {editingCategorySubcategories.map((sub) => (
                        <option key={sub.id} value={sub.name}>{sub.name}</option>
                      ))}
                    </select>
                  ) : (
                    <div className="p-2 bg-red-50 text-[10px] text-red-700 rounded-lg border border-red-200/60 font-sans">
                      ⚠️ {t("noSubcatWarning")}
                    </div>
                  )}
                </div>

                {/* Amount */}
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("amountReq")}</label>
                  <input
                    required
                    type="text"
                    inputMode="decimal"
                    value={editingExpense.amount}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setEditingExpense({ ...editingExpense, amount: val as any });
                      }
                    }}
                    className="w-full text-xs font-mono font-bold bg-stone-50 border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:outline-none focus:bg-white"
                  />
                </div>

              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* Payment Mode */}
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("paymentModeReq")}</label>
                  <select
                    value={editingExpense.paymentMode}
                    onChange={(e) => setEditingExpense({ ...editingExpense, paymentMode: e.target.value })}
                    className="w-full text-xs font-mono bg-stone-50 border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:outline-none focus:bg-white"
                  >
                    <option value="Cash">{translatePaymentMode("Cash", language)}</option>
                    <option value="UPI">{translatePaymentMode("UPI", language)}</option>
                    <option value="Bank transfer">{translatePaymentMode("Bank transfer", language)}</option>
                    <option value="Other">{translatePaymentMode("Other", language)}</option>
                  </select>
                </div>

                {/* Paid To */}
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("paidToLabel")}</label>
                  <input
                    type="text"
                    list="payees-datalist"
                    value={editingExpense.paidTo}
                    onChange={(e) => setEditingExpense({ ...editingExpense, paidTo: e.target.value })}
                    className="w-full text-xs font-mono bg-stone-50 border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:outline-none focus:bg-white"
                  />
                </div>

              </div>

              {/* Description */}
              <div className="space-y-1">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("descriptionDetailsLabel")}</label>
                <textarea
                  value={editingExpense.description}
                  onChange={(e) => setEditingExpense({ ...editingExpense, description: e.target.value })}
                  rows={3}
                  className="w-full text-xs font-mono bg-stone-50 border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:outline-none focus:bg-white resize-y"
                />
              </div>

               <div className="mt-6 flex gap-3 pt-3 border-t border-stone-100">
                <button
                  type="button"
                  onClick={() => setEditingExpense(null)}
                  className="flex-1 py-3 text-[10px] uppercase tracking-wider font-sans font-bold rounded-xl border border-stone-200 bg-stone-150 hover:bg-stone-200 text-stone-700 transition cursor-pointer"
                >
                  {t("cancel")}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 text-[10px] uppercase tracking-wider font-sans font-bold rounded-xl bg-editorial-primary hover:bg-editorial-dark text-white transition cursor-pointer shadow-xs"
                >
                  {t("saveModificationsBtn")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Dynamic datalist for payee/person autocomplete suggestion */}
      <datalist id="payees-datalist">
        {uniquePaidToNames.map(name => (
          <option key={name} value={name} />
        ))}
      </datalist>

    </div>
  );
}
