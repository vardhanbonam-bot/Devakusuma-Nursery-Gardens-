import React, { useState, useRef } from "react";
import { NurseryUser } from "../types";
import { X, Upload, Check, RefreshCw, AlertCircle, Image as ImageIcon, Trash2, Globe, Shield, RotateCcw, Sliders } from "lucide-react";
import { motion } from "motion/react";
import { saveItem } from "../lib/firebase";
import { useLanguage } from "../lib/LanguageContext";
import NeonPlantLogo from "./NeonPlantLogo";

interface BrandingModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: NurseryUser;
  usersList: NurseryUser[];
  appLogo: string;
  onResetData: () => void;
  isReadOnly: boolean;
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
}: BrandingModalProps) {
  const { language, setLanguage, t } = useLanguage();
  const [selectedUserForAvatar, setSelectedUserForAvatar] = useState<string>(currentUser.id);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [logoDragActive, setLogoDragActive] = useState(false);
  const [avatarDragActive, setAvatarDragActive] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const logoInputRef = useRef<HTMLInputElement>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const targetUser = usersList.find((u) => u.id === selectedUserForAvatar) || currentUser;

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

      // Save user details with new avatarImage to Firestore users collection
      const updatedUser = {
        ...targetUser,
        avatarImage: optimizedBase64,
      };

      await saveItem("users", targetUser.id, updatedUser);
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
      const updatedUser = {
        ...targetUser,
        avatarImage: null,
      };
      
      await saveItem("users", targetUser.id, updatedUser);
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

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-editorial-dark/60 backdrop-blur-xs select-none overflow-y-auto" id="profile-settings-modal-overlay">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 15 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 15 }}
        className="w-full max-w-4xl bg-white border border-editorial-primary/15 rounded-3xl p-6 md:p-8 shadow-2xl relative my-8"
        id="profile-settings-modal-card"
      >
        {/* Header bar */}
        <div className="flex items-center justify-between border-b border-stone-100 pb-4 mb-6">
          <div className="flex items-center gap-3">
            <Sliders className="w-6 h-6 text-editorial-primary shrink-0 animate-pulse" />
            <div>
              <h3 className="text-xl font-serif font-bold text-editorial-dark">
                {language === "en" ? "Profile & System Settings" : "ప్రొఫైల్ & సిస్టమ్ సెట్టింగులు"}
              </h3>
              <p className="text-xs text-stone-550 font-serif italic mt-0.5">
                {language === "en" 
                  ? "Configure your personal language preferences, manage member pictures, and access backup settings." 
                  : "మీ వ్యక్తిగత భాషా ప్రాధాన్యతలను కాన్ఫిగర్ చేయండి, సభ్యుల చిత్రాలను నిర్వహించండి మరియు బ్యాకప్ సెట్టింగ్‌లను యాక్సెస్ చేయండి."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-stone-100 text-stone-400 hover:text-stone-700 transition cursor-pointer"
            id="close-profile-settings-btn"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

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
                {language === "en" 
                  ? "Switch the entire workspace interface language instantly. This converts all titles, menus, forms, and buttons." 
                  : "సిస్టమ్ మొత్తం ఇంటర్‌ఫేస్ భాషను తక్షణమే మార్చండి. ఇది అన్ని శీర్షికలు, మెనూలు, ఫారమ్‌లు మరియు బటన్‌లను మారుస్తుంది."}
              </p>

              <div className="grid grid-cols-2 gap-2">
                {/* English Option */}
                <button
                  type="button"
                  id="modal-lang-en-btn"
                  onClick={() => {
                    setLanguage("en");
                    showFeedback("Language changed to English successfully!", "success");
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
                    setLanguage("te");
                    showFeedback("భాష విజయవంతంగా తెలుగులోకి మార్చబడింది!", "success");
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
                  {language === "en" ? "English" : "తెలుగు (Telugu)"}
                </span>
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
                    Simple Neon Sprout Active
                  </span>
                </div>
                <p className="text-[10px] text-white/60 font-serif italic leading-relaxed text-left border-t border-white/5 pt-3">
                  {t("systemBrandingText")}
                </p>
              </div>
            </div>

            {/* Security / System Reset Backup Controls */}
            {!isReadOnly && (
              <div className="bg-stone-50 border border-stone-200 rounded-2xl p-5 relative overflow-hidden">
                <div className="flex items-center gap-2 mb-2 border-b border-stone-100 pb-1.5">
                  <Shield className="w-4 h-4 text-stone-550 shrink-0" />
                  <h4 className="text-xs font-sans uppercase tracking-widest font-extrabold text-stone-650">
                    {language === "en" ? "System Maintenance & Backup" : "సిస్టమ్ మెయింటెనెన్స్ & బ్యాకప్"}
                  </h4>
                </div>
                
                <p className="text-[11px] text-stone-550 font-serif italic mb-3.5 leading-relaxed">
                  {language === "en"
                    ? "As an authorized stalwart, you can restore original demonstration catalogs to clear all custom inputs."
                    : "అధికారిక ఆపరేటర్గా, అన్ని అనుకూల ఇన్‌పుట్‌లను క్లియర్ చేయడానికి అసలు డెమో కాటలాగ్‌లను రీసెట్ చేయవచ్చు."}
                </p>

                <button
                  type="button"
                  id="reset-db-btn-settings"
                  onClick={() => {
                    onClose();
                    onResetData();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-red-650 hover:bg-red-750 text-white rounded-xl font-sans text-[10px] uppercase font-extrabold tracking-widest transition cursor-pointer shadow-xs"
                  title="Restores original stock catalog for demo review"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t("resetDemo")}</span>
                </button>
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
                {language === "en"
                  ? "Select an operator account to assign, edit, or upload a real photo portrait."
                  : "నిజమైన ఫోటో పోర్ట్రెయిట్‌ను కేటాయించడానికి లేదా అప్‌లోడ్ చేయడానికి ఒక ఆపరేటర్ ఖాతాను ఎంచుకోండి."}
              </p>
            </div>

            {/* Member operator selector */}
            <div>
              <label className="block text-[10px] uppercase tracking-wider font-sans font-bold text-stone-500 mb-1">
                {t("selectOperatorAccount")}
              </label>
              <select
                className="w-full p-2.5 text-xs font-sans font-semibold rounded-xl border border-stone-200 bg-stone-50 focus:outline-none focus:border-editorial-primary transition"
                value={selectedUserForAvatar}
                onChange={(e) => setSelectedUserForAvatar(e.target.value)}
              >
                {usersList.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.username} ({user.role})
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
                  {targetUser.role}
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
          </div>

        </div>

        {/* Modal controls */}
        <div className="border-t border-stone-100 pt-5 mt-6 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-6 py-2.5 bg-editorial-primary text-white hover:bg-editorial-dark rounded-xl font-sans text-xs uppercase font-extrabold tracking-widest transition cursor-pointer shadow-xs"
          >
            {t("finishedEditing")}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
