import assert from "node:assert/strict";
import {
  LANGUAGE_STORAGE_KEYS,
  normalizeLanguage,
  getGlobalSavedLanguage,
  hasGlobalSavedLanguage,
  getSavedLanguageForUser,
  resolvePreferredLanguageForUser,
  saveLanguagePreference,
  isEntryLanguageConfirmed,
  confirmEntryLanguage,
  clearEntryLanguageConfirmation,
  isLanguageConfirmedForSession,
  confirmLanguageForSession,
  clearLanguageSessionConfirmation,
  translations,
  translateRole,
  translatePaymentMode,
  translatePaymentStatus,
  translateAdjustmentType,
  translateExpenseCategory,
  translateSeason,
  translateMonthShort,
} from "../src/lib/LanguageContext";

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function extractPlaceholders(str: string): string[] {
  const matches = str.match(/\{\{(\w+)\}\}/g) || [];
  return [...new Set(matches)].sort();
}

function run() {
  // 1. Normalization
  assert.equal(normalizeLanguage("en"), "en");
  assert.equal(normalizeLanguage("te"), "te");
  assert.equal(normalizeLanguage("invalid"), null);
  assert.equal(normalizeLanguage(null), null);

  // 2. Language-First Home entry gate lifecycle
  const store = new MemoryStorage();
  const sessionStore = new MemoryStorage();
  const uidA = "profile-user-a";
  const uidB = "profile-user-b";

  assert.equal(hasGlobalSavedLanguage(store), false);
  assert.equal(isEntryLanguageConfirmed(sessionStore), false);
  assert.equal(getGlobalSavedLanguage(store), "en");

  // Confirming Telugu on Home entry sets global preference & session gate before Profile+PIN Sign-In
  confirmEntryLanguage("te", store, sessionStore);
  assert.equal(hasGlobalSavedLanguage(store), true);
  assert.equal(isEntryLanguageConfirmed(sessionStore), true);
  assert.equal(getGlobalSavedLanguage(store), "te");

  // Returning to Home language selector / signing out clears session gate while remembering saved language
  clearEntryLanguageConfirmation(sessionStore);
  assert.equal(isEntryLanguageConfirmed(sessionStore), false);
  assert.equal(hasGlobalSavedLanguage(store), true);
  assert.equal(getGlobalSavedLanguage(store), "te");

  confirmEntryLanguage("en", store, sessionStore);
  assert.equal(getGlobalSavedLanguage(store), "en");
  assert.equal(getSavedLanguageForUser(uidA, store), null);
  assert.equal(isLanguageConfirmedForSession(uidA, store), false);
  assert.equal(resolvePreferredLanguageForUser(uidA, store), "en");

  // 3. Selecting Telugu on post-login Language Selection screen
  confirmLanguageForSession("te", uidA, store);
  assert.equal(isLanguageConfirmedForSession(uidA, store), true);
  assert.equal(isLanguageConfirmedForUserOther(uidB, store), false);
  assert.equal(getGlobalSavedLanguage(store), "te");
  assert.equal(getSavedLanguageForUser(uidA, store), "te");
  assert.equal(resolvePreferredLanguageForUser(uidA, store), "te");
  assert.equal(store.getItem(LANGUAGE_STORAGE_KEYS.global), "te");
  assert.equal(store.getItem(`${LANGUAGE_STORAGE_KEYS.userPrefix}${uidA}`), "te");
  assert.equal(store.getItem(LANGUAGE_STORAGE_KEYS.confirmedSessionUid), uidA);

  // 4. Refresh while signed in preserves session confirmation & language
  assert.equal(isLanguageConfirmedForSession(uidA, store), true);
  assert.equal(resolvePreferredLanguageForUser(uidA, store), "te");

  // 5. Sign out clears session confirmation so next login asks again, while keeping user preference highlight
  clearLanguageSessionConfirmation(store);
  assert.equal(isLanguageConfirmedForSession(uidA, store), false);
  assert.equal(getSavedLanguageForUser(uidA, store), "te");
  assert.equal(resolvePreferredLanguageForUser(uidA, store), "te");

  // 6. Another user signs in & picks English without erasing User A's preference
  confirmLanguageForSession("en", uidB, store);
  assert.equal(isLanguageConfirmedForSession(uidB, store), true);
  assert.equal(isLanguageConfirmedForSession(uidA, store), false);
  assert.equal(getSavedLanguageForUser(uidB, store), "en");
  assert.equal(getSavedLanguageForUser(uidA, store), "te");

  // 7. Switching language via Settings updates both user preference & global preference immediately
  saveLanguagePreference("en", uidA, store);
  assert.equal(getSavedLanguageForUser(uidA, store), "en");
  assert.equal(getGlobalSavedLanguage(store), "en");

  // 8. Dictionary parity & placeholder consistency between EN and TE
  const enKeys = Object.keys(translations.en).sort();
  const teKeys = Object.keys(translations.te).sort();
  assert.deepEqual(enKeys, teKeys, "English and Telugu translation dictionaries must have identical keys");

  for (const key of enKeys) {
    const enVal = translations.en[key as keyof typeof translations.en];
    const teVal = translations.te[key as keyof typeof translations.te];
    assert.equal(typeof enVal, "string", `EN key ${key} must be string`);
    assert.equal(typeof teVal, "string", `TE key ${key} must be string`);
    assert.ok(enVal.trim().length > 0, `EN key ${key} must be non-empty`);
    assert.ok(teVal.trim().length > 0, `TE key ${key} must be non-empty`);
    assert.deepEqual(
      extractPlaceholders(enVal),
      extractPlaceholders(teVal),
      `Placeholder mismatch for key "${key}"`
    );
  }

  // 9. Helper domain translators keep EN canonical and localize TE cleanly
  assert.equal(translateRole("Owner", "en"), "Owner");
  assert.ok(translateRole("Owner", "te").includes("యజమాని"));
  assert.equal(translatePaymentMode("Cash", "en"), "Cash");
  assert.ok(translatePaymentMode("Cash", "te").includes("నగదు"));
  assert.equal(translatePaymentStatus("Paid", "en"), "Paid");
  assert.equal(translatePaymentStatus("Paid", "te"), "చెల్లించబడింది");
  assert.equal(translateAdjustmentType("Damaged", "en"), "Damaged");
  assert.equal(translateAdjustmentType("Damaged", "te"), "దెబ్బతిన్నవి");
  assert.equal(translateExpenseCategory("Labour wages", "en"), "Labour wages");
  assert.equal(translateExpenseCategory("Labour wages", "te"), "కూలీ & జీతాలు");
  assert.equal(translateExpenseCategory("Custom Greenhouse", "te"), "Custom Greenhouse");
  assert.equal(translateSeason("Summer", "en"), "Summer");
  assert.equal(translateSeason("Summer", "te"), "వేసవి కాలం");
  assert.equal(translateMonthShort(0, "en"), "Jan");
  assert.equal(translateMonthShort(0, "te"), "జన");

  console.log(`PASS phase7.language-selection tests (${enKeys.length} dictionary keys verified)`);
}

function isLanguageConfirmedForUserOther(uid: string, store: MemoryStorage): boolean {
  return isLanguageConfirmedForSession(uid, store);
}

run();
