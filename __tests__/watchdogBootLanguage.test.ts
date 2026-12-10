/**
 * Background rescheduling (watchdog / boot) must read the SAME language key
 * the UI writes, defaulting to Bengali — previously it read '@app_language',
 * which nothing wrote, so Bengali users got English reminders in background.
 * Also: watchdog/boot logs are capped.
 */
jest.mock(
  "@react-native-async-storage/async-storage",
  () => require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { appOwnership: "standalone" },
}));

const taskHandlers: Record<string, () => Promise<unknown>> = {};
jest.mock("expo-task-manager", () => ({
  defineTask: jest.fn((name: string, handler: () => Promise<unknown>) => {
    taskHandlers[name] = handler;
  }),
  isTaskRegisteredAsync: jest.fn().mockResolvedValue(false),
}));
jest.mock("expo-background-fetch", () => ({
  registerTaskAsync: jest.fn().mockResolvedValue(undefined),
  unregisterTaskAsync: jest.fn().mockResolvedValue(undefined),
  BackgroundFetchResult: { NoData: 1, NewData: 2, Failed: 3 },
}));
jest.mock("../utils/scheduler", () => ({
  scheduleDailyReminders: jest.fn().mockResolvedValue({ success: true, scheduledAt: 1 }),
  getScheduledNotificationCount: jest.fn().mockResolvedValue(0),
  getLastScheduledTimestamp: jest.fn().mockResolvedValue(null),
}));
jest.mock("../utils/permissionManager", () => ({
  getStoredPermissionStatus: jest.fn().mockResolvedValue("granted"),
}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import "../utils/watchdog";
import "../utils/bootReceiver";
import { MAX_WATCHDOG_LOG_ENTRIES } from "../utils/watchdog";
import { MAX_BOOT_LOG_ENTRIES } from "../utils/bootReceiver";
import {
  LANGUAGE_STORAGE_KEY,
  LEGACY_LANGUAGE_STORAGE_KEY,
} from "../utils/languagePreference";

const scheduler = require("../utils/scheduler");

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  scheduler.scheduleDailyReminders.mockResolvedValue({ success: true, scheduledAt: 1 });
  scheduler.getScheduledNotificationCount.mockResolvedValue(0);
  scheduler.getLastScheduledTimestamp.mockResolvedValue(null);
});

describe("watchdog language", () => {
  it("reschedules in Bengali by default (nothing stored)", async () => {
    await taskHandlers["NOTIFICATION_WATCHDOG"]();
    expect(scheduler.scheduleDailyReminders).toHaveBeenCalledWith("bn");
  });

  it("reschedules in the stored UI language", async () => {
    await AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    await taskHandlers["NOTIFICATION_WATCHDOG"]();
    expect(scheduler.scheduleDailyReminders).toHaveBeenCalledWith("en");
  });

  it("migrates a legacy-key choice instead of losing it", async () => {
    await AsyncStorage.setItem(LEGACY_LANGUAGE_STORAGE_KEY, "en");
    await taskHandlers["NOTIFICATION_WATCHDOG"]();
    expect(scheduler.scheduleDailyReminders).toHaveBeenCalledWith("en");
    await expect(AsyncStorage.getItem(LANGUAGE_STORAGE_KEY)).resolves.toBe("en");
  });

  it("caps the watchdog log", async () => {
    const big = Array.from({ length: 80 }, (_, i) => ({
      timestamp: i, action: "checked", count: 0,
    }));
    await AsyncStorage.setItem("@notification_watchdog_log", JSON.stringify(big));
    await taskHandlers["NOTIFICATION_WATCHDOG"]();
    const raw = await AsyncStorage.getItem("@notification_watchdog_log");
    expect(JSON.parse(raw as string).length).toBe(MAX_WATCHDOG_LOG_ENTRIES);
  });
});

describe("boot recovery language + log cap", () => {
  it("reschedules in Bengali by default after boot", async () => {
    await taskHandlers["BOOT_NOTIFICATION_RECOVERY"]();
    expect(scheduler.scheduleDailyReminders).toHaveBeenCalledWith("bn");
  });

  it("caps the boot log", async () => {
    const big = Array.from({ length: 80 }, (_, i) => ({
      timestamp: i, success: true,
    }));
    await AsyncStorage.setItem("@notification_boot_recovery_log", JSON.stringify(big));
    await taskHandlers["BOOT_NOTIFICATION_RECOVERY"]();
    const raw = await AsyncStorage.getItem("@notification_boot_recovery_log");
    expect(JSON.parse(raw as string).length).toBe(MAX_BOOT_LOG_ENTRIES);
  });
});
