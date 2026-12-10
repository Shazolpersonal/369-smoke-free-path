import Constants from 'expo-constants';
import { Platform } from 'react-native';
import {
  checkPermissionSilently,
  hasRequestedPermission,
  requestNotificationPermission,
} from './permissionManager';
import {
  setupNotificationChannel,
  scheduleDailyReminders,
  cancelAllNotifications,
} from './scheduler';
import { registerWatchdog, unregisterWatchdog } from './watchdog';
import { registerBootReceiver } from './bootReceiver';
import { startAppStateChecker } from './appStateChecker';
import { Language } from '../i18n';
import { getRemindersEnabled } from './reminderPreference';
import { logWarn } from './logger';

// ─── Guards ───────────────────────────────────────────────────────────────────

const IS_EXPO_GO = Constants.appOwnership === 'expo';

// ─── Module-level state ───────────────────────────────────────────────────────

let appStateCleanup: (() => void) | null = null;
let initInFlight: Promise<void> | null = null;

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Initialize the notification system.
 *
 * The WHOLE body is wrapped in try/catch — including channel setup, whose
 * unwrapped failure at the start of this function was the root cause behind
 * the pile of unhandled-promise-rejection reports. This function never
 * rejects, so callers may fire-and-forget it safely.
 *
 * Permission policy: prompt at most once from here (first run, status still
 * undetermined). A user who said no is not asked again on every app start;
 * asking again happens only when they turn the reminder switch on in the
 * guide, or via system Settings.
 *
 * No-op in Expo Go and on web.
 */
export function initNotificationSystem(config: { language: Language }): Promise<void> {
  // Concurrent inits (root layout + onboarding finishing together) share
  // one run instead of racing channel setup / scheduling / listeners.
  if (initInFlight) return initInFlight;
  const run = doInitNotificationSystem(config).finally(() => {
    if (initInFlight === run) initInFlight = null;
  });
  initInFlight = run;
  return run;
}

async function doInitNotificationSystem(config: { language: Language }): Promise<void> {
  try {
    if (IS_EXPO_GO || Platform.OS === 'web') return;

    await setupNotificationChannel();

    // User turned reminders off in-app: do not nag for permission, make
    // sure nothing stays scheduled, but keep recovery paths registered.
    if (!(await getRemindersEnabled())) {
      await cancelAllNotifications().catch(() => {});
      await registerWatchdog();
      registerBootReceiver();
      restartAppStateChecker(config.language);
      return;
    }

    let { status } = await checkPermissionSilently();

    // First run only: ask once. Denied (now or in a previous version)
    // is respected silently from here on.
    if (status === 'undetermined' && !(await hasRequestedPermission())) {
      status = await requestNotificationPermission();
    }

    if (status === 'granted') {
      await scheduleDailyReminders(config.language);
    } else {
      // Permission absent/revoked: clear stale alarms so nothing pretends
      // to be scheduled. Granting later in Settings + reopening the app
      // (or the app-state checker) reschedules.
      await cancelAllNotifications().catch(() => {});
    }

    await registerWatchdog();
    registerBootReceiver();
    restartAppStateChecker(config.language);
  } catch (error) {
    // Notifications must never crash or block app start.
    logWarn('[NotificationService] initNotificationSystem failed:', error);
  }
}

function restartAppStateChecker(language: Language): void {
  if (appStateCleanup) {
    appStateCleanup();
    appStateCleanup = null;
  }
  appStateCleanup = startAppStateChecker(language);
}

/**
 * Tear down the notification system.
 * Stops the app state listener and unregisters the watchdog.
 * Never rejects.
 */
export async function teardownNotificationSystem(): Promise<void> {
  try {
    if (appStateCleanup) {
      appStateCleanup();
      appStateCleanup = null;
    }
    await unregisterWatchdog();
  } catch (error) {
    logWarn('[NotificationService] teardownNotificationSystem failed:', error);
  }
}
