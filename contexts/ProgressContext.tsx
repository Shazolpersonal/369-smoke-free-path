import React, {
    createContext,
    useContext,
    useState,
    useEffect,
    ReactNode,
    useCallback,
    useRef,
    useMemo,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logError } from '../utils/logger';
import { DailyProgress, TimeSlot } from '../types';
import {
    getEffectiveDateKey,
    getEffectiveStartDateFromTime,
    getTodayEffectiveDateKey,
    formatLocalDateKey,
} from '../utils/timeSlotManager';
import {
    PersistedProgress,
    PROGRESS_SCHEMA_VERSION,
    validatePersistedData,
    requiredMaskForStartTime,
    requiredMaskForDate,
    isDayComplete,
    isJourneyCompleteForProgress,
    detectClockAnomaly,
    guardedElapsedDays,
    createBackupText,
    parseBackupText,
    BackupSummary,
    ALL_SLOTS_MASK,
} from '../utils/progressData';

const STORAGE_KEY = '@smoke_free_path_progress';
const FIRST_LAUNCH_KEY = '@smoke_free_path_first_launch';
const CORRUPTED_BACKUP_KEY = '@smoke_free_path_corrupted_backup';
const PRE_IMPORT_BACKUP_KEY = '@smoke_free_path_pre_import_backup';
const ARCHIVED_JOURNEYS_KEY = '@smoke_free_path_archived_journeys';

export type ProgressDataIssue = 'corrupted' | 'read-error' | 'unsupported-version' | null;

export interface ImportBackupResult {
    ok: boolean;
    error?: string;
    summary?: BackupSummary;
}

interface ProgressContextType {
    startDate: string | null;
    dailyProgress: Record<string, DailyProgress>;
    completeTask: (slot: TimeSlot) => Promise<void>;
    getProgressForDate: (date: string) => DailyProgress | null;
    totalElapsedDays: number;
    currentDayInCycle: number;
    currentCycle: number;
    trueStreak: number;
    isTodayComplete: boolean;
    isLoading: boolean;
    isFirstLaunch: boolean;
    completeOnboarding: () => Promise<void>;
    /** Slots required on the first day (noon/night starts excuse passed slots). */
    firstDayRequiredMask: number;
    /** True only when day 369's work is actually finished. */
    journeyComplete: boolean;
    /** Simple Bengali warning to show the user (write failure, clock, ...). */
    storageWarning: string | null;
    clearStorageWarning: () => void;
    /** Set when stored data could not be used; nothing is overwritten meanwhile. */
    dataIssue: ProgressDataIssue;
    retryLoad: () => Promise<void>;
    /** Backup text to share/copy; null when there is no usable progress. */
    exportBackupText: () => string | null;
    /** Validate a pasted backup without changing anything (for confirmation). */
    previewBackupText: (text: string) => ImportBackupResult;
    /** Replace progress with a validated backup; current data is archived first. */
    importBackupText: (text: string) => Promise<ImportBackupResult>;
    /** The preserved corrupted raw data, so the user can send it for help. */
    exportCorruptedData: () => Promise<string | null>;
    /** Explicit, user-confirmed fresh start after a data issue. */
    resetAfterDataIssue: () => Promise<boolean>;
    /** Archive the finished journey and begin a new one (after completion). */
    startNewJourney: () => Promise<boolean>;
}

const ProgressContext = createContext<ProgressContextType | undefined>(undefined);

interface ProgressProviderProps {
    children: ReactNode;
}

const WRITE_WARNING =
    'আপনার অগ্রগতি ফোনে সংরক্ষণ করা যায়নি। অ্যাপটি বন্ধ না করে আবার চেষ্টা করুন। সমস্যা থাকলে গাইড পর্দা থেকে ব্যাকআপ নিয়ে রাখুন।';
const CORRUPTED_WARNING =
    'আপনার আগের অগ্রগতির তথ্যে সমস্যা পাওয়া গেছে। তথ্য মোছা হয়নি — যত্নে আলাদা করে রাখা হয়েছে। গাইড পর্দা থেকে ব্যাকআপ ফিরিয়ে আনুন, অথবা তথ্যটা পাঠিয়ে সাহায্য নিন।';
const READ_ERROR_WARNING =
    'আপনার অগ্রগতি পড়া যায়নি। তথ্যের ওপর কিছু লেখা হয়নি। অ্যাপটি আবার খুলুন; সমস্যা থাকলে গাইড পর্দা দেখুন।';
const UNSUPPORTED_WARNING =
    'আপনার অগ্রগতি নতুন সংস্করণের অ্যাপে তৈরি। তথ্য মোছা হয়নি। অ্যাপটি হালনাগাদ করে আবার খুলুন।';
const CLOCK_WARNING =
    'ফোনের তারিখ পেছনে মনে হচ্ছে। হিসাব যাতে না ভাঙে, আগের তারিখ ধরেই রাখা হয়েছে। ফোনের তারিখ ঠিক করে নিন।';

const getLocalDateKey = (date?: Date): string => formatLocalDateKey(date || new Date());

const parseToLocalDate = (dateStr: string): Date => {
    if (dateStr.includes('T')) {
        const d = new Date(dateStr);
        return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
    const year = parseInt(dateStr.substring(0, 4), 10);
    const month = parseInt(dateStr.substring(5, 7), 10);
    const day = parseInt(dateStr.substring(8, 10), 10);
    return new Date(year, month - 1, day);
};

const MAX_STREAK_ITERATIONS = 1000;

/**
 * True streak: consecutive complete days going backwards from yesterday,
 * plus today when complete. The first day counts as complete when its
 * required slots (first-day allowance) are done.
 */
const calculateTrueStreak = (
    dailyProgress: Record<string, DailyProgress>,
    startDate: string | null,
    firstDayRequiredMask: number,
    now: Date
): number => {
    if (!startDate) return 0;

    const startDateObj = parseToLocalDate(startDate);
    startDateObj.setHours(0, 0, 0, 0);

    const hour = now.getHours();
    const effectiveToday = new Date(now);
    if (hour < 5) {
        effectiveToday.setDate(effectiveToday.getDate() - 1);
    }
    effectiveToday.setHours(0, 0, 0, 0);

    const checkDate = new Date(effectiveToday);
    checkDate.setDate(checkDate.getDate() - 1);

    let streak = 0;
    let iterations = 0;

    while (iterations < MAX_STREAK_ITERATIONS) {
        if (checkDate < startDateObj) break;
        const dateKey = getLocalDateKey(checkDate);
        const progress = dailyProgress[dateKey];
        if (isDayComplete(progress, requiredMaskForDate(dateKey, startDate, firstDayRequiredMask))) {
            streak++;
            checkDate.setDate(checkDate.getDate() - 1);
        } else {
            break;
        }
        iterations++;
    }

    const todayKey = getTodayEffectiveDateKey();
    if (
        isDayComplete(
            dailyProgress[todayKey],
            requiredMaskForDate(todayKey, startDate, firstDayRequiredMask)
        )
    ) {
        streak++;
    }

    return streak;
};

const freshData = (referenceTime: Date): PersistedProgress => ({
    schemaVersion: PROGRESS_SCHEMA_VERSION,
    startDate: getEffectiveStartDateFromTime(referenceTime),
    dailyProgress: {},
    startTimestamp: referenceTime.getTime(),
    firstDayRequiredMask: requiredMaskForStartTime(referenceTime),
    lastSeenDateKey: getEffectiveStartDateFromTime(referenceTime),
    lastSeenTimestamp: referenceTime.getTime(),
});

export function ProgressProvider({ children }: ProgressProviderProps) {
    const [startDate, setStartDate] = useState<string | null>(null);
    const [dailyProgress, setDailyProgress] = useState<Record<string, DailyProgress>>({});
    const [isLoading, setIsLoading] = useState(true);
    const [isFirstLaunch, setIsFirstLaunch] = useState(true);
    const [firstDayRequiredMask, setFirstDayRequiredMask] = useState(ALL_SLOTS_MASK);
    const [storageWarning, setStorageWarning] = useState<string | null>(null);
    const [dataIssue, setDataIssue] = useState<ProgressDataIssue>(null);

    // Refs mirror the latest persisted shape so callbacks never write stale data.
    const dataRef = useRef<PersistedProgress | null>(null);
    const dataIssueRef = useRef<ProgressDataIssue>(null);
    const warningKindRef = useRef<'write' | 'other' | null>(null);

    const setWarning = useCallback((message: string | null, kind: 'write' | 'other' | null) => {
        warningKindRef.current = kind;
        setStorageWarning(message);
    }, []);

    const clearStorageWarning = useCallback(() => setWarning(null, null), [setWarning]);

    const applyData = useCallback((data: PersistedProgress | null) => {
        dataRef.current = data;
        setStartDate(data ? data.startDate : null);
        setDailyProgress(data ? data.dailyProgress : {});
        setFirstDayRequiredMask(data ? data.firstDayRequiredMask : ALL_SLOTS_MASK);
    }, []);

    const setIssue = useCallback(
        (issue: ProgressDataIssue) => {
            dataIssueRef.current = issue;
            setDataIssue(issue);
            if (issue === 'corrupted') setWarning(CORRUPTED_WARNING, 'other');
            else if (issue === 'read-error') setWarning(READ_ERROR_WARNING, 'other');
            else if (issue === 'unsupported-version') setWarning(UNSUPPORTED_WARNING, 'other');
        },
        [setWarning]
    );

    /**
     * Persist and report failure to the user (state warning), never silently.
     * Returns whether the write succeeded.
     */
    const persistData = useCallback(
        async (data: PersistedProgress): Promise<boolean> => {
            try {
                await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(data));
                if (warningKindRef.current === 'write') setWarning(null, null);
                return true;
            } catch (error) {
                logError('Failed to persist progress:', error);
                setWarning(WRITE_WARNING, 'write');
                return false;
            }
        },
        [setWarning]
    );

    /** Preserve raw unusable data under a backup key; never overwrite an older one. */
    const preserveRawData = useCallback(async (raw: string) => {
        try {
            const existing = await AsyncStorage.getItem(CORRUPTED_BACKUP_KEY);
            if (existing === raw) return;
            if (existing === null) {
                await AsyncStorage.setItem(CORRUPTED_BACKUP_KEY, raw);
            } else {
                await AsyncStorage.setItem(`${CORRUPTED_BACKUP_KEY}_${Date.now()}`, raw);
            }
        } catch (error) {
            logError('Failed to preserve corrupted progress:', error);
        }
    }, []);

    const loadProgress = useCallback(async () => {
        setIsLoading(true);
        try {
            const [firstLaunchValue, savedData] = await Promise.all([
                AsyncStorage.getItem(FIRST_LAUNCH_KEY),
                AsyncStorage.getItem(STORAGE_KEY),
            ]);

            if (savedData !== null) {
                // Any existing progress (usable or not) means onboarding must
                // never run over it.
                setIsFirstLaunch(false);
                let parsed: unknown;
                try {
                    parsed = JSON.parse(savedData);
                } catch {
                    await preserveRawData(savedData);
                    applyData(null);
                    setIssue('corrupted');
                    return;
                }
                const result = validatePersistedData(parsed);
                if (!result.ok) {
                    await preserveRawData(savedData);
                    applyData(null);
                    setIssue(result.reason === 'unsupported-version' ? 'unsupported-version' : 'corrupted');
                    return;
                }

                const data = result.data;
                const todayKey = getTodayEffectiveDateKey();
                const anomaly = detectClockAnomaly({
                    todayKey,
                    startDate: data.startDate,
                    lastSeenDateKey: data.lastSeenDateKey,
                });
                applyData(data);
                setIssue(null);
                if (anomaly) {
                    setWarning(CLOCK_WARNING, 'other');
                } else if (result.droppedEntries > 0) {
                    await preserveRawData(savedData);
                    setWarning(
                        'অগ্রগতির কিছু অংশ পড়া যায়নি, বাকিটা ঠিক আছে। মূল তথ্য আলাদা করে রাখা হয়েছে। গাইড পর্দা থেকে ব্যাকআপ নিয়ে রাখুন।',
                        'other'
                    );
                }

                // Write back only when something actually changed (migration,
                // dropped entries, or a newer last-seen date). On a backward
                // clock, lastSeen stays at the furthest date ever seen.
                const furthestSeen =
                    data.lastSeenDateKey && data.lastSeenDateKey > todayKey
                        ? data.lastSeenDateKey
                        : todayKey;
                if (result.migrated || result.droppedEntries > 0 || furthestSeen !== data.lastSeenDateKey) {
                    const updated: PersistedProgress = {
                        ...data,
                        lastSeenDateKey: furthestSeen,
                        lastSeenTimestamp: Math.max(data.lastSeenTimestamp || 0, Date.now()),
                    };
                    applyData(updated);
                    await persistData(updated);
                }
                return;
            }

            if (firstLaunchValue === null) {
                // Genuine first launch: onboarding will create the start date.
                setIsFirstLaunch(true);
                applyData(null);
                setIssue(null);
                return;
            }

            // Onboarding was completed before but no progress exists (e.g. data
            // cleared). Reading succeeded, so initializing is safe here.
            setIsFirstLaunch(false);
            const data = freshData(new Date());
            applyData(data);
            setIssue(null);
            await persistData(data);
        } catch (error) {
            // A read failure must never be mistaken for a first launch:
            // onboarding would write over the existing progress.
            logError('Failed to load progress:', error);
            setIsFirstLaunch(false);
            applyData(null);
            setIssue('read-error');
        } finally {
            setIsLoading(false);
        }
    }, [applyData, persistData, preserveRawData, setIssue, setWarning]);

    useEffect(() => {
        loadProgress();
    }, [loadProgress]);

    const retryLoad = useCallback(async () => {
        await loadProgress();
    }, [loadProgress]);

    const completeOnboarding = useCallback(async () => {
        // Never write over existing progress, whatever state we are in.
        if (dataRef.current) {
            setIsFirstLaunch(false);
            return;
        }
        if (dataIssueRef.current) {
            // Unusable data exists; leave it untouched for recovery.
            setIsFirstLaunch(false);
            return;
        }
        try {
            const existing = await AsyncStorage.getItem(STORAGE_KEY);
            if (existing !== null) {
                // Progress appeared (or was there all along): adopt, don't overwrite.
                await loadProgress();
                setIsFirstLaunch(false);
                return;
            }
        } catch (error) {
            logError('Failed to check existing progress before onboarding:', error);
            setIsFirstLaunch(false);
            setIssue('read-error');
            return;
        }

        const data = freshData(new Date());
        const saved = await persistData(data);
        applyData(data);
        setIsFirstLaunch(false);
        if (saved) {
            try {
                await AsyncStorage.setItem(FIRST_LAUNCH_KEY, 'false');
            } catch (error) {
                logError('Failed to save first-launch flag:', error);
                setWarning(WRITE_WARNING, 'write');
            }
        }
    }, [applyData, loadProgress, persistData, setIssue, setWarning]);

    const completeTask = useCallback(
        async (slot: TimeSlot) => {
            if (dataIssueRef.current) {
                // Writing now could destroy recoverable data.
                setWarning(
                    dataIssueRef.current === 'read-error' ? READ_ERROR_WARNING : CORRUPTED_WARNING,
                    'other'
                );
                return;
            }
            let current = dataRef.current;
            if (!current) {
                current = freshData(new Date());
            }

            const todayKey = getTodayEffectiveDateKey();
            // Backward-clock guard: never write into a date before the
            // furthest date already seen.
            const slotKey = getEffectiveDateKey(slot);
            const dateKey =
                current.lastSeenDateKey && current.lastSeenDateKey > slotKey
                    ? current.lastSeenDateKey
                    : slotKey;
            const furthestSeen =
                current.lastSeenDateKey && current.lastSeenDateKey > todayKey
                    ? current.lastSeenDateKey
                    : todayKey;

            const updatedProgress: Record<string, DailyProgress> = {
                ...current.dailyProgress,
                [dateKey]: {
                    ...(current.dailyProgress[dateKey] || {
                        morning: false,
                        noon: false,
                        night: false,
                    }),
                    [slot]: true,
                },
            };

            const elapsed = guardedElapsedDays(current.startDate, todayKey, current.lastSeenDateKey);
            const journeyDone = isJourneyCompleteForProgress(
                current.startDate,
                updatedProgress,
                elapsed,
                furthestSeen,
                current.journeyCompletedAt
            );

            const updated: PersistedProgress = {
                ...current,
                dailyProgress: updatedProgress,
                lastSeenDateKey: furthestSeen,
                lastSeenTimestamp: Math.max(current.lastSeenTimestamp || 0, Date.now()),
                journeyCompletedAt:
                    current.journeyCompletedAt || (journeyDone ? Date.now() : undefined),
            };
            applyData(updated);
            await persistData(updated);
        },
        [applyData, persistData, setWarning]
    );

    const getProgressForDate = useCallback(
        (date: string): DailyProgress | null => dailyProgress[date] || null,
        [dailyProgress]
    );

    const exportBackupText = useCallback((): string | null => {
        if (!dataRef.current) return null;
        return createBackupText(dataRef.current);
    }, []);

    const previewBackupText = useCallback((text: string): ImportBackupResult => {
        const result = parseBackupText(text);
        return result.ok
            ? { ok: true, summary: result.summary }
            : { ok: false, error: result.error };
    }, []);

    const importBackupText = useCallback(
        async (text: string): Promise<ImportBackupResult> => {
            const result = parseBackupText(text);
            if (!result.ok) return { ok: false, error: result.error };

            // Archive whatever is currently stored before replacing it, so a
            // mistaken import can still be undone by hand.
            try {
                const existingRaw = await AsyncStorage.getItem(STORAGE_KEY);
                if (existingRaw !== null) {
                    await AsyncStorage.setItem(
                        PRE_IMPORT_BACKUP_KEY,
                        JSON.stringify({ archivedAt: Date.now(), raw: existingRaw })
                    );
                }
            } catch (error) {
                logError('Failed to archive progress before import:', error);
                return {
                    ok: false,
                    error: 'আগের তথ্য আলাদা করে রাখা যায়নি, তাই ব্যাকআপ বসানো হয়নি। আবার চেষ্টা করুন।',
                };
            }

            const todayKey = getTodayEffectiveDateKey();
            const imported: PersistedProgress = {
                ...result.data,
                lastSeenDateKey: todayKey,
                lastSeenTimestamp: Date.now(),
            };
            const saved = await persistData(imported);
            if (!saved) {
                return { ok: false, error: WRITE_WARNING };
            }
            applyData(imported);
            setIssue(null);
            setWarning(null, null);
            setIsFirstLaunch(false);
            try {
                await AsyncStorage.setItem(FIRST_LAUNCH_KEY, 'false');
            } catch {
                // Progress itself is saved; the flag will be re-derived from it.
            }
            return { ok: true, summary: result.summary };
        },
        [applyData, persistData, setIssue, setWarning]
    );

    const exportCorruptedData = useCallback(async (): Promise<string | null> => {
        try {
            return await AsyncStorage.getItem(CORRUPTED_BACKUP_KEY);
        } catch (error) {
            logError('Failed to read preserved corrupted progress:', error);
            return null;
        }
    }, []);

    const resetAfterDataIssue = useCallback(async (): Promise<boolean> => {
        if (!dataIssueRef.current) return false;
        // The unusable raw data stays preserved under its backup key.
        const data = freshData(new Date());
        const saved = await persistData(data);
        if (!saved) return false;
        applyData(data);
        setIssue(null);
        setWarning(null, null);
        setIsFirstLaunch(false);
        try {
            await AsyncStorage.setItem(FIRST_LAUNCH_KEY, 'false');
        } catch {
            // Progress itself is saved; the flag will be re-derived from it.
        }
        return true;
    }, [applyData, persistData, setIssue, setWarning]);

    const startNewJourney = useCallback(async (): Promise<boolean> => {
        const current = dataRef.current;
        if (!current) return false;
        const todayKey = getTodayEffectiveDateKey();
        const elapsed = guardedElapsedDays(current.startDate, todayKey, current.lastSeenDateKey);
        const furthestSeen =
            current.lastSeenDateKey && current.lastSeenDateKey > todayKey
                ? current.lastSeenDateKey
                : todayKey;
        if (
            !isJourneyCompleteForProgress(
                current.startDate,
                current.dailyProgress,
                elapsed,
                furthestSeen,
                current.journeyCompletedAt
            )
        ) {
            return false;
        }
        // Archive the finished journey before starting fresh.
        try {
            const existingRaw = await AsyncStorage.getItem(ARCHIVED_JOURNEYS_KEY);
            const archived: unknown[] = existingRaw ? JSON.parse(existingRaw) : [];
            const list = Array.isArray(archived) ? archived : [];
            list.push({ archivedAt: Date.now(), data: current });
            await AsyncStorage.setItem(
                ARCHIVED_JOURNEYS_KEY,
                JSON.stringify(list.slice(-5))
            );
        } catch (error) {
            logError('Failed to archive finished journey:', error);
            setWarning(
                'শেষ যাত্রাটা আলাদা করে রাখা যায়নি, তাই নতুন যাত্রা শুরু হয়নি। আগে ব্যাকআপ নিয়ে আবার চেষ্টা করুন।',
                'other'
            );
            return false;
        }
        const data = freshData(new Date());
        const saved = await persistData(data);
        if (!saved) return false;
        applyData(data);
        setWarning(null, null);
        return true;
    }, [applyData, persistData, setWarning]);

    // Derived values
    const todayKey = getTodayEffectiveDateKey();
    const lastSeenDateKey = dataRef.current?.lastSeenDateKey;
    const totalElapsedDays = useMemo(
        () => (startDate ? guardedElapsedDays(startDate, todayKey, lastSeenDateKey) : 1),
        [startDate, todayKey, lastSeenDateKey]
    );

    const journeyComplete = useMemo(
        () =>
            isJourneyCompleteForProgress(
                startDate,
                dailyProgress,
                totalElapsedDays,
                lastSeenDateKey && lastSeenDateKey > todayKey ? lastSeenDateKey : todayKey,
                dataRef.current?.journeyCompletedAt
            ),
        [startDate, dailyProgress, totalElapsedDays, todayKey, lastSeenDateKey]
    );

    const currentDayInCycle = useMemo(() => {
        if (journeyComplete) return 41;
        return ((totalElapsedDays - 1) % 41) + 1;
    }, [journeyComplete, totalElapsedDays]);

    const currentCycle = useMemo(() => {
        if (journeyComplete) return 9;
        return Math.floor((totalElapsedDays - 1) / 41) + 1;
    }, [journeyComplete, totalElapsedDays]);

    const trueStreak = useMemo(
        () => calculateTrueStreak(dailyProgress, startDate, firstDayRequiredMask, new Date()),
        [dailyProgress, startDate, firstDayRequiredMask]
    );

    const isTodayComplete = isDayComplete(
        dailyProgress[todayKey],
        requiredMaskForDate(todayKey, startDate, firstDayRequiredMask)
    );

    const value: ProgressContextType = useMemo(
        () => ({
            startDate,
            dailyProgress,
            completeTask,
            getProgressForDate,
            totalElapsedDays,
            currentDayInCycle,
            currentCycle,
            trueStreak,
            isTodayComplete,
            isLoading,
            isFirstLaunch,
            completeOnboarding,
            firstDayRequiredMask,
            journeyComplete,
            storageWarning,
            clearStorageWarning,
            dataIssue,
            retryLoad,
            exportBackupText,
            previewBackupText,
            importBackupText,
            exportCorruptedData,
            resetAfterDataIssue,
            startNewJourney,
        }),
        [
            startDate,
            dailyProgress,
            completeTask,
            getProgressForDate,
            totalElapsedDays,
            currentDayInCycle,
            currentCycle,
            trueStreak,
            isTodayComplete,
            isLoading,
            isFirstLaunch,
            completeOnboarding,
            firstDayRequiredMask,
            journeyComplete,
            storageWarning,
            clearStorageWarning,
            dataIssue,
            retryLoad,
            exportBackupText,
            previewBackupText,
            importBackupText,
            exportCorruptedData,
            resetAfterDataIssue,
            startNewJourney,
        ]
    );

    return <ProgressContext.Provider value={value}>{children}</ProgressContext.Provider>;
}

export function useProgress(): ProgressContextType {
    const context = useContext(ProgressContext);
    if (context === undefined) {
        throw new Error('useProgress must be used within a ProgressProvider');
    }
    return context;
}
