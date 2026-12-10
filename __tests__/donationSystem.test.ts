/**
 * Donation / Sadaqah system (1.0.2):
 * - Copy is truthful: the app is part of the paid package, so nothing
 *   may claim it is free; Sadaqah is optional and changes nothing.
 * - Home banner: never in the first 7 days; dismissal hides it 30+ days.
 * - Completion prompt: milestones only (7…369 completed days), once
 *   each, with a gentle migration for existing users.
 * - One shared DonationSheet for banner, prompt and guide card; the
 *   copy button copies the original digits and the confirmation never
 *   echoes the number.
 * - Every text/background colour pair passes WCAG 4.5:1.
 */
jest.mock(
    '@react-native-async-storage/async-storage',
    () => require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

import * as fs from 'fs';
import * as path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
    DONATION_BANNER_MESSAGES_BN,
    DONATION_BANNER_MESSAGES_EN,
    DONATION_MILESTONES,
    getDonationBannerMessage,
    shouldShowDonationBanner,
    getDonationBannerDismissedAt,
    markDonationBannerDismissed,
    resolveMilestonePrompt,
    getDonationMilestonePrompt,
    PAYMENT_METHODS,
} from '../utils/donationConfig';
import { bn } from '../i18n/bn';
import { en } from '../i18n/en';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');
const DAY_MS = 24 * 60 * 60 * 1000;

const donationValues = (dict: Record<string, string>) =>
    Object.entries(dict)
        .filter(([key]) => key.startsWith('donation.'))
        .map(([, value]) => value);

beforeEach(async () => {
    await AsyncStorage.clear();
});

describe('Truthful, pressure-free copy', () => {
    test('banner messages never claim the app is free', () => {
        for (const message of DONATION_BANNER_MESSAGES_BN) {
            expect(message).not.toContain('ফ্রি');
            expect(message).not.toContain('বিনামূল্যে');
        }
        for (const message of DONATION_BANNER_MESSAGES_EN) {
            // Brand name "Smoke-Free Path" is fine; a free-of-charge claim is not.
            expect(message.replace(/smoke-free/gi, '')).not.toMatch(/\bfree\b/i);
        }
        expect(DONATION_BANNER_MESSAGES_BN.length).toBe(DONATION_BANNER_MESSAGES_EN.length);
        expect(DONATION_BANNER_MESSAGES_BN.length).toBeGreaterThanOrEqual(3);
    });

    test('i18n donation copy never claims the app is free', () => {
        for (const value of donationValues(bn)) {
            expect(value).not.toContain('ফ্রি');
            expect(value).not.toContain('বিনামূল্যে');
        }
        for (const value of donationValues(en)) {
            expect(value.replace(/smoke-free/gi, '')).not.toMatch(/\bfree\b/i);
        }
    });

    test('sheet description says: package part, optional, same features', () => {
        expect(bn['donation.sheetDescription']).toContain('প্যাকেজের অংশ');
        expect(bn['donation.sheetDescription']).toContain('ঐচ্ছিক');
        expect(bn['donation.sheetDescription']).toContain('একই থাকবে');
        expect(en['donation.sheetDescription']).toContain('part of the Smoke-Free Path package');
        expect(en['donation.sheetDescription']).toContain('completely optional');
        expect(en['donation.sheetDescription']).toContain('stays the same');
    });

    test('how-to-send is current: check number + name, Send Money, Personal', () => {
        expect(bn['donation.howToSend']).not.toContain('চেপে ধরুন');
        expect(en['donation.howToSend'].toLowerCase()).not.toContain('long press');
        expect(bn['donation.howToSend']).toContain('Send Money');
        expect(bn['donation.howToSend']).toContain('পার্সোনাল');
        expect(bn['donation.howToSend']).toContain('নাম মিলিয়ে');
        expect(en['donation.howToSend']).toContain('Send Money');
        expect(en['donation.howToSend']).toContain('Personal');
        expect(en['donation.howToSend']).toContain('recipient name');
    });

    test('copied confirmation does not echo the number', () => {
        expect(bn['donation.copiedMessage']).not.toContain('{{number}}');
        expect(en['donation.copiedMessage']).not.toContain('{{number}}');
        expect(bn['donation.copiedMessage']).toContain('কপি হয়েছে');
    });

    test('donation i18n keys match between bn and en', () => {
        const bnKeys = Object.keys(bn).filter((k) => k.startsWith('donation.')).sort();
        const enKeys = Object.keys(en).filter((k) => k.startsWith('donation.')).sort();
        expect(bnKeys).toEqual(enKeys);
        expect(bnKeys.length).toBeGreaterThanOrEqual(15);
    });

    test('rotating message selection is safe for any day index', () => {
        expect(DONATION_BANNER_MESSAGES_BN).toContain(getDonationBannerMessage(8, 'bn'));
        expect(DONATION_BANNER_MESSAGES_EN).toContain(getDonationBannerMessage(0, 'en'));
        expect(DONATION_BANNER_MESSAGES_BN).toContain(getDonationBannerMessage(-3, 'bn'));
    });
});

describe('Home banner frequency', () => {
    const now = Date.UTC(2026, 11, 11, 12, 0, 0);

    test('never shown during the first 7 days', () => {
        for (let day = 1; day <= 7; day++) {
            expect(shouldShowDonationBanner(day, null, now)).toBe(false);
        }
        expect(shouldShowDonationBanner(8, null, now)).toBe(true);
        expect(shouldShowDonationBanner(369, null, now)).toBe(true);
    });

    test('dismissal hides it for at least 30 days', () => {
        expect(shouldShowDonationBanner(30, now, now)).toBe(false);
        expect(shouldShowDonationBanner(60, now, now + 29 * DAY_MS)).toBe(false);
        expect(shouldShowDonationBanner(60, now, now + 30 * DAY_MS)).toBe(true);
        expect(shouldShowDonationBanner(60, now, now + 31 * DAY_MS)).toBe(true);
    });

    test('a dismissal timestamp in the future (clock moved back) stays hidden', () => {
        expect(shouldShowDonationBanner(60, now + DAY_MS, now)).toBe(false);
    });

    test('dismissal date is stored and read back', async () => {
        await expect(getDonationBannerDismissedAt()).resolves.toBeNull();
        await markDonationBannerDismissed(now);
        await expect(getDonationBannerDismissedAt()).resolves.toBe(now);
        expect(shouldShowDonationBanner(30, await getDonationBannerDismissedAt(), now)).toBe(false);
    });

    test('banner has a 48dp dismiss button wired to the stored dismissal', () => {
        const banner = read('components/DonationBanner.tsx');
        expect(banner).toContain('markDonationBannerDismissed');
        expect(banner).toContain('shouldShowDonationBanner');
        expect(banner).toContain("t('donation.dismissBanner')");
        expect(banner).toMatch(/dismissButton: \{[^}]*width: 48,[^}]*height: 48/);
    });
});

describe('Milestone-only completion prompt', () => {
    test('milestones are the settled list', () => {
        expect([...DONATION_MILESTONES]).toEqual([7, 21, 41, 82, 123, 205, 287, 369]);
    });

    test('fresh user: silent before day 7, invited once at 7, then silent', () => {
        const before = resolveMilestonePrompt(6, null);
        expect(before.milestoneToShow).toBeNull();

        const atSeven = resolveMilestonePrompt(7, before.shownMilestones);
        expect(atSeven.milestoneToShow).toBe(7);

        const again = resolveMilestonePrompt(7, atSeven.shownMilestones);
        expect(again.milestoneToShow).toBeNull();
        expect(resolveMilestonePrompt(8, atSeven.shownMilestones).milestoneToShow).toBeNull();
        expect(resolveMilestonePrompt(20, atSeven.shownMilestones).milestoneToShow).toBeNull();
        expect(resolveMilestonePrompt(21, atSeven.shownMilestones).milestoneToShow).toBe(21);
    });

    test('existing user updating mid-journey is not invited for past milestones', () => {
        // Old daily-prompt user already at 100 completed days: seeding
        // records 7/21/41/82 silently; next invitation is 123.
        const seeded = resolveMilestonePrompt(100, null);
        expect(seeded.milestoneToShow).toBeNull();
        expect(seeded.shownMilestones).toEqual([7, 21, 41, 82]);
        expect(resolveMilestonePrompt(122, seeded.shownMilestones).milestoneToShow).toBeNull();
        expect(resolveMilestonePrompt(123, seeded.shownMilestones).milestoneToShow).toBe(123);
    });

    test('existing user exactly on a milestone gets that one invitation', () => {
        const decision = resolveMilestonePrompt(41, null);
        expect(decision.milestoneToShow).toBe(41);
        expect(decision.shownMilestones).toEqual([7, 21, 41]);
    });

    test('a jump ahead (imported backup) invites once, never back-to-back', () => {
        const decision = resolveMilestonePrompt(50, []);
        expect(decision.milestoneToShow).toBe(41);
        expect(decision.shownMilestones).toEqual([7, 21, 41]);
        expect(resolveMilestonePrompt(50, decision.shownMilestones).milestoneToShow).toBeNull();
    });

    test('stored tracker: each milestone at most once, legacy key honoured', async () => {
        // Simulate a pre-1.0.2 user with the old daily tracker.
        await AsyncStorage.setItem(
            '@niyyah_369_donation_prompt',
            JSON.stringify({ date: '2026-12-10', shown: true })
        );
        await expect(getDonationMilestonePrompt(100)).resolves.toBeNull();
        await expect(getDonationMilestonePrompt(123)).resolves.toBe(123);
        await expect(getDonationMilestonePrompt(123)).resolves.toBeNull();
        await expect(getDonationMilestonePrompt(124)).resolves.toBeNull();
    });

    test('prompt component uses completed days and has a Later button', () => {
        const prompt = read('components/DonationPrompt.tsx');
        expect(prompt).toContain('getDonationMilestonePrompt(completedDays)');
        expect(prompt).toContain('isDayComplete');
        expect(prompt).toContain("t('donation.later')");
        expect(prompt).toContain("t('donation.milestoneMessage'");
        expect(prompt).not.toContain('shouldShowDonationPrompt');
    });
});

describe('One shared DonationSheet', () => {
    const sheet = read('components/DonationSheet.tsx');

    test('banner, prompt and guide card all open the same sheet', () => {
        for (const file of [
            'components/DonationBanner.tsx',
            'components/DonationPrompt.tsx',
            'components/DonationGuideCard.tsx',
        ]) {
            const source = read(file);
            expect(source).toContain("from './DonationSheet'");
            expect(source).toContain('<DonationSheet');
            // No duplicated sheet/payment UI left behind.
            expect(source).not.toContain('PAYMENT_METHODS');
            expect(source).not.toContain('BottomSheet');
            expect(source).not.toContain('expo-clipboard');
        }
    });

    test('guide screen shows the card after BackupSection, before About', () => {
        const guide = read('app/guide.tsx');
        const backupAt = guide.indexOf('<BackupSection />');
        const cardAt = guide.indexOf('<DonationGuideCard />');
        const aboutAt = guide.indexOf('guide.about.title');
        expect(backupAt).toBeGreaterThan(-1);
        expect(cardAt).toBeGreaterThan(backupAt);
        expect(aboutAt).toBeGreaterThan(cardAt);
    });

    test('sheet shows title, description, methods, guidance, dua, close', () => {
        for (const key of [
            'donation.sheetTitle',
            'donation.sheetDescription',
            'donation.copyNumber',
            'donation.howToSend',
            'donation.dua',
            'donation.close',
        ]) {
            expect(sheet).toContain(`t('${key}')`);
        }
        expect(sheet).toContain('PAYMENT_METHODS.map');
    });

    test('copy button is at least 48dp and copies the original digits', () => {
        expect(sheet).toMatch(/copyButton: \{[\s\S]*?minHeight: 52/);
        expect(sheet).toContain('Clipboard.setStringAsync(method.number)');
        // Display may use Bengali numerals; the copied value never does.
        expect(sheet).toContain('formatNumberByLanguage(method.number, language)');
        // Toast confirmation carries no number.
        expect(sheet).toContain("t('donation.copiedMessage')");
        expect(sheet).not.toContain("replace('{{number}}'");
    });

    test('payment methods keep their settled shape (values untouched)', () => {
        expect(PAYMENT_METHODS.map((m) => m.id)).toEqual(['bkash', 'nagad']);
        for (const method of PAYMENT_METHODS) {
            expect(method.number).toMatch(/^[0-9-]+$/);
            expect(method.type).toBe('Personal');
            expect(method.typeBn).toBe('পার্সোনাল');
        }
    });
});

describe('Contrast — every donation text pair passes 4.5:1', () => {
    function luminance(hex: string): number {
        const h = hex.replace('#', '');
        const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
        const f = (c: number) =>
            c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    }
    function contrast(a: string, b: string): number {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    }

    // Mirrors DONATION_COLORS in components/DonationSheet.tsx.
    const GREEN = '#0B3D2E';
    const DEEP_GREEN = '#082E22';
    const GOLD = '#D4A847';
    const PALE_GOLD = '#F5D98C';
    const CREAM = '#FFF8E7';
    const SLATE = '#E2E8F0';

    test('sheet source uses exactly these brand colours', () => {
        const sheet = read('components/DonationSheet.tsx');
        for (const hex of [GREEN, DEEP_GREEN, GOLD, PALE_GOLD, CREAM, SLATE]) {
            expect(sheet).toContain(hex);
        }
    });

    test.each([
        [CREAM, GREEN, 'body/title text on brand green'],
        [GOLD, GREEN, 'banner title / accents on brand green'],
        [PALE_GOLD, GREEN, 'dua, hints, later/close text on brand green'],
        [CREAM, DEEP_GREEN, 'method name on card'],
        [GOLD, DEEP_GREEN, 'method number on card'],
        [PALE_GOLD, DEEP_GREEN, 'pale gold on card'],
        [SLATE, DEEP_GREEN, 'method type on card'],
        [GREEN, GOLD, 'copy/support button text on gold'],
        ['#FFFFFF', '#0F172A', 'guide card title on guide background'],
    ])('%s on %s (%s) >= 4.5', (fg, bg) => {
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
    });
});

describe('Version', () => {
    test('app.json and package.json agree on 1.0.2, versionCode 3', () => {
        const appJson = JSON.parse(read('app.json'));
        const pkg = JSON.parse(read('package.json'));
        expect(appJson.expo.version).toBe('1.0.2');
        expect(appJson.expo.android.versionCode).toBe(3);
        expect(pkg.version).toBe('1.0.2');
        // No INTERNET permission was added for this work.
        expect(appJson.expo.android.permissions).not.toContain('android.permission.INTERNET');
        expect(appJson.expo.android.blockedPermissions).toContain('android.permission.INTERNET');
    });
});
