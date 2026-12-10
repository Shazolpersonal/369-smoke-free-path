/**
 * In-app daily-reminder on/off preference.
 * - Default (nothing stored) = enabled, preserving existing behaviour.
 * - When disabled, scheduler.scheduleDailyReminders cancels everything and
 *   schedules nothing (watchdog/boot/app-state rescheduling all land there).
 */
jest.mock(
  "@react-native-async-storage/async-storage",
  () => require("@react-native-async-storage/async-storage/jest/async-storage-mock")
);
jest.mock("expo-notifications", () => ({
  setNotificationChannelAsync: jest.fn().mockResolvedValue(undefined),
  cancelAllScheduledNotificationsAsync: jest.fn().mockResolvedValue(undefined),
  scheduleNotificationAsync: jest.fn().mockResolvedValue("id"),
  getAllScheduledNotificationsAsync: jest.fn().mockResolvedValue([]),
  AndroidImportance: { MAX: 5 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  SchedulableTriggerInputTypes: { DAILY: "daily" },
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { appOwnership: "standalone" },
}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  getRemindersEnabled,
  setRemindersEnabled,
} from "../utils/reminderPreference";
import { scheduleDailyReminders } from "../utils/scheduler";

const Notifications = require("expo-notifications");

describe("reminder preference", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.clearAllMocks();
  });

  it("defaults to enabled when nothing is stored", async () => {
    await expect(getRemindersEnabled()).resolves.toBe(true);
  });

  it("persists off and on", async () => {
    await setRemindersEnabled(false);
    await expect(getRemindersEnabled()).resolves.toBe(false);
    await setRemindersEnabled(true);
    await expect(getRemindersEnabled()).resolves.toBe(true);
  });

  it("schedules 3 daily reminders (8/13/18) when enabled", async () => {
    const result = await scheduleDailyReminders("bn");
    expect(result.success).toBe(true);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(3);
    const hours = Notifications.scheduleNotificationAsync.mock.calls.map(
      (c: any[]) => c[0].trigger.hour
    );
    expect(hours).toEqual([8, 13, 18]);
  });

  it("cancels and schedules nothing when disabled", async () => {
    await setRemindersEnabled(false);
    const result = await scheduleDailyReminders("bn");
    expect(result.success).toBe(true);
    expect(
      Notifications.cancelAllScheduledNotificationsAsync
    ).toHaveBeenCalled();
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
