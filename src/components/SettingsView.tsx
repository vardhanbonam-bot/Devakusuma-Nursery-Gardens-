import React, { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Settings as SettingsIcon, Languages, Check } from "lucide-react";
import { useLanguage, Language } from "../i18n";

// Options rendered as selectable language cards
const LANGUAGE_OPTIONS: { value: Language; labelKey: "settings.language.english" | "settings.language.telugu"; nativeKey: "settings.language.englishNative" | "settings.language.teluguNative"; code: string }[] = [
  { value: "en", labelKey: "settings.language.english", nativeKey: "settings.language.englishNative", code: "EN" },
  { value: "te", labelKey: "settings.language.telugu", nativeKey: "settings.language.teluguNative", code: "తె" },
];

export default function SettingsView() {
  const { language, setLanguage, t } = useLanguage();
  const [showSaved, setShowSaved] = useState(false);

  const handleSelect = (lang: Language) => {
    if (lang === language) return;
    setLanguage(lang);
    setShowSaved(true);
    window.setTimeout(() => setShowSaved(false), 2200);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      {/* Page header */}
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-editorial-primary/10 text-editorial-primary flex items-center justify-center shrink-0">
          <SettingsIcon className="w-5 h-5" />
        </div>
        <div>
          <h1 className="text-2xl md:text-3xl font-serif font-bold text-editorial-dark">
            {t("settings.title")}
          </h1>
          <p className="text-xs md:text-sm font-sans text-stone-500 mt-0.5">
            {t("settings.subtitle")}
          </p>
        </div>
      </div>

      {/* Language selection card */}
      <section className="bg-white/70 backdrop-blur-md border border-editorial-primary/15 rounded-3xl p-6 md:p-8 shadow-xs">
        <div className="flex items-center gap-2 mb-1">
          <Languages className="w-4 h-4 text-editorial-primary" />
          <h2 className="text-sm font-sans font-bold uppercase tracking-widest text-editorial-dark">
            {t("settings.language.title")}
          </h2>
        </div>
        <p className="text-xs font-serif italic text-stone-500 mb-5">
          {t("settings.language.description")}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {LANGUAGE_OPTIONS.map((option) => {
            const isActive = language === option.value;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => handleSelect(option.value)}
                aria-pressed={isActive}
                className={`relative flex items-center gap-3 p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                  isActive
                    ? "border-editorial-primary bg-editorial-primary/5 ring-2 ring-editorial-primary/30"
                    : "border-stone-200 bg-white hover:border-editorial-primary/40 hover:bg-stone-50"
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold font-sans shrink-0 ${
                    isActive ? "bg-editorial-primary text-white" : "bg-stone-100 text-stone-500"
                  }`}
                >
                  {option.code}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="block text-sm font-sans font-bold text-editorial-dark leading-tight">
                    {t(option.labelKey)}
                  </span>
                  <span className="block text-xs font-serif text-stone-500 mt-0.5">
                    {t(option.nativeKey)}
                  </span>
                </div>
                {isActive && (
                  <span className="w-5 h-5 rounded-full bg-editorial-primary text-white flex items-center justify-center shrink-0">
                    <Check className="w-3 h-3" />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Saved confirmation toast */}
        <AnimatePresence>
          {showSaved && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="mt-4 inline-flex items-center gap-2 text-xs font-sans font-semibold text-editorial-primary"
            >
              <Check className="w-3.5 h-3.5" />
              {t("settings.language.saved")}
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
