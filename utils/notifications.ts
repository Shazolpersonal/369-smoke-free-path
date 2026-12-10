import { initNotificationSystem } from './notificationService';
import { checkAndRequestPermission } from './permissionManager';
import {
  setupNotificationChannel,
  scheduleDailyReminders as scheduleReminders,
} from './scheduler';
import { loadStoredLanguage } from './languagePreference';
import { logError } from './logger';

/**
 * Legacy entry points, kept for backward compatibility.
 * They delegate to the single notification system (notificationService /
 * scheduler / permissionManager) so there is exactly one channel, one
 * permission policy, one language key and one set of reminder identifiers.
 * The old copies here scheduled a duplicate set on a 'default' channel,
 * hardcoded English, and used তুমি-forms in Bengali text.
 */

/**
 * Explicitly request notification permission and set up the Android channel.
 * Returns true only when permission is actually granted.
 */
export async function registerForPushNotificationsAsync(): Promise<boolean> {
  try {
    await setupNotificationChannel();
    const status = await checkAndRequestPermission();
    return status === 'granted';
  } catch (error) {
    logError('[notifications] registerForPushNotificationsAsync failed:', error);
    return false;
  }
}

/**
 * Schedule the three daily reminders in the stored language
 * (Bengali by default). No-ops inside the scheduler when reminders are
 * turned off or permission is not granted.
 */
export async function scheduleDailyReminders(): Promise<void> {
  try {
    await scheduleReminders(await loadStoredLanguage());
  } catch (error) {
    logError('[notifications] scheduleDailyReminders failed:', error);
  }
}

/**
 * Initialize notifications in the stored language (Bengali by default —
 * previously hardcoded to English).
 */
export async function initNotifications(): Promise<void> {
  try {
    await initNotificationSystem({ language: await loadStoredLanguage() });
  } catch (error) {
    logError('[notifications] initNotifications failed:', error);
  }
}
