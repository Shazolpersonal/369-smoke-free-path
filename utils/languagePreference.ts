import AsyncStorage from '@react-native-async-storage/async-storage';
import { Language } from '../i18n';
import { logWarn } from './logger';

/**
 * Single source of truth for the stored language preference.
 *
 * Every reader — LanguageContext (UI), the notification watchdog and the
 * boot-recovery task (background, app may never be opened) — must use
 * loadStoredLanguage() / LANGUAGE_STORAGE_KEY from here. Previously the
 * background tasks read a different key ('@app_language') that nothing ever
 * wrote, so background rescheduling silently fell back to English for
 * Bengali users.
 *
 * Default language is Bengali: this app's users are Bengali speakers, and a
 * first launch must not greet them (or ask for their oath) in English.
 */
export const LANGUAGE_STORAGE_KEY = '@smoke_free_369_language';

/** Legacy key read by old watchdog/boot code; migrated, then removed. */
export const LEGACY_LANGUAGE_STORAGE_KEY = '@app_language';

export const DEFAULT_LANGUAGE: Language = 'bn';

function isLanguage(value: string | null): value is Language {
  return value === 'bn' || value === 'en';
}

/**
 * Load the stored language, migrating the legacy key if needed.
 *
 * - Primary key present and valid -> that wins (it is what the UI wrote).
 * - Only legacy key present and valid -> copy it to the primary key so the
 *   user's choice is not lost, then remove the legacy key.
 * - Neither -> DEFAULT_LANGUAGE ('bn'). The default is not persisted here,
 *   so an explicit later choice is what gets stored.
 *
 * Never throws: on storage failure the default is returned.
 */
export async function loadStoredLanguage(): Promise<Language> {
  try {
    const saved = await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (isLanguage(saved)) {
      // Clean up any stale legacy value so there is exactly one key.
      AsyncStorage.removeItem(LEGACY_LANGUAGE_STORAGE_KEY).catch(() => {});
      return saved;
    }

    const legacy = await AsyncStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY);
    if (isLanguage(legacy)) {
      try {
        await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, legacy);
        await AsyncStorage.removeItem(LEGACY_LANGUAGE_STORAGE_KEY);
      } catch (error) {
        logWarn('[LanguagePreference] legacy migration write failed:', error);
      }
      return legacy;
    }
  } catch (error) {
    logWarn('[LanguagePreference] loadStoredLanguage failed:', error);
  }
  return DEFAULT_LANGUAGE;
}

/** Persist an explicit language choice to the single key. Never throws. */
export async function saveStoredLanguage(language: Language): Promise<void> {
  try {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, language);
    await AsyncStorage.removeItem(LEGACY_LANGUAGE_STORAGE_KEY).catch(() => {});
  } catch (error) {
    logWarn('[LanguagePreference] saveStoredLanguage failed:', error);
  }
}
