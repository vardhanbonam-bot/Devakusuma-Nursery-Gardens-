import React, { useState, useRef } from "react";
import {
  NurseryUser,
  InventoryItem,
  PurchaseRecord,
  SalesRecord,
  ExpenseRecord,
  ExpenseCategory,
  ExpenseSubcategory,
  StockAdjustmentRecord,
  InvoiceCounterState,
  RolePermissions,
  CanonicalRole,
} from "../types";
import {
  X,
  Upload,
  Check,
  RefreshCw,
  AlertCircle,
  Trash2,
  Globe,
  Shield,
  RotateCcw,
  Sliders,
  Download,
  UserPlus,
  KeyRound,
  ShieldCheck,
} from "lucide-react";
import { motion } from "motion/react";
import { saveItem, updateOperatorAvatar } from "../lib/firebase";
import {
  CANONICAL_ROLES,
  getRolePermissions,
  isValidPinFormat,
  resolveProfileRole,
} from "../lib/authRbac";
import { translateRole, useLanguage } from "../lib/LanguageContext";
import {
  CURRENT_SCHEMA_VERSION,
  MigrationReport,
  STORAGE_KEYS,
} from "../lib/migration";
import {
  NurseryBackupBundle,
  BackupValidationResult,
  createBackupBundle,
  downloadBackupJson,
  validateBackupFile,
  rollbackLastLocalRestore,
} from "../lib/backup";
import NeonPlantLogo from "./NeonPlantLogo";
import { PWAInstallButton } from "./MobilePwaWidgets";

interface BrandingModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: NurseryUser;
  usersList: NurseryUser[];
  appLogo: string;
  onResetData: () => void;
  isReadOnly: boolean;
  permissions?: RolePermissions;
  onCreateOperatorProfile?: (params: {
    username: string;
    role: CanonicalRole;
    pin: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateOperatorProfile?: (params: {
    userId: string;
    role: CanonicalRole;
    active: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  onResetOperatorPin?: (params: {
    userId: string;
    newPin: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onDeleteOperatorProfile?: (userId: string) => Promise<{ ok: boolean; error?: string }>;
  onChangeOwnPin?: (params: {
    currentPin: string;
    newPin: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateAvatar?: (user: NurseryUser, avatarImage: string | null) => Promise<{ ok: boolean; error?: string }>;
  inventory?: InventoryItem[];
  purchases?: PurchaseRecord[];
  sales?: SalesRecord[];
  expenses?: ExpenseRecord[];
  stockAdjustments?: StockAdjustmentRecord[];
  invoiceCounters?: InvoiceCounterState;
  categories?: ExpenseCategory[];
  subcategories?: ExpenseSubcategory[];
  isDemoMode?: boolean;
  onExitDemoSandbox?: () => void;
  onRestoreLocalBackup?: (bundle: NurseryBackupBundle) => { success: boolean; error?: string };
  migrationReport?: MigrationReport | null;
}

// Inline image resizing helper using HTML5 Canvas to produce optimized, lightweight compressed base64 string
const resizeImage = (base64Str: string, maxWidth = 192, maxHeight = 192): Promise<string> => {
  return new Promise((resolve) => {
    // If the image is extremely tiny (e.g. less than 8KB), we can skip compression to save processing cycles
    if (base64Str.length < 8000) {
      resolve(base64Str);
      return;
    }

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      let width = img.width;
      let height = img.height;

      // Handle invalid or zero-dimension images
      if (!width || !height) {
        resolve(base64Str);
        return;
      }

      // Calculate perfect aspect ratio
      if (width > height) {
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
      } else {
        if (height > maxHeight) {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        // Clear transparency
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        
        // Try to export as WebP with 0.60 quality
        let result = canvas.toDataURL("image/webp", 0.6);
        
        // If the browser does not support WebP, canvas falls back to image/png (lossless, can be very large).
        // If it starts with image/png, re-encode to image/jpeg which is lossy and compresses beautifully on all browsers.
        if (result.startsWith("data:image/png")) {
          result = canvas.toDataURL("image/jpeg", 0.6);
        }
        
        resolve(result);
      } else {
        resolve(base64Str);
      }
    };
    
    // In case the image load triggers an error (e.g., due to corrupt base64, data URL limitations, or high-res iOS limits)
    img.onerror = () => {
      console.warn("resizeImage: Falling back to original image due to load failure.");
      resolve(base64Str);
    };
    
    img.src = base64Str;
  });
};

export default function BrandingModal({
  isOpen,
  onClose,
  currentUser,
  usersList,
  appLogo,
  onResetData,
  isReadOnly,
  permissions,
  onCreateOperatorProfile,
  onUpdateOperatorProfile,
  onResetOperatorPin,
  onDeleteOperatorProfile,
  onChangeOwnPin,
  onUpdateAvatar,
  inventory = [],
  purchases = [],
  sales = [],
  expenses = [],
  stockAdjustments = [],
  invoiceCounters,
  categories = [],
  subcategories = [],
  isDemoMode = false,
  onExitDemoSandbox,
  onRestoreLocalBackup,
  migrationReport,
}: BrandingModalProps) {
  const { language, setLanguage, t } = useLanguage();
  const effectivePermissions =
    permissions ?? getRolePermissions(isReadOnly ? "Viewer" : "Owner");

  const [selectedUserForAvatar, setSelectedUserForAvatar] = useState<string>(currentUser.id);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [logoDragActive, setLogoDragActive] = useState(false);
  const [avatarDragActive, setAvatarDragActive] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [pendingBackupValidation, setPendingBackupValidation] = useState<BackupValidationResult | null>(null);

  // Change own PIN state
  const [ownCurrentPin, setOwnCurrentPin] = useState("");
  const [ownNewPin, setOwnNewPin] = useState("");
  const [ownConfirmPin, setOwnConfirmPin] = useState("");

  // Owner operator profile & PIN management state
  const [newOperatorName, setNewOperatorName] = useState("");
  const [newOperatorRole, setNewOperatorRole] = useState<CanonicalRole>("Sales Staff");
  const [newOperatorPin, setNewOperatorPin] = useState("");
  const [resetPinTargetId, setResetPinTargetId] = useState<string | null>(null);
  const [resetPinValue, setResetPinValue] = useState("");
  const [accessBusy, setAccessBusy] = useState(false);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const effectiveUsersList = usersList.length > 0 ? usersList : [currentUser];
  const avatarSelectableUsers = effectivePermissions.manageUsers ? effectiveUsersList : [currentUser];
  const targetUser =
    avatarSelectableUsers.find((u) => u.id === selectedUserForAvatar) || currentUser;

  // File to Base64 handoff
  const processFile = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(file);
    });
  };

  const showFeedback = (text: string, type: "success" | "error") => {
    setFeedbackMessage({ text, type });
    setTimeout(() => {
      setFeedbackMessage(null);
    }, 4500);
  };

  // Logo upload processing
  const handleLogoUpload = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      showFeedback("Please select an image file (PNG, JPG, SVG, WebP, etc.)", "error");
      return;
    }

    try {
      setIsUploadingLogo(true);
      const rawBase64 = await processFile(file);
      
      let processedBase64 = rawBase64;
      // If it's not an SVG, or even if it IS an SVG but the file is larger than 200 KB, let's compress/rasterize it!
      if (!file.type.includes("svg") || rawBase64.length > 200000) {
        processedBase64 = await resizeImage(rawBase64, 160, 160); // 160x160 is perfect for nursery logo sizes and ultra fast to load
      }

      // Check if the final string size is too large for database limits (e.g., > 600 KB)
      if (processedBase64.length > 600000) {
        processedBase64 = await resizeImage(rawBase64, 100, 100);
      }

      if (processedBase64.length > 900000) {
        throw new Error("This image is extremely large or rich in complexity. Please upload a standard JPG/PNG photo under 3MB so our automated engine can compress it for you!");
      }

      await saveItem("settings", "branding", { id: "branding", logoUrl: processedBase64 });
      showFeedback("System branding logo updated successfully in real-time!", "success");
    } catch (err) {
      console.error("Logo upload error details: ", err);
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes("automated engine") || errMsg.includes("complexity") || errMsg.includes("exceeds")) {
        showFeedback(errMsg, "error");
      } else {
        showFeedback("Could not save the branding logo. For best compatibility, please select a standard PNG, JPG, or WebP image.", "error");
      }
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleResetLogo = async () => {
    try {
      setIsUploadingLogo(true);
      // Remove branding from Firestore settings collection
      await saveItem("settings", "branding", { id: "branding", logoUrl: null });
      showFeedback("Branding logo reset back to default /logo.svg successfully!", "success");
    } catch (err) {
      console.error(err);
      showFeedback("Could not reset the logo. Please try again.", "error");
    } finally {
      setIsUploadingLogo(false);
    }
  };

  // Avatar/Display picture upload processing
  const handleAvatarUpload = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      showFeedback("Please select an image file (PNG, JPG, WebP)", "error");
      return;
    }

    try {
      setIsUploadingAvatar(true);
      const rawBase64 = await processFile(file);
      let optimizedBase64 = await resizeImage(rawBase64, 180, 180);

      // Check if the final string size is too large for database limits (e.g., > 900 KB)
      if (optimizedBase64.length > 900000) {
        // Drop down size to 120x120
        optimizedBase64 = await resizeImage(rawBase64, 120, 120);
      }

      if (optimizedBase64.length > 950000) {
        throw new Error("This profile picture is too detailed and exceeds safe database limits. Please try a smaller photo.");
      }

      if (onUpdateAvatar) {
        const res = await onUpdateAvatar(targetUser, optimizedBase64);
        if (!res.ok) throw new Error(res.error || "Failed to update display picture.");
      } else {
        await updateOperatorAvatar(targetUser, optimizedBase64);
      }
      showFeedback(`Display picture for "${targetUser.username}" updated successfully!`, "success");
    } catch (err) {
      console.error("Avatar upload error details: ", err);
      const errMsg = err instanceof Error ? err.message : String(err);
      if (errMsg.includes("safe database limits") || errMsg.includes("exceeds")) {
        showFeedback(errMsg, "error");
      } else {
        showFeedback("Could not save display picture. Please try a smaller or lower resolution photo.", "error");
      }
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleClearAvatar = async () => {
    try {
      setIsUploadingAvatar(true);
      if (onUpdateAvatar) {
        const res = await onUpdateAvatar(targetUser, null);
        if (!res.ok) throw new Error(res.error || "Could not remove display picture.");
      } else {
        await updateOperatorAvatar(targetUser, null);
      }
      showFeedback(`Display picture for ${targetUser.username} removed.`, "success");
    } catch (err) {
      console.error(err);
      showFeedback("Could not remove display picture.", "error");
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  // Drag and Drop handlers
  const handleDragOverLogo = (e: React.DragEvent) => {
    e.preventDefault();
    setLogoDragActive(true);
  };

  const handleDragLeaveLogo = (e: React.DragEvent) => {
    e.preventDefault();
    setLogoDragActive(false);
  };

  const handleDropLogo = (e: React.DragEvent) => {
    e.preventDefault();
    setLogoDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleLogoUpload(e.dataTransfer.files[0]);
    }
  };

  const handleDragOverAvatar = (e: React.DragEvent) => {
    e.preventDefault();
    setAvatarDragActive(true);
  };

  const handleDragLeaveAvatar = (e: React.DragEvent) => {
    e.preventDefault();
    setAvatarDragActive(false);
  };

  const handleDropAvatar = (e: React.DragEvent) => {
    e.preventDefault();
    setAvatarDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleAvatarUpload(e.dataTransfer.files[0]);
    }
  };

  // Backup Export (8 collections/stores)
  const handleDownloadBackup = () => {
    try {
      const bundle = createBackupBundle({
        inventory,
        purchases,
        sales,
        expenses,
        stockAdjustments,
        invoiceCounters,
        expenseCategories: categories,
        expenseSubcategories: subcategories,
        users: effectiveUsersList,
        appLogo,
        language,
        source: isDemoMode ? "demo" : "production",
      });
      const filename = downloadBackupJson(bundle);
      showFeedback(
        `Exported ${filename} (${bundle.counts.inventory} plants, ${bundle.counts.purchases} purchases, ${bundle.counts.sales} sales, ${bundle.counts.expenses} expenses).`,
        "success"
      );
    } catch (err) {
      showFeedback(
        `Could not create backup export: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    }
  };

  const handleBackupFileSelected = async (file: File) => {
    try {
      const text = await file.text();
      const validation = validateBackupFile(text);
      setPendingBackupValidation(validation);
      if (!validation.valid) {
        showFeedback(`Backup validation failed: ${validation.errors[0]}`, "error");
      }
    } catch (err) {
      showFeedback(
        `Could not read backup file: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    }
  };

  const handleConfirmBackupRestore = () => {
    if (!pendingBackupValidation?.valid || !pendingBackupValidation.bundle || !onRestoreLocalBackup) {
      return;
    }
    const result = onRestoreLocalBackup(pendingBackupValidation.bundle);
    if (result.success) {
      setPendingBackupValidation(null);
      showFeedback("Backup restored safely to local cache with pre-restore rollback point saved.", "success");
    } else {
      showFeedback(`Restore failed cleanly (original data retained): ${result.error}`, "error");
    }
  };

  const handleUndoLocalRestore = () => {
    const ok = rollbackLastLocalRestore();
    if (ok) {
      showFeedback("Rolled back LocalStorage to pre-restore snapshot. Refreshing state...", "success");
      setTimeout(() => window.location.reload(), 600);
    } else {
      showFeedback("No pre-restore snapshot is available to roll back.", "error");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-editorial-dark/60 backdrop-blur-xs select-none" id="profile-settings-modal-overlay">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 24 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 20 }}
        className="w-full max-w-4xl max-h-[92dvh] flex flex-col bg-white border border-editorial-primary/15 rounded-t-3xl sm:rounded-3xl shadow-2xl relative overflow-hidden"
        id="profile-settings-modal-card"
      >
        <div className="w-10 h-1.5 rounded-full bg-stone-200 mx-auto mt-2.5 shrink-0 sm:hidden" />
        {/* Header bar (sticky so mobile users can always close easily) */}
        <div className="flex items-center justify-between border-b border-stone-100 px-5 sm:px-8 py-4 shrink-0 bg-white">
          <div className="flex items-center gap-3 min-w-0">
            <Sliders className="w-5 h-5 sm:w-6 sm:h-6 text-editorial-primary shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg sm:text-xl font-serif font-bold text-editorial-dark truncate">
                  {t("settingsModalTitle")}
                </h3>
                <span className="text-[10px] font-sans font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-editorial-primary/10 text-editorial-primary shrink-0">
                  {translateRole(effectivePermissions.role, language)}
                </span>
              </div>
              <p className="text-xs text-stone-500 font-serif italic mt-0.5 truncate">
                {t("settingsModalSubtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full hover:bg-stone-100 text-stone-500 hover:text-stone-800 transition cursor-pointer shrink-0"
            id="close-profile-settings-btn"
            aria-label={t("close")}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto touch-scroll p-5 sm:p-8 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">

        {/* Global Feedback Banner */}
        {feedbackMessage && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`p-3 rounded-xl mb-6 text-xs font-sans font-semibold flex items-center gap-2 ${
              feedbackMessage.type === "success"
                ? "bg-green-50 text-green-800 border border-green-200"
                : "bg-red-50 text-red-800 border border-red-200"
            }`}
          >
            {feedbackMessage.type === "success" ? (
              <Check className="w-4 h-4 shrink-0 text-green-600" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
            )}
            <span>{feedbackMessage.text}</span>
          </motion.div>
        )}

        {/* Double Column Settings Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          
          {/* LEFT COLUMN: Language Preference & System Info */}
          <div className="space-y-6">
            
            {/* Language Switcher Section */}
            <div className="bg-stone-50/50 border border-stone-200 rounded-2xl p-5 relative overflow-hidden">
              <div className="flex items-center gap-2.5 mb-3 border-b border-stone-100 pb-2">
                <Globe className="w-4 h-4 text-editorial-primary" />
                <h4 className="text-sm font-sans uppercase tracking-widest font-extrabold text-editorial-primary">
                  {t("selectLanguage")}
                </h4>
              </div>
              
              <p className="text-[11px] text-stone-500 font-serif italic mb-4 leading-relaxed">
                {t("languageSwitchHelp")}
              </p>

              <div className="grid grid-cols-2 gap-2">
                {/* English Option */}
                <button
                  type="button"
                  id="modal-lang-en-btn"
                  onClick={() => {
                    setLanguage("en", currentUser.id);
                    showFeedback(t("langChangedEn"), "success");
                  }}
                  className={`flex items-center justify-between p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    language === "en"
                      ? "border-editorial-primary bg-editorial-primary/5 text-editorial-primary font-bold shadow-xs"
                      : "border-stone-200 bg-white hover:bg-stone-50 text-stone-700 font-medium"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-sans uppercase tracking-wider font-extrabold">EN</span>
                    <span className="text-xs font-sans">{t("english")}</span>
                  </div>
                  {language === "en" && <Check className="w-3.5 h-3.5 text-editorial-primary shrink-0" />}
                </button>

                {/* Telugu Option */}
                <button
                  type="button"
                  id="modal-lang-te-btn"
                  onClick={() => {
                    setLanguage("te", currentUser.id);
                    showFeedback(t("langChangedTe"), "success");
                  }}
                  className={`flex items-center justify-between p-3 rounded-xl border text-left transition-all cursor-pointer ${
                    language === "te"
                      ? "border-editorial-primary bg-editorial-primary/5 text-editorial-primary font-bold shadow-xs"
                      : "border-stone-200 bg-white hover:bg-stone-50 text-stone-700 font-medium"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-sans uppercase tracking-wider font-extrabold">TE</span>
                    <span className="text-xs font-sans">{t("telugu")}</span>
                  </div>
                  {language === "te" && <Check className="w-3.5 h-3.5 text-editorial-primary shrink-0" />}
                </button>
              </div>

              <div className="mt-4 pt-3 border-t border-stone-100 flex items-center justify-between text-[11px] font-serif italic text-stone-500">
                <span>{t("currentLanguage")}:</span>
                <span className="font-sans font-bold uppercase tracking-widest text-[#D4AF37] not-italic bg-editorial-primary/5 px-2.5 py-0.5 rounded-full">
                  {language === "en" ? t("langEnglishName") : t("langTeluguName")}
                </span>
              </div>

              {/* In-app PWA Home-Screen Install Prompt (auto-hides when installed) */}
              <div className="mt-4 pt-3 border-t border-stone-100 space-y-2 empty:hidden">
                <PWAInstallButton />
              </div>
            </div>

            {/* Neon Plant Sprout Logo Branding Display */}
            <div className="bg-[#0C120E] border border-stone-850 rounded-2xl p-5 text-center text-white relative overflow-hidden">
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,rgba(34,197,94,0.06),transparent)] pointer-events-none" />
              <div className="relative z-10 space-y-3">
                <span className="text-[9px] uppercase font-sans tracking-[0.2em] text-[#a3b18a] font-extrabold block">
                  {t("brandingTitle")}
                </span>
                <NeonPlantLogo className="w-12 h-12 mx-auto hover:scale-105 transition-transform" />
                <div className="space-y-0.5">
                  <span className="block font-serif text-sm font-bold italic text-emerald-400">
                    Devakusuma Gardens
                  </span>
                  <span className="block text-[8px] font-mono tracking-widest text-white/40 uppercase">
                    {t("simpleNeonSproutActive")}
                  </span>
                </div>
                <p className="text-[10px] text-white/60 font-serif italic leading-relaxed text-left border-t border-white/5 pt-3">
                  {t("systemBrandingText")}
                </p>
              </div>
            </div>

            {/* Security / Backup & Isolated Demo Controls */}
            {(effectivePermissions.exportBackup || effectivePermissions.restoreBackup) && (
              <div className="bg-stone-50 border border-stone-200 rounded-2xl p-5 relative overflow-hidden space-y-3.5">
                <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-1.5 flex-wrap">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-stone-600 shrink-0" />
                    <h4 className="text-xs font-sans uppercase tracking-widest font-extrabold text-stone-700">
                      {t("systemMaintenanceBackup")}
                    </h4>
                  </div>
                  <span className="text-[9px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {t("schemaVersionLabel", { version: CURRENT_SCHEMA_VERSION })}
                  </span>
                </div>

                {migrationReport && (
                  <p className="text-[10px] font-mono text-stone-500 break-words">
                    {t("backupSummaryCounts", {
                      inv: inventory.length,
                      pur: purchases.length,
                      sal: sales.length,
                      exp: expenses.length,
                      cat: categories.length,
                      sub: subcategories.length,
                      usr: effectiveUsersList.length,
                    })}
                  </p>
                )}

                <p className="text-[11px] text-stone-500 font-serif italic leading-relaxed">
                  {t("backupHelpNote")}
                </p>

                <div className="flex flex-wrap gap-2">
                  {effectivePermissions.exportBackup && (
                    <button
                      type="button"
                      id="export-full-backup-btn"
                      onClick={handleDownloadBackup}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-editorial-primary hover:bg-editorial-dark text-white rounded-xl font-sans text-[10px] uppercase font-extrabold tracking-widest transition cursor-pointer shadow-xs"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{t("exportFullBackup")}</span>
                    </button>
                  )}

                  {effectivePermissions.restoreBackup && onRestoreLocalBackup && (
                    <>
                      <input
                        ref={backupFileInputRef}
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => {
                          if (e.target.files?.[0]) {
                            handleBackupFileSelected(e.target.files[0]);
                            e.target.value = "";
                          }
                        }}
                      />
                      <button
                        type="button"
                        id="import-backup-btn"
                        onClick={() => backupFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 rounded-xl font-sans text-[10px] uppercase font-extrabold tracking-widest transition cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{t("validateRestoreJson")}</span>
                      </button>
                    </>
                  )}

                  {effectivePermissions.restoreBackup &&
                    typeof window !== "undefined" &&
                    localStorage.getItem(STORAGE_KEYS.preRestoreBackup) && (
                      <button
                        type="button"
                        onClick={handleUndoLocalRestore}
                        className="inline-flex items-center gap-1.5 px-3 py-2 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl font-sans text-[10px] uppercase font-extrabold tracking-widest transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t("undoRestore")}</span>
                      </button>
                    )}

                  {effectivePermissions.restoreBackup &&
                    (isDemoMode && onExitDemoSandbox ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onExitDemoSandbox();
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl font-sans text-[10px] uppercase font-extrabold tracking-widest transition cursor-pointer shadow-xs"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t("exitDemoSandbox")}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        id="reset-db-btn-settings"
                        onClick={() => {
                          onClose();
                          onResetData();
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-stone-700 hover:bg-stone-900 text-white rounded-xl font-sans text-[10px] uppercase font-extrabold tracking-widest transition cursor-pointer shadow-xs"
                        title={t("sandboxModalLiveSafe")}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t("resetDemo")}</span>
                      </button>
                    ))}
                </div>

                {pendingBackupValidation && (
                  <div className="mt-2 p-3 rounded-xl border border-stone-200 bg-white space-y-2 text-[11px]">
                    {pendingBackupValidation.valid && pendingBackupValidation.bundle ? (
                      <>
                        <p className="font-sans font-bold text-editorial-dark">
                          {t("backupValidatedTitle", { date: pendingBackupValidation.bundle.exportedAt.slice(0, 10) })}
                        </p>
                        <p className="text-[10px] font-mono text-stone-600">
                          {pendingBackupValidation.bundle.counts.inventory} inv &bull;{" "}
                          {pendingBackupValidation.bundle.counts.purchases} pur &bull;{" "}
                          {pendingBackupValidation.bundle.counts.sales} sal &bull;{" "}
                          {pendingBackupValidation.bundle.counts.expenses} exp
                        </p>
                        {pendingBackupValidation.warnings.map((w, idx) => (
                          <p key={idx} className="text-[10px] text-amber-700 font-sans">
                            {w}
                          </p>
                        ))}
                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleConfirmBackupRestore}
                            className="px-3 py-1.5 rounded-lg bg-editorial-primary text-white text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer"
                          >
                            {t("applySafeLocalRestore")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingBackupValidation(null)}
                            className="px-3 py-1.5 rounded-lg border border-stone-200 text-stone-600 text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer"
                          >
                            {t("cancel")}
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <p className="font-sans font-bold text-red-700">{t("backupValidationFailed")}</p>
                        {pendingBackupValidation.errors.map((errMsg, idx) => (
                          <p key={idx} className="text-[10px] text-red-600 font-mono">
                            {errMsg}
                          </p>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Member Display Pictures Avatar Manager */}
          <div className="space-y-4">
            <div className="border-b border-stone-100 pb-2">
              <span className="text-sm font-sans uppercase tracking-widest font-extrabold text-editorial-primary">
                {t("memberDisplayPictures")}
              </span>
              <p className="text-[11px] text-stone-400 mt-0.5 leading-tight">
                {t("memberPicturesSubtitle")}
              </p>
            </div>

            {/* Member operator selector */}
            <div>
              <label className="block text-[10px] uppercase tracking-wider font-sans font-bold text-stone-500 mb-1">
                {t("selectOperatorAccount")}
              </label>
              <select
                className="w-full p-2.5 text-xs font-sans font-semibold rounded-xl border border-stone-200 bg-stone-50 focus:outline-none focus:border-editorial-primary transition disabled:opacity-75"
                value={targetUser.id}
                disabled={!effectivePermissions.manageUsers}
                onChange={(e) => setSelectedUserForAvatar(e.target.value)}
              >
                {avatarSelectableUsers.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.username} ({translateRole(user.canonicalRole || user.role, language)})
                  </option>
                ))}
              </select>
            </div>

            {/* Display Pic Preview box */}
            <div className="flex items-center justify-center p-4 rounded-2xl bg-stone-50 border border-stone-100 min-h-[110px]">
              <div className="text-center flex flex-col items-center">
                <div
                  className="w-16 h-16 rounded-full flex items-center justify-center text-white text-lg font-bold font-sans overflow-hidden shadow-xs shrink-0 select-none ring-2 ring-editorial-primary/10"
                  style={{ backgroundColor: targetUser.avatarImage ? undefined : targetUser.avatarColor }}
                >
                  {targetUser.avatarImage ? (
                    <img
                      src={targetUser.avatarImage}
                      alt={targetUser.username}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    targetUser.username.slice(0, 2).toUpperCase()
                  )}
                </div>
                <span className="block text-[11px] text-stone-500 font-mono mt-2 font-bold">
                  {targetUser.username}
                </span>
                <span className="block text-[9px] uppercase tracking-wider text-stone-400 mt-0.5">
                  {translateRole(targetUser.canonicalRole || targetUser.role, language)}
                </span>
              </div>
            </div>

            {/* Avatar Upload Dropzone */}
            <div
              onDragOver={handleDragOverAvatar}
              onDragLeave={handleDragLeaveAvatar}
              onDrop={handleDropAvatar}
              onClick={() => avatarInputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-5 text-center cursor-pointer transition-all ${
                avatarDragActive
                  ? "border-editorial-primary bg-editorial-primary/5"
                  : "border-stone-200 hover:border-editorial-primary hover:bg-stone-50/50"
              }`}
            >
              <input
                type="file"
                ref={avatarInputRef}
                className="hidden"
                accept="image/*"
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) handleAvatarUpload(e.target.files[0]);
                }}
              />
              <Upload className="w-6 h-6 text-stone-400 mx-auto mb-2" />
              <p className="text-xs font-sans font-bold text-editorial-dark">
                {t("clickOrDragPortrait")}
              </p>
              <p className="text-[10px] text-stone-400 mt-1">
                {t("safeLimits")}
              </p>
            </div>

            {targetUser.avatarImage && (
              <button
                type="button"
                disabled={isUploadingAvatar}
                onClick={handleClearAvatar}
                className="w-full py-2 bg-white border border-stone-200 hover:border-red-200 hover:bg-red-50 text-red-655 rounded-xl font-sans text-[10px] uppercase font-bold tracking-wider transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                {isUploadingAvatar ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>{t("clearPortrait")}</span>
              </button>
            )}

            {/* Change Own Security PIN */}
            {onChangeOwnPin && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!isValidPinFormat(ownNewPin)) {
                    showFeedback(t("errPinFormat"), "error");
                    return;
                  }
                  if (ownNewPin.trim() !== ownConfirmPin.trim()) {
                    showFeedback(t("errPinMismatch"), "error");
                    return;
                  }
                  setAccessBusy(true);
                  const res = await onChangeOwnPin({
                    currentPin: ownCurrentPin.trim(),
                    newPin: ownNewPin.trim(),
                  });
                  setAccessBusy(false);
                  if (res.ok) {
                    setOwnCurrentPin("");
                    setOwnNewPin("");
                    setOwnConfirmPin("");
                    showFeedback(t("msgPinUpdated"), "success");
                  } else {
                    showFeedback(res.error || t("errCurrentPinWrong"), "error");
                  }
                }}
                className="bg-stone-50 border border-stone-200 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-editorial-primary shrink-0" />
                  <span className="text-xs font-sans font-extrabold uppercase tracking-wider text-editorial-dark">
                    {t("changeMyPinTitle")}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={ownCurrentPin}
                    onChange={(e) => setOwnCurrentPin(e.target.value.replace(/\D/g, ""))}
                    placeholder={t("currentPinLabel")}
                    className="p-2 text-xs font-mono rounded-xl border border-stone-200 bg-white"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={ownNewPin}
                    onChange={(e) => setOwnNewPin(e.target.value.replace(/\D/g, ""))}
                    placeholder={t("newPinLabel")}
                    className="p-2 text-xs font-mono rounded-xl border border-stone-200 bg-white"
                  />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={ownConfirmPin}
                    onChange={(e) => setOwnConfirmPin(e.target.value.replace(/\D/g, ""))}
                    placeholder={t("confirmPinLabel")}
                    className="p-2 text-xs font-mono rounded-xl border border-stone-200 bg-white"
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={accessBusy}
                    className="px-3.5 py-2 rounded-xl bg-editorial-primary hover:bg-editorial-dark text-white text-[10px] font-sans font-bold uppercase tracking-wider cursor-pointer"
                  >
                    {accessBusy ? t("savingDots") : t("updateMyPinBtn")}
                  </button>
                </div>
              </form>
            )}
          </div>

        </div>

        {/* OWNER ONLY: Operator Profiles, Roles & PIN Management */}
        {effectivePermissions.manageUsers && (
          <div className="mt-8 pt-6 border-t border-stone-200 space-y-6" id="owner-access-management">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-editorial-primary shrink-0" />
              <div>
                <h4 className="text-sm font-sans uppercase tracking-widest font-extrabold text-editorial-dark">
                  {t("ownerAccessTitle")}
                </h4>
                <p className="text-[11px] font-serif italic text-stone-500">
                  {t("ownerAccessSubtitle")}
                </p>
              </div>
            </div>

            {/* Add New Operator Profile Form */}
            {onCreateOperatorProfile && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!newOperatorName.trim()) {
                    showFeedback(t("operatorNameLabel"), "error");
                    return;
                  }
                  if (!isValidPinFormat(newOperatorPin)) {
                    showFeedback(t("errPinFormat"), "error");
                    return;
                  }
                  setAccessBusy(true);
                  const res = await onCreateOperatorProfile({
                    username: newOperatorName.trim(),
                    role: newOperatorRole,
                    pin: newOperatorPin.trim(),
                  });
                  setAccessBusy(false);
                  if (res.ok) {
                    setNewOperatorName("");
                    setNewOperatorPin("");
                    showFeedback(t("msgProfileCreated"), "success");
                  } else {
                    showFeedback(res.error || t("addOperatorBtn"), "error");
                  }
                }}
                className="bg-stone-50/70 border border-stone-200 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-sans font-extrabold uppercase tracking-wider text-editorial-primary">
                  <UserPlus className="w-4 h-4" />
                  <span>{t("addNewOperatorTitle")}</span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-sans font-bold uppercase text-stone-500 mb-1">
                      {t("operatorNameLabel")}
                    </label>
                    <input
                      type="text"
                      required
                      value={newOperatorName}
                      onChange={(e) => setNewOperatorName(e.target.value)}
                      placeholder={t("operatorNamePlaceholder")}
                      className="w-full p-2 text-xs rounded-xl border border-stone-200 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-sans font-bold uppercase text-stone-500 mb-1">
                      {t("canonicalRoleLabel")}
                    </label>
                    <select
                      value={newOperatorRole}
                      onChange={(e) => setNewOperatorRole(e.target.value as CanonicalRole)}
                      className="w-full p-2 text-xs rounded-xl border border-stone-200 bg-white font-semibold"
                    >
                      {CANONICAL_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {translateRole(r, language)}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-sans font-bold uppercase text-stone-500 mb-1">
                      {t("operatorPinLabel")}
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      required
                      value={newOperatorPin}
                      onChange={(e) => setNewOperatorPin(e.target.value.replace(/\D/g, ""))}
                      placeholder={t("pinPlaceholder")}
                      className="w-full p-2 text-xs font-mono rounded-xl border border-stone-200 bg-white"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[10px] font-serif italic text-stone-500">
                    {t("salesStaffRoleHint")}
                  </span>
                  <button
                    type="submit"
                    disabled={accessBusy}
                    className="px-4 py-2 rounded-xl bg-editorial-primary hover:bg-editorial-dark text-white text-[10px] font-sans font-bold uppercase tracking-widest cursor-pointer"
                  >
                    {accessBusy ? t("savingDots") : t("addOperatorBtn")}
                  </button>
                </div>
              </form>
            )}

            {/* Operator Profiles Table */}
            {effectiveUsersList.length > 0 && (
              <div className="space-y-2">
                <h5 className="text-[10px] font-sans font-extrabold uppercase tracking-widest text-stone-500">
                  {t("operatorProfilesListTitle", { count: effectiveUsersList.length })}
                </h5>
                <div className="border border-stone-200 rounded-2xl overflow-x-auto touch-scroll">
                  <table className="w-full min-w-[540px] text-left text-xs">
                    <thead className="bg-stone-50 text-[9px] font-sans uppercase tracking-wider text-stone-500 border-b border-stone-200">
                      <tr>
                        <th className="py-2 px-3">{t("thOperator")}</th>
                        <th className="py-2 px-3">{t("thRole")}</th>
                        <th className="py-2 px-3">{t("thPinStatus")}</th>
                        <th className="py-2 px-3 text-right">{t("thAction")}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {effectiveUsersList.map((u) => {
                        const isSelf = u.id === currentUser.id;
                        const resolvedRole = resolveProfileRole(u) ?? "Viewer";
                        const hasPin = Boolean((u.pinHash && u.pinSalt) || u.pin);
                        const isActive = u.active !== false;
                        return (
                          <tr key={u.id} className="hover:bg-stone-50/50">
                            <td className="py-2.5 px-3 font-sans font-bold text-editorial-dark">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-6 h-6 rounded-full flex items-center justify-center text-white text-[9px] font-bold shrink-0 overflow-hidden"
                                  style={{ backgroundColor: u.avatarImage ? undefined : u.avatarColor || "#5A5A40" }}
                                >
                                  {u.avatarImage ? (
                                    <img src={u.avatarImage} alt={u.username} className="w-full h-full object-cover" />
                                  ) : (
                                    u.username.slice(0, 2).toUpperCase()
                                  )}
                                </span>
                                <span>
                                  {u.username} {isSelf && t("youTag")}
                                </span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              {onUpdateOperatorProfile ? (
                                <select
                                  disabled={isSelf || accessBusy}
                                  value={resolvedRole}
                                  onChange={async (e) => {
                                    const nextRole = e.target.value as CanonicalRole;
                                    setAccessBusy(true);
                                    const res = await onUpdateOperatorProfile({
                                      userId: u.id,
                                      role: nextRole,
                                      active: isActive,
                                    });
                                    setAccessBusy(false);
                                    showFeedback(
                                      res.ok ? t("msgProfileUpdated") : res.error || "Failed",
                                      res.ok ? "success" : "error"
                                    );
                                  }}
                                  className="p-1 text-[10px] font-sans font-bold rounded-lg border border-stone-200 bg-white disabled:opacity-60"
                                >
                                  {CANONICAL_ROLES.map((r) => (
                                    <option key={r} value={r}>
                                      {translateRole(r, language)}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <span className="font-mono text-[10px] text-stone-600">
                                  {translateRole(resolvedRole, language)}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-[10px]">
                              {hasPin ? (
                                <span className="text-emerald-700 font-semibold">{t("pinProtectedLabel")}</span>
                              ) : (
                                <span className="text-amber-700 font-semibold">{t("pinUnsetLabel")}</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                {resetPinTargetId === u.id && onResetOperatorPin ? (
                                  <div className="inline-flex items-center gap-1">
                                    <input
                                      type="password"
                                      inputMode="numeric"
                                      maxLength={8}
                                      value={resetPinValue}
                                      onChange={(e) => setResetPinValue(e.target.value.replace(/\D/g, ""))}
                                      placeholder={t("newPinPromptPlaceholder")}
                                      className="w-28 p-1 text-[10px] font-mono rounded-lg border border-stone-300 bg-white"
                                    />
                                    <button
                                      type="button"
                                      disabled={accessBusy}
                                      onClick={async () => {
                                        if (!isValidPinFormat(resetPinValue)) {
                                          showFeedback(t("errPinFormat"), "error");
                                          return;
                                        }
                                        setAccessBusy(true);
                                        const res = await onResetOperatorPin({
                                          userId: u.id,
                                          newPin: resetPinValue.trim(),
                                        });
                                        setAccessBusy(false);
                                        if (res.ok) {
                                          setResetPinTargetId(null);
                                          setResetPinValue("");
                                          showFeedback(t("msgPinUpdated"), "success");
                                        } else {
                                          showFeedback(res.error || "Failed", "error");
                                        }
                                      }}
                                      className="px-2 py-1 rounded-lg bg-editorial-primary text-white text-[9px] font-bold uppercase cursor-pointer"
                                    >
                                      {t("savePinBtn")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setResetPinTargetId(null);
                                        setResetPinValue("");
                                      }}
                                      className="px-1.5 py-1 rounded-lg border border-stone-200 text-stone-500 text-[9px] cursor-pointer"
                                    >
                                      {t("cancel")}
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    {onResetOperatorPin && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setResetPinTargetId(u.id);
                                          setResetPinValue("");
                                        }}
                                        className="px-2 py-1 rounded-lg border border-editorial-primary/30 text-editorial-primary text-[9px] font-sans font-bold uppercase hover:bg-editorial-primary/5 cursor-pointer"
                                      >
                                        {t("resetPinBtn")}
                                      </button>
                                    )}
                                    {onUpdateOperatorProfile && (
                                      <button
                                        type="button"
                                        disabled={isSelf || accessBusy}
                                        onClick={async () => {
                                          setAccessBusy(true);
                                          const res = await onUpdateOperatorProfile({
                                            userId: u.id,
                                            role: resolvedRole,
                                            active: !isActive,
                                          });
                                          setAccessBusy(false);
                                          showFeedback(
                                            res.ok ? t("msgProfileUpdated") : res.error || "Failed",
                                            res.ok ? "success" : "error"
                                          );
                                        }}
                                        className={`px-2 py-1 rounded-lg text-[9px] font-sans font-bold uppercase cursor-pointer disabled:opacity-50 ${
                                          isActive
                                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                            : "bg-red-50 text-red-700 border border-red-200"
                                        }`}
                                      >
                                        {isActive ? t("activeLabel") : t("disabledLabel")}
                                      </button>
                                    )}
                                    {onDeleteOperatorProfile && !isSelf && (
                                      <button
                                        type="button"
                                        disabled={accessBusy}
                                        onClick={async () => {
                                          setAccessBusy(true);
                                          const res = await onDeleteOperatorProfile(u.id);
                                          setAccessBusy(false);
                                          showFeedback(
                                            res.ok ? t("msgProfileDeleted") : res.error || "Failed",
                                            res.ok ? "success" : "error"
                                          );
                                        }}
                                        className="p-1 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                                        title={t("delete")}
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Modal controls */}
        <div className="border-t border-stone-100 pt-5 mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 bg-editorial-primary text-white hover:bg-editorial-dark rounded-xl font-sans text-xs uppercase font-extrabold tracking-widest transition cursor-pointer shadow-xs"
          >
            {t("finishedEditing")}
          </button>
        </div>
        </div>
      </motion.div>
    </div>
  );
}
