import React, { useState } from "react";
import { Download, Share, WifiOff, X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useOnlineStatus, usePWAInstall } from "../hooks/usePWA";
import { useLanguage } from "../lib/LanguageContext";

export const PWAInstallButton: React.FC<{ className?: string }> = ({ className = "" }) => {
  const { t } = useLanguage();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-[0.98] px-4 py-2.5 text-xs font-sans font-bold text-white shadow-xs transition cursor-pointer ${className}`}
      >
        <Download className="w-4 h-4 shrink-0" />
        <span>{t("pwaInstallBtn")}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 active:scale-[0.98] px-4 py-2.5 text-xs font-sans font-bold text-emerald-900 transition cursor-pointer ${className}`}
        >
          <Share className="w-4 h-4 shrink-0" />
          <span>{t("pwaInstallIosBtn")}</span>
        </button>

        <AnimatePresence>
          {showIOSGuide && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowIOSGuide(false)}
              className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
            >
              <motion.div
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 24 }}
                transition={{ type: "spring", stiffness: 400, damping: 32 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-white p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl space-y-4"
              >
                <div className="w-10 h-1.5 rounded-full bg-stone-200 mx-auto sm:hidden" />
                <div className="flex items-start justify-between gap-3">
                  <h3 className="text-base font-serif font-bold text-editorial-dark">
                    {t("pwaIosGuideTitle")}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    className="min-w-[40px] min-h-[40px] -m-2 rounded-full flex items-center justify-center text-stone-500 hover:bg-stone-100 cursor-pointer"
                    aria-label={t("close")}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <p className="text-xs font-sans text-stone-600 leading-relaxed">
                  {t("pwaIosGuideSteps")}
                </p>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full min-h-[44px] rounded-xl bg-emerald-950 text-white font-sans font-bold text-xs cursor-pointer"
                >
                  {t("close")}
                </button>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const { t } = useLanguage();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.2 }}
          className="fixed left-3 right-3 sm:left-auto sm:right-5 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-5 z-50 flex items-center justify-center gap-2 rounded-xl bg-amber-600 text-white px-4 py-2.5 text-xs font-sans font-semibold shadow-lg pointer-events-none"
        >
          <WifiOff className="w-4 h-4 shrink-0" />
          <span className="truncate">{t("pwaOfflineNotice")}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
