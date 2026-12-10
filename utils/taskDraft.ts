/**
 * Task Draft — অর্ধেক সেশনের খসড়া সংরক্ষণ
 *
 * লেখার পর্দায় সম্পন্ন বার সংখ্যা ও চলতি লেখা AsyncStorage-এ রাখা হয়,
 * যাতে পেছনে যাওয়া, ফোন কল বা অ্যাপ বন্ধ হলেও একই দিনের একই বেলায়
 * ফিরে এসে সেখান থেকেই চালিয়ে যাওয়া যায়।
 *
 * খসড়া শুধু তখনই ব্যবহার হয় যখন তারিখ (কার্যকর দিন, ভোর ৫টার সীমানা)
 * ও বেলা দুটোই মেলে। দিন/বেলা বদলে গেলে পুরনো খসড়া মুছে ফেলা হয়।
 * সেশন সম্পন্ন হলে পর্দা নিজে clearTaskDraft() ডাকে।
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { TimeSlot } from '../types';

export const TASK_DRAFT_STORAGE_KEY = '@smoke_free_path_task_draft';

export interface TaskDraft {
  version: 1;
  /** কার্যকর দিনের তারিখ (YYYY-MM-DD), getTodayEffectiveDateKey() থেকে */
  dateKey: string;
  slot: TimeSlot;
  /** কোন ভাষায় লেখা হচ্ছিল — ভাষা বদলালে চলতি লেখা ফেরানো হয় না */
  language: string;
  completedCount: number;
  inputText: string;
  updatedAt: number;
}

export interface TaskDraftExpectation {
  dateKey: string;
  slot: TimeSlot;
  /** এই বেলার মোট বার (৩/৬/৯) — এর সমান বা বেশি হলে খসড়া অবৈধ */
  targetCount: number;
}

const VALID_SLOTS: TimeSlot[] = ['morning', 'noon', 'night'];

/** খসড়ার লেখার সর্বোচ্চ দৈর্ঘ্য — এর বেশি হলে নষ্ট/ভুয়া তথ্য ধরে বাদ */
const MAX_DRAFT_INPUT_LENGTH = 2000;

/**
 * সংরক্ষিত কাঁচা লেখা যাচাই করে খসড়া বের করে।
 * তারিখ/বেলা না মিললে, আকার ভুল হলে বা বার সংখ্যা সীমার বাইরে হলে null।
 */
export const parseTaskDraft = (
  raw: string | null,
  expected: TaskDraftExpectation,
): TaskDraft | null => {
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const draft = parsed as Partial<TaskDraft>;

  if (draft.version !== 1) return null;
  if (typeof draft.dateKey !== 'string' || draft.dateKey !== expected.dateKey) return null;
  if (!draft.slot || !VALID_SLOTS.includes(draft.slot) || draft.slot !== expected.slot) {
    return null;
  }
  if (typeof draft.language !== 'string') return null;
  if (
    typeof draft.completedCount !== 'number' ||
    !Number.isInteger(draft.completedCount) ||
    draft.completedCount < 0 ||
    draft.completedCount >= expected.targetCount
  ) {
    return null;
  }
  if (typeof draft.inputText !== 'string' || draft.inputText.length > MAX_DRAFT_INPUT_LENGTH) {
    return null;
  }
  if (typeof draft.updatedAt !== 'number') return null;

  // একদম খালি খসড়া ফেরানোর মানে নেই
  if (draft.completedCount === 0 && draft.inputText.length === 0) return null;

  return draft as TaskDraft;
};

/** খসড়া সংরক্ষণ করে। ব্যর্থ হলে নীরবে এড়িয়ে যায় — লেখা আটকায় না। */
export const saveTaskDraft = async (draft: TaskDraft): Promise<void> => {
  try {
    await AsyncStorage.setItem(TASK_DRAFT_STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // সংরক্ষণ ব্যর্থ হলে পর্দার লেখা যেমন আছে তেমনই থাকে
  }
};

/**
 * মিলে যাওয়া খসড়া ফেরত দেয়। পুরনো দিন/বেলার বা নষ্ট খসড়া পেলে
 * মুছে ফেলে null দেয়, যাতে ভুল খসড়া পরে আবার না ওঠে।
 */
export const loadTaskDraft = async (
  expected: TaskDraftExpectation,
): Promise<TaskDraft | null> => {
  let raw: string | null = null;
  try {
    raw = await AsyncStorage.getItem(TASK_DRAFT_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  const draft = parseTaskDraft(raw, expected);
  if (!draft) {
    await clearTaskDraft();
    return null;
  }
  return draft;
};

/** খসড়া মুছে ফেলে (সেশন সম্পন্ন হলে বা খসড়া অবৈধ হলে)। */
export const clearTaskDraft = async (): Promise<void> => {
  try {
    await AsyncStorage.removeItem(TASK_DRAFT_STORAGE_KEY);
  } catch {
    // মোছা ব্যর্থ হলেও তারিখ/বেলা যাচাই পুরনো খসড়া আটকে দেবে
  }
};
