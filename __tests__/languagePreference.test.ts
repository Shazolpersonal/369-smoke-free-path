/**
 * Language preference: Bengali by default, one storage key, legacy migration.
 */
jest.mock(
  "@react-native-async-storage/async-storage",
  () => require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_STORAGE_KEY,
  LEGACY_LANGUAGE_STORAGE_KEY,
  loadStoredLanguage,
  saveStoredLanguage,
} from "../utils/languagePreference";
import { bn } from "../i18n/bn";
import { en } from "../i18n/en";
import { getDynamicNotificationMessage, getGentleNudgeMessage } from "../utils/notificationContent";

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe("loadStoredLanguage", () => {
  it("defaults to Bengali on first launch (nothing stored)", async () => {
    expect(DEFAULT_LANGUAGE).toBe("bn");
    await expect(loadStoredLanguage()).resolves.toBe("bn");
  });

  it("honours a stored English choice", async () => {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    await expect(loadStoredLanguage()).resolves.toBe("en");
  });

  it("migrates the legacy key so an existing choice is not lost", async () => {
    await AsyncStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, "en");
    await expect(loadStoredLanguage()).resolves.toBe("en");
    await expect(AsyncStorage.getItem(LANGUAGE_STORAGE_KEY)).resolves.toBe("en");
    await expect(AsyncStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY)).resolves.toBeNull();
  });

  it("primary key wins over a stale legacy value, and legacy is removed", async () => {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, "bn");
    await AsyncStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, "en");
    await expect(loadStoredLanguage()).resolves.toBe("bn");
    // cleanup is fire-and-forget; give it a tick
    await new Promise((r) => setTimeout(r, 0));
    await expect(AsyncStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY)).resolves.toBeNull();
  });

  it("ignores invalid stored values and falls back to Bengali", async () => {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, "fr");
    await expect(loadStoredLanguage()).resolves.toBe("bn");
  });

  it("saveStoredLanguage writes the single key and clears legacy", async () => {
    await AsyncStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, "bn");
    await saveStoredLanguage("en");
    await expect(AsyncStorage.getItem(LANGUAGE_STORAGE_KEY)).resolves.toBe("en");
    await expect(AsyncStorage.getItem(LEGACY_LANGUAGE_STORAGE_KEY)).resolves.toBeNull();
  });
});

describe("Bengali notification wording (আপনি, Bengali digits)", () => {
  // Word-final forms only: ছিলেন (আপনি) legitimately contains ছিলে.
  const tumiForms = ["করো।", "করো ", "ছিলে,", "ছিলে ", "তুমি", "তোমার", "লিখো"];

  it("i18n notification bodies use আপনি-forms and no ASCII digits", () => {
    for (const key of [
      "notification.morning.body",
      "notification.noon.body",
      "notification.night.body",
    ]) {
      for (const form of tumiForms) expect(bn[key]).not.toContain(form);
      expect(bn[key]).not.toMatch(/[0-9]/);
    }
  });

  it("rotating notification messages use আপনি-forms for every slot/day", () => {
    for (const slot of ["morning", "noon", "night"] as const) {
      for (let day = 0; day < 14; day++) {
        const date = new Date(2026, 0, 1 + day);
        const { title, body } = getDynamicNotificationMessage(slot, "bn", date);
        for (const form of tumiForms) {
          expect(title).not.toContain(form);
          expect(body).not.toContain(form);
        }
        expect(body).not.toMatch(/[0-9]/);
      }
      const nudge = getGentleNudgeMessage(slot, "bn");
      for (const form of tumiForms) expect(nudge.body).not.toContain(form);
    }
  });
});

describe("new i18n keys exist in both languages", () => {
  const keys = [
    "onboarding.keyboard.title",
    "onboarding.keyboard.description",
    "onboarding.keyboard.step1",
    "onboarding.keyboard.step2",
    "onboarding.keyboard.step3",
    "onboarding.keyboard.practiceLabel",
    "onboarding.keyboard.practiceTarget",
    "onboarding.keyboard.practiceHint",
    "onboarding.keyboard.practiceDone",
    "guide.reminders.onButNoPermission",
    "guide.reminders.permissionDenied",
    "guide.reminders.channelBlocked",
    "guide.reminders.openSettings",
    "guide.reminders.timingNote",
  ];
  it.each(keys)("%s", (key) => {
    expect(bn[key]).toBeTruthy();
    expect(en[key]).toBeTruthy();
  });

  it("Bengali practice target is Bengali text", () => {
    expect(bn["onboarding.keyboard.practiceTarget"]).toMatch(/[\u0980-\u09FF]/);
  });
});
