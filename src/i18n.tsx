import React, { createContext, useContext, useEffect, useState } from "react";

// Supported languages for the nursery application interface
export type Language = "en" | "te";

// localStorage key used to persist the operator's chosen interface language
const LANGUAGE_STORAGE_KEY = "devakusuma_language";

// Translation dictionary. Keys are shared across languages; add new UI strings
// here and provide both the English (en) and Telugu (te) values.
const translations = {
  en: {
    // Navigation tabs
    "nav.dashboard": "Dashboard",
    "nav.inventory": "Inventory",
    "nav.purchase": "Purchase",
    "nav.sales": "Sales",
    "nav.expenses": "Expenses",
    "nav.settings": "Settings",

    // Header / branding
    "app.tagline": "Farm OS",
    "app.subtitle": "Nursery Management System",

    // Common actions
    "action.signOut": "Sign Out",

    // Settings view
    "settings.title": "Settings",
    "settings.subtitle": "Manage your preferences for the nursery workspace.",
    "settings.language.title": "Language",
    "settings.language.description": "Choose the language for the application interface.",
    "settings.language.english": "English",
    "settings.language.englishNative": "English",
    "settings.language.telugu": "Telugu",
    "settings.language.teluguNative": "తెలుగు",
    "settings.language.saved": "Language preference saved.",
  },
  te: {
    // Navigation tabs
    "nav.dashboard": "డాష్‌బోర్డ్",
    "nav.inventory": "నిల్వ",
    "nav.purchase": "కొనుగోలు",
    "nav.sales": "అమ్మకాలు",
    "nav.expenses": "ఖర్చులు",
    "nav.settings": "సెట్టింగ్‌లు",

    // Header / branding
    "app.tagline": "ఫార్మ్ OS",
    "app.subtitle": "నర్సరీ నిర్వహణ వ్యవస్థ",

    // Common actions
    "action.signOut": "సైన్ అవుట్",

    // Settings view
    "settings.title": "సెట్టింగ్‌లు",
    "settings.subtitle": "నర్సరీ వర్క్‌స్పేస్ కోసం మీ ప్రాధాన్యతలను నిర్వహించండి.",
    "settings.language.title": "భాష",
    "settings.language.description": "అప్లికేషన్ ఇంటర్‌ఫేస్ కోసం భాషను ఎంచుకోండి.",
    "settings.language.english": "ఇంగ్లీష్",
    "settings.language.englishNative": "English",
    "settings.language.telugu": "తెలుగు",
    "settings.language.teluguNative": "తెలుగు",
    "settings.language.saved": "భాష ప్రాధాన్యత సేవ్ చేయబడింది.",
  },
} as const;

// Any key present in the English dictionary is a valid translation key
export type TranslationKey = keyof typeof translations["en"];

interface LanguageContextValue {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: TranslationKey) => string;
}

const LanguageContext = createContext<LanguageContextValue | undefined>(undefined);

// Read the initial language from localStorage, defaulting to English
const getInitialLanguage = (): Language => {
  try {
    const stored = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored === "en" || stored === "te") {
      return stored;
    }
  } catch (e) {
    // localStorage may be unavailable (e.g. private mode); fall back to default
  }
  return "en";
};

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(getInitialLanguage);

  // Persist the choice and reflect it on the document for accessibility/SEO
  useEffect(() => {
    try {
      localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    } catch (e) {
      // Ignore write failures in restricted storage environments
    }
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = (lang: Language) => setLanguageState(lang);

  const t = (key: TranslationKey): string => {
    return translations[language][key] ?? translations.en[key] ?? key;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

// Hook to access the current language and translation helper
export const useLanguage = (): LanguageContextValue => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error("useLanguage must be used within a LanguageProvider");
  }
  return context;
};
