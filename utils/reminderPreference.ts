import AsyncStorage from '@react-native-async-storage/async-storage';
import { logWarn } from './logger';

/**
 * User preference for daily reminder notifications (8 AM / 1 PM / 6 PM).
 * Stored on-device only. Default: enabled (existing behaviour).
 * When disabled, scheduler.scheduleDailyReminders cancels everything and
 * schedules nothing, so watchdog / boot / app-state rescheduling all
 * respect the user's choice.
 */
export const REMINDERS_ENABLED_KEY = '@reminders_enabled';

export async function getRemindersEnabled(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(REMINDERS_ENABLED_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch (error) {
    logWarn('[ReminderPreference] getRemindersEnabled error:', error);
    return true;
  }
}

export async function setRemindersEnabled(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(REMINDERS_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch (error) {
    logWarn('[ReminderPreference] setRemindersEnabled error:', error);
  }
}
