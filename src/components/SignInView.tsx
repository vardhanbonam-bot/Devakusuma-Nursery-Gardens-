import React, { useState, useEffect, useMemo, useRef } from "react";
import type { NurseryUser } from "../types";
import {
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Globe,
  Eye,
  EyeOff,
  Check,
  UserPlus,
  Delete,
  ArrowRight,
  RotateCcw,
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import {
  createPinCredentials,
  isValidPinFormat,
  resolveProfileRole,
  verifyProfilePin,
} from "../lib/authRbac";
import { translateRole, useLanguage } from "../lib/LanguageContext";
import NeonPlantLogo from "./NeonPlantLogo";

interface SignInViewProps {
  profiles: NurseryUser[];
  profilesLoading: boolean;
  authError: string | null;
  onSignInSuccess: (user: NurseryUser) => void;
  onCreateFirstOwner: (params: {
    username: string;
    pin: string;
  }) => Promise<{ ok: boolean; user?: NurseryUser; error?: string }>;
  onChangeLanguage: () => void;
}

const MAX_PIN_ATTEMPTS = 5;
const COOLDOWN_SECONDS = 30;
const MAX_PIN_LENGTH = 8;

const PROFILE_SPRING = {
  type: "spring" as const,
  stiffness: 430,
  damping: 33,
  mass: 0.78,
};

const KEYPAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

export default function SignInView({
  profiles,
  profilesLoading,
  authError,
  onSignInSuccess,
  onCreateFirstOwner,
  onChangeLanguage,
}: SignInViewProps) {
  const { language, t } = useLanguage();
  const pinInputRef = useRef<HTMLInputElement>(null);

  const [selectedProfileId, setSelectedProfileId] = useState<string>("");
  const [pinInput, setPinInput] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownRemaining, setCooldownRemaining] = useState(0);
  const [shakeCount, setShakeCount] = useState(0);

  // First-time Owner setup state (shown only when zero profiles exist anywhere)
  const [ownerName, setOwnerName] = useState("");
  const [newOwnerPin, setNewOwnerPin] = useState("");
  const [confirmOwnerPin, setConfirmOwnerPin] = useState("");

  useEffect(() => {
    if (profiles.length === 0) {
      setSelectedProfileId("");
      return;
    }
    const currentExists = profiles.some((p) => p.id === selectedProfileId);
    if (!currentExists) {
      const firstActive = profiles.find((p) => p.active !== false) ?? profiles[0];
      setSelectedProfileId(firstActive.id);
    }
  }, [profiles, selectedProfileId]);

  useEffect(() => {
    if (cooldownRemaining <= 0) return;
    const timer = setInterval(() => {
      setCooldownRemaining((prev) => {
        if (prev <= 1) {
          setFailedAttempts(0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownRemaining]);

  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedProfileId) ?? null,
    [profiles, selectedProfileId]
  );

  const triggerShake = () => setShakeCount((c) => c + 1);

  const handleSelectProfile = (profile: NurseryUser) => {
    setSelectedProfileId(profile.id);
    setPinInput("");
    setLocalError(null);
    pinInputRef.current?.focus({ preventScroll: true });
  };

  const handleAppendDigit = (digit: string) => {
    if (cooldownRemaining > 0 || busy) return;
    setLocalError(null);
    setPinInput((prev) => (prev.length >= MAX_PIN_LENGTH ? prev : prev + digit));
  };

  const handleBackspace = () => {
    if (cooldownRemaining > 0 || busy) return;
    setLocalError(null);
    setPinInput((prev) => prev.slice(0, -1));
  };

  const handleClearPin = () => {
    if (cooldownRemaining > 0 || busy) return;
    setLocalError(null);
    setPinInput("");
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
  };

  const handlePinSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (cooldownRemaining > 0) {
      setLocalError(t("errPinCooldown", { seconds: cooldownRemaining }));
      triggerShake();
      return;
    }

    if (!selectedProfile) {
      setLocalError(t("errSelectProfileFirst"));
      triggerShake();
      return;
    }

    if (selectedProfile.active === false || resolveProfileRole(selectedProfile) === null) {
      setLocalError(t("errProfileInactive"));
      triggerShake();
      return;
    }

    const hasConfiguredPin =
      (typeof selectedProfile.pinHash === "string" &&
        selectedProfile.pinHash.length > 0 &&
        typeof selectedProfile.pinSalt === "string" &&
        selectedProfile.pinSalt.length > 0) ||
      (typeof selectedProfile.pin === "string" && selectedProfile.pin.length > 0);

    if (!hasConfiguredPin) {
      setLocalError(t("noPinConfiguredNote"));
      triggerShake();
      return;
    }

    setBusy(true);
    try {
      const matched = await verifyProfilePin(selectedProfile, pinInput);
      if (!matched) {
        const nextFailed = failedAttempts + 1;
        setFailedAttempts(nextFailed);
        setPinInput("");
        triggerShake();
        if (nextFailed >= MAX_PIN_ATTEMPTS) {
          setCooldownRemaining(COOLDOWN_SECONDS);
          setLocalError(t("errPinCooldown", { seconds: COOLDOWN_SECONDS }));
        } else {
          setLocalError(t("errInvalidPin", { name: selectedProfile.username }));
        }
        return;
      }

      setFailedAttempts(0);
      setPinInput("");
      onSignInSuccess(selectedProfile);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateFirstOwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const cleanName = ownerName.trim();
    if (!cleanName) {
      setLocalError(t("errOwnerNameRequired"));
      triggerShake();
      return;
    }
    if (!isValidPinFormat(newOwnerPin)) {
      setLocalError(t("errPinFormat"));
      triggerShake();
      return;
    }
    if (newOwnerPin.trim() !== confirmOwnerPin.trim()) {
      setLocalError(t("errPinMismatch"));
      triggerShake();
      return;
    }

    setBusy(true);
    try {
      await createPinCredentials(newOwnerPin.trim());
      const res = await onCreateFirstOwner({
        username: cleanName,
        pin: newOwnerPin.trim(),
      });
      if (!res.ok) {
        setLocalError(res.error || t("errPinFormat"));
        triggerShake();
      }
    } finally {
      setBusy(false);
    }
  };

  const errorBanner = localError || authError;
  const slotCount = Math.max(4, Math.min(MAX_PIN_LENGTH, pinInput.length));

  return (
    <div
      id="profile-pin-signin-screen"
      className="min-h-dvh bg-editorial-bg flex flex-col px-4 sm:p-6 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] font-sans selection:bg-emerald-200/60 selection:text-emerald-950 relative overflow-hidden"
    >
      {/* Ambient botanical background */}
      <div className="fixed inset-0 botanical-dot-grid opacity-40 pointer-events-none" />
      <div className="fixed -top-24 right-0 w-96 h-96 rounded-full bg-emerald-400/12 blur-[100px] animate-blob-1 pointer-events-none" />
      <div className="fixed -bottom-28 -left-20 w-80 h-80 rounded-full bg-amber-300/12 blur-[90px] animate-blob-2 pointer-events-none" />
      <div className="fixed top-0 left-0 right-0 h-1 bg-gradient-to-r from-emerald-700 via-emerald-500 to-amber-400 z-50" />

      {/* Minimal top switcher */}
      <div className="max-w-xl w-full mx-auto flex items-center justify-between pt-1 pb-2 relative z-10">
        <button
          type="button"
          onClick={onChangeLanguage}
          className="inline-flex items-center gap-2 cursor-pointer group focus-visible:outline-none"
          aria-label="Devakusuma"
        >
          <NeonPlantLogo className="w-10 h-10 transition-transform duration-300 group-hover:scale-105" />
          <span className="font-serif italic font-bold text-lg text-editorial-dark tracking-tight">
            Devakusuma
          </span>
        </button>

        <motion.button
          type="button"
          id="signin-change-lang-btn"
          onClick={onChangeLanguage}
          whileHover={{ scale: 1.03 }}
          whileTap={{ scale: 0.95 }}
          className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/85 backdrop-blur-md border border-emerald-950/10 text-emerald-900 hover:border-emerald-400 hover:bg-white text-xs font-sans font-semibold transition-colors cursor-pointer shadow-xs"
        >
          <Globe className="w-3.5 h-3.5 text-emerald-600" />
          <span>{t("changeLanguageBtn")}</span>
        </motion.button>
      </div>

      {/* Main Centered Interactive Card */}
      <main className="flex-1 max-w-xl w-full mx-auto flex items-center justify-center py-4 relative z-10">
        <AnimatePresence mode="wait">
          {profilesLoading ? (
            <motion.div
              key="profiles-loading"
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.97 }}
              className="w-full max-w-sm bg-white/92 backdrop-blur-xl border border-emerald-950/10 rounded-[2rem] p-10 shadow-[0_24px_60px_-20px_rgba(6,78,59,0.14)] text-center space-y-4"
            >
              <RefreshCw className="w-7 h-7 text-emerald-600 animate-spin mx-auto" />
              <p className="text-sm font-sans font-semibold text-editorial-dark">
                {t("loadingProfiles")}
              </p>
            </motion.div>
          ) : profiles.length === 0 ? (
            <motion.form
              key="first-owner-setup"
              onPointerMove={handlePointerMove}
              initial={{ opacity: 0, y: 14, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.985 }}
              transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
              onSubmit={handleCreateFirstOwnerSubmit}
              className="spotlight-surface w-full max-w-md bg-white/92 backdrop-blur-xl border border-emerald-950/10 rounded-[2rem] p-7 sm:p-9 shadow-[0_24px_60px_-20px_rgba(6,78,59,0.16)] space-y-5"
            >
              <div className="relative z-10 text-center space-y-1.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mx-auto mb-2">
                  <UserPlus className="w-6 h-6" />
                </div>
                <h1 className="text-xl font-serif font-bold italic text-editorial-dark">
                  {t("firstTimeOwnerSetupTitle")}
                </h1>
              </div>

              <AnimatePresence>
                {errorBanner && (
                  <motion.div
                    initial={{ opacity: 0, y: -6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    className="relative z-10 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 flex items-center gap-2"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{errorBanner}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="relative z-10 space-y-3.5">
                <div>
                  <label className="block text-xs font-sans font-semibold text-stone-600 mb-1.5">
                    {t("ownerDisplayNameLabel")}
                  </label>
                  <input
                    type="text"
                    id="first-owner-name-input"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder={t("ownerDisplayNamePlaceholder")}
                    className="w-full text-sm font-sans bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-3 text-editorial-dark focus:bg-white focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-sans font-semibold text-stone-600 mb-1.5">
                    {t("createPinLabel")}
                  </label>
                  <input
                    type="password"
                    id="first-owner-pin-input"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={newOwnerPin}
                    onChange={(e) => setNewOwnerPin(e.target.value.replace(/\D/g, ""))}
                    placeholder={t("pinPlaceholder")}
                    className="w-full text-sm font-mono tracking-[0.25em] bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-3 text-editorial-dark focus:bg-white focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs font-sans font-semibold text-stone-600 mb-1.5">
                    {t("confirmPinLabel")}
                  </label>
                  <input
                    type="password"
                    id="first-owner-confirm-pin-input"
                    inputMode="numeric"
                    maxLength={8}
                    required
                    value={confirmOwnerPin}
                    onChange={(e) => setConfirmOwnerPin(e.target.value.replace(/\D/g, ""))}
                    placeholder={t("pinPlaceholder")}
                    className="w-full text-sm font-mono tracking-[0.25em] bg-stone-50 border border-stone-200 rounded-xl px-3.5 py-3 text-editorial-dark focus:bg-white focus:outline-none focus:border-emerald-500 transition-colors"
                  />
                </div>
              </div>

              <motion.button
                type="submit"
                id="create-first-owner-btn"
                disabled={busy}
                whileHover={{ scale: 1.015 }}
                whileTap={{ scale: 0.975 }}
                className="relative z-10 w-full py-3.5 px-5 rounded-2xl bg-emerald-950 hover:bg-emerald-900 disabled:opacity-60 text-white font-sans font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer shadow-[0_12px_28px_-10px_rgba(6,78,59,0.5)]"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{busy ? t("savingDots") : t("createOwnerAndEnterBtn")}</span>
              </motion.button>
            </motion.form>
          ) : (
            <motion.form
              key="profile-pin-signin"
              onPointerMove={handlePointerMove}
              initial={{ opacity: 0, y: 16, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12, scale: 0.985 }}
              transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
              onSubmit={handlePinSignIn}
              className="spotlight-surface w-full max-w-[34rem] bg-white/92 backdrop-blur-xl border border-emerald-950/10 rounded-[2rem] p-5 sm:p-8 shadow-[0_24px_60px_-20px_rgba(6,78,59,0.16)] space-y-5"
            >
              {/* Crisp compact heading */}
              <div className="relative z-10 text-center">
                <h1 className="text-xl sm:text-2xl font-serif font-bold italic text-editorial-dark tracking-tight">
                  {t("verifiedOperatorSignIn")}
                </h1>
              </div>

              {/* Operator Avatar Grid */}
              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-56 sm:max-h-48 overflow-y-auto pr-0.5">
                {profiles.map((profile) => {
                  const isSelected = profile.id === selectedProfileId;
                  const isInactive = profile.active === false;
                  const displayRole = profile.canonicalRole || profile.role;
                  return (
                    <motion.button
                      key={profile.id}
                      type="button"
                      data-profile-id={profile.id}
                      onClick={() => handleSelectProfile(profile)}
                      aria-pressed={isSelected}
                      whileHover={{ y: -2 }}
                      whileTap={{ scale: 0.965 }}
                      className={`relative p-2.5 sm:p-3 rounded-2xl text-left transition-colors flex items-center gap-2.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 ${
                        isSelected
                          ? "text-emerald-950"
                          : "bg-stone-50/75 border border-stone-200/75 hover:bg-white hover:border-emerald-300/70"
                      } ${isInactive ? "opacity-55" : ""}`}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId="active-profile-highlight"
                          transition={PROFILE_SPRING}
                          className="absolute inset-0 rounded-2xl bg-gradient-to-br from-emerald-50 to-white border-2 border-emerald-500 shadow-[0_8px_22px_-12px_rgba(16,185,129,0.5)] pointer-events-none"
                        />
                      )}

                      <div
                        className={`relative z-10 w-10 h-10 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0 overflow-hidden transition-shadow ${
                          isSelected ? "ring-2 ring-emerald-500/40 ring-offset-1" : ""
                        }`}
                        style={{
                          backgroundColor: profile.avatarImage
                            ? undefined
                            : profile.avatarColor || "#065F46",
                        }}
                      >
                        {profile.avatarImage ? (
                          <img
                            src={profile.avatarImage}
                            alt={profile.username}
                            className="w-full h-full object-cover"
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          profile.username.slice(0, 2).toUpperCase()
                        )}
                      </div>

                      <div className="relative z-10 min-w-0 flex-1">
                        <p className="text-xs font-sans font-bold text-editorial-dark truncate">
                          {profile.username}
                        </p>
                        <p className="text-[11px] font-sans text-stone-500 truncate">
                          {translateRole(displayRole, language)}
                        </p>
                        {isInactive && (
                          <span className="inline-block text-[10px] font-bold text-red-600">
                            {t("disabledLabel")}
                          </span>
                        )}
                      </div>

                      {isSelected && (
                        <motion.span
                          initial={{ scale: 0 }}
                          animate={{ scale: 1 }}
                          transition={PROFILE_SPRING}
                          className="relative z-10 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0"
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                        </motion.span>
                      )}
                    </motion.button>
                  );
                })}
              </div>

              {/* Error Banner */}
              <AnimatePresence>
                {errorBanner && (
                  <motion.div
                    id="signin-error-banner"
                    initial={{ opacity: 0, y: -6, height: 0 }}
                    animate={{ opacity: 1, y: 0, height: "auto" }}
                    exit={{ opacity: 0, y: -6, height: 0 }}
                    transition={{ duration: 0.18 }}
                    className="relative z-10 overflow-hidden"
                  >
                    <div className="p-2.5 px-3.5 rounded-xl bg-red-50 border border-red-200/80 text-xs font-medium text-red-800 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                      <span>{errorBanner}</span>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Animated PIN Display + Accessible Input */}
              <motion.div
                key={`pin-shake-${shakeCount}`}
                animate={shakeCount > 0 ? { x: [0, -10, 10, -7, 7, -3, 3, 0] } : { x: 0 }}
                transition={{ duration: 0.42, ease: "easeOut" }}
                className="relative z-10 space-y-3"
              >
                <div className="relative rounded-2xl bg-stone-50/90 border border-stone-200/90 focus-within:border-emerald-500 focus-within:bg-white focus-within:ring-4 focus-within:ring-emerald-500/10 transition-all px-12 py-3 flex items-center justify-center min-h-[54px]">
                  {/* Interactive visual dots when hidden, clean digits when shown */}
                  {!showPin && pinInput.length > 0 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none flex items-center justify-center gap-2.5 flex-1 min-h-[28px]"
                    >
                      {Array.from({ length: slotCount }).map((_, idx) => {
                        const filled = idx < pinInput.length;
                        return (
                          <motion.span
                            key={idx}
                            initial={false}
                            animate={{
                              scale: filled ? 1 : 0.85,
                              opacity: filled ? 1 : 0.4,
                            }}
                            transition={{ type: "spring", stiffness: 520, damping: 24 }}
                            className={`w-3.5 h-3.5 rounded-full transition-colors ${
                              filled
                                ? "bg-emerald-600 shadow-[0_0_12px_rgba(16,185,129,0.55)]"
                                : "bg-stone-300"
                            }`}
                          />
                        );
                      })}
                    </div>
                  )}

                  <input
                    ref={pinInputRef}
                    id="operator-pin-input"
                    type={showPin ? "text" : "password"}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={MAX_PIN_LENGTH}
                    disabled={cooldownRemaining > 0 || busy}
                    value={pinInput}
                    onChange={(e) => {
                      setLocalError(null);
                      setPinInput(e.target.value.replace(/\D/g, ""));
                    }}
                    placeholder={t("pinPlaceholder")}
                    aria-label={t("enterSecurityPin")}
                    className={`${
                      !showPin && pinInput.length > 0
                        ? "absolute inset-0 opacity-0 cursor-text"
                        : "w-full text-center font-mono text-base font-bold tracking-[0.28em] text-editorial-dark bg-transparent focus:outline-none placeholder:tracking-normal placeholder:font-sans placeholder:font-medium placeholder:text-sm placeholder:text-stone-400 min-h-[28px]"
                    }`}
                  />

                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? "Hide PIN" : "Show PIN"}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 z-10 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-stone-500 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                  >
                    {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Tactile On-Screen Numeric Keypad */}
                <div className="grid grid-cols-3 gap-2 select-none" aria-label="PIN Keypad">
                  {KEYPAD_KEYS.map((digit) => (
                    <motion.button
                      key={digit}
                      type="button"
                      disabled={cooldownRemaining > 0 || busy}
                      onClick={() => handleAppendDigit(digit)}
                      whileHover={{ scale: 1.03, backgroundColor: "rgba(236, 253, 245, 0.9)" }}
                      whileTap={{ scale: 0.91 }}
                      transition={{ duration: 0.1 }}
                      className="h-12 rounded-2xl bg-stone-50/90 border border-stone-200/75 text-editorial-dark font-mono text-lg font-bold tabular-nums hover:border-emerald-300 disabled:opacity-40 cursor-pointer flex items-center justify-center transition-colors shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                    >
                      {digit}
                    </motion.button>
                  ))}

                  <motion.button
                    type="button"
                    disabled={cooldownRemaining > 0 || busy || pinInput.length === 0}
                    onClick={handleClearPin}
                    aria-label="Clear PIN"
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.91 }}
                    transition={{ duration: 0.1 }}
                    className="h-12 rounded-2xl bg-stone-50/70 border border-stone-200/60 text-stone-500 hover:text-stone-800 hover:bg-stone-100 disabled:opacity-35 cursor-pointer flex items-center justify-center transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </motion.button>

                  <motion.button
                    type="button"
                    disabled={cooldownRemaining > 0 || busy}
                    onClick={() => handleAppendDigit("0")}
                    whileHover={{ scale: 1.03, backgroundColor: "rgba(236, 253, 245, 0.9)" }}
                    whileTap={{ scale: 0.91 }}
                    transition={{ duration: 0.1 }}
                    className="h-12 rounded-2xl bg-stone-50/90 border border-stone-200/75 text-editorial-dark font-mono text-lg font-bold tabular-nums hover:border-emerald-300 disabled:opacity-40 cursor-pointer flex items-center justify-center transition-colors shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                  >
                    0
                  </motion.button>

                  <motion.button
                    type="button"
                    disabled={cooldownRemaining > 0 || busy || pinInput.length === 0}
                    onClick={handleBackspace}
                    aria-label="Backspace"
                    whileHover={{ scale: 1.03 }}
                    whileTap={{ scale: 0.91 }}
                    transition={{ duration: 0.1 }}
                    className="h-12 rounded-2xl bg-stone-50/70 border border-stone-200/60 text-stone-500 hover:text-red-600 hover:bg-red-50/70 disabled:opacity-35 cursor-pointer flex items-center justify-center transition-colors"
                  >
                    <Delete className="w-4 h-4" />
                  </motion.button>
                </div>
              </motion.div>

              {/* Crisp Primary Sign-In Action */}
              <motion.button
                type="submit"
                id="pin-signin-submit-btn"
                disabled={busy || cooldownRemaining > 0 || !selectedProfile || pinInput.trim().length === 0}
                whileHover={
                  !busy && cooldownRemaining === 0 && pinInput.length > 0 ? { scale: 1.015 } : undefined
                }
                whileTap={
                  !busy && cooldownRemaining === 0 && pinInput.length > 0 ? { scale: 0.975 } : undefined
                }
                className="group relative z-10 w-full py-3.5 px-6 rounded-2xl bg-emerald-950 hover:bg-emerald-900 disabled:bg-stone-200 disabled:text-stone-500 text-white font-sans font-bold text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed shadow-[0_12px_28px_-10px_rgba(6,78,59,0.5)] disabled:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
              >
                {busy ? (
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                )}
                <span>{busy ? t("signingIn") : t("signInWithPinBtn")}</span>
                {!busy && (
                  <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1" />
                )}
              </motion.button>
            </motion.form>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
