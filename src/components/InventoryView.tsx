import React, { useState, useRef, useMemo } from "react";
import {
  InventoryItem,
  StockAdjustmentRecord,
  StockAdjustmentType,
  InventoryOperationResult,
} from "../types";
import {
  Leaf,
  Plus,
  Sparkles,
  AlertTriangle,
  FileSpreadsheet,
  Search,
  Check,
  Upload,
  Edit2,
  Trash2,
  Calendar,
  Download,
  Percent,
  SlidersHorizontal,
  History,
  X,
} from "lucide-react";
import { PLANT_PEAK_SEASONS } from "../sampleData";
import { useLanguage, translateAdjustmentType } from "../lib/LanguageContext";

interface InventoryViewProps {
  inventory: InventoryItem[];
  stockAdjustments?: StockAdjustmentRecord[];
  onAddPlant: (item: Omit<InventoryItem, "id">) => InventoryOperationResult<InventoryItem>;
  onBulkImport: (
    items: Omit<InventoryItem, "id">[],
    overwriteExisting?: boolean
  ) => InventoryOperationResult<{ count: number; adjustmentsCount: number }>;
  onUpdatePlant: (item: InventoryItem) => InventoryOperationResult<InventoryItem>;
  onDeletePlant: (id: string) => InventoryOperationResult;
  onMassDeletePlants?: (ids: string[]) => InventoryOperationResult;
  onStockAdjustment?: (input: {
    inventoryId: string;
    adjustmentType: StockAdjustmentType;
    quantityChange: number;
    reason: string;
    date: string;
  }) => InventoryOperationResult<StockAdjustmentRecord>;
  isReadOnly?: boolean;
  onRestockTrigger?: (plantName: string, plantSize: string) => void;
}

export default function InventoryView({
  inventory,
  stockAdjustments = [],
  onAddPlant,
  onBulkImport,
  onUpdatePlant,
  onDeletePlant,
  onMassDeletePlants,
  onStockAdjustment,
  isReadOnly = false,
  onRestockTrigger,
}: InventoryViewProps) {
  const { t, language } = useLanguage();

  // Add Plant Form State
  const [showAddForm, setShowAddForm] = useState(false);

  // Profit Margin Estimator State
  const [showProfitCalculator, setShowProfitCalculator] = useState(false);
  const [calcCostPrice, setCalcCostPrice] = useState("50");
  const [calcSellingPrice, setCalcSellingPrice] = useState("120");
  const [plantName, setPlantName] = useState("");
  const [variety, setVariety] = useState("");
  const [plantSize, setPlantSize] = useState("1 ft");
  const [quantity, setQuantity] = useState("");
  const [sellingPrice, setSellingPrice] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [showMassDeleteConfirm, setShowMassDeleteConfirm] = useState(false);

  // Stock Adjustments Audit Panel & Modal State
  const [showAdjustmentLog, setShowAdjustmentLog] = useState(false);
  const [adjustingItem, setAdjustingItem] = useState<InventoryItem | null>(null);
  const [adjType, setAdjType] = useState<StockAdjustmentType>("Damaged");
  const [adjDirection, setAdjDirection] = useState<"decrease" | "increase">("decrease");
  const [adjQty, setAdjQty] = useState("");
  const [adjDate, setAdjDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [adjReason, setAdjReason] = useState("");
  const [adjError, setAdjError] = useState<string | null>(null);

  // Multi-Selection State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Inline Editing State (stock is locked read-only here; must use Stock Adjustment)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPlantName, setEditPlantName] = useState("");
  const [editVariety, setEditVariety] = useState("");
  const [editPlantSize, setEditPlantSize] = useState("");
  const [editQuantityAvailable, setEditQuantityAvailable] = useState("");
  const [editSellingPrice, setEditSellingPrice] = useState("");

  // Delete State
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState("");
  const [sizeFilter, setSizeFilter] = useState("All");
  const [stockFilter, setStockFilter] = useState("All"); // All, Low, Normal

  // Bulk Import State
  const [showImportArea, setShowImportArea] = useState(false);
  const [rawPasteData, setRawPasteData] = useState("");
  const [importPreview, setImportPreview] = useState<Omit<InventoryItem, "id">[]>([]);
  const [importError, setImportError] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [overwriteOnImport, setOverwriteOnImport] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Dynamic Available Sizes combining standard options with all existing catalog sizes
  const sizeOptions = useMemo(() => {
    const base = ["1 ft", "2 ft", "3 ft", "4 ft", "5 ft", "Creeper", "Seedling", "Sapling", "Small", "Medium", "Large"];
    const set = new Set(base);
    inventory.forEach((item) => {
      if (item.plantSize && item.plantSize.trim()) {
        set.add(item.plantSize.trim());
      }
    });
    return Array.from(set);
  }, [inventory]);

  // Handle CSV database export
  const handleExportCSV = () => {
    const headers = ["Plant Name", "Variety", "Size", "Quantity Available", "Selling Price (INR)", "Est Value (INR)", "Peak Season"];
    const rows = inventory.map((item) => [
      `"${item.plantName.replace(/"/g, '""')}"`,
      `"${(item.variety || "").replace(/"/g, '""')}"`,
      `"${item.plantSize}"`,
      item.quantityAvailable,
      item.sellingPrice,
      item.quantityAvailable * item.sellingPrice,
      `"${PLANT_PEAK_SEASONS[item.plantName] || "All Year"}"`,
    ]);
    const csvString = [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const blob = new Blob([csvString], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Devakusuma_Inventory_${new Date().toISOString().split("T")[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // Handle manual submit
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setActionError(null);
    if (!plantName.trim()) return;

    const qtyNum = parseInt(quantity, 10);
    const priceNum = parseFloat(sellingPrice);

    if (isNaN(qtyNum) || qtyNum <= 0) {
      setActionError(t("errValidQty1"));
      return;
    }
    if (isNaN(priceNum) || priceNum < 0) {
      setActionError(t("errValidSellingPrice0"));
      return;
    }

    const payload: Omit<InventoryItem, "id"> = {
      plantName: plantName.trim(),
      plantSize,
      quantityAvailable: qtyNum,
      sellingPrice: priceNum,
    };
    if (variety.trim()) {
      payload.variety = variety.trim();
    }

    const result = onAddPlant(payload);
    if (!result.ok) {
      setActionError(result.error || t("errCouldNotAddPlant"));
      return;
    }

    // Reset Form
    setPlantName("");
    setVariety("");
    setPlantSize("1 ft");
    setQuantity("");
    setSellingPrice("");
    setShowAddForm(false);
  };

  // Helper function to robustly parse a CSV/TSV line respecting quotes
  const parseCSVLine = (line: string, delimiter: string) => {
    if (delimiter !== ",") {
      return line.split(delimiter).map(p => p.trim().replace(/^["']|["']$/g, ""));
    }
    const result: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === ',' && !inQuotes) {
        result.push(current.trim().replace(/^["']|["']$/g, ""));
        current = "";
      } else {
        current += char;
      }
    }
    result.push(current.trim().replace(/^["']|["']$/g, ""));
    return result;
  };

  // Parse TSV/CSV from Excel or file
  const parseSpreadsheetData = (text: string) => {
    if (!text.trim()) {
      setImportPreview([]);
      setImportError("");
      return;
    }

    try {
      const lines = text.split(/\r?\n/);
      const parsed: Omit<InventoryItem, "id">[] = [];

      // Auto-detect delimiter by counting tabs, commas, or semicolons in the first few lines
      let tabsCount = 0;
      let commasCount = 0;
      let semicolonsCount = 0;
      const scanLines = lines.slice(0, 5);
      for (const rawLine of scanLines) {
        tabsCount += (rawLine.match(/\t/g) || []).length;
        commasCount += (rawLine.match(/,/g) || []).length;
        semicolonsCount += (rawLine.match(/;/g) || []).length;
      }

      let delimiter = ",";
      if (tabsCount > commasCount && tabsCount > semicolonsCount) {
        delimiter = "\t";
      } else if (semicolonsCount > commasCount && semicolonsCount > tabsCount) {
        delimiter = ";";
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;

        const parts = parseCSVLine(line, delimiter);

        // Standardized Header skipping routine
        const firstCol = parts[0]?.toLowerCase() || "";
        const secondCol = parts[1]?.toLowerCase() || "";
        const thirdCol = parts[2]?.toLowerCase() || "";
        const fourthCol = parts[3]?.toLowerCase() || "";

        if (
          firstCol.includes("name") || 
          firstCol.includes("plant") ||
          secondCol.includes("size") || 
          thirdCol.includes("qty") || 
          thirdCol.includes("quantity") || 
          fourthCol.includes("price") || 
          fourthCol.includes("cost")
        ) {
          continue;
        }

        if (parts.length >= 1) {
          const name = parts[0];
          if (!name) continue;

          let size = "1 ft";
          let qty = 10;
          let price = 100;

          if (parts.length === 2) {
            // [Name, Quantity] or [Name, Size]
            const parsedQty = parseInt(parts[1], 10);
            if (!isNaN(parsedQty)) {
              qty = parsedQty;
            } else {
              size = parts[1];
            }
          } else if (parts.length === 3) {
            // [Name, Size, Quantity] or [Name, Quantity, Price]
            const secondPartIsNum = !isNaN(parseInt(parts[1], 10));
            if (secondPartIsNum) {
              qty = parseInt(parts[1], 10);
              price = parseFloat(parts[2]);
            } else {
              size = parts[1];
              qty = parseInt(parts[2], 10);
            }
          } else if (parts.length >= 4) {
            // [Name, Size, Quantity, Price]
            size = parts[1] || "1 ft";
            qty = parseInt(parts[2], 10);
            price = parseFloat(parts[3]);
          }

          if (isNaN(qty) || qty < 0) {
            setImportError(t("errInvalidCsvRowQty", { row: i + 1, name, val: String(parts[2] ?? parts[1] ?? "") }));
            setImportPreview([]);
            return;
          }
          if (isNaN(price) || price < 0) price = 0;

          parsed.push({
            plantName: name,
            plantSize: size,
            quantityAvailable: qty,
            sellingPrice: price,
          });
        }
      }

      if (parsed.length === 0) {
        setImportError(t("errNoReadableCols"));
        setImportPreview([]);
      } else {
        setImportPreview(parsed);
        setImportError("");
      }
    } catch (err) {
      setImportError(t("errParsingFile"));
      setImportPreview([]);
    }
  };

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

    if (file.name.endsWith(".csv") || file.name.endsWith(".txt") || file.type === "text/csv" || file.type === "text/plain") {
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        setRawPasteData(text);
        parseSpreadsheetData(text);
      };
      reader.readAsText(file);
    } else {
      setImportError(t("errUnsupportedCsvTxt"));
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

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      setRawPasteData(text);
      parseSpreadsheetData(text);
    };
    reader.readAsText(file);
    e.target.value = ""; // Reset value key to let the file upload again if edited
  };

  const handleConfirmImport = () => {
    if (importPreview.length === 0) return;
    setActionError(null);
    const res = onBulkImport(importPreview, overwriteOnImport);
    if (!res.ok) {
      setImportError(res.error || t("errImportValidationFailed"));
      return;
    }
    setRawPasteData("");
    setImportPreview([]);
    setShowImportArea(false);
    setActionSuccess(t("msgImportedPlantsSuccess", { count: res.data?.count ?? importPreview.length }));
  };

  const startEditing = (item: InventoryItem) => {
    setActionError(null);
    setEditingId(item.id);
    setEditPlantName(item.plantName);
    setEditVariety(item.variety || "");
    setEditPlantSize(item.plantSize);
    setEditQuantityAvailable(String(item.quantityAvailable));
    setEditSellingPrice(String(item.sellingPrice));
  };

  const cancelEditing = () => {
    setEditingId(null);
  };

  const saveEditing = (id: string) => {
    setActionError(null);
    if (!editPlantName.trim()) {
      setActionError(t("errPlantNameRequired"));
      return;
    }

    const qtyNum = parseInt(editQuantityAvailable, 10);
    const priceNum = parseFloat(editSellingPrice);

    if (isNaN(qtyNum) || qtyNum < 0) {
      setActionError(t("errInvalidStockQty"));
      return;
    }
    if (isNaN(priceNum) || priceNum < 0) {
      setActionError(t("errValidSellingPrice0"));
      return;
    }

    const payload: InventoryItem = {
      id,
      plantName: editPlantName.trim(),
      plantSize: editPlantSize,
      quantityAvailable: qtyNum,
      sellingPrice: priceNum,
    };
    if (editVariety.trim()) {
      payload.variety = editVariety.trim();
    }

    const res = onUpdatePlant(payload);
    if (!res.ok) {
      setActionError(res.error || t("errCouldNotUpdatePlant"));
      return;
    }

    setEditingId(null);
  };

  const openStockAdjustmentModal = (item: InventoryItem) => {
    setAdjustingItem(item);
    setAdjType("Damaged");
    setAdjDirection("decrease");
    setAdjQty("");
    setAdjDate(new Date().toISOString().split("T")[0]);
    setAdjReason("");
    setAdjError(null);
  };

  const handleStockAdjustmentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingItem || !onStockAdjustment) return;
    setAdjError(null);

    const parsedQty = parseInt(adjQty, 10);
    if (isNaN(parsedQty) || parsedQty <= 0) {
      setAdjError(t("errAdjQty1"));
      return;
    }

    const effectiveDirection =
      adjType === "Damaged" || adjType === "Dead" || adjType === "Missing"
        ? "decrease"
        : adjDirection;

    const quantityChange = effectiveDirection === "decrease" ? -parsedQty : parsedQty;

    const res = onStockAdjustment({
      inventoryId: adjustingItem.id,
      adjustmentType: adjType,
      quantityChange,
      reason: adjReason,
      date: adjDate,
    });

    if (!res.ok) {
      setAdjError(res.error || t("errAdjRejected"));
      return;
    }

    setAdjustingItem(null);
  };

  const filteredInventory = inventory.filter((item) => {
    const query = searchTerm.toLowerCase();
    const matchesSearch =
      item.plantName.toLowerCase().includes(query) ||
      (item.variety || "").toLowerCase().includes(query);
    const matchesSize = sizeFilter === "All" || item.plantSize === sizeFilter;
    const isLow = item.quantityAvailable <= 100;
    const matchesStock =
      stockFilter === "All" ||
      (stockFilter === "Low" && isLow) ||
      (stockFilter === "Normal" && !isLow);

    return matchesSearch && matchesSize && matchesStock;
  });

  const totalStockVal = inventory.reduce(
    (sum, item) => sum + item.quantityAvailable * item.sellingPrice,
    0
  );

  // Toggle single item selection
  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  // Toggle selection of all items in current filtered view
  const visibleIds = filteredInventory.map((item) => item.id);
  const areAllVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id));

  const handleToggleSelectAll = () => {
    if (areAllVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      setSelectedIds((prev) => {
        const next = [...prev];
        visibleIds.forEach((id) => {
          if (!next.includes(id)) {
            next.push(id);
          }
        });
        return next;
      });
    }
  };

  const handleMassDelete = () => {
    if (selectedIds.length === 0) return;
    setActionError(null);
    setShowMassDeleteConfirm(true);
  };

  const handleConfirmMassDelete = () => {
    if (selectedIds.length === 0) return;
    setActionError(null);
    if (onMassDeletePlants) {
      const res = onMassDeletePlants(selectedIds);
      if (!res.ok) {
        setActionError(res.error || t("errCouldNotDeleteSelected"));
        setShowMassDeleteConfirm(false);
        return;
      }
    } else {
      selectedIds.forEach((id) => onDeletePlant(id));
    }
    setSelectedIds([]);
    setShowMassDeleteConfirm(false);
  };

  return (
    <div className="space-y-8" id="inventory-module">
      {/* Upper header section in Editorial style */}
      <div className="border border-editorial-primary/10 bg-white p-6 md:p-8 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-6 mr-1 ml-1 md:mx-0">
        <div className="space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10px] font-sans uppercase tracking-[0.2em] font-semibold text-editorial-primary">
              {t("nurseryCatalogBadge")}
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-editorial-accent"></span>
            <span className="text-[10px] font-mono uppercase tracking-wider text-editorial-primary/70">
              {t("liveStockBadge")}
            </span>
          </div>
          <h2 className="text-2xl md:text-3xl font-serif font-semibold text-editorial-dark tracking-tight">
            {t("inventoryCatalog")}
          </h2>
          <p className="text-xs md:text-sm text-editorial-primary/80 max-w-2xl font-serif italic pb-1">
            {t("inventorySubtitle")}
          </p>
        </div>

        {isReadOnly ? (
          <div className="flex gap-2 flex-wrap items-center">
            <button
              onClick={handleExportCSV}
              className="px-3 md:px-5 py-2 md:py-2.5 rounded-full text-[10px] md:text-xs font-sans uppercase tracking-wider font-bold transition border border-editorial-primary/20 text-editorial-dark bg-editorial-bg hover:bg-white shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {t("exportCsvBtn")}
            </button>
            <div className="px-4 py-2 border border-stone-200 bg-stone-50 rounded-full font-sans text-[10px] font-bold uppercase tracking-wider text-stone-600 flex items-center gap-1.5 shadow-xs select-none">
              <span className="w-1.5 h-1.5 rounded-full bg-stone-400"></span>
              {t("viewOnlyMode")}
            </div>
          </div>
        ) : (
          <div className="flex gap-2 md:gap-3 flex-wrap">
            <button
              id="btn-add-plant-form"
              onClick={() => {
                setShowAddForm(!showAddForm);
                setShowImportArea(false);
                setShowProfitCalculator(false);
              }}
              className="px-3 md:px-5 py-2 md:py-2.5 rounded-full text-[10px] md:text-xs font-sans uppercase tracking-wider font-bold transition bg-editorial-primary text-white hover:bg-editorial-dark shrink-0 cursor-pointer"
            >
              {t("addSinglePlantBtn")}
            </button>
            <button
              id="btn-import-excel"
              onClick={() => {
                setShowImportArea(!showImportArea);
                setShowAddForm(false);
                setShowProfitCalculator(false);
              }}
              className="px-3 md:px-5 py-2 md:py-2.5 rounded-full text-[10px] md:text-xs font-sans uppercase tracking-wider font-bold transition border border-editorial-primary/20 text-editorial-dark bg-editorial-bg hover:bg-white shrink-0 cursor-pointer"
            >
              {t("importExcelCsvBtn")}
            </button>
            <button
              id="btn-profit-calculator"
              onClick={() => {
                setShowProfitCalculator(!showProfitCalculator);
                setShowAddForm(false);
                setShowImportArea(false);
              }}
              className="px-3 md:px-5 py-2 md:py-2.5 rounded-full text-[10px] md:text-xs font-sans uppercase tracking-wider font-bold transition border border-indigo-500/20 text-indigo-700 bg-indigo-50/50 hover:bg-indigo-50 shrink-0 cursor-pointer flex items-center gap-1"
            >
              <Percent className="w-3.5 h-3.5" />
              {t("marginEstimatorBtn")}
            </button>
            <button
              id="btn-adjustment-log"
              onClick={() => setShowAdjustmentLog(!showAdjustmentLog)}
              className={`px-3 md:px-5 py-2 md:py-2.5 rounded-full text-[10px] md:text-xs font-sans uppercase tracking-wider font-bold transition border shrink-0 cursor-pointer flex items-center gap-1.5 ${
                showAdjustmentLog
                  ? "bg-amber-700 text-white border-amber-700"
                  : "border-amber-600/25 text-amber-800 bg-amber-50/70 hover:bg-amber-50"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              {t("adjustmentLogBtn", { count: stockAdjustments.length })}
            </button>
            <button
              onClick={handleExportCSV}
              className="px-3 md:px-5 py-2 md:py-2.5 rounded-full text-[10px] md:text-xs font-sans uppercase tracking-wider font-bold transition border border-editorial-primary/20 text-editorial-dark bg-editorial-bg hover:bg-white shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              {t("exportCsvBtn")}
            </button>
          </div>
        )}
      </div>

      {/* Inline Inventory Action Feedback */}
      {actionSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-emerald-800 shadow-xs">
          <div className="flex items-center gap-2.5">
            <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{actionSuccess}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionSuccess(null)}
            className="text-[10px] font-sans font-bold uppercase tracking-wider px-2.5 py-1 rounded border border-emerald-200 hover:bg-emerald-100 cursor-pointer shrink-0"
          >
            {t("dismiss")}
          </button>
        </div>
      )}

      {/* Inline Inventory Action Error Alert */}
      {actionError && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-red-800 shadow-xs">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{actionError}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="text-[10px] font-sans font-bold uppercase tracking-wider px-2.5 py-1 rounded border border-red-200 hover:bg-red-100 cursor-pointer shrink-0"
          >
            {t("dismiss")}
          </button>
        </div>
      )}

      {/* Controlled Stock Adjustments Audit History Panel */}
      {showAdjustmentLog && (
        <div className="bg-white border border-amber-200/70 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-amber-100 pb-3">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-amber-700" />
              <div>
                <h3 className="text-sm uppercase tracking-wider font-bold text-editorial-dark font-sans">
                  {t("stockAdjustmentLogTitle")}
                </h3>
                <p className="text-[11px] text-stone-500 font-serif italic">
                  {t("stockAdjustmentLogSubtitle")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAdjustmentLog(false)}
              className="p-1.5 rounded-full hover:bg-stone-100 text-stone-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {stockAdjustments.length === 0 ? (
            <p className="text-xs text-stone-400 italic text-center py-6 font-serif">
              {t("noStockAdjustmentsYet")}
            </p>
          ) : (
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 text-[9px] uppercase tracking-wider font-sans text-stone-500">
                    <th className="py-2 pr-4">{t("date")}</th>
                    <th className="py-2 px-3">{t("thPlantAndSize")}</th>
                    <th className="py-2 px-3">{t("thTypeCol")}</th>
                    <th className="py-2 px-3 text-center">{t("thChange")}</th>
                    <th className="py-2 px-3 text-center">{t("thBeforeAfter")}</th>
                    <th className="py-2 px-3">{t("thReason")}</th>
                    <th className="py-2 pl-3">{t("thOperator")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 font-mono">
                  {[...stockAdjustments].reverse().map((adj) => (
                    <tr key={adj.id} className="hover:bg-stone-50/70">
                      <td className="py-2.5 pr-4 whitespace-nowrap text-stone-600">{adj.date}</td>
                      <td className="py-2.5 px-3 font-serif font-semibold text-editorial-dark">
                        {adj.plantName}
                        {adj.variety ? ` [${adj.variety}]` : ""}{" "}
                        <span className="font-mono text-[10px] text-stone-500">({adj.plantSize})</span>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="px-2 py-0.5 rounded-full text-[9px] font-sans font-bold uppercase tracking-wider bg-amber-50 text-amber-800 border border-amber-200/60">
                          {translateAdjustmentType(adj.adjustmentType, language)}
                        </span>
                      </td>
                      <td className={`py-2.5 px-3 text-center font-bold ${adj.quantityChange < 0 ? "text-red-700" : "text-emerald-700"}`}>
                        {adj.quantityChange > 0 ? `+${adj.quantityChange}` : adj.quantityChange}
                      </td>
                      <td className="py-2.5 px-3 text-center text-stone-600">
                        {adj.previousStock} → <strong className="text-editorial-dark">{adj.newStock}</strong>
                      </td>
                      <td className="py-2.5 px-3 font-serif italic text-stone-600 max-w-xs">{adj.reason}</td>
                      <td className="py-2.5 pl-3 font-sans font-semibold text-editorial-primary whitespace-nowrap">{adj.operatorName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Interactive Markup & Profit Calculator */}
      {showProfitCalculator && (
        <div className="bg-gradient-to-br from-indigo-50 via-purple-50 to-white p-6 md:p-8 rounded-2xl border border-indigo-200/50 shadow-sm space-y-6">
          <div className="flex items-center gap-2 border-b border-indigo-100 pb-3">
            <Percent className="w-5 h-5 text-indigo-600 animate-pulse" />
            <div>
              <h3 className="text-sm uppercase tracking-wider font-extrabold text-indigo-900 font-sans">
                {t("marginEstimatorTitle")}
              </h3>
              <p className="text-[11px] text-indigo-600/70 font-serif italic">
                {t("marginEstimatorSubtitle")}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="space-y-4">
              <div className="space-y-1">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-indigo-900">{t("costPerSapling")}</label>
                <input
                  type="number"
                  placeholder={t("costPricePlaceholder")}
                  value={calcCostPrice}
                  onChange={(e) => setCalcCostPrice(e.target.value)}
                  className="w-full text-sm font-mono bg-white border border-indigo-200 rounded-xl p-3 text-indigo-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-indigo-900">{t("targetSellingPriceLabel")}</label>
                <input
                  type="number"
                  placeholder={t("sellingPricePlaceholder")}
                  value={calcSellingPrice}
                  onChange={(e) => setCalcSellingPrice(e.target.value)}
                  className="w-full text-sm font-mono bg-white border border-indigo-200 rounded-xl p-3 text-indigo-900 focus:border-indigo-500 focus:outline-none"
                />
              </div>

              {/* Dynamic Markup Presets */}
              <div className="space-y-1">
                <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-indigo-900/60 block mb-1.5">{t("applyStandardMarkups")}</span>
                <div className="flex gap-2">
                  {[30, 50, 80, 100].map((pct) => {
                    const costVal = parseFloat(calcCostPrice) || 0;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          const calculatedPrice = costVal * (1 + pct / 100);
                          setCalcSellingPrice(calculatedPrice.toFixed(0));
                        }}
                        className="flex-1 py-1 px-2 text-[10px] font-mono font-bold rounded-lg border border-indigo-200 hover:border-indigo-500 bg-white hover:bg-indigo-50 text-indigo-700 transition cursor-pointer"
                      >
                        +{pct}%
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Calculations and Output Cards */}
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4 items-stretch">
              {(() => {
                const cost = parseFloat(calcCostPrice) || 0;
                const selling = parseFloat(calcSellingPrice) || 0;
                const profit = selling - cost;
                const marginPct = selling > 0 ? (profit / selling) * 100 : 0;
                const markupPct = cost > 0 ? (profit / cost) * 100 : 0;

                return (
                  <>
                    <div className="bg-white border border-indigo-100 rounded-xl p-4 flex flex-col justify-between shadow-xs">
                      <span className="text-[9px] font-sans font-bold uppercase tracking-widest text-stone-400">{t("netProfitCard")}</span>
                      <div className="my-2">
                        <span className="text-2xl font-mono font-extrabold text-indigo-950">₹{profit.toFixed(1)}</span>
                      </div>
                      <span className="text-[10px] font-serif italic text-stone-500">{t("perUnitSold")}</span>
                    </div>

                    <div className="bg-white border border-indigo-100 rounded-xl p-4 flex flex-col justify-between shadow-xs">
                      <span className="text-[9px] font-sans font-bold uppercase tracking-widest text-stone-400">{t("profitMarginCard")}</span>
                      <div className="my-2">
                        <span className={`text-2xl font-mono font-extrabold ${marginPct >= 30 ? 'text-emerald-600' : 'text-amber-600'}`}>
                          {marginPct.toFixed(1)}%
                        </span>
                      </div>
                      <span className="text-[10px] font-serif italic text-stone-500">{t("ofTotalSalesRevenue")}</span>
                    </div>

                    <div className="bg-indigo-950 text-indigo-100 rounded-xl p-4 flex flex-col justify-between shadow-xs">
                      <span className="text-[9px] font-sans font-bold uppercase tracking-widest text-indigo-300">{t("markupRoiCard")}</span>
                      <div className="my-2">
                        <span className="text-2xl font-mono font-extrabold text-emerald-400">
                          {markupPct.toFixed(1)}%
                        </span>
                      </div>
                      <span className="text-[10px] font-serif italic text-indigo-200">{t("addedToInitialCost")}</span>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Add New Plant Form */}
      {showAddForm && (
        <form
          id="form-add-plant"
          onSubmit={handleSubmit}
          className="bg-white p-6 md:p-8 rounded-2xl border border-editorial-primary/10 shadow-sm space-y-6"
        >
          <div className="flex items-center gap-2 border-b border-editorial-primary/10 pb-3">
            <Sparkles className="w-4 h-4 text-editorial-accent" />
            <h3 className="text-sm uppercase tracking-wider font-bold text-editorial-dark font-sans">
              {t("registerNewPlantTitle")}
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
            <div className="space-y-1">
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("plantName")}</label>
              <input
                id="input-plant-name"
                type="text"
                required
                placeholder={t("plantNamePlaceholder")}
                value={plantName}
                onChange={(e) => setPlantName(e.target.value)}
                className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/40 focus:outline-none focus:bg-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("varietyOptional")}</label>
              <input
                id="input-plant-variety"
                type="text"
                placeholder={t("varietyPlaceholder")}
                value={variety}
                onChange={(e) => setVariety(e.target.value)}
                className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/40 focus:outline-none focus:bg-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("plantSize")}</label>
              <select
                id="input-plant-size"
                value={plantSize}
                onChange={(e) => setPlantSize(e.target.value)}
                className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/40 focus:outline-none focus:bg-white"
              >
                {sizeOptions.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("initialQuantity")}</label>
              <input
                id="input-plant-qty"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                required
                placeholder="e.g., 10"
                value={quantity}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "" || /^\d+$/.test(val)) {
                    setQuantity(val);
                  }
                }}
                className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/40 focus:outline-none focus:bg-white"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("sellingPrice")}</label>
              <input
                id="input-plant-price"
                type="text"
                inputMode="decimal"
                required
                placeholder="e.g., 100"
                value={sellingPrice}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "" || /^\d*\.?\d*$/.test(val)) {
                    setSellingPrice(val);
                  }
                }}
                className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/40 focus:outline-none focus:bg-white"
              />
            </div>
          </div>

          {plantName.trim() !== "" && (
            <div className="bg-editorial-bg border border-editorial-primary/10 rounded-xl p-4 flex flex-col md:flex-row justify-between text-xs font-serif italic gap-2 text-editorial-primary">
              <div>
                <span>{t("previewEntryLabel")} </span>
                <strong className="text-editorial-dark font-sans not-italic font-bold">{plantName} ({plantSize})</strong>
              </div>
              <div className="flex gap-4 font-mono text-[11px] not-italic text-editorial-dark flex-wrap">
                <span>{t("qty")}: {quantity || 0}</span>
                <span>{t("sellingPrice")}: ₹{sellingPrice || 0}</span>
                <span className="underline decoration-editorial-accent font-bold">
                  {t("totalValueOfStockLabel", {
                    val: (Number(quantity || 0) * Number(sellingPrice || 0)).toLocaleString("en-IN"),
                  })}
                </span>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 font-sans font-bold uppercase tracking-wider text-editorial-primary/60 hover:text-editorial-dark text-[11px] transition"
            >
              {t("cancel")}
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-full text-xs font-sans uppercase tracking-wider font-bold transition bg-editorial-primary text-white hover:bg-editorial-dark cursor-pointer"
            >
              {t("addToCatalogBtn")}
            </button>
          </div>
        </form>
      )}

      {/* Excel/CSV Import Area */}
      {showImportArea && (
        <div id="import-dashboard" className="bg-white p-6 md:p-8 rounded-2xl border border-editorial-primary/10 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-editorial-primary/10 pb-3 flex-wrap gap-2">
            <h3 className="text-sm uppercase tracking-wider font-bold text-editorial-dark font-sans flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-editorial-accent" />
              {t("easySpreadsheetPorter")}
            </h3>
            <span className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold">{t("fastBulkUpload")}</span>
          </div>

          <p className="text-xs text-editorial-primary/80 leading-relaxed font-serif italic max-w-3xl">
            {t("importInstructions")}
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <div>
                <input
                  type="file"
                  accept=".csv,.txt"
                  onChange={handleFileUpload}
                  ref={fileInputRef}
                  className="hidden"
                />
                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  className={`flex flex-col items-center justify-center gap-3 border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all ${
                    isDragging
                      ? "border-editorial-accent bg-editorial-accent/5 scale-[1.01]"
                      : "border-editorial-primary/20 bg-editorial-bg hover:bg-white hover:border-editorial-primary"
                  }`}
                >
                  <Upload className={`w-8 h-8 transition-colors ${isDragging ? 'text-editorial-accent' : 'text-editorial-primary/65'}`} />
                  <div className="space-y-1">
                    <p className="text-xs font-sans font-bold uppercase tracking-widest text-editorial-dark">
                      {isDragging ? t("dropFileHere") : t("dragDropCsvTxt")}
                    </p>
                    <p className="text-[10px] font-sans text-editorial-primary/60">
                      {t("orClickBrowse")}
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80 block mb-1">
                  {t("pasteRowsDirectly")}
                </label>
                <textarea
                  id="tsv-raw-paste"
                  value={rawPasteData}
                  onChange={handlePasteChange}
                  placeholder={`Red Rose Garden\t2 ft\t45\t180\nHoly Basil\t1 ft\t100\t50\nMango Tree\t3 ft\t15\t350`}
                  rows={6}
                  className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none"
                />
              </div>
            </div>

            {/* Live Preview Column */}
            <div className="border border-editorial-primary/10 rounded-xl bg-editorial-bg p-5 space-y-4 flex flex-col justify-between max-h-[280px] overflow-y-auto">
              <div>
                <h4 className="text-[10px] font-sans uppercase tracking-widest text-editorial-dark font-bold border-b border-editorial-primary/10 pb-2 mb-3">
                  {t("importPreviewTitle", { count: importPreview.length })}
                </h4>
                {importError && (
                  <div className="text-xs text-red-700 bg-red-55 p-3 rounded-xl flex items-center gap-1.5 border border-red-200/50 font-mono">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>{importError}</span>
                  </div>
                )}
                {importPreview.length > 0 && (
                  <div className="space-y-2 text-xs max-h-[160px] overflow-y-auto pr-1">
                    <div className="grid grid-cols-5 text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/70 pb-1 border-b border-editorial-primary/10">
                      <span className="col-span-2">{t("thPlantDetails")}</span>
                      <span className="text-center font-mono">{t("qty")}</span>
                      <span className="text-right font-mono">{t("sellingPrice")}</span>
                      <span className="text-right font-mono">{t("thTotalEst")}</span>
                    </div>
                    {importPreview.slice(0, 10).map((p, idx) => (
                      <div key={idx} className="grid grid-cols-5 items-center text-editorial-dark border-b border-editorial-primary/5 py-1">
                        <span className="col-span-2 truncate font-serif font-medium leading-tight" title={`${p.plantName} (${p.plantSize})`}>
                          {p.plantName} <span className="text-editorial-primary font-mono text-[9px] font-normal block">({p.plantSize})</span>
                        </span>
                        <span className="font-mono text-[11px] text-center">{p.quantityAvailable}</span>
                        <span className="font-semibold text-editorial-dark font-mono text-right">₹{p.sellingPrice}</span>
                        <span className="font-semibold text-editorial-dark font-mono text-right">₹{p.quantityAvailable * p.sellingPrice}</span>
                      </div>
                    ))}
                    {importPreview.length > 10 && (
                      <div className="text-center text-editorial-primary/60 text-[9px] pt-2 font-mono uppercase tracking-wider">
                        {t("andMoreItems", { count: importPreview.length - 10 })}
                      </div>
                    )}
                  </div>
                )}
                {importPreview.length === 0 && !importError && (
                  <p className="text-xs text-editorial-primary/60 italic text-center py-10 font-serif">
                    {t("noItemsLoadedImport")}
                  </p>
                )}
              </div>

              <div className="space-y-3">
                {importPreview.length > 0 && (
                  <div className="bg-white border border-editorial-primary/10 rounded-xl p-3.5 space-y-2 text-left">
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        id="checkbox-overwrite-on-import"
                        checked={overwriteOnImport}
                        onChange={(e) => setOverwriteOnImport(e.target.checked)}
                        className="mt-0.5 rounded border-stone-300 text-editorial-primary focus:ring-editorial-primary h-3.5 w-3.5 accent-editorial-primary cursor-pointer"
                      />
                      <div className="space-y-0.5">
                        <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-dark block">
                          {t("overwriteSyncStock")}
                        </span>
                        <span className="text-[9px] font-sans text-editorial-primary/65 block leading-normal">
                          {t("overwriteSyncHelp")}
                        </span>
                      </div>
                    </label>
                  </div>
                )}

                {importPreview.length > 0 && (
                  <button
                    type="button"
                    id="btn-confirm-import"
                    onClick={handleConfirmImport}
                    className="w-full bg-editorial-primary hover:bg-editorial-dark text-white font-bold text-[10px] font-sans uppercase tracking-widest py-3 rounded-full transition flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Check className="w-3.5 h-3.5" />
                    {t("importToLiveNow")}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Statistics Quick Summary Board */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-white border border-editorial-primary/10 p-5 rounded-2xl shadow-xs">
          <p className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold mb-1">{t("distinctVarieties")}</p>
          <p className="text-3xl font-serif font-medium text-editorial-dark">{inventory.length}</p>
        </div>
        <div className="bg-white border border-editorial-primary/10 p-5 rounded-2xl shadow-xs">
          <p className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold mb-1">{t("totalPlantsInHand")}</p>
          <p className="text-3xl font-serif font-medium text-editorial-dark">
            {inventory.reduce((sum, item) => sum + item.quantityAvailable, 0)}
          </p>
        </div>
        <div className="bg-white border border-editorial-primary/10 p-5 rounded-2xl shadow-xs">
          <p className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold mb-1">{t("lowStockAlertsCard")}</p>
          <p className="text-3xl font-serif font-medium text-red-700/80">
            {inventory.filter((i) => i.quantityAvailable <= 100).length}
          </p>
        </div>
        <div className="bg-white border border-editorial-primary/15 p-5 rounded-2xl shadow-xs bg-editorial-bg">
          <p className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary font-bold mb-1">{t("estValueOfStock")}</p>
          <p className="text-3xl font-serif font-medium text-editorial-dark">
            ₹{totalStockVal.toLocaleString("en-IN")}
          </p>
        </div>
      </div>

      {/* Main List & Table with Search Filters */}
      <div className="bg-white border border-editorial-primary/10 rounded-2xl shadow-xs overflow-hidden">
        {/* Filter Toolbar */}
        <div className="p-4 bg-editorial-bg border-b border-editorial-primary/10 flex flex-col md:flex-row gap-4 items-center justify-between">
          <div className="relative w-full md:w-80">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-editorial-primary/50" />
            <input
              id="search-input"
              type="text"
              placeholder={t("searchPlants")}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full text-xs font-mono bg-white border border-editorial-primary/15 pl-10 pr-4 py-2.5 rounded-xl text-editorial-dark focus:border-editorial-primary focus:outline-none"
            />
          </div>

          <div className="flex items-center gap-3 flex-wrap w-full md:w-auto">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80 whitespace-nowrap">{t("sizeFilterLabel")}</span>
              <select
                id="select-size-filter"
                value={sizeFilter}
                onChange={(e) => setSizeFilter(e.target.value)}
                className="text-xs font-serif bg-white border border-editorial-primary/15 rounded-lg p-2 text-editorial-dark focus:outline-none"
              >
                <option value="All">{t("allSizes")}</option>
                {sizeOptions.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80 whitespace-nowrap">{t("stockLevelFilterLabel")}</span>
              <select
                id="select-stock-filter"
                value={stockFilter}
                onChange={(e) => setStockFilter(e.target.value)}
                className="text-xs font-serif bg-white border border-editorial-primary/15 rounded-lg p-2 text-editorial-dark focus:outline-none"
              >
                <option value="All">{t("allStockLevels")}</option>
                <option value="Low">{t("lowStockFilterOption")}</option>
                <option value="Normal">{t("normalStockFilterOption")}</option>
              </select>
            </div>
          </div>
        </div>

        {/* Bulk Action Panel */}
        {selectedIds.length > 0 && !isReadOnly && (
          <div className="bg-red-50 border-b border-red-150 px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs transition-all duration-250">
            <div className="flex items-center gap-3 font-medium text-red-800">
              <span className="inline-flex items-center justify-center bg-red-100 text-red-800 rounded-full h-5.5 w-5.5 font-bold font-mono text-[10px] shrink-0">
                {selectedIds.length}
              </span>
              <span className="font-sans font-medium">{t("varietiesSelectedMass")}</span>
            </div>
            {showMassDeleteConfirm ? (
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-serif text-red-800">
                  {t("confirmMassDeleteMsg", { count: selectedIds.length })}
                </span>
                <button
                  type="button"
                  onClick={() => setShowMassDeleteConfirm(false)}
                  className="px-3 py-1.5 rounded-full border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 font-bold uppercase text-[9px] tracking-wider cursor-pointer"
                >
                  {t("cancel")}
                </button>
                <button
                  type="button"
                  onClick={handleConfirmMassDelete}
                  className="px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-700 text-white font-bold uppercase text-[9px] tracking-wider cursor-pointer"
                >
                  {t("confirmDeleteBtn")}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="px-3 md:px-4 py-2 rounded-full border border-stone-200 bg-white hover:bg-stone-50 text-stone-600 font-bold uppercase text-[9px] tracking-wider transition cursor-pointer"
                >
                  {t("clearSelection")}
                </button>
                <button
                  type="button"
                  onClick={handleMassDelete}
                  className="px-4 md:px-5 py-2 rounded-full bg-red-650 hover:bg-red-700 text-white font-bold uppercase text-[9px] tracking-wider transition flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t("deleteSelected")}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Catalog Table */}
        <div className="overflow-x-auto touch-scroll">
          <table className="w-full min-w-[760px] text-left border-collapse">
            <thead>
              <tr className="border-b border-editorial-primary/10 bg-editorial-bg text-[9px] uppercase tracking-[0.15em] font-sans font-bold text-editorial-primary/75">
                {!isReadOnly && (
                  <th className="py-4 px-6 md:px-8 w-12 text-center select-none">
                    <input
                      type="checkbox"
                      checked={areAllVisibleSelected}
                      onChange={handleToggleSelectAll}
                      className="rounded border-stone-300 text-editorial-primary focus:ring-editorial-primary h-4.5 w-4.5 accent-editorial-primary cursor-pointer align-middle"
                    />
                  </th>
                )}
                <th className="py-4 px-6 md:px-8">{t("thPlantDetails")}</th>
                <th className="py-4 px-6">{t("size")}</th>
                <th className="py-4 px-6 text-center">{t("thInStock")}</th>
                <th className="py-4 px-6 text-right">{t("sellingPrice")}</th>
                <th className="py-4 px-6 text-right">{t("thTotalEstValue")}</th>
                <th className="py-4 px-6 text-center">{t("thStatus")}</th>
                {!isReadOnly && <th className="py-4 px-6 text-center w-36">{t("actions")}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-editorial-primary/5">
              {filteredInventory.length === 0 ? (
                <tr>
                  <td colSpan={isReadOnly ? 6 : 8} className="py-16 text-center text-sm text-editorial-primary/60 italic font-serif">
                    {t("noItemsMatchFilters")}
                  </td>
                </tr>
              ) : (
                filteredInventory.map((item) => {
                  const isLow = item.quantityAvailable <= 100;
                  const itemValue = item.quantityAvailable * item.sellingPrice;
                  const isEditing = item.id === editingId;

                  if (isEditing) {
                    return (
                      <tr key={item.id} className="bg-editorial-accent/5 transition-colors">
                        {!isReadOnly && <td className="py-3 px-6 text-center pb-3"></td>}
                        <td className="py-3 px-6 md:px-8 space-y-1.5">
                          <input
                            type="text"
                            value={editPlantName}
                            onChange={(e) => setEditPlantName(e.target.value)}
                            className="w-full text-xs font-serif font-semibold bg-white border border-editorial-primary/20 rounded-lg p-2 text-editorial-dark focus:outline-none focus:border-editorial-primary"
                            placeholder={t("plantName")}
                          />
                          <input
                            type="text"
                            value={editVariety}
                            onChange={(e) => setEditVariety(e.target.value)}
                            className="w-full text-[11px] font-mono bg-white border border-editorial-primary/15 rounded-lg p-1.5 text-editorial-dark focus:outline-none focus:border-editorial-primary"
                            placeholder={t("varietyOptional")}
                          />
                        </td>
                        <td className="py-3 px-6">
                          <select
                            value={editPlantSize}
                            onChange={(e) => setEditPlantSize(e.target.value)}
                            className="text-xs font-serif bg-white border border-editorial-primary/20 rounded-lg p-2.5 text-editorial-dark focus:outline-none w-full"
                          >
                            {sizeOptions.map((sz) => (
                              <option key={sz} value={sz}>
                                {sz}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-6 text-center">
                          <div className="px-2.5 py-2 rounded-lg bg-stone-100 border border-stone-200 text-xs font-mono font-semibold text-stone-600">
                            {editQuantityAvailable}
                          </div>
                          <span className="block text-[8px] font-sans text-stone-400 mt-0.5">{t("useAdjustStockHint")}</span>
                        </td>
                        <td className="py-3 px-6">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={editSellingPrice}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                setEditSellingPrice(val);
                              }
                            }}
                            className="w-24 ml-auto block text-xs font-mono text-right bg-white border border-editorial-primary/20 rounded-lg p-2.5 text-editorial-dark focus:outline-none focus:border-editorial-primary"
                            placeholder={t("sellingPrice")}
                          />
                        </td>
                        <td className="py-3 px-6 text-right font-mono text-xs font-semibold text-editorial-dark">
                          ₹{((parseInt(editQuantityAvailable, 10) || 0) * (parseFloat(editSellingPrice) || 0)).toLocaleString("en-IN")}
                        </td>
                        <td className="py-3 px-6 text-center">
                          <span className="text-[10px] font-sans uppercase tracking-wider text-editorial-accent font-bold">
                            {t("editingBadge")}
                          </span>
                        </td>
                        <td className="py-3 px-6 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => saveEditing(item.id)}
                              className="px-2.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[9px] uppercase font-sans tracking-widest font-bold shadow-xs transition cursor-pointer"
                              title={t("saveChanges")}
                            >
                              {t("save")}
                            </button>
                            <button
                              type="button"
                              onClick={cancelEditing}
                              className="px-2.5 py-1.5 rounded bg-stone-100 hover:bg-stone-200 text-stone-700 text-[9px] uppercase font-sans tracking-widest font-bold transition cursor-pointer border border-stone-200"
                              title={t("cancel")}
                            >
                              {t("cancel")}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={item.id}
                      className={`hover:bg-editorial-primary/5 transition-colors ${
                        isLow ? "bg-red-50/10" : ""
                      }`}
                    >
                      {!isReadOnly && (
                        <td className="py-4 px-6 md:px-8 text-center select-none">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(item.id)}
                            onChange={() => handleToggleSelect(item.id)}
                            className="rounded border-stone-300 text-editorial-primary focus:ring-editorial-primary h-4.5 w-4.5 accent-editorial-primary cursor-pointer align-middle"
                          />
                        </td>
                      )}
                      <td className="py-4 px-6 md:px-8 font-serif">
                        <div className="font-semibold text-[14px] text-editorial-dark">
                          {item.plantName}
                          {item.variety && (
                            <span className="ml-1.5 text-[11px] font-mono font-normal text-editorial-primary/80">
                              [{item.variety}]
                            </span>
                          )}
                        </div>
                        {/* Interactive Seasonal Peak Badge */}
                        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                          <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-sans font-bold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200/45">
                            <Calendar className="w-2.5 h-2.5" />
                            {PLANT_PEAK_SEASONS[item.plantName]
                              ? `🌻 ${t("peakLabel")} ${PLANT_PEAK_SEASONS[item.plantName]}`
                              : `🌿 ${t("allYearPeak")}`}
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-6 font-mono text-xs text-editorial-primary/80">
                        {item.plantSize}
                      </td>
                      <td className="py-4 px-6 text-center font-mono text-xs font-semibold text-editorial-dark">
                        {item.quantityAvailable} {t("units")}
                      </td>
                      <td className="py-4 px-6 text-right font-mono text-xs text-editorial-dark">
                        ₹{item.sellingPrice}
                      </td>
                      <td className="py-4 px-6 text-right font-mono text-xs font-semibold text-editorial-dark">
                        ₹{itemValue.toLocaleString("en-IN")}
                      </td>
                      <td className="py-4 px-6 text-center">
                        {isLow ? (
                          <div className="flex flex-col items-center gap-1.5">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[10px] font-sans uppercase tracking-wider font-bold rounded-full bg-red-50 text-red-700 border border-red-200/50">
                              <AlertTriangle className="w-3 h-3" />
                              {t("lowStockBadge")}
                            </span>
                            {onRestockTrigger && !isReadOnly && (
                              <button
                                type="button"
                                onClick={() => onRestockTrigger(item.plantName, item.plantSize)}
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-sans font-extrabold uppercase tracking-widest bg-emerald-100 hover:bg-emerald-200 text-emerald-800 transition cursor-pointer select-none animate-bounce"
                              >
                                ⚡ {t("restockBtn")}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 text-[10px] font-sans uppercase tracking-wider font-bold rounded-full bg-editorial-primary/10 text-editorial-primary">
                            {t("healthyBadge")}
                          </span>
                        )}
                      </td>
                      {!isReadOnly && (
                        <td className="py-4 px-6 text-center">
                          {deleteConfirmId === item.id ? (
                            <div className="flex items-center justify-center gap-1">
                              <span className="text-[9px] font-sans text-red-700 font-bold uppercase tracking-wider">
                                {t("surePrompt")}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  const res = onDeletePlant(item.id);
                                  if (!res.ok) {
                                    setActionError(res.error || t("errCouldNotDeletePlant"));
                                  }
                                  setDeleteConfirmId(null);
                                }}
                                className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[9px] uppercase font-sans font-bold cursor-pointer"
                              >
                                {t("yes")}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(null)}
                                className="px-2 py-0.5 rounded bg-stone-200 hover:bg-stone-300 text-stone-700 text-[9px] uppercase font-sans font-bold cursor-pointer border border-stone-300/30"
                              >
                                {t("no")}
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center justify-center gap-1.5">
                              {onStockAdjustment && (
                                <button
                                  type="button"
                                  onClick={() => openStockAdjustmentModal(item)}
                                  className="p-1.5 rounded-lg border border-amber-200 hover:border-amber-400 hover:bg-amber-50 text-amber-700 transition cursor-pointer"
                                  title={t("adjustStockTooltip")}
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => startEditing(item)}
                                className="p-1.5 rounded-lg border border-editorial-primary/10 hover:border-editorial-primary/35 hover:bg-editorial-primary/5 text-editorial-primary/80 hover:text-editorial-dark transition cursor-pointer"
                                title={t("editMetadataPriceTooltip")}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmId(item.id)}
                                className="p-1.5 rounded-lg border border-red-100 hover:border-red-300 hover:bg-red-50 text-red-600/70 hover:text-red-700 transition cursor-pointer"
                                title={t("deleteVarietyTooltip")}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Controlled Stock Adjustment Modal */}
      {adjustingItem && (
        <div className="fixed inset-0 bg-editorial-dark/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white w-full max-w-md max-h-[92dvh] overflow-y-auto touch-scroll rounded-t-3xl sm:rounded-2xl border border-editorial-primary/15 shadow-2xl pb-safe">
            <div className="bg-editorial-primary text-white px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-editorial-accent-light" />
                <span className="font-sans uppercase tracking-wider text-xs font-bold">
                  {t("controlledStockAdjModalTitle")}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAdjustingItem(null)}
                className="hover:bg-editorial-dark/40 p-1.5 rounded-full transition cursor-pointer"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>

            <form onSubmit={handleStockAdjustmentSubmit} className="p-6 space-y-4">
              {adjError && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl p-3 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{adjError}</span>
                </div>
              )}

              <div className="bg-editorial-bg border border-editorial-primary/10 rounded-xl p-3.5 flex justify-between items-center">
                <div>
                  <p className="font-serif font-bold text-sm text-editorial-dark">
                    {adjustingItem.plantName}
                    {adjustingItem.variety ? ` [${adjustingItem.variety}]` : ""}
                  </p>
                  <p className="text-[10px] font-mono text-editorial-primary/70">
                    {t("size")}: {adjustingItem.plantSize} &bull; ID: {adjustingItem.id}
                  </p>
                </div>
                <div className="text-right">
                  <span className="block text-[9px] font-sans uppercase tracking-wider text-stone-500">{t("currentLabel")}</span>
                  <span className="font-mono font-bold text-base text-editorial-dark">{adjustingItem.quantityAvailable}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("adjustmentTypeLabel")}</label>
                  <select
                    value={adjType}
                    onChange={(e) => {
                      const next = e.target.value as StockAdjustmentType;
                      setAdjType(next);
                      if (next === "Damaged" || next === "Dead" || next === "Missing") {
                        setAdjDirection("decrease");
                      }
                    }}
                    className="w-full text-xs font-serif bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  >
                    <option value="Damaged">{t("adjDamagedOpt")}</option>
                    <option value="Dead">{t("adjDeadOpt")}</option>
                    <option value="Missing">{t("adjMissingOpt")}</option>
                    <option value="Physical Correction">{t("adjPhysicalOpt")}</option>
                    <option value="Other">{t("adjOtherOpt")}</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("date")}</label>
                  <input
                    type="date"
                    required
                    value={adjDate}
                    onChange={(e) => setAdjDate(e.target.value)}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("directionLabel")}</label>
                  <select
                    disabled={adjType === "Damaged" || adjType === "Dead" || adjType === "Missing"}
                    value={adjType === "Damaged" || adjType === "Dead" || adjType === "Missing" ? "decrease" : adjDirection}
                    onChange={(e) => setAdjDirection(e.target.value as "decrease" | "increase")}
                    className="w-full text-xs font-sans font-semibold bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark disabled:opacity-60"
                  >
                    <option value="decrease">{t("dirDecreaseOpt")}</option>
                    <option value="increase">{t("dirIncreaseOpt")}</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("quantityLabel")}</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    required
                    placeholder="e.g., 5"
                    value={adjQty}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d+$/.test(val)) {
                        setAdjQty(val);
                      }
                    }}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("mandatoryReasonLabel")}</label>
                <textarea
                  required
                  rows={2}
                  placeholder={t("mandatoryReasonPlaceholder")}
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  className="w-full text-xs font-serif bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark focus:outline-none focus:bg-white"
                />
              </div>

              {adjQty && parseInt(adjQty, 10) > 0 && (
                <div className="bg-stone-50 border border-stone-200 rounded-xl p-3 flex justify-between items-center text-xs font-mono">
                  <span className="text-stone-500">{t("resultingStockLabel")}</span>
                  {(() => {
                    const q = parseInt(adjQty, 10);
                    const effDir =
                      adjType === "Damaged" || adjType === "Dead" || adjType === "Missing"
                        ? "decrease"
                        : adjDirection;
                    const projected =
                      effDir === "decrease"
                        ? adjustingItem.quantityAvailable - q
                        : adjustingItem.quantityAvailable + q;
                    return (
                      <span className={`font-bold ${projected < 0 ? "text-red-700" : "text-editorial-dark"}`}>
                        {adjustingItem.quantityAvailable} → {projected} {t("units")}
                      </span>
                    );
                  })()}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setAdjustingItem(null)}
                  className="flex-1 py-2.5 rounded-full text-xs font-sans font-bold uppercase tracking-wider bg-stone-100 hover:bg-stone-200 text-stone-600 cursor-pointer"
                >
                  {t("cancel")}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-full text-xs font-sans font-bold uppercase tracking-wider bg-editorial-primary hover:bg-editorial-dark text-white cursor-pointer"
                >
                  {t("recordAdjustmentBtn")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
