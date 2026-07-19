import React, { useState, useRef } from "react";
import { NurseryUser } from "../types";
import { useLanguage } from "../lib/LanguageContext";
import {
  Upload,
  Check,
  RefreshCw,
  AlertCircle,
  Trash2,
  Globe,
  Sliders,
  Shield,
  RotateCcw,
  Sparkles
} from "lucide-react";
import { motion } from "motion/react";
import { saveItem } from "../lib/firebase";
import NeonPlantLogo from "./NeonPlantLogo";

interface SettingsViewProps {
  currentUser: NurseryUser;
  usersList: NurseryUser[];
  onResetData: () => void;
  isReadOnly: boolean;
  canEditBranding: boolean;
}

// Optimized inline canvas resizing helper to output lightweight compressed base64 images
const resizeImage = (base64Str: string, maxWidth = 192, maxHeight = 192): Promise<string> => {
  return new Promise((resolve) => {
    if (base64Str.length < 8000) {
      resolve(base64Str);
      return;
    }

    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      let width = img.width;
      let height = img.height;

      if (!width || !height) {
        resolve(base64Str);
        return;
      }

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
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        
        let result = canvas.toDataURL("image/webp", 0.6);
        if (result.startsWith("data:image/png")) {
          result = canvas.toDataURL("image/jpeg", 0.6);
        }
        resolve(result);
      } else {
        resolve(base64Str);
      }
    };
    
    img.onerror = () => {
      console.warn("resizeImage error fallback used");
      resolve(base64Str);
    };
    
    img.src = base64Str;
  });
};

export default function SettingsView({
  currentUser,
  usersList,
  onResetData,
  isReadOnly,
  canEditBranding,
}: SettingsViewProps) {
  const { language, setLanguage, t } = useLanguage();
  const [selectedUserForAvatar, setSelectedUserForAvatar] = useState<string>(currentUser.id);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [avatarDragActive, setAvatarDragActive] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const targetUser = usersList.find((u) => u.id === selectedUserForAvatar) || currentUser;

  const showFeedback = (text: string, type: "success" | "error") => {
    setFeedbackMessage({ text, type });
    setTimeout(() => {
      setFeedbackMessage(null);
    }, 4500);
  };

  const processFile = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = (error) => reject(error);
      reader.readAsDataURL(file);
    });
  };

  const handleAvatarUpload = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      showFeedback(language === "en" ? "Please select an image file (PNG, JPG, WebP)" : "దయచేసి ఒక ఇమేజ్ ఫైల్‌ను ఎంచుకోండి (PNG, JPG, WebP)", "error");
      return;
    }

    try {
      setIsUploadingAvatar(true);
      const rawBase64 = await processFile(file);
      let optimizedBase64 = await resizeImage(rawBase64, 180, 180);

      if (optimizedBase64.length > 900000) {
        optimizedBase64 = await resizeImage(rawBase64, 120, 120);
      }

      if (optimizedBase64.length > 950000) {
        throw new Error(language === "en" ? "This profile picture is too detailed and exceeds safe database limits." : "ఈ ప్రొఫైల్ చిత్రం చాలా పెద్దదిగా ఉంది.");
      }

      const updatedUser = {
        ...targetUser,
        avatarImage: optimizedBase64,
      };

      await saveItem("users", targetUser.id, updatedUser);
      showFeedback(
        language === "en" 
          ? `Display picture for "${targetUser.username}" updated successfully!` 
          : `"${targetUser.username}" ప్రొఫైల్ చిత్రం విజయవంతంగా నవీకరించబడింది!`, 
        "success"
      );
    } catch (err) {
      console.error(err);
      showFeedback(language === "en" ? "Could not save display picture portrait." : "ప్రొఫైల్ చిత్రాన్ని సేవ్ చేయలేకపోయాము.", "error");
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
      showFeedback(
        language === "en" 
          ? `Display picture for ${targetUser.username} removed.` 
          : `${targetUser.username} ప్రొఫైల్ చిత్రం తొలగించబడింది.`, 
        "success"
      );
    } catch (err) {
      console.error(err);
      showFeedback("Could not remove display picture.", "error");
    } finally {
      setIsUploadingAvatar(false);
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
    <div className="space-y-8 animate-fade-in" id="settings-view">
      {/* Editorial Header */}
      <div className="border-b border-editorial-primary/20 pb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h2 className="text-3xl font-serif font-bold text-editorial-dark tracking-tight flex items-center gap-3">
            <Sliders className="w-7 h-7 text-editorial-primary shrink-0" />
            <span>{t("settingsTitle")}</span>
          </h2>
          <p className="text-xs md:text-sm text-stone-500 font-serif italic mt-1">
            {t("settingsSubtitle")}
          </p>
        </div>
      </div>

      {/* Feedback Alert */}
      {feedbackMessage && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          className={`p-4 rounded-2xl text-xs font-sans font-semibold flex items-center gap-2 ${
            feedbackMessage.type === "success"
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
              : "bg-rose-50 text-rose-800 border border-rose-200"
          }`}
        >
          {feedbackMessage.type === "success" ? (
            <Check className="w-4 h-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          )}
          <span>{feedbackMessage.text}</span>
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Column 1: Language Switcher Card */}
        <div className="space-y-6">
          <div className="bg-white border border-editorial-primary/10 rounded-3xl p-6 shadow-md relative overflow-hidden">
            <div className="absolute top-0 left-0 w-2 h-full bg-[#a3b18a]" />
            <div className="flex items-center gap-3 mb-4 pl-2">
              <Globe className="w-5 h-5 text-editorial-primary" />
              <h3 className="text-lg font-serif font-bold text-editorial-dark">
                {t("selectLanguage")}
              </h3>
            </div>
            
            <p className="text-xs text-stone-500 font-serif italic mb-6 pl-2 leading-relaxed">
              {language === "en" 
                ? "Switch the entire workspace interface language instantly. This converts all titles, menus, forms, buttons, and notifications." 
                : "సిస్టమ్ మొత్తం ఇంటర్‌ఫేస్ భాషను తక్షణమే మార్చండి. ఇది అన్ని శీర్షికలు, మెనూలు, ఫారమ్‌లు మరియు బటన్‌లను మారుస్తుంది."}
            </p>

            <div className="space-y-3">
              {/* English Button */}
              <button
                type="button"
                id="lang-en-btn"
                onClick={() => {
                  setLanguage("en");
                  showFeedback("Language changed to English successfully!", "success");
                }}
                className={`w-full flex items-center justify-between p-4 rounded-2xl border text-left transition-all ${
                  language === "en"
                    ? "border-editorial-primary bg-editorial-primary/5 text-editorial-primary font-bold shadow-xs"
                    : "border-stone-200 bg-stone-50/50 hover:bg-stone-50 text-stone-700"
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="text-xs font-sans uppercase tracking-widest font-extrabold">EN</span>
                  <span className="text-sm font-sans">{t("english")}</span>
                </div>
                {language === "en" && <Check className="w-4 h-4 text-editorial-primary shrink-0" />}
              </button>

              {/* Telugu Button */}
              <button
                type="button"
                id="lang-te-btn"
                onClick={() => {
                  setLanguage("te");
                  showFeedback("భాష విజయవంతంగా తెలుగులోకి మార్చబడింది!", "success");
                }}
                className={`w-full flex items-center justify-between p-4 rounded-2xl border text-left transition-all ${
                  language === "te"
                    ? "border-editorial-primary bg-editorial-primary/5 text-editorial-primary font-bold shadow-xs"
                    : "border-stone-200 bg-stone-50/50 hover:bg-stone-50 text-stone-700"
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="text-xs font-sans uppercase tracking-widest font-extrabold">TE</span>
                  <span className="text-sm font-sans">{t("telugu")}</span>
                </div>
                {language === "te" && <Check className="w-4 h-4 text-editorial-primary shrink-0" />}
              </button>
            </div>

            <div className="mt-8 pt-6 border-t border-stone-100 flex items-center justify-between text-xs font-serif italic text-stone-500 pl-2">
              <span>{t("currentLanguage")}:</span>
              <span className="font-sans font-bold uppercase tracking-widest text-[#D4AF37] not-italic bg-editorial-primary/5 px-2.5 py-1 rounded-full">
                {language === "en" ? "English" : "తెలుగు (Telugu)"}
              </span>
            </div>
          </div>

          {/* Sprout Branding display badge */}
          <div className="bg-[#0C120E] border border-stone-850 rounded-3xl p-6 shadow-md text-center text-white relative overflow-hidden">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_bottom_left,rgba(34,197,94,0.08),transparent)] pointer-events-none" />
            <div className="relative z-10 space-y-4">
              <span className="text-[10px] uppercase font-sans tracking-[0.25em] text-[#a3b18a] font-extrabold block">
                {t("brandingTitle")}
              </span>
              <NeonPlantLogo className="w-16 h-16 mx-auto hover:scale-105 transition-transform" />
              <div className="space-y-1">
                <span className="block font-serif text-base font-bold italic text-emerald-400">
                  Devakusuma Gardens
                </span>
                <span className="block text-[9px] font-mono tracking-widest text-white/40 uppercase">
                  Simple Neon Sprout
                </span>
              </div>
              <p className="text-[11px] text-white/60 font-serif italic leading-relaxed text-left border-t border-white/5 pt-4">
                {t("systemBrandingText")}
              </p>
            </div>
          </div>
        </div>

        {/* Column 2: Avatar Manager & Profiles */}
        <div className="space-y-6 lg:col-span-2">
          <div className="bg-white border border-editorial-primary/10 rounded-3xl p-6 shadow-md relative overflow-hidden">
            <div className="flex items-center justify-between border-b border-stone-100 pb-4 mb-6">
              <div className="flex items-center gap-3">
                <Sparkles className="w-5 h-5 text-editorial-primary" />
                <h3 className="text-lg font-serif font-bold text-editorial-dark">
                  {t("memberDisplayPictures")}
                </h3>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Form Side */}
              <div className="space-y-4">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider font-sans font-bold text-stone-500 mb-1.5">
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

                <div className="flex items-center gap-4 p-4 rounded-2xl bg-stone-50 border border-stone-100">
                  <div
                    className="w-16 h-16 rounded-full flex items-center justify-center text-white text-lg font-bold font-sans overflow-hidden shadow-xs shrink-0 select-none ring-2 ring-editorial-primary/20"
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
                  <div>
                    <span className="block text-sm font-sans font-extrabold text-editorial-dark">
                      {targetUser.username}
                    </span>
                    <span className="block text-[10px] uppercase tracking-widest text-[#a3b18a] font-bold font-sans mt-0.5">
                      {targetUser.role}
                    </span>
                  </div>
                </div>

                {targetUser.avatarImage && (
                  <button
                    type="button"
                    disabled={isUploadingAvatar}
                    onClick={handleClearAvatar}
                    className="w-full py-2.5 rounded-xl border border-stone-200 hover:border-red-200 bg-white hover:bg-red-50 text-red-600 font-sans text-[10px] uppercase font-bold tracking-wider transition cursor-pointer flex items-center justify-center gap-1.5"
                  >
                    {isUploadingAvatar ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    {t("clearPortrait")}
                  </button>
                )}
              </div>

              {/* Upload Side */}
              <div className="space-y-4">
                <div
                  onDragOver={handleDragOverAvatar}
                  onDragLeave={handleDragLeaveAvatar}
                  onDrop={handleDropAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-6 text-center cursor-pointer transition-all flex flex-col items-center justify-center min-h-[200px] ${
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
                  {isUploadingAvatar ? (
                    <RefreshCw className="w-8 h-8 text-editorial-primary animate-spin mb-3" />
                  ) : (
                    <Upload className="w-8 h-8 text-stone-400 mb-3" />
                  )}
                  <p className="text-xs font-sans font-bold text-editorial-dark">
                    {t("clickOrDragPortrait")}
                  </p>
                  <p className="text-[10px] text-stone-450 mt-1.5 font-serif italic max-w-[180px] mx-auto">
                    {t("safeLimits")}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Column 3: Authorized Security & Maintenance controls */}
          {!isReadOnly && (
            <div className="bg-stone-50 border border-stone-200 rounded-3xl p-6 shadow-xs relative overflow-hidden">
              <div className="flex items-center gap-3 mb-3">
                <Shield className="w-5 h-5 text-stone-500" />
                <h3 className="text-sm font-sans uppercase tracking-widest font-extrabold text-stone-700">
                  {language === "en" ? "System Maintenance & Backup" : "సిస్టమ్ మెయింటెనెన్స్ & బ్యాకప్"}
                </h3>
              </div>
              
              <p className="text-xs text-stone-550 font-serif italic mb-5 leading-relaxed">
                {language === "en"
                  ? "As an authorized stalwart or administrator, you can reset the active catalogue database back to default demonstration records in case of testing."
                  : "అధికారిక ఆపరేటర్ లేదా అడ్మినిస్ట్రేటర్‌గా, మీరు టెస్టింగ్ ప్రయోజనాల కోసం యాక్టివ్ డేటాబేస్‌ను డెమో రికార్డులకు రీసెట్ చేయవచ్చు."}
              </p>

              <button
                type="button"
                id="reset-db-btn-settings"
                onClick={onResetData}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-red-650 hover:bg-red-750 text-white rounded-xl font-sans text-xs uppercase font-extrabold tracking-widest transition cursor-pointer shadow-xs"
                title="Restores original stock catalog for demo review"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t("resetDemo")}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
