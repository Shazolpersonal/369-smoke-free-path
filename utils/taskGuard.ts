/**
 * Task Guard — লেখার পর্দার পাহারা
 *
 * দুটি কাজ, লেখা মেলানোর মূল যুক্তি (textValidator) না ছুঁয়ে:
 * ১) বেলার যাচাই: স্লটের নাম ঠিক কিনা, বেলা এখন খোলা কিনা,
 *    আজকের এই বেলা ইতিমধ্যে সম্পন্ন কিনা।
 * ২) একবারে বড় লেখা বসানো (কপি-পেস্ট/ভয়েসে পুরো বাক্য) আটকানো,
 *    স্বাভাবিক টাইপিং ও শব্দ-পরামর্শে চাপ দেওয়া না আটকে।
 */

import { TimeSlot } from '../types';
import { splitIntoGraphemes } from './textValidator';

const VALID_SLOTS: TimeSlot[] = ['morning', 'noon', 'night'];

/** স্লটের নাম ঠিক তিনটির একটি কিনা — ভুল নামে পর্দা ভাঙবে না */
export const isValidTimeSlot = (value: unknown): value is TimeSlot =>
  typeof value === 'string' && (VALID_SLOTS as string[]).includes(value);

export type TaskBlockReason =
  | 'invalid-slot'
  | 'completed'
  | 'upcoming'
  | 'passed'
  | 'rest';

export type TaskAccess =
  | { allowed: true; slot: TimeSlot }
  | {
      allowed: false;
      reason: TaskBlockReason;
      /** ভুল নাম হলে null */
      slot: TimeSlot | null;
      currentSlot: TimeSlot | null;
    };

// কার্যকর দিনের ভেতরে বেলার ক্রম (ভোর ৫টার সীমানা অনুযায়ী)
const SLOT_ORDER: Record<TimeSlot, number> = {
  morning: 0,
  noon: 1,
  night: 2,
};

/**
 * লেখার পর্দায় ঢোকা/জমা দেওয়া যাবে কিনা।
 *
 * @param slotParam - রুট থেকে আসা স্লটের নাম (যেকোনো কিছু হতে পারে)
 * @param currentSlot - এখন খোলা বেলা, বিশ্রামের সময় হলে null
 *                      (utils/timeSlotManager-এর getCurrentSlot() থেকে)
 * @param completedToday - আজকের এই বেলা ইতিমধ্যে সম্পন্ন কিনা
 */
export const getTaskAccess = (
  slotParam: unknown,
  options: { currentSlot: TimeSlot | null; completedToday: boolean },
): TaskAccess => {
  const { currentSlot, completedToday } = options;

  if (!isValidTimeSlot(slotParam)) {
    return { allowed: false, reason: 'invalid-slot', slot: null, currentSlot };
  }
  const slot = slotParam;

  if (completedToday) {
    return { allowed: false, reason: 'completed', slot, currentSlot };
  }

  if (currentSlot === slot) {
    return { allowed: true, slot };
  }

  if (currentSlot === null) {
    // বিশ্রামের সময় (ভোর ৫টা–সকাল ৮টা): পরের বেলা সকাল
    return {
      allowed: false,
      reason: slot === 'morning' ? 'upcoming' : 'rest',
      slot,
      currentSlot,
    };
  }

  return {
    allowed: false,
    reason: SLOT_ORDER[slot] > SLOT_ORDER[currentSlot] ? 'upcoming' : 'passed',
    slot,
    currentSlot,
  };
};

/**
 * একবারের পরিবর্তনে সর্বোচ্চ কত অক্ষরগুচ্ছ বসানো যাবে।
 * স্বাভাবিক টাইপিংয়ে একবারে ১টি, কীবোর্ডের শব্দ-পরামর্শে চাপ দিলে
 * একটি শব্দ (সাধারণত ১২-র কম) — দুটোই চলবে। পুরো বাক্য পেস্ট বা
 * ভয়েসে একবারে বসালে এর বেশি হবে, তা প্রত্যাখ্যান করা হবে।
 */
export const MAX_BULK_INSERT_GRAPHEMES = 12;

/**
 * আগের লেখা থেকে নতুন লেখায় একবারে কত অক্ষরগুচ্ছ ঢুকেছে।
 * শুরু ও শেষের মিলে যাওয়া অংশ বাদ দিয়ে মাঝের ঢোকানো অংশ গোনে,
 * তাই মাঝখানে পেস্ট বা সব মুছে বড় লেখা বসালেও ধরা পড়ে।
 * কার-চিহ্ন আগের অক্ষরের সঙ্গে মিশে গেলে তা ১টি গুচ্ছ হিসেবেই গোনা হয়।
 */
export const countInsertedGraphemes = (previous: string, next: string): number => {
  if (next.length <= previous.length && previous.startsWith(next)) return 0;

  const prevGraphemes = splitIntoGraphemes(previous);
  const nextGraphemes = splitIntoGraphemes(next);

  let start = 0;
  while (
    start < prevGraphemes.length &&
    start < nextGraphemes.length &&
    prevGraphemes[start] === nextGraphemes[start]
  ) {
    start++;
  }

  let prevEnd = prevGraphemes.length - 1;
  let nextEnd = nextGraphemes.length - 1;
  while (
    prevEnd >= start &&
    nextEnd >= start &&
    prevGraphemes[prevEnd] === nextGraphemes[nextEnd]
  ) {
    prevEnd--;
    nextEnd--;
  }

  return Math.max(0, nextEnd - start + 1);
};

/** একবারে বড় লেখা বসানো হয়েছে কিনা (পেস্ট/ভয়েসের পুরো বাক্য) */
export const isBulkInsert = (
  previous: string,
  next: string,
  limit: number = MAX_BULK_INSERT_GRAPHEMES,
): boolean => countInsertedGraphemes(previous, next) > limit;
