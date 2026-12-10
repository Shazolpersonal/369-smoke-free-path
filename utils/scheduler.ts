import * as Notifications from 'expo-notifications';
import {
  AndroidImportance,
  AndroidNotificationVisibility,
  SchedulableTriggerInputTypes,
} from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { getNotificationContent } from './contentRotator';
import { Language } from '../i18n';
import { getRemindersEnabled } from './reminderPreference';
import { TimeSlot } from '../types';

// ─── Guards ──────────────────────────────────────────────────────────────────

const IS_EXPO_GO = Constants.appOwnership === 'expo';

// ─── Constants ───────────────────────────────────────────────────────────────

const LAST_SCHEDULED_KEY = '@notification_last_scheduled';

export const CHANNEL_ID = 'daily-reminders';

/** Stable identifiers: re-scheduling replaces, never duplicates, a slot. */
export function reminderIdentifier(slot: TimeSlot): string {
  return `daily-reminder-${slot}`;
}

const TIME_SLOTS: Array<{ slot: TimeSlot; hour: number; minute: number }> = [
  { slot: 'morning', hour: 8, minute: 0 },
  { slot: 'noon', hour: 13, minute: 0 },
  { slot: 'night', hour: 18, minute: 0 },
];

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ScheduleResult {
  success: boolean;
  scheduledAt: number;
  error?: string;
}

// ─── Sub-task 3.1: Android Notification Channel Setup ────────────────────────

export async function setupNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;

  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: 'প্রতিদিনের মনে করিয়ে দেওয়া',
    importance: AndroidImportance.MAX,
    lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#10B981',
    enableVibrate: true,
  });
}

// ─── Sub-task 3.2: scheduleDailyReminders ────────────────────────────────────

let scheduleInFlight: Promise<ScheduleResult> | null = null;

/**
 * Schedule the 3 daily reminders. Concurrent calls (app start + watchdog +
 * app-state checker racing) share one in-flight run instead of cancelling
 * and re-adding each other's notifications; stable per-slot identifiers
 * additionally dedupe across processes (background task vs UI).
 */
export function scheduleDailyReminders(language: Language): Promise<ScheduleResult> {
  if (scheduleInFlight) return scheduleInFlight;
  const run = doScheduleDailyReminders(language).finally(() => {
    if (scheduleInFlight === run) scheduleInFlight = null;
  });
  scheduleInFlight = run;
  return run;
}

async function doScheduleDailyReminders(language: Language): Promise<ScheduleResult> {
  // Guard: Expo Go and web are not supported
  if (IS_EXPO_GO || Platform.OS === 'web') {
    return { success: true, scheduledAt: Date.now() };
  }

  try {
    // Cancel all existing scheduled notifications first
    await Notifications.cancelAllScheduledNotificationsAsync();

    // Respect the user's in-app reminder on/off choice: when off, nothing
    // is scheduled (watchdog/boot/app-state rescheduling lands here too).
    if (!(await getRemindersEnabled())) {
      return { success: true, scheduledAt: Date.now() };
    }

    // Never schedule into a revoked/absent OS permission: the alarms would
    // silently never show, while every screen claimed reminders were on.
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      return { success: false, scheduledAt: 0, error: 'permission-not-granted' };
    }

    // Schedule 3 daily notifications — one per time slot
    for (const { slot, hour, minute } of TIME_SLOTS) {
      const content = getNotificationContent(slot, language);

      await Notifications.scheduleNotificationAsync({
        identifier: reminderIdentifier(slot),
        content: {
          title: content.title,
          body: content.body,
          data: { url: `/task/${slot}`, slot },
          sound: 'default',
          // @ts-ignore — channelId is valid on Android
          channelId: CHANNEL_ID,
        },
        trigger: {
          type: SchedulableTriggerInputTypes.DAILY,
          hour,
          minute,
        },
      });
    }

    // Persist timestamp only on success
    const scheduledAt = Date.now();
    await saveLastScheduledTimestamp(scheduledAt);

    return { success: true, scheduledAt };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { success: false, scheduledAt: 0, error: message };
  }
}

// ─── Sub-task 3.3: Helper Functions ──────────────────────────────────────────

export async function getScheduledNotificationCount(): Promise<number> {
  const notifications = await Notifications.getAllScheduledNotificationsAsync();
  return notifications.length;
}

export async function getLastScheduledTimestamp(): Promise<number | null> {
  const value = await AsyncStorage.getItem(LAST_SCHEDULED_KEY);
  if (value === null) return null;
  const parsed = Number(value);
  return isNaN(parsed) ? null : parsed;
}

export async function saveLastScheduledTimestamp(ts: number): Promise<void> {
  await AsyncStorage.setItem(LAST_SCHEDULED_KEY, String(ts));
}

export async function cancelAllNotifications(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
}

/**
 * Whether the user has blocked the reminder channel in system Settings.
 * Returns null when it cannot be determined (non-Android, channel not
 * created yet, or the API is unavailable) — callers must not claim either
 * way in that case. Note: re-creating the channel does not undo a user's
 * block; only Settings can.
 */
export async function getReminderChannelBlocked(): Promise<boolean | null> {
  if (Platform.OS !== 'android') return null;
  try {
    if (typeof Notifications.getNotificationChannelAsync !== 'function') {
      return null;
    }
    const channel = await Notifications.getNotificationChannelAsync(CHANNEL_ID);
    if (!channel) return null;
    return channel.importance === AndroidImportance.NONE;
  } catch {
    return null;
  }
}
