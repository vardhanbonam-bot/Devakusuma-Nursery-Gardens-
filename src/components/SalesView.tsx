import React, { useState, useMemo } from "react";
import { SalesRecord, InventoryItem, SaleLineItem, InventoryOperationResult } from "../types";
import { FileText, Calendar, User, ShoppingBag, AlertTriangle, Download, Share2, Printer, X, CheckCircle, Edit2, Trash2, Save, Plus, Trash, CloudOff } from "lucide-react";
import { useLanguage, translatePaymentMode, translatePaymentStatus } from "../lib/LanguageContext";
import {
  aggregateSaleDemand,
  findMatchingInventoryIndex,
  getCanonicalPlantKey,
  getSaleLines,
  normalizePlantName,
} from "../lib/inventoryEngine";
import {
  getLocalDateString,
  getSaleFinancialBreakdown,
  roundCurrency,
} from "../lib/financeEngine";

interface SalesViewProps {
  inventory: InventoryItem[];
  sales: SalesRecord[];
  onAddSale: (sale: Omit<SalesRecord, "id" | "invoiceNumber">) => InventoryOperationResult<SalesRecord> | Promise<InventoryOperationResult<SalesRecord>>;
  onDeleteSale?: (saleId: string, reason?: string) => InventoryOperationResult;
  onUpdateSale?: (sale: SalesRecord) => InventoryOperationResult<SalesRecord>;
  isReadOnly?: boolean;
  canEditOrCancelSale?: boolean;
}

interface DraftLineItem {
  id: string;
  plantName: string;
  variety?: string;
  selectedSize: string;
  quantity: string;
  sellingPrice: string;
  mrpAtSale: number;
}

export default function SalesView({
  inventory,
  sales,
  onAddSale,
  onDeleteSale,
  onUpdateSale,
  isReadOnly = false,
  canEditOrCancelSale = !isReadOnly,
}: SalesViewProps) {
  const { t, language } = useLanguage();
  // Sales Metadata State
  const [saleDate, setSaleDate] = useState(() => getLocalDateString());
  const [customerName, setCustomerName] = useState("");
  const [discountInput, setDiscountInput] = useState("");
  const [amountReceivedInput, setAmountReceivedInput] = useState("");
  const [paymentMode, setPaymentMode] = useState("Cash");
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);

  const createNewDraftItem = (): DraftLineItem => ({
    id: `item-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
    plantName: "",
    variety: "",
    selectedSize: "",
    quantity: "1",
    sellingPrice: "",
    mrpAtSale: 0
  });

  // Sales items state (starts with 1 item row)
  const [saleItems, setSaleItems] = useState<DraftLineItem[]>([createNewDraftItem()]);

  // Invoice Popup Modal State
  const [latestSale, setLatestSale] = useState<SalesRecord | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [saleError, setSaleError] = useState<string | null>(null);

  // Local Inline edit & cancel states inside Invoice popup
  const [isEditingInvoice, setIsEditingInvoice] = useState(false);
  const [editDate, setEditDate] = useState("");
  const [editCustomer, setEditCustomer] = useState("");
  const [editLines, setEditLines] = useState<SaleLineItem[]>([]);
  const [editDiscount, setEditDiscount] = useState("0");
  const [editAmountReceived, setEditAmountReceived] = useState("");
  const [editPaymentMode, setEditPaymentMode] = useState("Cash");
  const [editError, setEditError] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");

  // Available plant names in inventory
  const uniquePlantNames = Array.from(new Set(inventory.map((item) => item.plantName))).sort();

  // Handlers for modifying multi-item lines in the draft sale
  const addItemRow = () => {
    setSaleError(null);
    setSaleItems([...saleItems, createNewDraftItem()]);
  };

  const removeItemRow = (id: string) => {
    setSaleError(null);
    if (saleItems.length === 1) {
      setSaleError(t("errMinOneLineRequired"));
      return;
    }
    setSaleItems(saleItems.filter((it) => it.id !== id));
  };

  const updateItemRow = (id: string, updatedFields: Partial<DraftLineItem>) => {
    setSaleError(null);
    setSaleItems(
      saleItems.map((item) => {
        if (item.id !== id) return item;
        const next = { ...item, ...updatedFields };

        // If plantName changed, lookup available sizes and auto-select-first
        if (Object.prototype.hasOwnProperty.call(updatedFields, "plantName")) {
          const availableInvs = inventory.filter(
            (inv) => normalizePlantName(inv.plantName) === normalizePlantName(next.plantName)
          );
          if (availableInvs.length > 0) {
            next.variety = availableInvs[0].variety || "";
            next.selectedSize = availableInvs[0].plantSize;
            next.sellingPrice = String(availableInvs[0].sellingPrice);
            next.mrpAtSale = availableInvs[0].sellingPrice;
          } else {
            next.variety = "";
            next.selectedSize = "";
            next.sellingPrice = "";
            next.mrpAtSale = 0;
          }
        }
        // If selectedSize or variety changed, lookup standard MRP from inventory unit
        else if (
          Object.prototype.hasOwnProperty.call(updatedFields, "selectedSize") ||
          Object.prototype.hasOwnProperty.call(updatedFields, "variety")
        ) {
          const idx = findMatchingInventoryIndex(inventory, {
            plantName: next.plantName,
            variety: next.variety,
            plantSize: next.selectedSize,
          });
          if (idx !== -1) {
            const matched = inventory[idx];
            next.variety = matched.variety || next.variety || "";
            next.sellingPrice = String(matched.sellingPrice);
            next.mrpAtSale = matched.sellingPrice;
          }
        }

        return next;
      })
    );
  };

  // Live aggregated demand check across ALL draft rows (catches duplicate plant+size lines)
  const aggregatedValidationIssues = useMemo(() => {
    const validDrafts: SaleLineItem[] = [];
    for (const row of saleItems) {
      const qty = parseInt(row.quantity, 10) || 0;
      if (row.plantName.trim() && row.selectedSize.trim() && qty > 0) {
        validDrafts.push({
          plantName: row.plantName.trim(),
          variety: row.variety?.trim() || undefined,
          size: row.selectedSize.trim(),
          quantity: qty,
          sellingPrice: parseFloat(row.sellingPrice) || 0,
          mrpAtSale: row.mrpAtSale || 0,
        });
      }
    }

    const demands = aggregateSaleDemand(validDrafts);
    const issues: { key: string; message: string }[] = [];

    for (const demand of demands) {
      const idx = findMatchingInventoryIndex(inventory, {
        plantName: demand.plantName,
        variety: demand.variety,
        plantSize: demand.size,
      });
      if (idx === -1) {
        issues.push({
          key: demand.key,
          message: t("errPlantNotInInventory", { label: demand.label }),
        });
      } else {
        const available = inventory[idx].quantityAvailable;
        if (demand.totalQuantity > available) {
          issues.push({
            key: demand.key,
            message: t("errInsufficientStockSale", {
              req: demand.totalQuantity,
              label: demand.label,
              avail: available,
            }),
          });
        }
      }
    }
    return issues;
  }, [saleItems, inventory, t]);

  // Grand subtotal, discount & net payable for items currently compiled in active form
  const subtotalDraft = roundCurrency(
    saleItems.reduce((acc, it) => {
      const qty = parseInt(it.quantity, 10) || 0;
      const price = parseFloat(it.sellingPrice) || 0;
      return acc + roundCurrency(qty * price);
    }, 0)
  );
  const parsedDiscountDraft = roundCurrency(
    discountInput.trim() === "" ? 0 : parseFloat(discountInput) || 0
  );
  const netTotalDraft = roundCurrency(Math.max(0, subtotalDraft - parsedDiscountDraft));
  const resolvedReceivedDraft =
    amountReceivedInput.trim() === ""
      ? netTotalDraft
      : roundCurrency(parseFloat(amountReceivedInput) || 0);
  const balanceDueDraft = roundCurrency(Math.max(0, netTotalDraft - resolvedReceivedDraft));

  // Helper to populate edit form state cleanly
  const openEditModeForSale = (sal: SalesRecord) => {
    const breakdown = getSaleFinancialBreakdown(sal);
    setEditError(null);
    setShowCancelConfirm(false);
    setIsEditingInvoice(true);
    setEditDate(sal.saleDate);
    setEditCustomer(sal.customerName);
    setEditLines(getSaleLines(sal).map((line) => ({ ...line })));
    setEditDiscount(String(breakdown.discountAmount));
    setEditAmountReceived(String(breakdown.amountSettled));
    setEditPaymentMode(sal.paymentMode || "Cash");
  };

  const openModalForSale = (sal: SalesRecord) => {
    setLatestSale(sal);
    setShowInvoiceModal(true);
    setIsEditingInvoice(false);
    setShowCancelConfirm(false);
    setCancelReason("");
    setEditError(null);
  };

  // Handle submissions
  const handleSaleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingSale) return;
    setSaleError(null);

    if (!customerName.trim()) {
      setSaleError(t("errCustomerNameRequired"));
      return;
    }

    const lineItems: SaleLineItem[] = [];

    for (const item of saleItems) {
      if (!item.plantName.trim()) {
        setSaleError(t("errSelectSpeciesAllRows"));
        return;
      }
      if (!item.selectedSize.trim()) {
        setSaleError(t("errSpecifyValidSizeForPlant", { plant: item.plantName }));
        return;
      }

      const qtyNum = parseInt(item.quantity, 10);
      const priceNum = parseFloat(item.sellingPrice);

      if (isNaN(qtyNum) || qtyNum <= 0) {
        setSaleError(t("errSpecifyQty1ForPlant", { plant: item.plantName }));
        return;
      }

      if (isNaN(priceNum) || priceNum < 0) {
        setSaleError(t("errSpecifyValidPriceForPlant", { plant: item.plantName }));
        return;
      }

      const lineItem: SaleLineItem = {
        plantName: item.plantName.trim(),
        size: item.selectedSize.trim(),
        quantity: qtyNum,
        sellingPrice: roundCurrency(priceNum),
        mrpAtSale: roundCurrency(item.mrpAtSale || priceNum),
      };
      if (item.variety?.trim()) {
        lineItem.variety = item.variety.trim();
      }
      lineItems.push(lineItem);
    }

    const subtotal = roundCurrency(
      lineItems.reduce((sum, l) => sum + roundCurrency(l.quantity * l.sellingPrice), 0)
    );
    const discountNum =
      discountInput.trim() === "" ? 0 : roundCurrency(parseFloat(discountInput));
    if (isNaN(discountNum) || discountNum < 0) {
      setSaleError(t("errDiscountMin0"));
      return;
    }
    if (discountNum > subtotal) {
      setSaleError(t("errDiscountExceedsSub", { disc: discountNum, sub: subtotal }));
      return;
    }

    const netTotal = roundCurrency(subtotal - discountNum);
    const receivedNum =
      amountReceivedInput.trim() === "" ? netTotal : roundCurrency(parseFloat(amountReceivedInput));
    if (isNaN(receivedNum) || receivedNum < 0) {
      setSaleError(t("errReceivedMin0"));
      return;
    }
    if (receivedNum > netTotal) {
      setSaleError(t("errReceivedExceedsNet", { rec: receivedNum, net: netTotal }));
      return;
    }

    // Aggregate quantities across duplicate (plantName, variety, size) lines BEFORE committing
    const demands = aggregateSaleDemand(lineItems);
    for (const demand of demands) {
      const idx = findMatchingInventoryIndex(inventory, {
        plantName: demand.plantName,
        variety: demand.variety,
        plantSize: demand.size,
      });

      if (idx === -1) {
        setSaleError(t("errTxRejectedNotExist", { label: demand.label }));
        return;
      }

      const available = inventory[idx].quantityAvailable;
      if (demand.totalQuantity > available) {
        setSaleError(
          t("errInsufficientStockSale", {
            req: demand.totalQuantity,
            label: demand.label,
            avail: available,
          })
        );
        return;
      }
    }

    setIsSubmittingSale(true);
    try {
      const result = await onAddSale({
        saleDate,
        customerName: customerName.trim(),
        items: lineItems,
        subtotal,
        discountAmount: discountNum,
        totalSaleValue: netTotal,
        amountReceived: receivedNum,
        paymentMode,
      });

      if (!result.ok || !result.data) {
        setSaleError(result.error || t("errSaleFailedStock"));
        return;
      }

      openModalForSale(result.data);
      setCustomerName("");
      setDiscountInput("");
      setAmountReceivedInput("");
      setPaymentMode("Cash");
      setSaleItems([createNewDraftItem()]);
    } finally {
      setIsSubmittingSale(false);
    }
  };

  // Generate jsPDF matching live SalesRecord financials, discounts, payment status, varieties, and multi-page A5 layout (Helvetica font requires ASCII text)
  const handleDownloadPDF = (sale: SalesRecord) => {
    try {
      const jsPDF = (window as unknown as { jspdf?: { jsPDF?: any } }).jspdf?.jsPDF;
      if (!jsPDF) {
        setSaleError(t("errPdfLoading"));
        return;
      }
      const doc = new jsPDF({
        orientation: "portrait",
        unit: "mm",
        format: "a5",
      });

      const primaryGreen = [90, 90, 64];
      const darkColor = [61, 43, 31];
      const lines = getSaleLines(sale);
      const breakdown = getSaleFinancialBreakdown(sale);
      const rawSubtotal = roundCurrency(
        sale.subtotal ??
          (lines.length > 0
            ? lines.reduce((sum, l) => sum + roundCurrency(l.quantity * l.sellingPrice), 0)
            : Number(sale.totalSaleValue || 0))
      );
      const rawDiscount = roundCurrency(
        sale.discountAmount ?? Math.max(0, rawSubtotal - Number(sale.totalSaleValue || 0))
      );
      const rawNet = roundCurrency(Number(sale.totalSaleValue || 0));

      const drawFrame = () => {
        doc.setDrawColor(215, 215, 200);
        doc.setLineWidth(0.4);
        doc.rect(5, 5, 138, 200);
      };

      drawFrame();

      // Header
      doc.setFont("helvetica", "bold");
      doc.setFontSize(14.5);
      doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
      doc.text("DEVAKUSUMA NURSERY GARDENS", 12, 17);

      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      doc.setTextColor(primaryGreen[0], primaryGreen[1], primaryGreen[2]);
      doc.text("Sustainably Raised Seedlings, Plants & Fruit Grafts.", 12, 22);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(110, 110, 95);
      doc.text("Loc: Devakusuma Farms & Nursery, Kadiyam, India", 12, 26);

      doc.setDrawColor(215, 215, 200);
      doc.line(12, 30, 136, 30);

      doc.setFillColor(245, 245, 240);
      doc.rect(12, 33, 124, 7, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(primaryGreen[0], primaryGreen[1], primaryGreen[2]);
      doc.text(
        sale.status === "cancelled" ? "CANCELLED SALES INVOICE (VOID)" : "SALES INVOICE - CASH MEMO",
        15,
        38
      );

      // Meta Data
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
      doc.text(`Invoice No: ${sale.invoiceNumber}`, 15, 47);
      doc.text(`Date: ${sale.saleDate}`, 100, 47);
      doc.text(`Buyer: ${sale.customerName}`, 15, 52);
      const statusText = sale.status === "cancelled"
        ? "CANCELLED"
        : !breakdown.paymentVerified
        ? "Legacy Assumed Paid"
        : `${breakdown.paymentStatus}${sale.paymentMode ? ` (${sale.paymentMode})` : ""}`;
      doc.text(`Status: ${statusText}`, 15, 57);

      doc.line(12, 61, 136, 61);

      // Grid titles
      const drawTableHeader = (yPos: number) => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.text("Plant / Variety / Size", 15, yPos);
        doc.text("Qty", 86, yPos, { align: "right" });
        doc.text("Rate (Rs)", 110, yPos, { align: "right" });
        doc.text("Amount (Rs)", 135, yPos, { align: "right" });
        doc.line(12, yPos + 3, 136, yPos + 3);
      };

      drawTableHeader(67);

      doc.setFont("helvetica", "normal");
      let currentY = 74;

      if (lines.length > 0) {
        lines.forEach((item) => {
          if (currentY > 170) {
            doc.addPage();
            drawFrame();
            drawTableHeader(16);
            currentY = 23;
            doc.setFont("helvetica", "normal");
          }
          const varietyLabel = item.variety ? ` [${item.variety}]` : "";
          const desc = `${item.plantName}${varietyLabel} (${item.size})`;
          const safeDesc = desc.length > 36 ? `${desc.slice(0, 34)}..` : desc;
          doc.text(safeDesc, 15, currentY);
          doc.text(String(item.quantity), 86, currentY, { align: "right" });
          doc.text(item.sellingPrice.toFixed(2), 110, currentY, { align: "right" });
          doc.text((item.quantity * item.sellingPrice).toFixed(2), 135, currentY, { align: "right" });
          currentY += 6.5;
        });
      }

      if (currentY > 152) {
        doc.addPage();
        drawFrame();
        currentY = 18;
      }

      currentY += 2;
      doc.line(12, currentY, 136, currentY);
      currentY += 6;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.2);
      doc.text("Subtotal:", 96, currentY, { align: "right" });
      doc.text(`Rs ${rawSubtotal.toFixed(2)}`, 135, currentY, { align: "right" });

      if (rawDiscount > 0) {
        currentY += 5.5;
        doc.text("Discount:", 96, currentY, { align: "right" });
        doc.text(`-Rs ${rawDiscount.toFixed(2)}`, 135, currentY, { align: "right" });
      }

      currentY += 6;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9);
      doc.text("Net Payable:", 96, currentY, { align: "right" });
      doc.text(`Rs ${rawNet.toFixed(2)}`, 135, currentY, { align: "right" });

      if (sale.status !== "cancelled") {
        currentY += 5.5;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(8.2);
        doc.text(
          breakdown.paymentVerified ? "Amount Received:" : "Assumed Settled (Legacy):",
          96,
          currentY,
          { align: "right" }
        );
        doc.text(`Rs ${breakdown.amountSettled.toFixed(2)}`, 135, currentY, { align: "right" });

        if (breakdown.balanceRemaining > 0) {
          currentY += 5.5;
          doc.setFont("helvetica", "bold");
          doc.text("Balance Due:", 96, currentY, { align: "right" });
          doc.text(`Rs ${breakdown.balanceRemaining.toFixed(2)}`, 135, currentY, { align: "right" });
        }
      } else {
        currentY += 6;
        doc.setFont("helvetica", "bold");
        doc.setTextColor(180, 35, 35);
        doc.text("STATUS: CANCELLED (STOCK RESTORED)", 74, currentY, { align: "center" });
        doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
      }

      currentY += 12;
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      doc.setTextColor(primaryGreen[0], primaryGreen[1], primaryGreen[2]);
      doc.text("Thank you for choosing Devakusuma Nursery Gardens!", 74, currentY, { align: "center" });

      doc.save(`Devakusuma_Invoice_${sale.invoiceNumber}.pdf`);
    } catch (err) {
      console.error(err);
      setSaleError("Error generating PDF: " + (err instanceof Error ? err.message : String(err)));
    }
  };

  // Build WhatsApp share string with detailed line items & accurate payment breakdown
  const handleWhatsAppShare = (sale: SalesRecord) => {
    const lines = getSaleLines(sale);
    const breakdown = getSaleFinancialBreakdown(sale);
    const rawSubtotal = roundCurrency(sale.subtotal ?? Number(sale.totalSaleValue || 0));
    const rawDiscount = roundCurrency(sale.discountAmount ?? Math.max(0, rawSubtotal - Number(sale.totalSaleValue || 0)));

    let itemsStr = "";
    lines.forEach((item, index) => {
      const vLabel = item.variety ? ` [${item.variety}]` : "";
      itemsStr += `\n${index + 1}. *${item.plantName}${vLabel}* (${item.size})\n   Qty: ${item.quantity} | Rate: ₹${item.sellingPrice}\n`;
    });

    const cancelBanner = sale.status === "cancelled" ? "\n⚠️ *STATUS: CANCELLED INVOICE*\n" : "";
    const discountLine = rawDiscount > 0 ? `\nSubtotal: ₹${rawSubtotal.toFixed(2)}\nDiscount: -₹${rawDiscount.toFixed(2)}` : "";
    const balanceLine = breakdown.balanceRemaining > 0 ? `\nBalance Due: ₹${breakdown.balanceRemaining.toFixed(2)}` : "";

    const messageText = `*Devakusuma Nursery Gardens - Receipt Master*${cancelBanner}\n*Invoice:* ${sale.invoiceNumber}\n*Date:* ${sale.saleDate}\n*Buyer:* ${sale.customerName}\n\n*Item details:*${itemsStr}\n━━━━━━━━━━━━━━━${discountLine}\n*Net Total:* ₹${Number(sale.totalSaleValue || 0).toFixed(2)}\n*Paid:* ₹${breakdown.amountSettled.toFixed(2)}${balanceLine}\n━━━━━━━━━━━━━━━\n_Thank you for buying from Devakusuma Nursery Gardens!_`;
    const encoded = encodeURIComponent(messageText);
    const whatsappUrl = `https://api.whatsapp.com/send?text=${encoded}`;
    window.open(whatsappUrl, "_blank");
  };

  const handlePrint = () => {
    window.print();
  };

  // Full Multi-line + Discount + Payment Edit Save inside Invoice popup
  const handleSaveInlineEdit = () => {
    if (!latestSale) return;
    setEditError(null);

    if (!editCustomer.trim()) {
      setEditError(t("errCustomerNameRequired"));
      return;
    }
    if (editLines.length === 0) {
      setEditError(t("errMinOneLineRequired"));
      return;
    }

    for (let i = 0; i < editLines.length; i++) {
      const l = editLines[i];
      if (!Number.isInteger(l.quantity) || l.quantity <= 0) {
        setEditError(t("errEditLineQty", { num: i + 1, plant: l.plantName }));
        return;
      }
      if (!Number.isFinite(l.sellingPrice) || l.sellingPrice < 0) {
        setEditError(t("errEditLinePrice", { num: i + 1, plant: l.plantName }));
        return;
      }
    }

    const subtotal = roundCurrency(
      editLines.reduce((sum, l) => sum + roundCurrency(l.quantity * l.sellingPrice), 0)
    );
    const discountNum = editDiscount.trim() === "" ? 0 : roundCurrency(parseFloat(editDiscount));
    if (isNaN(discountNum) || discountNum < 0 || discountNum > subtotal) {
      setEditError(t("errEditDiscountRange", { max: subtotal }));
      return;
    }
    const netTotal = roundCurrency(subtotal - discountNum);
    const receivedNum = editAmountReceived.trim() === "" ? netTotal : roundCurrency(parseFloat(editAmountReceived));
    if (isNaN(receivedNum) || receivedNum < 0 || receivedNum > netTotal) {
      setEditError(t("errEditReceivedRange", { max: netTotal }));
      return;
    }

    const updated: SalesRecord = {
      ...latestSale,
      saleDate: editDate,
      customerName: editCustomer.trim(),
      items: editLines.map((l) => ({ ...l, sellingPrice: roundCurrency(l.sellingPrice) })),
      subtotal,
      discountAmount: discountNum,
      totalSaleValue: netTotal,
      amountReceived: receivedNum,
      paymentMode: editPaymentMode,
      // Clear legacy single-line fields if converted/edited via items array so getSaleLines stays canonical
      ...(editLines.length === 1
        ? {
            plantName: editLines[0].plantName,
            variety: editLines[0].variety,
            plantSize: editLines[0].size,
            quantitySold: editLines[0].quantity,
            sellingPrice: editLines[0].sellingPrice,
          }
        : {}),
    };

    if (onUpdateSale) {
      const res = onUpdateSale(updated);
      if (!res.ok) {
        setEditError(res.error || t("errCouldNotUpdateInvoice"));
        return;
      }
      setLatestSale(res.data || updated);
    } else {
      setLatestSale(updated);
    }
    setIsEditingInvoice(false);
  };

  const handleConfirmCancelInvoice = () => {
    if (!latestSale) return;
    setEditError(null);
    const res = onDeleteSale?.(latestSale.id, cancelReason.trim() || "Cancelled by operator");
    if (res && !res.ok) {
      setEditError(res.error || t("errCouldNotCancelInvoice"));
      return;
    }
    // Keep modal open or update latestSale snapshot cleanly
    setLatestSale({
      ...latestSale,
      status: "cancelled",
      stockRestored: true,
      cancelledAt: new Date().toISOString(),
      cancellationReason: cancelReason.trim() || "Cancelled by operator",
    });
    setShowCancelConfirm(false);
    setIsEditingInvoice(false);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 text-editorial-dark" id="sales-module">
      {/* Sales input form */}
      <div className="lg:col-span-2 space-y-6">
        <div className="border border-editorial-primary/10 bg-white p-6 md:p-8 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-sans uppercase tracking-[0.2em] font-semibold text-editorial-primary">
                {t("outflowAccountsBadge")}
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-editorial-accent"></span>
              <span className="text-[10px] font-mono uppercase tracking-wider text-editorial-primary/70">
                {t("posRegistersBadge")}
              </span>
            </div>
            <h2 className="text-2xl md:text-3xl font-serif font-semibold text-editorial-dark tracking-tight">
              {t("sellPlantsTitle")}
            </h2>
            <p className="text-sm text-editorial-primary/80 max-w-2xl font-serif italic">
              {t("sellPlantsSubtitle")}
            </p>
          </div>
        </div>

        {isReadOnly ? (
          <div className="bg-stone-50 border border-stone-200 p-8 rounded-2xl shadow-xs text-center space-y-4 py-20">
            <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center mx-auto text-stone-500">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <div className="space-y-1.5 max-w-sm mx-auto">
              <h3 className="font-serif text-[15px] font-bold text-stone-800">
                {t("salesDisabledTitle")}
              </h3>
              <p className="text-xs text-stone-500 leading-relaxed font-serif italic">
                {t("salesDisabledDesc")}
              </p>
            </div>
          </div>
        ) : (
          <form
            id="form-record-sale"
            onSubmit={handleSaleSubmit}
            className="bg-white p-6 md:p-8 border border-editorial-primary/10 rounded-2xl shadow-sm space-y-6"
          >
            {/* Meta client fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("dateOfSale")}</label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-3.5 h-4 w-4 text-editorial-primary/40" />
                  <input
                    id="sale-date"
                    type="date"
                    required
                    value={saleDate}
                    onChange={(e) => setSaleDate(e.target.value)}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg pl-10 pr-3 py-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("customerNameBuyer")}</label>
                <div className="relative">
                  <User className="absolute left-3 top-3.5 h-4 w-4 text-editorial-primary/40" />
                  <input
                    id="customer-name"
                    type="text"
                    required
                    placeholder={t("customerPlaceholder")}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg pl-10 pr-3 py-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Dynamic Items Multi-line list */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-stone-200 pb-2 gap-2 flex-wrap">
                <h3 className="text-xs uppercase tracking-wider font-bold text-editorial-primary font-sans">
                  {t("botanicalItemsList")}
                </h3>
                <span className="text-[10px] text-editorial-primary/60 font-mono">
                  {saleItems.length} {saleItems.length === 1 ? t("speciesLineSingle") : t("speciesLinePlural")}
                </span>
              </div>

              <div className="space-y-4">
                {saleItems.map((row, index) => {
                  // Get available sizes in stock for the selected species name
                  const sizesInStock = inventory.filter(
                    (item) => normalizePlantName(item.plantName) === normalizePlantName(row.plantName)
                  );

                  // Find inventory card to view dynamic stock quantities
                  const matchedIdx = findMatchingInventoryIndex(inventory, {
                    plantName: row.plantName,
                    variety: row.variety,
                    plantSize: row.selectedSize,
                  });
                  const currentlyMatchedInv = matchedIdx !== -1 ? inventory[matchedIdx] : undefined;

                  const maxStockAlert = currentlyMatchedInv ? currentlyMatchedInv.quantityAvailable : 0;
                  const rowKey = getCanonicalPlantKey(row.plantName, row.variety, row.selectedSize);
                  const totalCombinedForKey = saleItems.reduce((sum, it) => {
                    if (
                      it.plantName.trim() &&
                      it.selectedSize.trim() &&
                      getCanonicalPlantKey(it.plantName, it.variety, it.selectedSize) === rowKey
                    ) {
                      return sum + (parseInt(it.quantity, 10) || 0);
                    }
                    return sum;
                  }, 0);

                  return (
                    <div
                      key={row.id}
                      className="border border-stone-250 p-4 rounded-xl bg-stone-50/40 relative space-y-4 shadow-xs"
                    >
                      {/* Delete index icon tag */}
                      {saleItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeItemRow(row.id)}
                          className="absolute top-3 right-3 text-red-500 hover:text-red-700 bg-white p-1 rounded-full border border-stone-150 transition cursor-pointer"
                          title={t("removeItemLineTooltip")}
                        >
                          <Trash className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <div className="text-[10px] font-bold text-editorial-primary font-sans uppercase">
                        {t("specimenNumber", { num: index + 1 })}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Select Plant Name */}
                        <div className="space-y-1">
                          <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/70">
                            {t("selectPlantLabel")}
                          </label>
                          <select
                            required
                            value={row.plantName}
                            onChange={(e) => updateItemRow(row.id, { plantName: e.target.value })}
                            className="w-full text-xs font-serif bg-white border border-stone-200 rounded-lg p-2.5 text-editorial-dark outline-none focus:border-editorial-accent"
                          >
                            <option value="">{t("chooseSpeciesOpt")}</option>
                            {uniquePlantNames.map((nm) => (
                              <option key={nm} value={nm}>
                                {nm}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Select Size matching dynamic inventory entries */}
                        <div className="space-y-1">
                          <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/70">
                            {t("availableSizesLabel")} {currentlyMatchedInv ? t("inStockParen", { count: maxStockAlert }) : ""}
                          </label>
                          <input
                            required
                            disabled={!row.plantName}
                            type="text"
                            placeholder={!row.plantName ? t("selectPlantFirstPh") : t("selectOrTypeSizePh")}
                            value={row.selectedSize}
                            onChange={(e) => updateItemRow(row.id, { selectedSize: e.target.value })}
                            className="w-full text-xs font-mono bg-white border border-stone-200 rounded-lg p-2.5 text-editorial-dark outline-none focus:border-editorial-accent disabled:opacity-50"
                            list={`sizes-autocomplete-${row.id}`}
                          />
                          <datalist id={`sizes-autocomplete-${row.id}`}>
                            {sizesInStock.map((inv) => (
                              <option key={inv.id} value={inv.plantSize}>
                                {inv.plantSize}{inv.variety ? ` [${inv.variety}]` : ""} ({t("availableShort")}: {inv.quantityAvailable})
                              </option>
                            ))}
                          </datalist>
                        </div>
                      </div>

                      {/* Quantity & Editable Price */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="space-y-1">
                          <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/70">
                            {t("quantityToSell")}
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            required
                            disabled={!row.selectedSize}
                            value={row.quantity}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "" || /^\d+$/.test(val)) {
                                updateItemRow(row.id, { quantity: val });
                              }
                            }}
                            className="w-full text-xs font-mono bg-white border border-stone-200 rounded-lg p-2 text-editorial-dark focus:border-editorial-accent disabled:opacity-50"
                            placeholder="e.g. 1"
                          />
                        </div>

                        <div className="space-y-1">
                          <span className="flex justify-between items-center">
                            <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/70">
                              {t("sellingPricePerUnit")}
                            </label>
                            {row.mrpAtSale > 0 && (
                              <span className="text-[8px] font-mono text-stone-500 italic">{t("mrpLabel", { price: row.mrpAtSale })}</span>
                            )}
                          </span>
                          <input
                            type="text"
                            inputMode="decimal"
                            required
                            disabled={!row.selectedSize}
                            value={row.sellingPrice}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                updateItemRow(row.id, { sellingPrice: val });
                              }
                            }}
                            className="w-full text-xs font-mono bg-white border border-stone-200 rounded-lg p-2 text-editorial-dark focus:border-editorial-accent disabled:opacity-50"
                            placeholder="₹"
                          />
                        </div>
                      </div>

                      {/* Inline stock alarm (checks both single row and combined total across duplicate lines) */}
                      {currentlyMatchedInv && (parseInt(row.quantity, 10) > maxStockAlert || totalCombinedForKey > maxStockAlert) && (
                        <div className="bg-red-50 text-red-800 text-[11px] p-2.5 rounded-lg flex items-center gap-2 border border-red-100">
                          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                          <span>
                            <strong>{t("lowStockErrorPrefix")}</strong>{" "}
                            {totalCombinedForKey > parseInt(row.quantity, 10)
                              ? t("lowStockCombinedMsg", { total: totalCombinedForKey, max: maxStockAlert })
                              : t("lowStockSingleMsg", { max: maxStockAlert })}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Add plant row trigger */}
              <button
                type="button"
                onClick={addItemRow}
                className="w-full py-2 border-2 border-dashed border-stone-250 hover:bg-stone-50 transition text-editorial-primary text-xs font-bold uppercase tracking-wider rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {t("addAnotherPlantRow")}
              </button>
            </div>

            {/* Aggregated Validation / Transaction Rejection Banner */}
            {(aggregatedValidationIssues.length > 0 || saleError) && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 space-y-1.5 text-xs text-red-800">
                <div className="flex items-center gap-2 font-bold uppercase tracking-wider text-[10px]">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  {t("stockValidationAlert")}
                </div>
                {saleError && <p className="font-medium">{saleError}</p>}
                {aggregatedValidationIssues.map((issue) => (
                  <p key={issue.key} className="font-mono text-[11px]">
                    • {issue.message}
                  </p>
                ))}
              </div>
            )}

            {/* Discount & Payment Collection + Summary */}
            <div className="bg-editorial-bg border border-editorial-primary/10 rounded-2xl p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">
                    {t("invoiceDiscountLabel")}
                  </label>
                  <input
                    id="sale-discount"
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    value={discountInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setDiscountInput(val);
                      }
                    }}
                    className="w-full text-xs font-mono bg-white border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark outline-none focus:border-editorial-primary/40"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">
                    {t("amountReceivedLabel")}
                  </label>
                  <input
                    id="sale-amount-received"
                    type="text"
                    inputMode="decimal"
                    placeholder={`${netTotalDraft} ${t("fullTag")}`}
                    value={amountReceivedInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setAmountReceivedInput(val);
                      }
                    }}
                    className="w-full text-xs font-mono bg-white border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark outline-none focus:border-editorial-primary/40"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">
                    {t("paymentMode")}
                  </label>
                  <select
                    id="sale-payment-mode"
                    value={paymentMode}
                    onChange={(e) => setPaymentMode(e.target.value)}
                    className="w-full text-xs font-sans bg-white border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark outline-none focus:border-editorial-primary/40"
                  >
                    <option value="Cash">{translatePaymentMode("Cash", language)}</option>
                    <option value="UPI">{translatePaymentMode("UPI", language)}</option>
                    <option value="Bank transfer">{translatePaymentMode("Bank transfer", language)}</option>
                    <option value="Other">{translatePaymentMode("Other", language)}</option>
                  </select>
                </div>
              </div>

              <div className="border-t border-editorial-primary/10 pt-3 space-y-1.5 select-none">
                <div className="flex justify-between text-xs font-mono text-editorial-primary">
                  <span>{t("itemsSubtotalLabel")}</span>
                  <span>₹{subtotalDraft.toLocaleString("en-IN")}</span>
                </div>
                {parsedDiscountDraft > 0 && (
                  <div className="flex justify-between text-xs font-mono text-amber-800">
                    <span>{t("discountLabel")}</span>
                    <span>-₹{parsedDiscountDraft.toLocaleString("en-IN")}</span>
                  </div>
                )}
                <div className="flex justify-between items-center text-base font-bold text-editorial-dark pt-1">
                  <span className="font-serif">{t("netBillingTotalLabel")}</span>
                  <span className="font-mono tracking-tight text-xl underline underline-offset-4 decoration-editorial-accent">
                    ₹{netTotalDraft.toLocaleString("en-IN")}
                  </span>
                </div>
                {balanceDueDraft > 0 && (
                  <div className="flex justify-between text-xs font-mono font-bold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                    <span>{t("balanceDueReceivableLabel")}</span>
                    <span>₹{balanceDueDraft.toLocaleString("en-IN")}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                id="confirm-sale-btn"
                disabled={isSubmittingSale || saleItems.some(it => !it.plantName || !it.selectedSize || (parseInt(it.quantity, 10) || 0) === 0)}
                className={`w-full py-3.5 px-4 rounded-full font-bold text-xs uppercase tracking-widest transition flex items-center justify-center gap-2 cursor-pointer shadow-sm ${
                  isSubmittingSale || saleItems.some(it => !it.plantName || !it.selectedSize || (parseInt(it.quantity, 10) || 0) === 0)
                    ? "bg-stone-200 text-stone-400 border border-stone-300/40 cursor-not-allowed"
                    : "bg-editorial-primary hover:bg-editorial-dark text-white"
                }`}
              >
                <FileText className="w-4 h-4" />
                {isSubmittingSale ? t("securingInvoice") : t("registerSalePrintBill")}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* History of sales on right panel */}
      <div className="space-y-4">
        <h3 className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold">{t("recentSoldReceipts")}</h3>
        <div className="bg-white border border-editorial-primary/10 rounded-2xl p-5 shadow-xs divide-y divide-editorial-primary/5 max-h-[540px] overflow-y-auto">
          {sales.length === 0 ? (
            <p className="text-xs text-editorial-primary/40 italic text-center py-10 font-serif">
              {t("noSalesYet")}
            </p>
          ) : (
            [...sales].reverse().slice(0, 20).map((sal) => {
              const lines = getSaleLines(sal);
              const headerDesc =
                lines.length > 0
                  ? lines.map((it) => it.plantName).join(", ")
                  : sal.plantName || t("unknownSpecies");
              const numItemsStr = `${lines.length || 1} ${(lines.length || 1) === 1 ? t("itemSingle") : t("itemPlural")}`;
              const isCancelled = sal.status === "cancelled";
              const breakdown = getSaleFinancialBreakdown(sal);

              return (
                <div
                  key={sal.id}
                  className={`py-4 first:pt-0 last:pb-0 space-y-2 hover:bg-editorial-primary/5 cursor-pointer rounded-lg px-2 -mx-2 transition ${
                    isCancelled ? "opacity-70" : ""
                  }`}
                  onClick={() => openModalForSale(sal)}
                  title={t("reviewInvoiceTooltip")}
                >
                  <div className="flex justify-between items-start border-b border-editorial-primary/5 pb-1.5 gap-2">
                    <div className="min-w-0 flex-1">
                      <h4 className={`text-[13px] font-serif font-bold text-editorial-dark truncate leading-tight ${isCancelled ? "line-through" : ""}`}>
                        {headerDesc}
                      </h4>
                      <p className="text-[10px] text-editorial-primary/70 font-sans tracking-wide truncate mt-0.5">
                        {t("customerPrefix")} {sal.customerName} &bull; {numItemsStr}
                      </p>
                    </div>
                    <div className="text-right shrink-0 flex flex-col items-end gap-1">
                      <span className="text-[9px] text-editorial-primary/60 font-mono whitespace-nowrap">
                        {sal.invoiceNumber}
                      </span>
                      {sal.offlinePendingSync && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[8px] font-sans font-bold uppercase">
                          <CloudOff className="w-2.5 h-2.5" /> {t("offlineSync")}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Pricing & payment grid summary */}
                  <div className="flex justify-between items-center text-[11px] bg-stone-50 border border-stone-200/40 p-2 rounded-lg font-mono text-editorial-dark gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[8px] font-sans font-bold uppercase tracking-wider ${
                      isCancelled
                        ? "bg-red-100 text-red-700"
                        : !breakdown.paymentVerified
                        ? "bg-stone-200 text-stone-700"
                        : breakdown.paymentStatus === "Paid"
                        ? "bg-emerald-100 text-emerald-800"
                        : breakdown.paymentStatus === "Partial"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-red-100 text-red-700"
                    }`}>
                      {isCancelled
                        ? t("badgeCancelled")
                        : !breakdown.paymentVerified
                        ? t("legacyAssumedLabel")
                        : translatePaymentStatus(breakdown.paymentStatus, language)}
                    </span>
                    <div className="text-right">
                      <span className={`font-bold text-editorial-dark ${isCancelled ? "line-through text-stone-400" : ""}`}>
                        ₹{sal.totalSaleValue}
                      </span>
                      {!isCancelled && breakdown.balanceRemaining > 0 && (
                        <span className="block text-[9px] text-amber-800 font-semibold">
                          {t("duePrefix")} ₹{breakdown.balanceRemaining}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* INVOICE MODAL POPUP */}
      {showInvoiceModal && latestSale && (
        <div className="fixed inset-0 bg-editorial-dark/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50" id="invoice-modal">
          <div className="bg-white w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-editorial-primary/10 overflow-hidden shadow-2xl flex flex-col max-h-[92dvh] pb-safe animate-fadeIn">
            {/* Header toolbar */}
            <div className="bg-editorial-primary text-white px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle className="w-5 h-5 text-editorial-accent-light" />
                <span className="font-sans uppercase tracking-wider text-xs font-bold">
                  {latestSale.status === "cancelled"
                    ? t("cancelledInvoiceVoid")
                    : isEditingInvoice
                    ? t("editingTransaction")
                    : t("transactionConfirmed")}
                </span>
              </div>
              <button
                id="btn-close-invoice"
                onClick={() => {
                  setShowInvoiceModal(false);
                  setIsEditingInvoice(false);
                  setShowCancelConfirm(false);
                }}
                className="hover:bg-editorial-dark/40 p-1.5 rounded-full transition cursor-pointer"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>

            {/* Visual Paper Invoice Slip */}
            <div className="p-6 md:p-8 overflow-y-auto space-y-4 text-editorial-dark bg-[#FAFAF8] font-sans border-b border-editorial-primary/5">
              {isEditingInvoice ? (
                <div className="space-y-4 text-xs">
                  <div className="text-center space-y-1 pb-2 border-b border-editorial-primary/10">
                    <h4 className="text-[10px] font-sans font-bold uppercase tracking-widest text-[#5A5A40]">{t("editPosReceiptHeading")}</h4>
                    <p className="text-[9px] text-editorial-primary/70 font-mono">{t("codePrefix")} {latestSale.invoiceNumber}</p>
                  </div>

                  {editError && (
                    <div className="bg-red-50 border border-red-200 text-red-800 text-[11px] rounded-lg p-2.5 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>{editError}</span>
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("saleDateLabel")}</label>
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="w-full text-xs font-mono bg-white border border-editorial-primary/10 rounded-lg p-2 text-editorial-dark outline-none focus:border-editorial-primary/30"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("buyerCustomerLabel")}</label>
                        <input
                          type="text"
                          value={editCustomer}
                          onChange={(e) => setEditCustomer(e.target.value)}
                          className="w-full text-xs font-serif bg-white border border-editorial-primary/10 rounded-lg p-2 text-editorial-dark outline-none focus:border-editorial-primary/30"
                        />
                      </div>
                    </div>

                    {/* Multi-line Editable Items */}
                    <div className="space-y-2">
                      <label className="text-[9px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("lineItemsLabel")}</label>
                      {editLines.map((line, lineIdx) => (
                        <div key={lineIdx} className="bg-white border border-stone-200 rounded-xl p-2.5 space-y-2">
                          <div className="flex justify-between items-center text-[11px]">
                            <span className="font-serif font-bold text-editorial-dark">
                              {line.plantName}{line.variety ? ` [${line.variety}]` : ""} ({line.size})
                            </span>
                            <span className="font-mono font-semibold text-editorial-primary">
                              ₹{roundCurrency(line.quantity * line.sellingPrice).toLocaleString("en-IN")}
                            </span>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="text-[8px] uppercase text-stone-500 font-bold">{t("qty")}</label>
                              <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                value={line.quantity || ""}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === "" || /^\d+$/.test(val)) {
                                    const q = val === "" ? 0 : parseInt(val, 10);
                                    setEditLines(editLines.map((it, idx) => idx === lineIdx ? { ...it, quantity: q } : it));
                                  }
                                }}
                                className="w-full text-xs font-mono bg-editorial-bg border border-stone-200 rounded p-1.5 text-editorial-dark"
                              />
                            </div>
                            <div>
                              <label className="text-[8px] uppercase text-stone-500 font-bold">{t("rateLabel")}</label>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={line.sellingPrice}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === "" || /^\d*\.?\d*$/.test(val)) {
                                    const p = val === "" ? 0 : parseFloat(val);
                                    setEditLines(editLines.map((it, idx) => idx === lineIdx ? { ...it, sellingPrice: p } : it));
                                  }
                                }}
                                className="w-full text-xs font-mono bg-editorial-bg border border-stone-200 rounded p-1.5 text-editorial-dark"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Discount & Payment Edit */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div className="space-y-1">
                        <label className="text-[8px] font-sans font-bold uppercase text-editorial-primary/80">{t("discountShortLabel")}</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editDiscount}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "" || /^\d*\.?\d*$/.test(val)) setEditDiscount(val);
                          }}
                          className="w-full text-xs font-mono bg-white border border-editorial-primary/15 rounded-lg p-2 text-editorial-dark"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[8px] font-sans font-bold uppercase text-editorial-primary/80">{t("receivedShortLabel")}</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editAmountReceived}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (val === "" || /^\d*\.?\d*$/.test(val)) setEditAmountReceived(val);
                          }}
                          className="w-full text-xs font-mono bg-white border border-editorial-primary/15 rounded-lg p-2 text-editorial-dark"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[8px] font-sans font-bold uppercase text-editorial-primary/80">{t("modeShortLabel")}</label>
                        <select
                          value={editPaymentMode}
                          onChange={(e) => setEditPaymentMode(e.target.value)}
                          className="w-full text-xs font-sans bg-white border border-editorial-primary/15 rounded-lg p-2 text-editorial-dark"
                        >
                          <option value="Cash">{translatePaymentMode("Cash", language)}</option>
                          <option value="UPI">{translatePaymentMode("UPI", language)}</option>
                          <option value="Bank transfer">{translatePaymentMode("Bank transfer", language)}</option>
                          <option value="Other">{translatePaymentMode("Other", language)}</option>
                        </select>
                      </div>
                    </div>

                    {(() => {
                      const sub = roundCurrency(editLines.reduce((s, l) => s + roundCurrency(l.quantity * l.sellingPrice), 0));
                      const disc = roundCurrency(parseFloat(editDiscount || "0") || 0);
                      const net = roundCurrency(Math.max(0, sub - disc));
                      return (
                        <div className="bg-editorial-bg p-3.5 rounded-xl border border-editorial-primary/15 flex justify-between items-center mt-2 select-none">
                          <span className="text-[11px] font-serif italic text-editorial-primary">{t("recomputedNetTotal")}</span>
                          <span className="text-[15px] font-mono font-bold text-editorial-dark">
                            ₹{net.toFixed(2)}
                          </span>
                        </div>
                      );
                    })()}
                  </div>

                  <div className="flex gap-2.5 pt-3">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingInvoice(false);
                        setEditError(null);
                      }}
                      className="flex-1 py-2.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-stone-100 hover:bg-stone-200 text-stone-600 transition cursor-pointer"
                    >
                      {t("discard")}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveInlineEdit}
                      className="flex-1 py-2.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-editorial-primary hover:bg-editorial-dark text-white transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {t("save")}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {latestSale.status === "cancelled" && (
                    <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-center space-y-1">
                      <p className="text-[10px] font-sans font-extrabold uppercase tracking-widest text-red-700">
                        {t("cancelledStockRestoredBanner")}
                      </p>
                      {latestSale.cancellationReason && (
                        <p className="text-[11px] font-serif italic">{latestSale.cancellationReason}</p>
                      )}
                    </div>
                  )}

                  {latestSale.offlinePendingSync && (
                    <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-xl p-2.5 text-center text-[10px] font-sans font-semibold flex items-center justify-center gap-1.5">
                      <CloudOff className="w-3.5 h-3.5" />
                      {t("issuedOfflineSyncBanner")}
                    </div>
                  )}

                  {editError && (
                    <div className="bg-red-50 border border-red-200 text-red-800 text-[11px] rounded-lg p-2.5 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                      <span>{editError}</span>
                    </div>
                  )}

                  <div className="text-center space-y-0.5">
                    <h3 className="text-lg font-serif font-bold text-editorial-dark tracking-tight uppercase">{t("nurseryTitle")}</h3>
                    <p className="text-[9px] font-sans uppercase tracking-[0.1em] text-editorial-primary/80">{t("liveBotanicalGreenhouse")}</p>
                    <p className="text-[9px] font-mono text-editorial-primary/50">{t("farmsNurseryLoc")}</p>
                    <div className="border-b border-dashed border-editorial-primary/20 my-3"></div>
                    <h4 className="text-[10px] font-sans font-bold uppercase tracking-widest text-[#5A5A40]">{t("posSalesMemoHeading")}</h4>
                  </div>

                  <div className="text-[11px] space-y-1.5 font-mono text-editorial-dark">
                    <div className="flex justify-between">
                      <span className="text-editorial-primary/70">{t("invoiceCodeLabel")}</span>
                      <span className="font-bold">{latestSale.invoiceNumber}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-editorial-primary/70">{t("saleDateColon")}</span>
                      <span>{latestSale.saleDate}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-editorial-primary/70">{t("buyerNameColon")}</span>
                      <span className="font-semibold">{latestSale.customerName}</span>
                    </div>
                  </div>

                  <div className="border-t border-dashed border-editorial-primary/20 my-3"></div>

                  {/* Dynamic Items list */}
                  <div className="space-y-3 text-xs">
                    <div className="flex justify-between font-sans font-bold text-editorial-primary/80 text-[9px] uppercase tracking-wider border-b border-dashed border-stone-200 pb-1">
                      <span>{t("speciesAndSizeHeader")}</span>
                      <span className="text-right">{t("lineTotalHeader")}</span>
                    </div>

                    {getSaleLines(latestSale).map((item, idx) => (
                      <div key={idx} className="flex justify-between items-start font-mono text-editorial-dark py-1.5 border-b border-stone-100 last:border-b-0">
                        <div>
                          <p className="font-serif font-bold text-[13px]">
                            {item.plantName}
                            {item.variety ? <span className="text-[11px] font-normal text-editorial-primary/70"> [{item.variety}]</span> : null}
                          </p>
                          <p className="text-[10px] text-editorial-primary/70 mt-0.5">
                            {t("size")}: {item.size} &bull; {item.quantity} x ₹{item.sellingPrice}
                          </p>
                        </div>
                        <span className="font-bold text-[13px] text-editorial-dark">
                          ₹{roundCurrency(item.quantity * item.sellingPrice).toLocaleString("en-IN")}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="border-b border-dashed border-editorial-primary/20 my-3"></div>

                  {(() => {
                    const breakdown = getSaleFinancialBreakdown(latestSale);
                    const rawSub = roundCurrency(latestSale.subtotal ?? latestSale.totalSaleValue);
                    const rawDisc = roundCurrency(latestSale.discountAmount ?? Math.max(0, rawSub - latestSale.totalSaleValue));
                    return (
                      <div className="bg-editorial-bg/60 border border-editorial-primary/10 p-4 rounded-xl text-editorial-dark space-y-1.5 font-mono text-xs">
                        {rawDisc > 0 && (
                          <>
                            <div className="flex justify-between text-editorial-primary/80">
                              <span>{t("subtotalColon")}</span>
                              <span>₹{rawSub.toFixed(2)}</span>
                            </div>
                            <div className="flex justify-between text-amber-800">
                              <span>{t("discountLabel")}</span>
                              <span>-₹{rawDisc.toFixed(2)}</span>
                            </div>
                          </>
                        )}
                        <div className="flex justify-between items-center pt-1">
                          <span className="text-xs font-sans uppercase tracking-wider font-bold text-editorial-primary">
                            {latestSale.status === "cancelled" ? t("originalTotalColon") : t("netTotalColon")}
                          </span>
                          <span className={`text-xl font-bold text-editorial-dark ${latestSale.status === "cancelled" ? "line-through text-stone-400" : ""}`}>
                            ₹{Number(latestSale.totalSaleValue || 0).toFixed(2)}
                          </span>
                        </div>
                        {latestSale.status !== "cancelled" && (
                          <div className="pt-1 border-t border-editorial-primary/10 flex justify-between items-center text-[11px]">
                            <span className="text-editorial-primary/80">
                              {breakdown.paymentVerified
                                ? t("paidWithModeLabel", { mode: translatePaymentMode(latestSale.paymentMode || "Cash", language) })
                                : t("legacyAssumedPaidLabel")}:
                            </span>
                            <span className="font-bold">₹{breakdown.amountSettled.toFixed(2)}</span>
                          </div>
                        )}
                        {latestSale.status !== "cancelled" && breakdown.balanceRemaining > 0 && (
                          <div className="flex justify-between items-center text-[11px] text-amber-800 font-bold">
                            <span>{t("balanceDueColon")}</span>
                            <span>₹{breakdown.balanceRemaining.toFixed(2)}</span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <p className="text-[10px] text-editorial-primary/70 text-center italic font-serif leading-relaxed pt-2">
                    {t("thankYouGreenFooter")}
                  </p>
                </>
              )}
            </div>

            {/* Action buttons inside paper popup */}
            <div className="p-5 bg-white border-t border-editorial-primary/10 flex flex-col gap-3.5 shrink-0">
              {!isEditingInvoice && (
                <>
                  <button
                    id="btn-pdf-download"
                    onClick={() => handleDownloadPDF(latestSale)}
                    className="w-full bg-editorial-primary hover:bg-editorial-dark text-white font-bold text-xs uppercase tracking-widest py-3 rounded-full transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                  >
                    <Download className="w-4 h-4" />
                    {t("downloadPdfInvoice")}
                  </button>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      id="btn-whatsapp-share"
                      onClick={() => handleWhatsAppShare(latestSale)}
                      className="bg-white hover:bg-editorial-bg text-editorial-dark border border-editorial-primary/15 font-bold text-[10px] font-sans uppercase tracking-[0.12em] py-2.5 rounded-full transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-editorial-primary" />
                      {t("whatsAppBtn")}
                    </button>
                    <button
                      id="btn-invoice-print"
                      onClick={handlePrint}
                      className="bg-white hover:bg-editorial-bg text-editorial-dark border border-editorial-primary/15 font-bold text-[10px] font-sans uppercase tracking-[0.12em] py-2.5 rounded-full transition flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5 text-editorial-primary" />
                      {t("printMemoBtn")}
                    </button>
                  </div>

                  {canEditOrCancelSale && latestSale.status !== "cancelled" && !showCancelConfirm && (
                    <div className="grid grid-cols-2 gap-3 border-t border-editorial-primary/10 pt-3.5 mt-1">
                      <button
                        onClick={() => openEditModeForSale(latestSale)}
                        className="bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200 font-bold text-[10px] font-sans uppercase tracking-[0.12em] py-2.5 rounded-full transition flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-stone-600" />
                        {t("editMemoBtn")}
                      </button>
                      <button
                        onClick={() => setShowCancelConfirm(true)}
                        className="bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-bold text-[10px] font-sans uppercase tracking-[0.12em] py-2.5 rounded-full transition flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-600" />
                        {t("cancelInvoiceBtn")}
                      </button>
                    </div>
                  )}

                  {canEditOrCancelSale && showCancelConfirm && latestSale.status !== "cancelled" && (
                    <div className="border-t border-red-200 pt-3 space-y-2.5 bg-red-50/50 p-3 rounded-xl">
                      <p className="text-[11px] font-serif text-red-900 font-semibold">
                        {t("cancelInvoiceConfirmText", { inv: latestSale.invoiceNumber })}
                      </p>
                      <input
                        type="text"
                        placeholder={t("cancelReasonPh")}
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        className="w-full text-xs bg-white border border-red-200 rounded-lg px-2.5 py-2 text-editorial-dark"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setShowCancelConfirm(false)}
                          className="flex-1 py-2 rounded-full text-[10px] font-sans font-bold uppercase bg-white border border-stone-200 text-stone-600 cursor-pointer"
                        >
                          {t("keepActiveBtn")}
                        </button>
                        <button
                          type="button"
                          onClick={handleConfirmCancelInvoice}
                          className="flex-1 py-2 rounded-full text-[10px] font-sans font-bold uppercase bg-red-600 hover:bg-red-700 text-white cursor-pointer"
                        >
                          {t("confirmCancelBtn")}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
