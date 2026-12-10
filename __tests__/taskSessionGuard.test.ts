/**
 * লেখার পর্দার পাহারা ও খসড়া — নতুন টেস্ট
 *
 * ঢাকা হয়েছে:
 * ১) বেলার যাচাই (getTaskAccess): খোলা/বন্ধ/সম্পন্ন/ভুল স্লট নাম
 * ২) অর্ধেক সেশনের খসড়া (taskDraft): সংরক্ষণ, ফেরানো, পুরনো দিন/বেলা বাদ, মোছা
 * ৩) একবারে বড় লেখা বসানো আটকানো (isBulkInsert): টাইপিং চলবে, পেস্ট আটকাবে
 * ৪) বাকি অংশের রঙের contrast অন্তত ৪.৫:১
 *
 * লেখা মেলানোর মূল যুক্তি (textValidator) এই টেস্টে ছোঁয়া হয়নি।
 */

import * as fs from 'fs';
import * as path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getTaskAccess,
  isValidTimeSlot,
  countInsertedGraphemes,
  isBulkInsert,
  MAX_BULK_INSERT_GRAPHEMES,
} from '../utils/taskGuard';
import {
  parseTaskDraft,
  saveTaskDraft,
  loadTaskDraft,
  clearTaskDraft,
  TASK_DRAFT_STORAGE_KEY,
  TaskDraft,
} from '../utils/taskDraft';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// ---------------------------------------------------------------------------
// ১) বেলার যাচাই
// ---------------------------------------------------------------------------
describe('getTaskAccess — বেলার যাচাই', () => {
  it('চলতি বেলা ও অসম্পন্ন হলে ঢোকা যাবে', () => {
    expect(
      getTaskAccess('morning', { currentSlot: 'morning', completedToday: false }),
    ).toEqual({ allowed: true, slot: 'morning' });
    expect(
      getTaskAccess('night', { currentSlot: 'night', completedToday: false }).allowed,
    ).toBe(true);
  });

  it('আজকের বেলা সম্পন্ন হলে আবার ঢোকা/জমা যাবে না', () => {
    const access = getTaskAccess('morning', {
      currentSlot: 'morning',
      completedToday: true,
    });
    expect(access.allowed).toBe(false);
    if (!access.allowed) expect(access.reason).toBe('completed');
  });

  it('পুরনো নোটিফিকেশন থেকে বন্ধ বেলায় এলে আটকাবে (রাতে সকালের কাজ নয়)', () => {
    const access = getTaskAccess('morning', {
      currentSlot: 'night',
      completedToday: false,
    });
    expect(access.allowed).toBe(false);
    if (!access.allowed) expect(access.reason).toBe('passed');
  });

  it('বেলা শুরু হওয়ার আগে এলে upcoming', () => {
    const access = getTaskAccess('noon', {
      currentSlot: 'morning',
      completedToday: false,
    });
    expect(access.allowed).toBe(false);
    if (!access.allowed) expect(access.reason).toBe('upcoming');
  });

  it('বিশ্রামের সময় (ভোর ৫টা–সকাল ৮টা) কোনো বেলাই খোলা নয়', () => {
    for (const slot of ['morning', 'noon', 'night'] as const) {
      expect(
        getTaskAccess(slot, { currentSlot: null, completedToday: false }).allowed,
      ).toBe(false);
    }
    const morning = getTaskAccess('morning', {
      currentSlot: null,
      completedToday: false,
    });
    if (!morning.allowed) expect(morning.reason).toBe('upcoming');
  });

  it('ভুল স্লট নামে ভাঙবে না — invalid-slot', () => {
    for (const bad of ['evening', '', 'MORNING', undefined, null, 42, {}]) {
      const access = getTaskAccess(bad, {
        currentSlot: 'morning',
        completedToday: false,
      });
      expect(access.allowed).toBe(false);
      if (!access.allowed) {
        expect(access.reason).toBe('invalid-slot');
        expect(access.slot).toBeNull();
      }
    }
  });

  it('isValidTimeSlot শুধু তিনটি নামই মানে', () => {
    expect(isValidTimeSlot('morning')).toBe(true);
    expect(isValidTimeSlot('noon')).toBe(true);
    expect(isValidTimeSlot('night')).toBe(true);
    expect(isValidTimeSlot('afternoon')).toBe(false);
    expect(isValidTimeSlot(undefined)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// ২) অর্ধেক সেশনের খসড়া
// ---------------------------------------------------------------------------
const expected = { dateKey: '2026-12-11', slot: 'night' as const, targetCount: 9 };
const goodDraft: TaskDraft = {
  version: 1,
  dateKey: '2026-12-11',
  slot: 'night',
  language: 'bn',
  completedCount: 8,
  inputText: 'আলহামদুলিল্লাহ, আমি',
  updatedAt: 1234567890,
};

describe('parseTaskDraft — খসড়া যাচাই', () => {
  it('ঠিক খসড়া ফেরত দেয়', () => {
    expect(parseTaskDraft(JSON.stringify(goodDraft), expected)).toEqual(goodDraft);
  });

  it('দিন বদলে গেলে পুরনো খসড়া ব্যবহার হয় না', () => {
    const old = { ...goodDraft, dateKey: '2026-12-10' };
    expect(parseTaskDraft(JSON.stringify(old), expected)).toBeNull();
  });

  it('বেলা বদলে গেলে পুরনো খসড়া ব্যবহার হয় না', () => {
    const other = { ...goodDraft, slot: 'morning' as const };
    expect(parseTaskDraft(JSON.stringify(other), expected)).toBeNull();
  });

  it('বার সংখ্যা মোটের সমান/বেশি বা ঋণাত্মক হলে বাদ', () => {
    for (const completedCount of [9, 10, -1, 2.5]) {
      const bad = { ...goodDraft, completedCount };
      expect(parseTaskDraft(JSON.stringify(bad), expected)).toBeNull();
    }
  });

  it('নষ্ট JSON / ভুল আকারে ভাঙবে না, null দেবে', () => {
    expect(parseTaskDraft('{ভাঙা', expected)).toBeNull();
    expect(parseTaskDraft(null, expected)).toBeNull();
    expect(parseTaskDraft('"শুধু লেখা"', expected)).toBeNull();
    expect(parseTaskDraft(JSON.stringify({ version: 2 }), expected)).toBeNull();
    expect(
      parseTaskDraft(JSON.stringify({ ...goodDraft, inputText: 42 }), expected),
    ).toBeNull();
  });

  it('একদম খালি খসড়া ফেরানো হয় না', () => {
    const empty = { ...goodDraft, completedCount: 0, inputText: '' };
    expect(parseTaskDraft(JSON.stringify(empty), expected)).toBeNull();
  });

  it('শুধু চলতি লেখা থাকলেও (০ বার) খসড়া ফেরে', () => {
    const onlyText = { ...goodDraft, completedCount: 0 };
    expect(parseTaskDraft(JSON.stringify(onlyText), expected)).toEqual(onlyText);
  });
});

describe('খসড়া সংরক্ষণ — AsyncStorage', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('সংরক্ষণ করে একই দিন/বেলায় ফেরত পাওয়া যায়', async () => {
    await saveTaskDraft(goodDraft);
    await expect(loadTaskDraft(expected)).resolves.toEqual(goodDraft);
  });

  it('পরের দিন ফিরলে পুরনো খসড়া মুছে যায়', async () => {
    await saveTaskDraft(goodDraft);
    await expect(
      loadTaskDraft({ ...expected, dateKey: '2026-12-12' }),
    ).resolves.toBeNull();
    await expect(AsyncStorage.getItem(TASK_DRAFT_STORAGE_KEY)).resolves.toBeNull();
  });

  it('অন্য বেলায় ফিরলে খসড়া মুছে যায়', async () => {
    await saveTaskDraft(goodDraft);
    await expect(
      loadTaskDraft({ dateKey: '2026-12-11', slot: 'morning', targetCount: 3 }),
    ).resolves.toBeNull();
    await expect(AsyncStorage.getItem(TASK_DRAFT_STORAGE_KEY)).resolves.toBeNull();
  });

  it('সেশন শেষে clearTaskDraft খসড়া মুছে ফেলে', async () => {
    await saveTaskDraft(goodDraft);
    await clearTaskDraft();
    await expect(loadTaskDraft(expected)).resolves.toBeNull();
  });

  it('খসড়া না থাকলে null, ভাঙে না', async () => {
    await expect(loadTaskDraft(expected)).resolves.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// ৩) একবারে বড় লেখা বসানো আটকানো
// ---------------------------------------------------------------------------
describe('isBulkInsert — পেস্ট আটকানো, টাইপিং নয়', () => {
  it('স্বাভাবিক টাইপিং (একবারে একটি অক্ষরগুচ্ছ) চলবে', () => {
    expect(isBulkInsert('', 'আ')).toBe(false);
    expect(isBulkInsert('আম', 'আমি')).toBe(false); // কার-চিহ্ন মিশে একটি গুচ্ছ
    expect(isBulkInsert('আমি ধূ', 'আমি ধূম')).toBe(false);
    expect(isBulkInsert('hello', 'hello!')).toBe(false);
  });

  it('কীবোর্ডের শব্দ-পরামর্শে চাপ দিলে (একটি শব্দ) চলবে', () => {
    expect(isBulkInsert('আমি ', 'আমি ধূমপান')).toBe(false);
    expect(isBulkInsert('আমি ধূ', 'আমি ধূমপান')).toBe(false);
  });

  it('পুরো বাক্য পেস্ট করলে আটকাবে', () => {
    const sentence = 'আমি ধূমপান করি না কারণ এটি আমার স্বাস্থ্যের জন্য ক্ষতিকর';
    expect(isBulkInsert('', sentence)).toBe(true);
    expect(isBulkInsert('আমি ', sentence)).toBe(true);
  });

  it('সব মুছে বড় লেখা বসালেও আটকাবে', () => {
    const sentence = 'আলহামদুলিল্লাহ, আমি ধূমপান ত্যাগ করে আল্লাহর রহমতের অধিকারী হয়েছি';
    expect(isBulkInsert('আমি', sentence)).toBe(true);
  });

  it('মোছা সবসময় চলবে', () => {
    expect(isBulkInsert('আমি ধূমপান করি না', 'আমি')).toBe(false);
    expect(isBulkInsert('আমি', '')).toBe(false);
    expect(countInsertedGraphemes('আমি ধূমপান', 'আমি ধূম')).toBe(0);
  });

  it('সীমা পর্যন্ত একবারে বসানো চলবে, তার বেশি নয় (জানা সীমা)', () => {
    const atLimit = 'ক'.repeat(MAX_BULK_INSERT_GRAPHEMES);
    const overLimit = 'ক'.repeat(MAX_BULK_INSERT_GRAPHEMES + 1);
    expect(isBulkInsert('', atLimit)).toBe(false);
    expect(isBulkInsert('', overLimit)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// ৪) বাকি অংশের রঙের contrast
// ---------------------------------------------------------------------------
function luminance(r: number, g: number, b: number): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrastWhiteAlphaOn(alpha: number, bgHex: string): number {
  const bg = [1, 3, 5].map((i) => parseInt(bgHex.slice(i, i + 2), 16));
  const fg = bg.map((v) => Math.round(255 * alpha + v * (1 - alpha)));
  const lFg = luminance(fg[0], fg[1], fg[2]);
  const lBg = luminance(bg[0], bg[1], bg[2]);
  return (Math.max(lFg, lBg) + 0.05) / (Math.min(lFg, lBg) + 0.05);
}

describe('লেখার পর্দার রঙের contrast', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'app', 'task', '[slot].tsx'),
    'utf8',
  );

  it('বাকি অংশের (remainingText) contrast গাঢ় কার্ডে অন্তত ৪.৫:১', () => {
    const match = source.match(
      /remainingText:\s*\{[^}]*color:\s*"rgba\(255,255,255,([\d.]+)\)"/,
    );
    expect(match).not.toBeNull();
    const alpha = parseFloat(match![1]);
    // কার্ডের পটভূমি COLORS.darkCard = #0F172A
    expect(contrastWhiteAlphaOn(alpha, '#0F172A')).toBeGreaterThanOrEqual(4.5);
  });

  it('placeholder-এর contrast ইনপুটের পটভূমিতে অন্তত ৪.৫:১', () => {
    const match = source.match(/placeholderTextColor="rgba\(255,255,255,([\d.]+)\)"/);
    expect(match).not.toBeNull();
    const alpha = parseFloat(match![1]);
    // ইনপুটের পটভূমি COLORS.darkInput = #1E293B
    expect(contrastWhiteAlphaOn(alpha, '#1E293B')).toBeGreaterThanOrEqual(4.5);
  });
});
