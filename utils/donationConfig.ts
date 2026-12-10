import AsyncStorage from '@react-native-async-storage/async-storage';

// ======================================================================
// Donation / Sadaqah System — gentle, optional, pressure-free
// ======================================================================
// This app is part of the paid "ধোঁয়া-মুক্ত পথ" package, so no copy here
// (or in i18n) may claim the app is free. Sadaqah is completely
// voluntary: giving or not giving changes nothing in the app.
// Invitations are rare by design:
//   - Home banner: never in the first 7 days; dismissing it hides it
//     for at least 30 days.
//   - Completion prompt: only when a milestone of completed days is
//     reached, once per milestone — never daily.
//   - Guide card: always available, never pushed.
// ======================================================================

/**
 * Payment methods shown in the shared DonationSheet.
 * Values are settled — do not change them here.
 */
export const PAYMENT_METHODS = [
    {
        id: 'bkash',
        label: 'bKash',
        labelBn: 'বিকাশ',
        number: '01977-752579',
        type: 'Personal',
        typeBn: 'পার্সোনাল',
        emoji: '💜',
    },
    {
        id: 'nagad',
        label: 'Nagad',
        labelBn: 'নগদ',
        number: '01977-752579',
        type: 'Personal',
        typeBn: 'পার্সোনাল',
        emoji: '🧡',
    },
];

/**
 * Rotating messages shown on the home screen DonationBanner.
 * A different message appears each day (based on totalElapsedDays % length).
 * Every message must stay truthful and pressure-free: no claim that the
 * app is free (it is part of the package), no urgency, no guilt.
 */
export const DONATION_BANNER_MESSAGES_EN = [
    'This app is part of the Smoke-Free Path package. If it helps you, a voluntary Sadaqah can help it reach more people.',
    'Sadaqah is entirely your choice. Whether you give or not, every feature of this app stays the same for you.',
    'No ads and no tracking in this app. If you wish, a small Sadaqah helps carry this work to more hearts.',
    'Every Sadaqah, however small, is a gift you choose freely. There is no obligation at all.',
    'May Allah bless your journey. If you would like to support this work, you are welcome to — only if you wish.',
];

export const DONATION_BANNER_MESSAGES_BN = [
    'এই অ্যাপটি ধোঁয়া-মুক্ত পথ প্যাকেজের অংশ। এটি আপনার উপকারে এলে, স্বেচ্ছায় দেওয়া সাদাকাহ আরও মানুষের কাছে পৌঁছাতে সাহায্য করতে পারে।',
    'সাদাকাহ সম্পূর্ণ আপনার ইচ্ছা। আপনি দিলেও, না দিলেও — এই অ্যাপের সব সুবিধা আপনার জন্য একই থাকবে।',
    'এই অ্যাপে কোনো বিজ্ঞাপন নেই, কোনো ট্র্যাকিং নেই। আপনি চাইলে ছোট একটি সাদাকাহ এই কাজ আরও মানুষের কাছে পৌঁছাতে সাহায্য করবে।',
    'প্রতিটি সাদাকাহ, যত ছোটই হোক, আপনার নিজের ইচ্ছায় দেওয়া উপহার। এতে কোনো বাধ্যবাধকতা নেই।',
    'আল্লাহ আপনার পথচলা বরকতময় করুন। আপনি চাইলে এই কাজে সহযোগিতা করতে পারেন — শুধু আপনার ইচ্ছা হলেই।',
];

/**
 * Get a rotating banner message based on the day number.
 */
export function getDonationBannerMessage(dayIndex: number, language: 'en' | 'bn'): string {
    const messages = language === 'bn' ? DONATION_BANNER_MESSAGES_BN : DONATION_BANNER_MESSAGES_EN;
    const safeIndex = Number.isFinite(dayIndex) ? Math.abs(Math.floor(dayIndex)) : 0;
    return messages[safeIndex % messages.length];
}

// ─── Home banner frequency ────────────────────────────────────────────
/** The banner never appears during the first 7 days of the journey. */
export const DONATION_BANNER_MIN_ELAPSED_DAYS = 8;
/** After the user dismisses the banner, it stays away at least 30 days. */
export const DONATION_BANNER_DISMISS_DAYS = 30;

const DONATION_BANNER_DISMISSED_KEY = '@niyyah_369_donation_banner_dismissed_at';
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Pure rule for the home banner: hidden for the first 7 days, and for
 * at least 30 days after dismissal. A dismissal timestamp in the
 * future (clock moved backwards) also keeps it hidden.
 */
export function shouldShowDonationBanner(
    totalElapsedDays: number,
    dismissedAtMs: number | null,
    nowMs: number = Date.now()
): boolean {
    if (!Number.isFinite(totalElapsedDays) || totalElapsedDays < DONATION_BANNER_MIN_ELAPSED_DAYS) {
        return false;
    }
    if (dismissedAtMs !== null && Number.isFinite(dismissedAtMs)) {
        if (nowMs - dismissedAtMs < DONATION_BANNER_DISMISS_DAYS * DAY_MS) {
            return false;
        }
    }
    return true;
}

/** Stored dismissal time (ms since epoch), or null if never dismissed. */
export async function getDonationBannerDismissedAt(): Promise<number | null> {
    try {
        const raw = await AsyncStorage.getItem(DONATION_BANNER_DISMISSED_KEY);
        if (!raw) return null;
        const value = Number(raw);
        return Number.isFinite(value) && value > 0 ? value : null;
    } catch {
        return null;
    }
}

/** Remember that the user dismissed the banner now (hides it 30+ days). */
export async function markDonationBannerDismissed(nowMs: number = Date.now()): Promise<void> {
    try {
        await AsyncStorage.setItem(DONATION_BANNER_DISMISSED_KEY, String(nowMs));
    } catch {
        // Storage failure must never break the home screen; the banner
        // simply may reappear next launch, still dismissible.
    }
}

// ─── Completion prompt: milestones only, once each ────────────────────
/** Completed-day milestones at which a calm invitation may appear. */
export const DONATION_MILESTONES = [7, 21, 41, 82, 123, 205, 287, 369] as const;

const DONATION_MILESTONE_KEY = '@niyyah_369_donation_milestones_shown';
/** Pre-1.0.2 daily-prompt tracker; read only for a gentle migration. */
const LEGACY_DONATION_PROMPT_KEY = '@niyyah_369_donation_prompt';

export interface MilestonePromptDecision {
    /** Milestone to celebrate/invite at now, or null to stay silent. */
    milestoneToShow: number | null;
    /** Milestones recorded as shown after this decision. */
    shownMilestones: number[];
}

/**
 * Pure milestone rule.
 *
 * - `shownMilestones === null` means the new tracker has never run
 *   (fresh install, or an existing user updating from the old daily
 *   prompt). Milestones already passed are seeded as shown silently,
 *   so an existing user is never suddenly invited for a milestone
 *   long behind them; only a milestone completed exactly now shows.
 * - Afterwards, the highest unshown milestone at or below the
 *   completed-day count shows once (covers e.g. an imported backup
 *   jumping ahead), and every milestone up to that count is recorded,
 *   so invitations never arrive back-to-back.
 */
export function resolveMilestonePrompt(
    completedDays: number,
    shownMilestones: number[] | null
): MilestonePromptDecision {
    const completed = Number.isFinite(completedDays) ? Math.max(0, Math.floor(completedDays)) : 0;

    if (shownMilestones === null) {
        const seeded = DONATION_MILESTONES.filter((m) => m < completed);
        if ((DONATION_MILESTONES as readonly number[]).includes(completed)) {
            return { milestoneToShow: completed, shownMilestones: [...seeded, completed] };
        }
        return { milestoneToShow: null, shownMilestones: [...seeded] };
    }

    const shown = new Set(shownMilestones);
    const due = DONATION_MILESTONES.filter((m) => m <= completed && !shown.has(m));
    if (due.length === 0) {
        return { milestoneToShow: null, shownMilestones: [...shown] };
    }
    const recorded = new Set(shown);
    DONATION_MILESTONES.forEach((m) => {
        if (m <= completed) recorded.add(m);
    });
    return { milestoneToShow: due[due.length - 1], shownMilestones: [...recorded] };
}

/**
 * Decide (and record) whether the completion prompt may appear for the
 * given number of completed days. Recording happens at decision time,
 * so each milestone invites at most once even if the user taps
 * "Later". The old daily tracker is only checked so its presence is
 * honoured by the same seeding rule — it never triggers a prompt.
 */
export async function getDonationMilestonePrompt(completedDays: number): Promise<number | null> {
    try {
        const [raw, legacy] = await Promise.all([
            AsyncStorage.getItem(DONATION_MILESTONE_KEY),
            AsyncStorage.getItem(LEGACY_DONATION_PROMPT_KEY),
        ]);
        let shown: number[] | null = null;
        if (raw) {
            const parsed: unknown = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                shown = parsed.filter(
                    (m): m is number => typeof m === 'number' && Number.isFinite(m)
                );
            }
        }
        // `legacy` existing with no new tracker is exactly the seeding
        // case in resolveMilestonePrompt (shown === null).
        void legacy;
        const decision = resolveMilestonePrompt(completedDays, shown);
        await AsyncStorage.setItem(
            DONATION_MILESTONE_KEY,
            JSON.stringify(decision.shownMilestones)
        );
        return decision.milestoneToShow;
    } catch {
        // On any storage problem stay silent rather than risk inviting
        // repeatedly.
        return null;
    }
}
