import React, { useState, useCallback } from "react";
import { Check, ArrowRight } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import NeonPlantLogo from "./NeonPlantLogo";
import { Language, useLanguage } from "../lib/LanguageContext";

interface LanguageSelectionViewProps {
  initialLanguage: Language;
  hasSavedPreference?: boolean;
  onConfirmLanguage: (lang: Language) => void;
}

const SELECTION_SPRING = {
  type: "spring" as const,
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

const OPTIONS: { id: Language; glyph: string; label: string; buttonId: string }[] = [
  { id: "en", glyph: "Aa", label: "English", buttonId: "lang-select-en-btn" },
  { id: "te", glyph: "అ", label: "తెలుగు", buttonId: "lang-select-te-btn" },
];

export default function LanguageSelectionView({
  initialLanguage,
  onConfirmLanguage,
}: LanguageSelectionViewProps) {
  const { setLanguage, t } = useLanguage();
  const [selectedLang, setSelectedLang] = useState<Language>(initialLanguage);

  const handleSelectOption = useCallback(
    (lang: Language) => {
      setSelectedLang(lang);
      setLanguage(lang);
    },
    [setLanguage]
  );

  const handleConfirm = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    onConfirmLanguage(selectedLang);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      handleSelectOption("en");
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      handleSelectOption("te");
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  return (
    <div
      id="language-selection-screen"
      onKeyDown={handleKeyDown}
      className="min-h-dvh bg-editorial-bg flex flex-col justify-center items-center px-4 sm:p-6 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1.25rem+env(safe-area-inset-bottom))] font-serif relative overflow-hidden"
    >
      {/* Subtle botanical ambient motion backdrop */}
      <div className="fixed inset-0 botanical-dot-grid opacity-45 pointer-events-none" />
      <div className="fixed -top-24 -left-24 w-80 h-80 rounded-full bg-emerald-400/12 blur-[90px] animate-blob-1 pointer-events-none" />
      <div className="fixed -bottom-24 -right-24 w-96 h-96 rounded-full bg-amber-300/12 blur-[100px] animate-blob-2 pointer-events-none" />

      {/* Crisp accent bar */}
      <div className="fixed top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-700 via-emerald-500 to-amber-400 z-50" />

      <motion.div
        onPointerMove={handlePointerMove}
        initial={{ opacity: 0, y: 18, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
        className="spotlight-surface w-full max-w-md bg-white/92 backdrop-blur-xl border border-emerald-950/10 rounded-[2rem] p-7 sm:p-10 shadow-[0_24px_60px_-20px_rgba(6,78,59,0.16)] relative z-10"
      >
        {/* Minimal Brand & Bilingual Prompt */}
        <div className="relative z-10 text-center mb-8">
          <motion.div
            className="flex justify-center mb-4"
            initial={{ scale: 0.8, rotate: -6, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 20, delay: 0.06 }}
            whileHover={{ scale: 1.07, rotate: 3 }}
            whileTap={{ scale: 0.94 }}
          >
            <NeonPlantLogo className="w-20 h-20 cursor-pointer" />
          </motion.div>

          <p className="text-[11px] font-sans font-semibold tracking-[0.22em] text-emerald-700/80 mb-2">
            Devakusuma
          </p>

          <h1 className="text-2xl sm:text-[1.75rem] font-bold italic text-editorial-dark tracking-tight leading-snug">
            {t("langScreenTitle")}
          </h1>
          <p className="text-base font-sans font-semibold text-emerald-700 mt-1">
            {t("langScreenTitleTe")}
          </p>
        </div>

        {/* Interactive Language Tiles */}
        <form onSubmit={handleConfirm} className="relative z-10 space-y-6">
          <div className="grid grid-cols-2 gap-3.5" role="radiogroup" aria-label="Language">
            {OPTIONS.map((option, idx) => {
              const isSelected = selectedLang === option.id;
              return (
                <motion.button
                  key={option.id}
                  id={option.buttonId}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  aria-pressed={isSelected}
                  onClick={() => handleSelectOption(option.id)}
                  onDoubleClick={() => {
                    handleSelectOption(option.id);
                    onConfirmLanguage(option.id);
                  }}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 + idx * 0.06, duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
                  whileHover={{ y: -3, scale: 1.018 }}
                  whileTap={{ scale: 0.96 }}
                  className={`relative p-5 sm:p-6 rounded-2xl text-center transition-colors cursor-pointer flex flex-col items-center justify-center gap-3 min-h-[146px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${
                    isSelected
                      ? "text-emerald-950"
                      : "bg-stone-50/80 border border-stone-200/80 text-stone-700 hover:bg-white hover:border-emerald-300/70"
                  }`}
                >
                  {/* Gliding spring active frame */}
                  {isSelected && (
                    <motion.span
                      layoutId="lang-active-highlight"
                      transition={SELECTION_SPRING}
                      className="absolute inset-0 rounded-2xl bg-gradient-to-b from-emerald-50 to-white border-2 border-emerald-500 shadow-[0_12px_28px_-12px_rgba(16,185,129,0.42)] pointer-events-none"
                    />
                  )}

                  {/* Check icon indicator */}
                  <span className="absolute top-3 right-3 z-10 w-5 h-5 rounded-full flex items-center justify-center">
                    <AnimatePresence mode="wait">
                      {isSelected ? (
                        <motion.span
                          key="checked"
                          initial={{ scale: 0, rotate: -40 }}
                          animate={{ scale: 1, rotate: 0 }}
                          exit={{ scale: 0 }}
                          transition={SELECTION_SPRING}
                          className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-xs"
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                        </motion.span>
                      ) : (
                        <span className="w-4 h-4 rounded-full border border-stone-300 bg-white" />
                      )}
                    </AnimatePresence>
                  </span>

                  {/* Expressive script glyph */}
                  <motion.span
                    animate={{
                      scale: isSelected ? 1.08 : 1,
                      y: isSelected ? -2 : 0,
                    }}
                    transition={SELECTION_SPRING}
                    className={`relative z-10 w-12 h-12 rounded-2xl flex items-center justify-center text-xl font-bold transition-colors ${
                      isSelected
                        ? "bg-emerald-600 text-white shadow-md shadow-emerald-600/25"
                        : "bg-white text-emerald-800 border border-stone-200/80"
                    } ${option.id === "en" ? "font-serif italic" : "font-sans"}`}
                  >
                    {option.glyph}
                  </motion.span>

                  <span className="relative z-10 text-base sm:text-lg font-sans font-bold tracking-tight">
                    {option.label}
                  </span>
                </motion.button>
              );
            })}
          </div>

          <motion.button
            type="submit"
            id="lang-confirm-continue-btn"
            whileHover={{ scale: 1.015 }}
            whileTap={{ scale: 0.975 }}
            transition={{ duration: 0.14 }}
            className="group w-full py-3.5 px-6 rounded-2xl bg-emerald-950 hover:bg-emerald-900 text-white text-sm font-sans font-bold shadow-[0_12px_28px_-10px_rgba(6,78,59,0.55)] flex items-center justify-center gap-2.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={selectedLang}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {t("langContinueBtn")}
              </motion.span>
            </AnimatePresence>
            <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
}
