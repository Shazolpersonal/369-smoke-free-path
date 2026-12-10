/**
 * initNotificationSystem fixes:
 * - whole body (incl. channel setup) wrapped: never rejects
 * - permission prompted at most once from app start; denied is not re-asked
 * - reminders-off does not nag
 */
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { appOwnership: "standalone" },
}));
jest.mock("react-native", () => ({ Platform: { OS: "android" } }));
jest.mock("../utils/scheduler", () => ({
  setupNotificationChannel: jest.fn().mockResolvedValue(undefined),
  scheduleDailyReminders: jest.fn().mockResolvedValue({ success: true, scheduledAt: 1 }),
  cancelAllNotifications: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../utils/permissionManager", () => ({
  checkPermissionSilently: jest.fn(),
  hasRequestedPermission: jest.fn().mockResolvedValue(false),
  requestNotificationPermission: jest.fn(),
}));
jest.mock("../utils/watchdog", () => ({
  registerWatchdog: jest.fn().mockResolvedValue(undefined),
  unregisterWatchdog: jest.fn().mockResolvedValue(undefined),
}));
jest.mock("../utils/bootReceiver", () => ({
  registerBootReceiver: jest.fn(),
}));
jest.mock("../utils/appStateChecker", () => ({
  startAppStateChecker: jest.fn(() => () => {}),
}));
jest.mock("../utils/reminderPreference", () => ({
  getRemindersEnabled: jest.fn().mockResolvedValue(true),
}));

import { initNotificationSystem } from "../utils/notificationService";

const scheduler = require("../utils/scheduler");
const permission = require("../utils/permissionManager");
const reminderPreference = require("../utils/reminderPreference");

beforeEach(() => {
  jest.clearAllMocks();
  scheduler.setupNotificationChannel.mockResolvedValue(undefined);
  scheduler.scheduleDailyReminders.mockResolvedValue({ success: true, scheduledAt: 1 });
  scheduler.cancelAllNotifications.mockResolvedValue(undefined);
  reminderPreference.getRemindersEnabled.mockResolvedValue(true);
  permission.hasRequestedPermission.mockResolvedValue(false);
});

describe("initNotificationSystem", () => {
  it("never rejects even when channel setup throws (Sentinel root cause)", async () => {
    scheduler.setupNotificationChannel.mockRejectedValue(new Error("channel boom"));
    await expect(initNotificationSystem({ language: "bn" })).resolves.toBeUndefined();
  });

  it("asks once on first run (undetermined, never requested), then schedules if granted", async () => {
    permission.checkPermissionSilently.mockResolvedValue({ status: "undetermined", canAskAgain: true });
    permission.requestNotificationPermission.mockResolvedValue("granted");
    await initNotificationSystem({ language: "bn" });
    expect(permission.requestNotificationPermission).toHaveBeenCalledTimes(1);
    expect(scheduler.scheduleDailyReminders).toHaveBeenCalledWith("bn");
  });

  it("does not re-ask a user who already denied (every app start)", async () => {
    permission.checkPermissionSilently.mockResolvedValue({ status: "denied", canAskAgain: true });
    await initNotificationSystem({ language: "bn" });
    expect(permission.requestNotificationPermission).not.toHaveBeenCalled();
    expect(scheduler.scheduleDailyReminders).not.toHaveBeenCalled();
    expect(scheduler.cancelAllNotifications).toHaveBeenCalled();
  });

  it("does not ask again when already requested and still undetermined", async () => {
    permission.checkPermissionSilently.mockResolvedValue({ status: "undetermined", canAskAgain: true });
    permission.hasRequestedPermission.mockResolvedValue(true);
    await initNotificationSystem({ language: "bn" });
    expect(permission.requestNotificationPermission).not.toHaveBeenCalled();
  });

  it("granted: schedules in the given language without prompting", async () => {
    permission.checkPermissionSilently.mockResolvedValue({ status: "granted", canAskAgain: true });
    await initNotificationSystem({ language: "bn" });
    expect(permission.requestNotificationPermission).not.toHaveBeenCalled();
    expect(scheduler.scheduleDailyReminders).toHaveBeenCalledWith("bn");
  });

  it("reminders off: no permission prompt, nothing scheduled", async () => {
    reminderPreference.getRemindersEnabled.mockResolvedValue(false);
    await initNotificationSystem({ language: "bn" });
    expect(permission.checkPermissionSilently).not.toHaveBeenCalled();
    expect(permission.requestNotificationPermission).not.toHaveBeenCalled();
    expect(scheduler.scheduleDailyReminders).not.toHaveBeenCalled();
    expect(scheduler.cancelAllNotifications).toHaveBeenCalled();
  });
});
