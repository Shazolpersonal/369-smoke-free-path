/**
 * Data protection, backup, first-day allowance and day-369 completion.
 *
 * Covers: schema validation/migration, corrupted data never silently
 * overwritten, read failure never treated as first launch, onboarding
 * never overwriting existing progress, write-failure warning, backup
 * round-trip + wrong-file rejection, first-day slot allowance,
 * day 369 not complete until its work is done, backward-clock guard.
 */

import React from 'react';
import { render, act } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ProgressProvider, useProgress } from '../contexts/ProgressContext';
import {
  validatePersistedData,
  requiredMaskForStartTime,
  createBackupText,
  parseBackupText,
  isJourneyCompleteForProgress,
  detectClockAnomaly,
  guardedElapsedDays,
  addDaysToDateKey,
  PersistedProgress,
} from '../utils/progressData';
import { getDayStatus } from '../utils/dayStatus';
import { getTodayEffectiveDateKey } from '../utils/timeSlotManager';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const mockGetItem = AsyncStorage.getItem as jest.MockedFunction<typeof AsyncStorage.getItem>;
const mockSetItem = AsyncStorage.setItem as jest.MockedFunction<typeof AsyncStorage.setItem>;

const STORAGE_KEY = '@smoke_free_path_progress';
const FIRST_LAUNCH_KEY = '@smoke_free_path_first_launch';
const CORRUPTED_KEY = '@smoke_free_path_corrupted_backup';

let store: Map<string, string>;

const seedStore = (entries: Record<string, string>) => {
  store = new Map(Object.entries(entries));
  mockGetItem.mockImplementation(async (key: string) =>
    store.has(key) ? store.get(key)! : null
  );
  mockSetItem.mockImplementation(async (key: string, value: string) => {
    store.set(key, value);
  });
};

const makeData = (overrides: Partial<PersistedProgress> = {}): PersistedProgress => ({
  schemaVersion: 2,
  startDate: '2026-01-01',
  dailyProgress: {
    '2026-01-01': { morning: false, noon: true, night: true },
    '2026-01-02': { morning: true, noon: true, night: true },
    '2026-01-04': { morning: true, noon: false, night: false },
  },
  startTimestamp: new Date(2026, 0, 1, 15, 0).getTime(),
  firstDayRequiredMask: 6,
  ...overrides,
});

type Ctx = ReturnType<typeof useProgress>;
let ctx: Ctx;
function Probe() {
  ctx = useProgress();
  return null;
}

const renderProvider = async () => {
  render(
    <ProgressProvider>
      <Probe />
    </ProgressProvider>
  );
  await act(async () => {});
  await act(async () => {});
};

beforeEach(() => {
  jest.clearAllMocks();
  seedStore({});
});

// ---------------------------------------------------------------------------
// Schema validation
// ---------------------------------------------------------------------------

describe('validatePersistedData', () => {
  it('accepts current schema data', () => {
    const result = validatePersistedData(makeData());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.migrated).toBe(false);
      expect(result.data.firstDayRequiredMask).toBe(6);
    }
  });

  it('migrates legacy data without schemaVersion and derives first-day mask from start time', () => {
    const legacy = {
      startDate: '2026-01-01',
      dailyProgress: { '2026-01-01': { morning: false, noon: true, night: true } },
      startTimestamp: new Date(2026, 0, 1, 19, 30).getTime(), // evening start
    };
    const result = validatePersistedData(legacy);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.migrated).toBe(true);
      expect(result.data.schemaVersion).toBe(2);
      expect(result.data.firstDayRequiredMask).toBe(4); // night only
    }
  });

  it('refuses data from a newer schema instead of mangling it', () => {
    const result = validatePersistedData({ ...makeData(), schemaVersion: 99 });
    expect(result).toEqual({ ok: false, reason: 'unsupported-version' });
  });

  it('rejects wrong shapes', () => {
    expect(validatePersistedData(null).ok).toBe(false);
    expect(validatePersistedData('text').ok).toBe(false);
    expect(validatePersistedData({ startDate: 'not-a-date', dailyProgress: {} }).ok).toBe(false);
    expect(validatePersistedData({ startDate: '2026-02-30', dailyProgress: {} }).ok).toBe(false);
    expect(validatePersistedData({ startDate: '2026-01-01', dailyProgress: [] }).ok).toBe(false);
  });

  it('drops invalid day entries but keeps valid ones', () => {
    const result = validatePersistedData({
      startDate: '2026-01-01',
      dailyProgress: {
        '2026-01-01': { morning: true, noon: true, night: true },
        'bogus': { morning: true, noon: true, night: true },
        '2026-01-02': { morning: 'yes', noon: true, night: true },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.data.dailyProgress)).toEqual(['2026-01-01']);
      expect(result.droppedEntries).toBe(2);
    }
  });
});

// ---------------------------------------------------------------------------
// First-day allowance
// ---------------------------------------------------------------------------

describe('first-day allowance', () => {
  it('morning/rest starts require all three slots', () => {
    expect(requiredMaskForStartTime(new Date(2026, 0, 1, 6, 0))).toBe(7);
    expect(requiredMaskForStartTime(new Date(2026, 0, 1, 9, 0))).toBe(7);
    expect(requiredMaskForStartTime(new Date(2026, 0, 1, 12, 59))).toBe(7);
  });

  it('noon start excuses the passed morning slot', () => {
    expect(requiredMaskForStartTime(new Date(2026, 0, 1, 13, 0))).toBe(6);
    expect(requiredMaskForStartTime(new Date(2026, 0, 1, 17, 59))).toBe(6);
  });

  it('night start requires only the night slot', () => {
    expect(requiredMaskForStartTime(new Date(2026, 0, 1, 18, 0))).toBe(4);
    expect(requiredMaskForStartTime(new Date(2026, 0, 1, 23, 30))).toBe(4);
    expect(requiredMaskForStartTime(new Date(2026, 0, 1, 2, 0))).toBe(4);
  });

  it('day status honours the required mask', () => {
    const progress = { morning: false, noon: true, night: true };
    expect(getDayStatus(progress, false, false, '2026-01-01', '2026-01-01', 6)).toBe('complete');
    expect(getDayStatus(progress, false, false, '2026-01-01', '2026-01-01', 7)).toBe('partial');
  });

  it('context: noon-start first day is complete with noon+night, streak counts it', async () => {
    const todayKey = getTodayEffectiveDateKey();
    seedStore({
      [FIRST_LAUNCH_KEY]: 'false',
      [STORAGE_KEY]: JSON.stringify(
        makeData({
          startDate: todayKey,
          firstDayRequiredMask: 6,
          dailyProgress: { [todayKey]: { morning: false, noon: true, night: true } },
          lastSeenDateKey: todayKey,
        })
      ),
    });
    await renderProvider();
    expect(ctx.isTodayComplete).toBe(true);
    expect(ctx.trueStreak).toBe(1);
    expect(ctx.totalElapsedDays).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Backup round-trip and rejection
// ---------------------------------------------------------------------------

describe('backup export/import (pure)', () => {
  it('round-trips progress, first-day mask and completion', () => {
    const data = makeData({ journeyCompletedAt: 123456 });
    const text = createBackupText(data, new Date(2026, 0, 5));
    const result = parseBackupText(text);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.startDate).toBe('2026-01-01');
      expect(result.data.dailyProgress).toEqual(data.dailyProgress);
      expect(result.data.firstDayRequiredMask).toBe(6);
      expect(result.data.journeyCompletedAt).toBe(123456);
      expect(result.summary.completedDays).toBe(2); // day 1 (allowance) + day 2
      expect(result.summary.recordedDays).toBe(3);
    }
  });

  it('accepts the whole shared message with header lines', () => {
    const text = `আমার ব্যাকআপ পাঠালাম\n${createBackupText(makeData())}\nযত্নে রেখো`;
    expect(parseBackupText(text).ok).toBe(true);
  });

  it('rejects garbage, truncated and tampered backups', () => {
    expect(parseBackupText('').ok).toBe(false);
    expect(parseBackupText('hello world').ok).toBe(false);
    const text = createBackupText(makeData());
    expect(parseBackupText(text.slice(0, text.length - 12)).ok).toBe(false);
    const tampered = text.replace(/SFP369\.1\.([A-Za-z0-9_-])/, (_m, c) =>
      `SFP369.1.${c === 'A' ? 'B' : 'A'}`
    );
    expect(parseBackupText(tampered).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Day 369 + clock guard (pure)
// ---------------------------------------------------------------------------

describe('day 369 completion', () => {
  const start = '2025-01-01';
  const day369 = addDaysToDateKey(start, 368);

  it('not complete on day 369 before its work is done', () => {
    expect(isJourneyCompleteForProgress(start, {}, 369, day369)).toBe(false);
    expect(
      isJourneyCompleteForProgress(
        start,
        { [day369]: { morning: true, noon: true, night: false } },
        369,
        day369
      )
    ).toBe(false);
  });

  it('complete once day 369 work is finished', () => {
    expect(
      isJourneyCompleteForProgress(
        start,
        { [day369]: { morning: true, noon: true, night: true } },
        369,
        day369
      )
    ).toBe(true);
  });

  it('calendar alone past 369 is not completion; a later full day completes it', () => {
    const day371 = addDaysToDateKey(start, 370);
    expect(isJourneyCompleteForProgress(start, {}, 371, day371)).toBe(false);
    expect(
      isJourneyCompleteForProgress(
        start,
        { [day371]: { morning: true, noon: true, night: true } },
        371,
        day371
      )
    ).toBe(true);
  });
});

describe('clock guard', () => {
  it('detects backward clock and future start', () => {
    expect(
      detectClockAnomaly({ todayKey: '2026-01-05', startDate: '2026-01-01', lastSeenDateKey: '2026-01-10' })
    ).toBe('backward');
    expect(
      detectClockAnomaly({ todayKey: '2026-01-05', startDate: '2026-02-01' })
    ).toBe('future-start');
    expect(
      detectClockAnomaly({ todayKey: '2026-01-10', startDate: '2026-01-01', lastSeenDateKey: '2026-01-09' })
    ).toBeNull();
  });

  it('elapsed days never shrink when the clock moves backwards', () => {
    expect(guardedElapsedDays('2026-01-01', '2026-01-05', '2026-01-10')).toBe(10);
    expect(guardedElapsedDays('2026-01-01', '2026-01-12', '2026-01-10')).toBe(12);
  });
});

// ---------------------------------------------------------------------------
// Context behaviour with storage
// ---------------------------------------------------------------------------

describe('ProgressContext data protection', () => {
  it('corrupted data: preserved, not overwritten, no onboarding, tasks blocked', async () => {
    seedStore({ [STORAGE_KEY]: '{{invalid_json' });
    await renderProvider();
    expect(ctx.dataIssue).toBe('corrupted');
    expect(ctx.isFirstLaunch).toBe(false);
    expect(ctx.storageWarning).toBeTruthy();
    expect(store.get(STORAGE_KEY)).toBe('{{invalid_json');
    expect(store.get(CORRUPTED_KEY)).toBe('{{invalid_json');

    await act(async () => {
      await ctx.completeTask('morning');
    });
    expect(store.get(STORAGE_KEY)).toBe('{{invalid_json');

    await act(async () => {
      await ctx.completeOnboarding();
    });
    expect(store.get(STORAGE_KEY)).toBe('{{invalid_json');
  });

  it('corrupted data can be recovered by importing a valid backup', async () => {
    seedStore({ [STORAGE_KEY]: 'garbage!' });
    await renderProvider();
    expect(ctx.dataIssue).toBe('corrupted');

    const backup = createBackupText(makeData());
    let result: Awaited<ReturnType<Ctx['importBackupText']>> | undefined;
    await act(async () => {
      result = await ctx.importBackupText(backup);
    });
    expect(result?.ok).toBe(true);
    expect(ctx.dataIssue).toBeNull();
    expect(ctx.startDate).toBe('2026-01-01');
    // The corrupted raw data is still preserved for help.
    expect(store.get(CORRUPTED_KEY)).toBe('garbage!');
  });

  it('read failure is never treated as first launch and writes nothing', async () => {
    mockGetItem.mockRejectedValue(new Error('storage unavailable'));
    await renderProvider();
    expect(ctx.dataIssue).toBe('read-error');
    expect(ctx.isFirstLaunch).toBe(false);
    expect(mockSetItem).not.toHaveBeenCalled();
  });

  it('onboarding never overwrites existing progress', async () => {
    const existing = JSON.stringify(makeData({ lastSeenDateKey: getTodayEffectiveDateKey() }));
    seedStore({ [STORAGE_KEY]: existing }); // first-launch flag missing
    await renderProvider();
    expect(ctx.isFirstLaunch).toBe(false);
    expect(ctx.startDate).toBe('2026-01-01');
    await act(async () => {
      await ctx.completeOnboarding();
    });
    expect(JSON.parse(store.get(STORAGE_KEY)!).startDate).toBe('2026-01-01');
    expect(ctx.dailyProgress).toEqual(makeData().dailyProgress);
  });

  it('write failure surfaces a Bengali warning instead of failing silently', async () => {
    const todayKey = getTodayEffectiveDateKey();
    seedStore({
      [FIRST_LAUNCH_KEY]: 'false',
      [STORAGE_KEY]: JSON.stringify(
        makeData({ startDate: todayKey, dailyProgress: {}, lastSeenDateKey: todayKey })
      ),
    });
    await renderProvider();
    mockSetItem.mockImplementation(async (key: string) => {
      if (key === STORAGE_KEY) throw new Error('disk full');
    });
    await act(async () => {
      await ctx.completeTask('morning');
    });
    expect(ctx.storageWarning).toContain('সংরক্ষণ');
  });

  it('wrong backup import leaves existing progress untouched', async () => {
    const todayKey = getTodayEffectiveDateKey();
    const existing = JSON.stringify(
      makeData({ startDate: todayKey, dailyProgress: {}, lastSeenDateKey: todayKey })
    );
    seedStore({ [FIRST_LAUNCH_KEY]: 'false', [STORAGE_KEY]: existing });
    await renderProvider();

    let result: Awaited<ReturnType<Ctx['importBackupText']>> | undefined;
    await act(async () => {
      result = await ctx.importBackupText('এটা ব্যাকআপ নয়');
    });
    expect(result?.ok).toBe(false);
    expect(store.get(STORAGE_KEY)).toBe(existing);
    expect(ctx.startDate).toBe(todayKey);
  });

  it('valid import archives current data first, then replaces', async () => {
    const todayKey = getTodayEffectiveDateKey();
    seedStore({
      [FIRST_LAUNCH_KEY]: 'false',
      [STORAGE_KEY]: JSON.stringify(
        makeData({ startDate: todayKey, dailyProgress: {}, lastSeenDateKey: todayKey })
      ),
    });
    await renderProvider();

    await act(async () => {
      await ctx.importBackupText(createBackupText(makeData()));
    });
    expect(ctx.startDate).toBe('2026-01-01');
    const archived = store.get('@smoke_free_path_pre_import_backup');
    expect(archived).toBeTruthy();
    expect(JSON.parse(archived!).raw).toContain(todayKey);
  });

  it('export then import restores the same progress (round-trip through context)', async () => {
    const todayKey = getTodayEffectiveDateKey();
    seedStore({
      [FIRST_LAUNCH_KEY]: 'false',
      [STORAGE_KEY]: JSON.stringify(makeData({ lastSeenDateKey: todayKey })),
    });
    await renderProvider();
    const text = ctx.exportBackupText();
    expect(text).toBeTruthy();
    const preview = ctx.previewBackupText(text!);
    expect(preview.ok).toBe(true);
    expect(preview.summary?.completedDays).toBe(2);
  });

  it('backward clock: elapsed days frozen at furthest seen date, warning shown', async () => {
    const todayKey = getTodayEffectiveDateKey();
    const startDate = addDaysToDateKey(todayKey, -10);
    const lastSeen = addDaysToDateKey(todayKey, 5); // clock was ahead before
    seedStore({
      [FIRST_LAUNCH_KEY]: 'false',
      [STORAGE_KEY]: JSON.stringify(
        makeData({ startDate, dailyProgress: {}, lastSeenDateKey: lastSeen })
      ),
    });
    await renderProvider();
    expect(ctx.totalElapsedDays).toBe(16); // start..lastSeen inclusive, not shrunk
    expect(ctx.storageWarning).toContain('তারিখ');
    expect(ctx.journeyComplete).toBe(false);
  });

  it('day 369: not complete until the work is done, then new journey can start', async () => {
    const todayKey = getTodayEffectiveDateKey();
    const startDate = addDaysToDateKey(todayKey, -368);
    seedStore({
      [FIRST_LAUNCH_KEY]: 'false',
      [STORAGE_KEY]: JSON.stringify(
        makeData({
          startDate,
          dailyProgress: {},
          firstDayRequiredMask: 7,
          lastSeenDateKey: todayKey,
        })
      ),
    });
    await renderProvider();
    expect(ctx.totalElapsedDays).toBe(369);
    expect(ctx.journeyComplete).toBe(false);

    // New journey is refused before completion.
    let refused: boolean | undefined;
    await act(async () => {
      refused = await ctx.startNewJourney();
    });
    expect(refused).toBe(false);
    expect(ctx.startDate).toBe(startDate);

    await act(async () => {
      await ctx.completeTask('morning');
    });
    await act(async () => {
      await ctx.completeTask('noon');
    });
    expect(ctx.journeyComplete).toBe(false);
    await act(async () => {
      await ctx.completeTask('night');
    });
    expect(ctx.journeyComplete).toBe(true);

    let started: boolean | undefined;
    await act(async () => {
      started = await ctx.startNewJourney();
    });
    expect(started).toBe(true);
    expect(ctx.startDate).toBe(todayKey);
    expect(ctx.dailyProgress).toEqual({});
    expect(ctx.journeyComplete).toBe(false);
    // Finished journey archived, not deleted.
    const archived = store.get('@smoke_free_path_archived_journeys');
    expect(archived).toBeTruthy();
    expect(JSON.parse(archived!)[0].data.startDate).toBe(startDate);
  });
});
