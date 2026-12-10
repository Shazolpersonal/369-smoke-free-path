/**
 * Scheduler fixes: in-flight lock (no double scheduling), stable identifiers,
 * permission gate, channel-blocked detection.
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
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: "granted", canAskAgain: true }),
  getNotificationChannelAsync: jest.fn().mockResolvedValue(null),
  AndroidImportance: { NONE: 2, MAX: 7 },
  AndroidNotificationVisibility: { PUBLIC: 1 },
  SchedulableTriggerInputTypes: { DAILY: "daily" },
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { appOwnership: "standalone" },
}));
jest.mock("react-native", () => ({ Platform: { OS: "android" } }));

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  scheduleDailyReminders,
  getReminderChannelBlocked,
  reminderIdentifier,
} from "../utils/scheduler";

const Notifications = require("expo-notifications");

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  Notifications.getPermissionsAsync.mockResolvedValue({ status: "granted", canAskAgain: true });
  Notifications.scheduleNotificationAsync.mockResolvedValue("id");
  Notifications.cancelAllScheduledNotificationsAsync.mockResolvedValue(undefined);
  Notifications.getNotificationChannelAsync.mockResolvedValue(null);
});

describe("scheduleDailyReminders", () => {
  it("concurrent calls share one run — exactly 3 notifications, not 6", async () => {
    let release: () => void = () => {};
    Notifications.scheduleNotificationAsync.mockImplementation(
      () => new Promise((resolve) => { release = () => resolve("id"); })
    );
    const a = scheduleDailyReminders("bn");
    const b = scheduleDailyReminders("bn");
    // let the first run reach the first schedule call
    await new Promise((r) => setTimeout(r, 0));
    release();
    Notifications.scheduleNotificationAsync.mockResolvedValue("id");
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.success).toBe(true);
    expect(rb.success).toBe(true);
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(3);
    expect(Notifications.cancelAllScheduledNotificationsAsync).toHaveBeenCalledTimes(1);
  });

  it("uses stable per-slot identifiers in Bengali by request", async () => {
    await scheduleDailyReminders("bn");
    const calls = Notifications.scheduleNotificationAsync.mock.calls.map((c: any[]) => c[0]);
    expect(calls.map((c: any) => c.identifier)).toEqual([
      reminderIdentifier("morning"),
      reminderIdentifier("noon"),
      reminderIdentifier("night"),
    ]);
    for (const c of calls) {
      expect(c.content.title).toMatch(/[\u0980-\u09FF]/);
      expect(c.content.body).not.toMatch(/করো।|ছিলে,|তুমি|তোমার/);
    }
  });

  it("schedules nothing and reports failure when permission is not granted", async () => {
    Notifications.getPermissionsAsync.mockResolvedValue({ status: "denied", canAskAgain: false });
    const result = await scheduleDailyReminders("bn");
    expect(result.success).toBe(false);
    expect(result.error).toBe("permission-not-granted");
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});

describe("getReminderChannelBlocked", () => {
  it("true when channel importance is NONE (blocked in Settings)", async () => {
    Notifications.getNotificationChannelAsync.mockResolvedValue({ importance: 2 });
    await expect(getReminderChannelBlocked()).resolves.toBe(true);
  });

  it("false when channel is enabled", async () => {
    Notifications.getNotificationChannelAsync.mockResolvedValue({ importance: 7 });
    await expect(getReminderChannelBlocked()).resolves.toBe(false);
  });

  it("null when channel does not exist yet (cannot claim either way)", async () => {
    Notifications.getNotificationChannelAsync.mockResolvedValue(null);
    await expect(getReminderChannelBlocked()).resolves.toBeNull();
  });
});
