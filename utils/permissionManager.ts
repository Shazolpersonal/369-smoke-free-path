import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Linking, Platform } from 'react-native';
import { logWarn } from './logger';

export type PermissionStatus = 'granted' | 'denied' | 'undetermined';

export interface PermissionState {
  status: PermissionStatus;
  checkedAt: number;
}

const PERMISSION_STATUS_KEY = '@notification_permission_status';
/** Set once the OS permission dialog has been shown, so app start does not nag. */
const PERMISSION_REQUESTED_KEY = '@notification_permission_requested';

const IS_EXPO_GO = Constants.appOwnership === 'expo';

/**
 * Request notification permission from the OS.
 * Returns 'granted' immediately on web or Expo Go to avoid crashes.
 */
export async function requestNotificationPermission(): Promise<PermissionStatus> {
  if (Platform.OS === 'web' || IS_EXPO_GO) {
    return 'granted';
  }

  try {
    const { status } = await Notifications.requestPermissionsAsync();
    const permissionStatus = mapStatus(status);
    await savePermissionStatus(permissionStatus);
    await markPermissionRequested();
    return permissionStatus;
  } catch (error) {
    logWarn('[PermissionManager] requestNotificationPermission error:', error);
    // The dialog may still have been shown; do not nag on every app start.
    await markPermissionRequested();
    return 'undetermined';
  }
}

/**
 * Retrieve the last-stored permission status from AsyncStorage.
 * Returns 'undetermined' if nothing is stored or on error.
 */
export async function getStoredPermissionStatus(): Promise<PermissionStatus> {
  try {
    const raw = await AsyncStorage.getItem(PERMISSION_STATUS_KEY);
    if (!raw) return 'undetermined';
    const parsed: PermissionState = JSON.parse(raw);
    return parsed.status === 'granted' || parsed.status === 'denied'
      ? parsed.status
      : 'undetermined';
  } catch (error) {
    logWarn('[PermissionManager] getStoredPermissionStatus error:', error);
    return 'undetermined';
  }
}

/**
 * Persist the given permission status to AsyncStorage.
 */
export async function savePermissionStatus(status: PermissionStatus): Promise<void> {
  try {
    const state: PermissionState = { status, checkedAt: Date.now() };
    await AsyncStorage.setItem(PERMISSION_STATUS_KEY, JSON.stringify(state));
  } catch (error) {
    logWarn('[PermissionManager] savePermissionStatus error:', error);
  }
}

export interface PermissionCheck {
  status: PermissionStatus;
  /** False when the OS will not show the dialog again (Settings only). */
  canAskAgain: boolean;
}

/**
 * Read the true OS permission state WITHOUT prompting.
 * Use at app start and when rendering UI, so the screen never claims
 * reminders are on while the OS permission is off.
 */
export async function checkPermissionSilently(): Promise<PermissionCheck> {
  if (Platform.OS === 'web' || IS_EXPO_GO) {
    return { status: 'granted', canAskAgain: true };
  }
  try {
    const response = await Notifications.getPermissionsAsync();
    const status = mapStatus(response.status);
    await savePermissionStatus(status);
    return { status, canAskAgain: response.canAskAgain !== false };
  } catch (error) {
    logWarn('[PermissionManager] checkPermissionSilently error:', error);
    return { status: 'undetermined', canAskAgain: true };
  }
}

/** Whether the OS permission dialog has ever been shown by this app. */
export async function hasRequestedPermission(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(PERMISSION_REQUESTED_KEY)) === 'true';
  } catch {
    return false;
  }
}

async function markPermissionRequested(): Promise<void> {
  try {
    await AsyncStorage.setItem(PERMISSION_REQUESTED_KEY, 'true');
  } catch {
    // Best effort only.
  }
}

/**
 * Explicitly ask for permission (e.g. the user just turned the reminder
 * switch on). Does not prompt when already granted, nor when the OS says
 * the dialog cannot be shown again — the caller should then offer a path
 * to Settings (openNotificationSettings) instead.
 */
export async function checkAndRequestPermission(): Promise<PermissionStatus> {
  if (Platform.OS === 'web' || IS_EXPO_GO) {
    return 'granted';
  }
  const current = await checkPermissionSilently();
  if (current.status === 'granted') return 'granted';
  if (current.status === 'denied' && !current.canAskAgain) return 'denied';
  return requestNotificationPermission();
}

/** Open this app's system Settings page (permission / channel toggles). */
export async function openNotificationSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch (error) {
    logWarn('[PermissionManager] openNotificationSettings error:', error);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mapStatus(status: string): PermissionStatus {
  if (status === 'granted') return 'granted';
  if (status === 'denied') return 'denied';
  return 'undetermined';
}
