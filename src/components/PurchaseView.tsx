import React, { useState, useRef } from "react";
import { PurchaseRecord, InventoryItem, InventoryOperationResult } from "../types";
import { ShoppingCart, Plus, Calendar, User, Sparkles, Edit2, Trash2, X, Save, AlertTriangle, Check } from "lucide-react";
import { useLanguage, translatePaymentMode, translatePaymentStatus } from "../lib/LanguageContext";
import { findMatchingInventoryIndex, normalizePlantName } from "../lib/inventoryEngine";
import { getLocalDateString, getPurchaseFinancialBreakdown, roundCurrency } from "../lib/financeEngine";

interface PurchaseViewProps {
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  onAddPurchase: (
    purchase: Omit<PurchaseRecord, "id">,
    targetSellingPriceForNew: number
  ) => InventoryOperationResult<PurchaseRecord>;
  onDeletePurchase?: (purchaseId: string) => InventoryOperationResult;
  onUpdatePurchase?: (purchase: PurchaseRecord) => InventoryOperationResult<PurchaseRecord>;
  isReadOnly?: boolean;
  canDeletePurchase?: boolean;
  prefilledPurchase?: { plantName: string; plantSize: string } | null;
  onClearPrefilled?: () => void;
}

export default function PurchaseView({
  inventory,
  purchases,
  onAddPurchase,
  onDeletePurchase,
  onUpdatePurchase,
  isReadOnly = false,
  canDeletePurchase = !isReadOnly,
  prefilledPurchase = null,
  onClearPrefilled,
}: PurchaseViewProps) {
  const { t, language } = useLanguage();
  const [purchaseDate, setPurchaseDate] = useState(() => getLocalDateString());
  const [supplierName, setSupplierName] = useState("");
  const [plantName, setPlantName] = useState("");
  const [variety, setVariety] = useState("");
  const [plantSize, setPlantSize] = useState("");
  const [quantityPurchased, setQuantityPurchased] = useState("");
  const [costPerUnit, setCostPerUnit] = useState("");
  const [expectedSellingPrice, setExpectedSellingPrice] = useState("");
  const [amountPaid, setAmountPaid] = useState("");
  const [paymentMode, setPaymentMode] = useState("Cash");
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Purchase Edit Modal State
  const [editingPurchase, setEditingPurchase] = useState<PurchaseRecord | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [deletingPurchase, setDeletingPurchase] = useState<PurchaseRecord | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Track last plantName user typed so background inventory refreshes don't overwrite plantSize mid-entry
  const lastAutoSizePlantRef = useRef<string>("");

  // Listen for automatic prefilled values (e.g. from Low Stock Restock flow)
  React.useEffect(() => {
    if (prefilledPurchase) {
      setPlantName(prefilledPurchase.plantName);
      setPlantSize(prefilledPurchase.plantSize);
      lastAutoSizePlantRef.current = prefilledPurchase.plantName.trim().toLowerCase();
      if (onClearPrefilled) {
        onClearPrefilled();
      }
    }
  }, [prefilledPurchase, onClearPrefilled]);

  // Unique sizes existing in inventory for this specific plant name
  const existingSizesForPlant = React.useMemo(() => {
    if (!plantName.trim()) return [];
    return Array.from(
      new Set(
        inventory
          .filter((item) => normalizePlantName(item.plantName) === normalizePlantName(plantName))
          .map((item) => item.plantSize)
      )
    );
  }, [plantName, inventory]);

  // Auto-select default size ONLY when plantName itself changes (not when inventory refreshes)
  React.useEffect(() => {
    const normalizedCurrent = plantName.trim().toLowerCase();
    if (normalizedCurrent === lastAutoSizePlantRef.current) return;
    lastAutoSizePlantRef.current = normalizedCurrent;

    if (existingSizesForPlant.length > 0) {
      setPlantSize(existingSizesForPlant[0]);
    } else {
      setPlantSize("");
    }
  }, [plantName, existingSizesForPlant]);

  const finalPlantSize = plantSize.trim();

  // Check if plant already exists in inventory using exact canonical engine matching
  const matchedIdx = React.useMemo(
    () =>
      plantName.trim() && finalPlantSize
        ? findMatchingInventoryIndex(inventory, {
            plantName,
            variety,
            plantSize: finalPlantSize,
          })
        : -1,
    [inventory, plantName, variety, finalPlantSize]
  );
  const matchedItem = matchedIdx !== -1 ? inventory[matchedIdx] : undefined;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    if (!plantName.trim() || !supplierName.trim()) return;

    if (!finalPlantSize) {
      setFormError(t("errValidPlantSize"));
      return;
    }

    const qtyNum = parseInt(quantityPurchased, 10);
    const costNum = parseFloat(costPerUnit);
    const espNum = parseFloat(expectedSellingPrice);

    if (isNaN(qtyNum) || qtyNum <= 0) {
      setFormError(t("errValidQtyPur1"));
      return;
    }
    if (isNaN(costNum) || costNum <= 0) {
      setFormError(t("errValidCostGt0"));
      return;
    }
    if (!matchedItem && (isNaN(espNum) || espNum < 0)) {
      setFormError(t("errValidEsp0"));
      return;
    }

    const totalCost = roundCurrency(qtyNum * costNum);
    const resolvedPaid =
      amountPaid.trim() === "" ? totalCost : roundCurrency(parseFloat(amountPaid));

    if (isNaN(resolvedPaid) || resolvedPaid < 0) {
      setFormError(t("errValidAmountPaid0"));
      return;
    }
    if (resolvedPaid > totalCost) {
      setFormError(t("errAmountPaidExceedsCost", { paid: resolvedPaid, total: totalCost }));
      return;
    }

    const payload: Omit<PurchaseRecord, "id"> = {
      purchaseDate,
      supplierName: supplierName.trim(),
      plantName: plantName.trim(),
      plantSize: finalPlantSize,
      quantityPurchased: qtyNum,
      costPerUnit: costNum,
      totalPurchaseCost: totalCost,
      amountPaid: resolvedPaid,
      paymentMode,
    };
    if (variety.trim()) {
      payload.variety = variety.trim();
    }

    const result = onAddPurchase(
      payload,
      matchedItem ? matchedItem.sellingPrice : espNum
    );

    if (!result.ok) {
      setFormError(result.error || t("errCouldNotRecordPurchase"));
      return;
    }

    // Reset Form
    setSupplierName("");
    setPlantName("");
    setVariety("");
    setPlantSize("");
    lastAutoSizePlantRef.current = "";
    setQuantityPurchased("");
    setCostPerUnit("");
    setExpectedSellingPrice("");
    setAmountPaid("");
    setPaymentMode("Cash");
    setFormSuccess(t("msgPurchaseSavedSuccess"));
  };

  const handleCostChange = (costStr: string) => {
    setCostPerUnit(costStr);
    const cost = parseFloat(costStr);
    if (!isNaN(cost) && !matchedItem) {
      setExpectedSellingPrice(String(Math.round(cost * 1.5)));
    } else if (costStr === "") {
      setExpectedSellingPrice("");
    }
  };

  const handleEditSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPurchase || !onUpdatePurchase) return;
    setEditError(null);

    const result = onUpdatePurchase(editingPurchase);
    if (!result.ok) {
      setEditError(result.error || t("errPurchaseUpdateRejected"));
      return;
    }
    setEditingPurchase(null);
  };

  const handleConfirmDelete = () => {
    if (!deletingPurchase || !onDeletePurchase) return;
    setDeleteError(null);
    const result = onDeletePurchase(deletingPurchase.id);
    if (!result.ok) {
      setDeleteError(result.error || t("errUnsafePurchaseDelete"));
      return;
    }
    setDeletingPurchase(null);
  };

  const formatRupees = (amount: number) => {
    return "₹" + amount.toLocaleString("en-IN");
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 text-editorial-dark" id="purchase-module">
      {/* Input Form Column */}
      <div className="lg:col-span-2 space-y-6">
        <div className="border border-editorial-primary/10 bg-white p-6 md:p-8 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-sans uppercase tracking-[0.2em] font-semibold text-editorial-primary">
                {t("procurementsBadge")}
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-editorial-accent"></span>
              <span className="text-[10px] font-mono uppercase tracking-wider text-editorial-primary/70">
                {t("inflowLogsBadge")}
              </span>
            </div>
            <h2 className="text-2xl md:text-3xl font-serif font-semibold text-editorial-dark tracking-tight">
              {t("buyAndPurchasePlants")}
            </h2>
            <p className="text-sm text-editorial-primary/80 max-w-2xl font-serif italic">
              {t("purchaseSubtitle")}
            </p>
          </div>
        </div>

        {isReadOnly ? (
          <div className="bg-stone-50 border border-stone-200 p-8 rounded-2xl shadow-xs text-center space-y-4 py-20">
            <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center mx-auto text-stone-500">
              <ShoppingCart className="w-5 h-5" />
            </div>
            <div className="space-y-1.5 max-w-sm mx-auto">
              <h3 className="font-serif text-[15px] font-bold text-stone-800">
                {t("purchaseDisabledTitle")}
              </h3>
              <p className="text-xs text-stone-500 leading-relaxed font-serif italic">
                {t("purchaseDisabledDesc")}
              </p>
            </div>
          </div>
        ) : (
          <form
            id="form-record-purchase"
            onSubmit={handleSubmit}
            className="bg-white p-6 md:p-8 border border-editorial-primary/10 rounded-2xl shadow-sm space-y-6"
          >
            {formSuccess && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl p-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{formSuccess}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setFormSuccess(null)}
                  className="text-[10px] font-sans font-bold uppercase tracking-wider px-2 py-0.5 rounded border border-emerald-200 hover:bg-emerald-100 cursor-pointer shrink-0"
                >
                  {t("dismiss")}
                </button>
              </div>
            )}

            {formError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl p-3 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("purchaseDate")}</label>
                <div className="relative">
                  <Calendar className="absolute left-3 top-3 h-4 w-4 text-editorial-primary/40" />
                  <input
                    id="purchase-date"
                    type="date"
                    required
                    value={purchaseDate}
                    onChange={(e) => setPurchaseDate(e.target.value)}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg pl-10 pr-3 py-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("supplierName")}</label>
                <div className="relative">
                  <User className="absolute left-3 top-3 h-4 w-4 text-editorial-primary/40" />
                  <input
                    id="supplier-name"
                    type="text"
                    required
                    placeholder={t("supplierPlaceholder")}
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg pl-10 pr-3 py-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                    list="suppliers-list"
                  />
                  <datalist id="suppliers-list">
                    {Array.from(new Set(purchases.map((p) => p.supplierName))).map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("plantName")}</label>
                <input
                  id="purchase-plant-name"
                  type="text"
                  required
                  placeholder={t("plantNamePurPlaceholder")}
                  value={plantName}
                  onChange={(e) => setPlantName(e.target.value)}
                  className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                  list="plants-inventory-autocomplete"
                />
                <datalist id="plants-inventory-autocomplete">
                  {Array.from(new Set(inventory.map((i) => i.plantName))).map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("varietyOptional")}</label>
                <input
                  id="purchase-plant-variety"
                  type="text"
                  placeholder={t("varietyPurPlaceholder")}
                  value={variety}
                  onChange={(e) => setVariety(e.target.value)}
                  className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("plantSizeRequired")}</label>
                <input
                  id="purchase-plant-size"
                  type="text"
                  required
                  placeholder={t("plantSizePlaceholder")}
                  value={plantSize}
                  onChange={(e) => setPlantSize(e.target.value)}
                  className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                  list="purchase-sizes-autocomplete"
                />
                <datalist id="purchase-sizes-autocomplete">
                  {existingSizesForPlant.length > 0 ? (
                    existingSizesForPlant.map((sz) => (
                      <option key={sz} value={sz} />
                    ))
                  ) : (
                    Array.from(new Set(inventory.map((i) => i.plantSize))).map((sz) => (
                      <option key={sz} value={sz} />
                    ))
                  )}
                </datalist>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("quantityPurchased")}</label>
                <input
                  id="purchase-qty"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  required
                  placeholder="e.g., 10"
                  value={quantityPurchased}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "" || /^\d+$/.test(val)) {
                      setQuantityPurchased(val);
                    }
                  }}
                  className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("costPerUnit")}</label>
                <input
                  id="purchase-cost-unit"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="e.g., 50"
                  value={costPerUnit}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === "" || /^\d*\.?\d*$/.test(val)) {
                      handleCostChange(val);
                    }
                  }}
                  className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("totalCost")}</label>
                <div className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 font-semibold text-editorial-dark">
                  {formatRupees(roundCurrency(Number(quantityPurchased || 0) * Number(costPerUnit || 0)))}
                </div>
              </div>
            </div>

            {/* Supplier Payment Details (optional partial/credit settlement) */}
            {(() => {
              const computedCost = roundCurrency(Number(quantityPurchased || 0) * Number(costPerUnit || 0));
              const effectivePaid =
                amountPaid.trim() === "" ? computedCost : roundCurrency(parseFloat(amountPaid) || 0);
              const balanceDue = roundCurrency(Math.max(0, computedCost - effectivePaid));
              return (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">
                      {t("amountPaidNow")}
                    </label>
                    <input
                      id="purchase-amount-paid"
                      type="text"
                      inputMode="decimal"
                      placeholder={computedCost > 0 ? `${computedCost} ${t("fullTag")}` : t("fullPaymentPlaceholder")}
                      value={amountPaid}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === "" || /^\d*\.?\d*$/.test(val)) {
                          setAmountPaid(val);
                        }
                      }}
                      className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">
                      {t("paymentMode")}
                    </label>
                    <select
                      id="purchase-payment-mode"
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value)}
                      className="w-full text-xs font-sans bg-editorial-bg border border-editorial-primary/10 rounded-lg p-3 text-editorial-dark focus:border-editorial-primary/30 focus:outline-none focus:bg-white"
                    >
                      <option value="Cash">{translatePaymentMode("Cash", language)}</option>
                      <option value="UPI">{translatePaymentMode("UPI", language)}</option>
                      <option value="Bank transfer">{translatePaymentMode("Bank transfer", language)}</option>
                      <option value="Other">{translatePaymentMode("Other", language)}</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">
                      {t("balancePayable")}
                    </label>
                    <div className={`w-full text-xs font-mono border rounded-lg p-3 font-semibold ${
                      balanceDue > 0
                        ? "bg-amber-50 border-amber-200 text-amber-800"
                        : "bg-emerald-50/60 border-emerald-200/70 text-emerald-800"
                    }`}>
                      {formatRupees(balanceDue)} {balanceDue > 0 ? t("creditDueTag") : t("paidTag")}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* New Plant Handling */}
            {!matchedItem && plantName.trim() !== "" && (
              <div className="bg-editorial-bg border border-editorial-primary/15 p-5 rounded-2xl space-y-3">
                <div className="flex items-center gap-1.5 text-editorial-dark text-xs font-bold">
                  <Sparkles className="w-4 h-4 text-editorial-accent" />
                  <span className="font-sans uppercase tracking-wider text-[10.5px]">{t("noticeNewPlantSize")}</span>
                </div>
                <p className="text-xs text-editorial-primary font-serif italic leading-relaxed">
                  {t("noticeNewPlantDesc")}
                </p>
                <div className="w-48">
                  <label className="text-[9px] font-sans uppercase tracking-[0.1em] font-bold text-editorial-primary block mb-1">{t("sellingPrice")}</label>
                  <input
                    id="expected-sell-price"
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder="e.g., 75"
                    value={expectedSellingPrice}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setExpectedSellingPrice(val);
                      }
                    }}
                    className="w-full text-xs font-mono font-bold bg-white border border-editorial-primary/10 rounded p-2 focus:outline-none text-editorial-dark"
                  />
                </div>
              </div>
            )}

            {matchedItem && (
              <div className="bg-editorial-bg border border-editorial-primary/5 p-4 rounded-xl text-xs text-editorial-primary leading-relaxed font-serif">
                <span className="font-semibold text-editorial-dark">{t("updatesExistingVariety")}</span>{" "}
                {t("updatesExistingVarietyBody", {
                  plant: `${matchedItem.plantName}${matchedItem.variety ? ` [${matchedItem.variety}]` : ""} (${matchedItem.plantSize})`,
                  from: matchedItem.quantityAvailable,
                  to: matchedItem.quantityAvailable + Number(quantityPurchased || 0),
                  price: formatRupees(matchedItem.sellingPrice),
                })}
              </div>
            )}

            <div className="pt-2">
              <button
                type="submit"
                id="submit-purchase"
                className="w-full bg-editorial-primary hover:bg-editorial-dark text-white font-bold text-xs uppercase tracking-widest py-3.5 rounded-full transition flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                <Plus className="w-4 h-4" />
                {t("saveSupplierPurchaseBtn")}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* History panel on the right */}
      <div className="space-y-4">
        <h3 className="text-[10px] font-sans uppercase tracking-widest text-editorial-primary/60 font-bold">{t("recentReceiptsTitle")}</h3>
        <div className="bg-white border border-editorial-primary/10 rounded-2xl p-5 shadow-xs divide-y divide-editorial-primary/5 max-h-[560px] overflow-y-auto">
          {purchases.length === 0 ? (
            <p className="text-xs text-editorial-primary/40 italic text-center py-10 font-serif">
              {t("noPurchasesYet")}
            </p>
          ) : (
            [...purchases].reverse().slice(0, 20).map((pur) => (
              <div key={pur.id} className="py-4 first:pt-0 last:pb-0 space-y-2 text-editorial-dark">
                <div className="flex justify-between items-start border-b border-editorial-primary/5 pb-1.5 gap-2">
                  <div className="min-w-0 flex-1">
                    <h4 className="text-[13px] font-serif font-bold text-editorial-dark truncate">
                      {pur.plantName}
                      {pur.variety ? <span className="text-[11px] font-normal text-editorial-primary/70"> [{pur.variety}]</span> : null}
                    </h4>
                    <p className="text-[10px] text-editorial-primary/70 font-sans tracking-wide truncate">{t("supplierPrefix")} {pur.supplierName}</p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-[9px] text-editorial-primary/50 font-mono whitespace-nowrap">{pur.purchaseDate}</span>
                    {!isReadOnly && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditError(null);
                            const pb = getPurchaseFinancialBreakdown(pur);
                            setEditingPurchase({
                              ...pur,
                              amountPaid: pur.amountPaid ?? pb.amountSettled,
                              paymentMode: pur.paymentMode || "Other",
                            });
                          }}
                          className="p-1 rounded border border-editorial-primary/15 hover:bg-editorial-primary/10 text-editorial-primary cursor-pointer"
                          title={t("editPurchaseTooltip")}
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                        {canDeletePurchase && (
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeletingPurchase(pur);
                            }}
                            className="p-1 rounded border border-red-200 hover:bg-red-50 text-red-600 cursor-pointer"
                            title={t("deletePurchaseTooltip")}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono text-editorial-primary bg-editorial-bg border border-editorial-primary/5 p-2.5 rounded-lg">
                  <div>
                    <span className="block text-[9px] uppercase tracking-wider text-editorial-primary/60">{t("size")}</span>
                    <span className="font-semibold text-editorial-dark text-xs">{pur.plantSize}</span>
                  </div>
                  <div className="text-right sm:text-center">
                    <span className="block text-[9px] uppercase tracking-wider text-editorial-primary/60">{t("qty")}</span>
                    <span className="font-semibold text-editorial-dark text-xs tabular-nums">{pur.quantityPurchased}</span>
                  </div>
                  <div className="text-left sm:text-right">
                    <span className="block text-[9px] uppercase tracking-wider text-editorial-primary/60">{t("unitCostShort")}</span>
                    <span className="font-semibold text-editorial-dark text-xs tabular-nums">₹{pur.costPerUnit}</span>
                  </div>
                  <div className="text-right">
                    <span className="block text-[9px] uppercase tracking-wider text-editorial-primary/60">{t("totalCostShort")}</span>
                    <span className="font-bold text-editorial-dark text-xs tabular-nums">₹{pur.totalPurchaseCost}</span>
                  </div>
                </div>
                {(() => {
                  const pb = getPurchaseFinancialBreakdown(pur);
                  return (
                    <div className="flex items-center justify-between text-[9px] font-sans px-1 flex-wrap gap-1">
                      <span className={`px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                        !pb.paymentVerified
                          ? "bg-stone-100 text-stone-600"
                          : pb.paymentStatus === "Paid"
                          ? "bg-emerald-50 text-emerald-700"
                          : pb.paymentStatus === "Partial"
                          ? "bg-amber-50 text-amber-800"
                          : "bg-red-50 text-red-700"
                      }`}>
                        {!pb.paymentVerified
                          ? t("legacyAssumedPaid")
                          : `${translatePaymentStatus(pb.paymentStatus, language)}${pur.paymentMode ? ` • ${translatePaymentMode(pur.paymentMode, language)}` : ""}`}
                      </span>
                      {pb.balanceRemaining > 0 && (
                        <span className="font-mono font-semibold text-amber-800">
                          {t("payablePrefix")} ₹{pb.balanceRemaining.toLocaleString("en-IN")}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>
            ))
          )}
        </div>
      </div>

      {/* EDIT PURCHASE MODAL */}
      {editingPurchase && (
        <div className="fixed inset-0 bg-editorial-dark/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white w-full max-w-md max-h-[92dvh] overflow-y-auto touch-scroll rounded-t-3xl sm:rounded-2xl border border-editorial-primary/10 shadow-2xl pb-safe">
            <div className="bg-editorial-primary text-white px-6 py-4 flex items-center justify-between">
              <span className="font-sans uppercase tracking-wider text-xs font-bold flex items-center gap-1.5">
                <Edit2 className="w-4 h-4 text-editorial-accent-light" />
                {t("editSupplierPurchaseTitle")}
              </span>
              <button
                type="button"
                onClick={() => setEditingPurchase(null)}
                className="hover:bg-editorial-dark/40 p-1.5 rounded-full transition cursor-pointer"
              >
                <X className="w-4 h-4 text-white" />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="p-6 space-y-4">
              {editError && (
                <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl p-3 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("date")}</label>
                  <input
                    type="date"
                    required
                    value={editingPurchase.purchaseDate}
                    onChange={(e) => setEditingPurchase({ ...editingPurchase, purchaseDate: e.target.value })}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("supplierLabel")}</label>
                  <input
                    type="text"
                    required
                    value={editingPurchase.supplierName}
                    onChange={(e) => setEditingPurchase({ ...editingPurchase, supplierName: e.target.value })}
                    className="w-full text-xs font-serif bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("plantName")}</label>
                  <input
                    type="text"
                    required
                    value={editingPurchase.plantName}
                    onChange={(e) => setEditingPurchase({ ...editingPurchase, plantName: e.target.value })}
                    className="w-full text-xs font-serif bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("varietyLabel")}</label>
                  <input
                    type="text"
                    value={editingPurchase.variety || ""}
                    onChange={(e) => setEditingPurchase({ ...editingPurchase, variety: e.target.value || undefined })}
                    placeholder={t("optionalPlaceholder")}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("size")}</label>
                  <input
                    type="text"
                    required
                    value={editingPurchase.plantSize}
                    onChange={(e) => setEditingPurchase({ ...editingPurchase, plantSize: e.target.value })}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("quantityLabel")}</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    required
                    value={editingPurchase.quantityPurchased || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d+$/.test(val)) {
                        const qty = val === "" ? 0 : parseInt(val, 10);
                        setEditingPurchase({
                          ...editingPurchase,
                          quantityPurchased: qty,
                          totalPurchaseCost: qty * editingPurchase.costPerUnit,
                        });
                      }
                    }}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("costPerUnit")}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={editingPurchase.costPerUnit || ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        const cost = val === "" ? 0 : parseFloat(val);
                        setEditingPurchase({
                          ...editingPurchase,
                          costPerUnit: cost,
                          totalPurchaseCost: editingPurchase.quantityPurchased * cost,
                        });
                      }
                    }}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("amountPaidLabel")}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={editingPurchase.amountPaid ?? ""}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === "" || /^\d*\.?\d*$/.test(val)) {
                        setEditingPurchase({
                          ...editingPurchase,
                          amountPaid: val === "" ? 0 : parseFloat(val),
                        });
                      }
                    }}
                    className="w-full text-xs font-mono bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-sans font-bold uppercase tracking-wider text-editorial-primary/80">{t("paymentMode")}</label>
                  <select
                    value={editingPurchase.paymentMode || "Other"}
                    onChange={(e) => setEditingPurchase({ ...editingPurchase, paymentMode: e.target.value })}
                    className="w-full text-xs font-sans bg-editorial-bg border border-editorial-primary/15 rounded-lg p-2.5 text-editorial-dark"
                  >
                    <option value="Cash">{translatePaymentMode("Cash", language)}</option>
                    <option value="UPI">{translatePaymentMode("UPI", language)}</option>
                    <option value="Bank transfer">{translatePaymentMode("Bank transfer", language)}</option>
                    <option value="Other">{translatePaymentMode("Other", language)}</option>
                  </select>
                </div>
              </div>

              <div className="bg-editorial-bg p-3 rounded-xl flex justify-between items-center text-xs font-mono flex-wrap gap-2">
                <span className="font-serif italic text-editorial-primary">{t("totalCostPayableLabel")}</span>
                <span className="font-bold text-editorial-dark text-sm">
                  ₹{roundCurrency(editingPurchase.quantityPurchased * editingPurchase.costPerUnit).toLocaleString("en-IN")}
                  {(() => {
                    const total = roundCurrency(editingPurchase.quantityPurchased * editingPurchase.costPerUnit);
                    const paid = roundCurrency(editingPurchase.amountPaid ?? total);
                    const due = roundCurrency(Math.max(0, total - paid));
                    return due > 0 ? <span className="text-amber-700 text-xs ml-2">({t("duePrefix")} ₹{due.toLocaleString("en-IN")})</span> : null;
                  })()}
                </span>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPurchase(null)}
                  className="flex-1 py-2.5 rounded-full text-xs font-sans font-bold uppercase tracking-wider bg-stone-100 hover:bg-stone-200 text-stone-600 cursor-pointer"
                >
                  {t("cancel")}
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-full text-xs font-sans font-bold uppercase tracking-wider bg-editorial-primary hover:bg-editorial-dark text-white flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {t("saveChanges")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE PURCHASE GUARD MODAL */}
      {deletingPurchase && (
        <div className="fixed inset-0 bg-editorial-dark/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
          <div className="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-2xl border border-editorial-primary/10 p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5 shadow-2xl">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center mx-auto text-red-600">
                <Trash2 className="w-6 h-6" />
              </div>
              <h3 className="font-serif font-bold text-base text-stone-800">{t("deleteSupplierPurchaseTitle")}</h3>
              <p className="text-xs text-stone-500 font-serif italic">
                {t("deleteSupplierPurchaseBody", {
                  qty: deletingPurchase.quantityPurchased,
                  plant: deletingPurchase.plantName,
                  size: deletingPurchase.plantSize,
                })}
              </p>
            </div>

            {deleteError && (
              <div className="bg-red-50 border border-red-200 text-red-800 text-xs rounded-xl p-3 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{deleteError}</span>
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDeletingPurchase(null)}
                className="flex-1 py-2.5 rounded-full border border-stone-200 text-stone-600 font-sans font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                {t("close")}
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="flex-1 py-2.5 rounded-full bg-red-600 hover:bg-red-700 text-white font-sans font-bold text-xs uppercase tracking-wider cursor-pointer"
              >
                {t("confirmDeleteBtn")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
