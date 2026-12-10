/**
 * Progress data protection — schema, validation, backup, day counting guards.
 *
 * Pure functions only (no storage, no UI) so they can be unit-tested directly.
 * ProgressContext owns reading/writing; BackupSection owns the screens.
 *
 * Backup format (offline, no new native dependency):
 *   A short Bengali header line + one token line:
 *     SFP369.1.<base64url(JSON)>.<checksum>
 *   The JSON stores one digit (0-7 bitmask: morning=1, noon=2, night=4)
 *   per day from the start date, so a full 369-day backup stays small
 *   enough to send to oneself on WhatsApp and paste back later.
 */

import { DailyProgress, TimeSlot } from '../types';
import { formatLocalDateKey, MAX_DISPLAY_DAY } from './timeSlotManager';

export const PROGRESS_SCHEMA_VERSION = 2;
export const BACKUP_APP_ID = 'com.smokefreepath.app';
export const BACKUP_TOKEN_PREFIX = 'SFP369';
const BACKUP_FORMAT_VERSION = 1;
const MAX_PROGRESS_ENTRIES = 5000;
const MAX_BACKUP_DAYS = 3650;

export const SLOT_BIT: Record<TimeSlot, number> = {
  morning: 1,
  noon: 2,
  night: 4,
};
export const ALL_SLOTS_MASK = 7;

export interface PersistedProgress {
  schemaVersion: number;
  startDate: string;
  dailyProgress: Record<string, DailyProgress>;
  startTimestamp?: number;
  /** Slots that must be done on the first day (see requiredMaskForStartTime). */
  firstDayRequiredMask: number;
  /** Latest effective date key ever seen — clock/timezone guard. */
  lastSeenDateKey?: string;
  lastSeenTimestamp?: number;
  journeyCompletedAt?: number;
}

export type ValidationResult =
  | {
      ok: true;
      data: PersistedProgress;
      /** true when old (pre-schema) data was upgraded in memory. */
      migrated: boolean;
      /** Entries dropped because their shape was invalid. */
      droppedEntries: number;
    }
  | { ok: false; reason: 'not-object' | 'bad-start-date' | 'bad-progress' | 'unsupported-version' };

// ---------------------------------------------------------------------------
// Date-key helpers (YYYY-MM-DD, local calendar arithmetic)
// ---------------------------------------------------------------------------

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const isValidDateKey = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DATE_KEY_RE.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
};

const dateKeyToNoon = (key: string): Date =>
  new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, Number(key.slice(8, 10)), 12);

export const addDaysToDateKey = (key: string, days: number): string => {
  const d = dateKeyToNoon(key);
  d.setDate(d.getDate() + days);
  return formatLocalDateKey(d);
};

/** Whole calendar days from `fromKey` to `toKey` (negative if toKey is earlier). */
export const diffDateKeys = (fromKey: string, toKey: string): number =>
  Math.round((dateKeyToNoon(toKey).getTime() - dateKeyToNoon(fromKey).getTime()) / 86400000);

/** Date key of journey day `dayNumber` (1-based) for a journey starting on startDate. */
export const dateKeyForJourneyDay = (startDate: string, dayNumber: number): string =>
  addDaysToDateKey(startDate, dayNumber - 1);

// ---------------------------------------------------------------------------
// Slot masks / day completeness / first-day allowance
// ---------------------------------------------------------------------------

export const progressToMask = (progress: DailyProgress | null | undefined): number =>
  progress
    ? (progress.morning ? SLOT_BIT.morning : 0) |
      (progress.noon ? SLOT_BIT.noon : 0) |
      (progress.night ? SLOT_BIT.night : 0)
    : 0;

export const maskToProgress = (mask: number): DailyProgress => ({
  morning: (mask & SLOT_BIT.morning) !== 0,
  noon: (mask & SLOT_BIT.noon) !== 0,
  night: (mask & SLOT_BIT.night) !== 0,
});

export const isDayComplete = (
  progress: DailyProgress | null | undefined,
  requiredMask: number = ALL_SLOTS_MASK
): boolean => (progressToMask(progress) & requiredMask) === requiredMask;

/**
 * First-day allowance: slots whose time had already passed before the user
 * started are excused, so starting at noon/night cannot make day 1
 * impossible to complete. Slots still open or upcoming stay required —
 * the day still asks for real work, matching the book's daily rhythm
 * as closely as the start time allows.
 *
 *  05:00-12:59 start → morning+noon+night (morning upcoming or open)
 *  13:00-17:59 start → noon+night        (morning already passed)
 *  18:00-04:59 start → night             (morning+noon already passed;
 *                                         00:00-04:59 belongs to the
 *                                         previous effective day)
 */
export const requiredMaskForStartTime = (startTime: Date): number => {
  const hour = startTime.getHours();
  if (hour >= 5 && hour < 13) return ALL_SLOTS_MASK;
  if (hour >= 13 && hour < 18) return SLOT_BIT.noon | SLOT_BIT.night;
  return SLOT_BIT.night;
};

/** Required mask for a given date: the allowance applies to the start day only. */
export const requiredMaskForDate = (
  dateKey: string,
  startDate: string | null,
  firstDayRequiredMask: number
): number => (startDate !== null && dateKey === startDate ? firstDayRequiredMask : ALL_SLOTS_MASK);

// ---------------------------------------------------------------------------
// Schema validation / migration
// ---------------------------------------------------------------------------

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeStartDate = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const str: string = value;
  // Legacy ISO datetime form
  if (str.includes('T')) {
    const d = new Date(str);
    if (!Number.isNaN(d.getTime())) return formatLocalDateKey(d);
    return null;
  }
  return isValidDateKey(str) ? str : null;
};

const sanitizeMask = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= ALL_SLOTS_MASK
    ? value
    : fallback;

/**
 * Validate parsed stored data. Never throws. Old data without a
 * schemaVersion is treated as version 1 and upgraded in memory;
 * data from a NEWER schema is refused (so an old app build can never
 * silently mangle a newer format).
 */
export const validatePersistedData = (raw: unknown): ValidationResult => {
  if (!isPlainObject(raw)) return { ok: false, reason: 'not-object' };

  const version = raw.schemaVersion;
  if (version !== undefined && (typeof version !== 'number' || !Number.isInteger(version))) {
    return { ok: false, reason: 'unsupported-version' };
  }
  if (typeof version === 'number' && version > PROGRESS_SCHEMA_VERSION) {
    return { ok: false, reason: 'unsupported-version' };
  }

  const startDate = normalizeStartDate(raw.startDate);
  if (!startDate) return { ok: false, reason: 'bad-start-date' };

  if (!isPlainObject(raw.dailyProgress)) return { ok: false, reason: 'bad-progress' };
  const entries = Object.entries(raw.dailyProgress);
  if (entries.length > MAX_PROGRESS_ENTRIES) return { ok: false, reason: 'bad-progress' };

  const dailyProgress: Record<string, DailyProgress> = {};
  let droppedEntries = 0;
  for (const [key, value] of entries) {
    if (
      isValidDateKey(key) &&
      isPlainObject(value) &&
      typeof value.morning === 'boolean' &&
      typeof value.noon === 'boolean' &&
      typeof value.night === 'boolean'
    ) {
      dailyProgress[key] = {
        morning: value.morning,
        noon: value.noon,
        night: value.night,
      };
    } else {
      droppedEntries++;
    }
  }

  const startTimestamp =
    typeof raw.startTimestamp === 'number' && Number.isFinite(raw.startTimestamp)
      ? raw.startTimestamp
      : undefined;
  // Existing users: derive the first-day allowance from the recorded start
  // time when we have it; otherwise keep the old all-three rule (no
  // retroactive change to a day they already lived through).
  const derivedMask = startTimestamp
    ? requiredMaskForStartTime(new Date(startTimestamp))
    : ALL_SLOTS_MASK;

  const data: PersistedProgress = {
    schemaVersion: PROGRESS_SCHEMA_VERSION,
    startDate,
    dailyProgress,
    startTimestamp,
    firstDayRequiredMask: sanitizeMask(raw.firstDayRequiredMask, derivedMask),
    lastSeenDateKey: isValidDateKey(raw.lastSeenDateKey) ? raw.lastSeenDateKey : undefined,
    lastSeenTimestamp:
      typeof raw.lastSeenTimestamp === 'number' && Number.isFinite(raw.lastSeenTimestamp)
        ? raw.lastSeenTimestamp
        : undefined,
    journeyCompletedAt:
      typeof raw.journeyCompletedAt === 'number' && Number.isFinite(raw.journeyCompletedAt)
        ? raw.journeyCompletedAt
        : undefined,
  };

  return { ok: true, data, migrated: version === undefined || version < PROGRESS_SCHEMA_VERSION, droppedEntries };
};

// ---------------------------------------------------------------------------
// Journey completion (day 369 must actually be finished)
// ---------------------------------------------------------------------------

/**
 * The journey is complete only when the work of day 369 (or, if that day
 * was missed, a later full day) is actually done. Reaching day 369 on the
 * calendar alone is NOT completion.
 */
export const isJourneyCompleteForProgress = (
  startDate: string | null,
  dailyProgress: Record<string, DailyProgress>,
  totalElapsedDays: number,
  todayKey: string,
  journeyCompletedAt?: number
): boolean => {
  if (journeyCompletedAt) return true;
  if (!startDate || totalElapsedDays < MAX_DISPLAY_DAY) return false;
  const day369Key = dateKeyForJourneyDay(startDate, MAX_DISPLAY_DAY);
  return Object.entries(dailyProgress).some(
    ([key, progress]) => key >= day369Key && key <= todayKey && isDayComplete(progress)
  );
};

// ---------------------------------------------------------------------------
// Clock / timezone guard
// ---------------------------------------------------------------------------

export type ClockAnomaly = 'backward' | 'future-start' | null;

/**
 * Detect a phone clock that moved backwards (or a start date in the
 * future). A forward jump cannot be told apart from simply not opening
 * the app for a while, so it is not flagged; the progress-based journey
 * completion above already prevents a forward jump from faking success.
 */
export const detectClockAnomaly = (params: {
  todayKey: string;
  startDate: string | null;
  lastSeenDateKey?: string;
}): ClockAnomaly => {
  const { todayKey, startDate, lastSeenDateKey } = params;
  if (startDate && startDate > todayKey && (!lastSeenDateKey || startDate > lastSeenDateKey)) {
    return 'future-start';
  }
  if (lastSeenDateKey && todayKey < lastSeenDateKey) return 'backward';
  return null;
};

/**
 * Elapsed days that never shrink when the clock moves backwards:
 * the furthest effective date ever seen keeps counting.
 */
export const guardedElapsedDays = (
  startDate: string,
  todayKey: string,
  lastSeenDateKey?: string
): number => {
  const furthest =
    lastSeenDateKey && lastSeenDateKey > todayKey ? lastSeenDateKey : todayKey;
  return Math.max(1, diffDateKeys(startDate, furthest) + 1);
};

// ---------------------------------------------------------------------------
// Backup export / import (text token, checksum, strict validation)
// ---------------------------------------------------------------------------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const base64UrlEncode = (text: string): string => {
  let out = '';
  for (let i = 0; i < text.length; i += 3) {
    const a = text.charCodeAt(i);
    const b = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
    const c = i + 2 < text.length ? text.charCodeAt(i + 2) : 0;
    out += B64[a >> 2];
    out += B64[((a & 3) << 4) | (b >> 4)];
    if (i + 1 < text.length) out += B64[((b & 15) << 2) | (c >> 6)];
    if (i + 2 < text.length) out += B64[c & 63];
  }
  return out;
};

const base64UrlDecode = (encoded: string): string | null => {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length % 4 === 1) return null;
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const ch of encoded) {
    buffer = (buffer << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return out;
};

/** FNV-1a checksum — catches truncated / mistyped backups. */
const checksum = (text: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

interface BackupPayload {
  app: string;
  schema: number;
  exportedAt: number;
  startDate: string;
  startTimestamp?: number;
  firstDayRequiredMask: number;
  journeyCompletedAt?: number;
  /** One digit 0-7 per day, from startDate to the last recorded day. */
  masks: string;
}

export const createBackupText = (data: PersistedProgress, exportedAt: Date = new Date()): string => {
  const recordedKeys = Object.keys(data.dailyProgress).filter(isValidDateKey).sort();
  const lastKey = recordedKeys.length > 0 ? recordedKeys[recordedKeys.length - 1] : null;
  let masks = '';
  if (lastKey && lastKey >= data.startDate) {
    const dayCount = Math.min(diffDateKeys(data.startDate, lastKey) + 1, MAX_BACKUP_DAYS);
    for (let i = 0; i < dayCount; i++) {
      masks += String(progressToMask(data.dailyProgress[addDaysToDateKey(data.startDate, i)]));
    }
  }
  const payload: BackupPayload = {
    app: BACKUP_APP_ID,
    schema: PROGRESS_SCHEMA_VERSION,
    exportedAt: exportedAt.getTime(),
    startDate: data.startDate,
    startTimestamp: data.startTimestamp,
    firstDayRequiredMask: data.firstDayRequiredMask,
    journeyCompletedAt: data.journeyCompletedAt,
    masks,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const token = `${BACKUP_TOKEN_PREFIX}.${BACKUP_FORMAT_VERSION}.${encoded}.${checksum(encoded)}`;
  return [
    'ধোঁয়া-মুক্ত পথ (৩৬৯) — আমার অগ্রগতির ব্যাকআপ',
    'এই লেখাটা যত্নে রাখুন। নতুন ফোনে অ্যাপের গাইড পর্দা থেকে এটি দিলে অগ্রগতি ফিরে আসবে।',
    token,
  ].join('\n');
};

export interface BackupSummary {
  startDate: string;
  recordedDays: number;
  completedDays: number;
  lastDateKey: string | null;
}

export type BackupParseResult =
  | { ok: true; data: PersistedProgress; summary: BackupSummary }
  | { ok: false; error: string };

const BACKUP_TOKEN_RE = new RegExp(
  `${BACKUP_TOKEN_PREFIX}\\.(\\d+)\\.([A-Za-z0-9_-]+)\\.([0-9a-f]{8})`
);

/**
 * Parse a pasted backup. Accepts the whole shared message (header lines
 * included) — the token is found inside the text. Any problem returns a
 * simple Bengali error and NO data, so a wrong file can never overwrite
 * existing progress.
 */
export const parseBackupText = (text: string): BackupParseResult => {
  const fail = (error: string): BackupParseResult => ({ ok: false, error });
  if (!text || typeof text !== 'string') {
    return fail('ব্যাকআপের লেখা পাওয়া যায়নি। পুরো লেখাটা আবার কপি করে দিন।');
  }
  const match = text.match(BACKUP_TOKEN_RE);
  if (!match) {
    return fail('এটি এই অ্যাপের ব্যাকআপ বলে মনে হচ্ছে না। পুরো ব্যাকআপ লেখাটা কপি করে দিন।');
  }
  const [, versionStr, encoded, sum] = match;
  if (Number(versionStr) > BACKUP_FORMAT_VERSION) {
    return fail('এই ব্যাকআপ নতুন সংস্করণের। আগে অ্যাপটি হালনাগাদ করুন, তারপর আবার চেষ্টা করুন।');
  }
  if (checksum(encoded) !== sum) {
    return fail('ব্যাকআপের লেখা অসম্পূর্ণ বা নষ্ট হয়েছে। পুরো লেখাটা আবার কপি করে দিন।');
  }
  const decoded = base64UrlDecode(encoded);
  if (!decoded) return fail('ব্যাকআপের লেখা পড়া যাচ্ছে না। পুরো লেখাটা আবার কপি করে দিন।');

  let payload: unknown;
  try {
    payload = JSON.parse(decoded);
  } catch {
    return fail('ব্যাকআপের লেখা পড়া যাচ্ছে না। পুরো লেখাটা আবার কপি করে দিন।');
  }
  if (!isPlainObject(payload)) return fail('এটি এই অ্যাপের ব্যাকআপ নয়।');
  if (payload.app !== BACKUP_APP_ID) {
    return fail('এটি অন্য অ্যাপের ব্যাকআপ। এই অ্যাপের ব্যাকআপ লেখাটা দিন।');
  }
  if (typeof payload.schema === 'number' && payload.schema > PROGRESS_SCHEMA_VERSION) {
    return fail('এই ব্যাকআপ নতুন সংস্করণের। আগে অ্যাপটি হালনাগাদ করুন, তারপর আবার চেষ্টা করুন।');
  }
  const startDate = normalizeStartDate(payload.startDate);
  if (!startDate) return fail('ব্যাকআপে শুরুর তারিখ ঠিক নেই।');
  if (
    typeof payload.masks !== 'string' ||
    !/^[0-7]*$/.test(payload.masks) ||
    payload.masks.length > MAX_BACKUP_DAYS
  ) {
    return fail('ব্যাকআপের তথ্য ঠিক নেই। পুরো লেখাটা আবার কপি করে দিন।');
  }

  const firstDayRequiredMask = sanitizeMask(payload.firstDayRequiredMask, ALL_SLOTS_MASK);
  const dailyProgress: Record<string, DailyProgress> = {};
  let completedDays = 0;
  let lastDateKey: string | null = null;
  for (let i = 0; i < payload.masks.length; i++) {
    const mask = Number(payload.masks[i]);
    if (mask === 0) continue;
    const key = addDaysToDateKey(startDate, i);
    dailyProgress[key] = maskToProgress(mask);
    lastDateKey = key;
    if (isDayComplete(dailyProgress[key], i === 0 ? firstDayRequiredMask : ALL_SLOTS_MASK)) {
      completedDays++;
    }
  }

  const data: PersistedProgress = {
    schemaVersion: PROGRESS_SCHEMA_VERSION,
    startDate,
    dailyProgress,
    startTimestamp:
      typeof payload.startTimestamp === 'number' && Number.isFinite(payload.startTimestamp)
        ? payload.startTimestamp
        : undefined,
    firstDayRequiredMask,
    journeyCompletedAt:
      typeof payload.journeyCompletedAt === 'number' && Number.isFinite(payload.journeyCompletedAt)
        ? payload.journeyCompletedAt
        : undefined,
  };

  return {
    ok: true,
    data,
    summary: {
      startDate,
      recordedDays: Object.keys(dailyProgress).length,
      completedDays,
      lastDateKey,
    },
  };
};
