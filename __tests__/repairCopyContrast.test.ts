/**
 * Regression tests for the 1.0.1 repair pass (screen copy, colours,
 * ErrorBoundary, project health):
 * - ErrorBoundary is actually mounted in the root layout, with a
 *   Bengali retry path and no expo-updates dependency.
 * - Main button / text colour pairs pass WCAG 4.5:1.
 * - Bengali copy uses one consistent word set and আপনি address, with
 *   no guaranteed-effect claims.
 * - Version is 1.0.2 / versionCode 3 everywhere.
 */
import * as fs from 'fs';
import * as path from 'path';
import { bn } from '../i18n/bn';
import { en } from '../i18n/en';

const root = path.join(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

function luminance(hex: string): number {
    const h = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
    const f = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a: string, b: string): number {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
}

describe('ErrorBoundary is mounted with a Bengali retry path', () => {
    const layout = read('app/_layout.tsx');
    const boundary = read('components/ErrorBoundary.tsx');

    test('root layout imports and renders ErrorBoundary around the app', () => {
        expect(layout).toContain("import { ErrorBoundary } from '../components/ErrorBoundary';");
        expect(layout).toContain('<ErrorBoundary>');
        expect(layout).toContain('</ErrorBoundary>');
    });

    test('fallback is Bengali-first with a retry button', () => {
        expect(boundary).toContain('কিছু একটা সমস্যা হয়েছে');
        expect(boundary).toContain('আবার চেষ্টা করুন');
        expect(boundary).toContain('handleRetry');
    });

    test('no expo-updates usage remains (offline app, no OTA configured)', () => {
        expect(boundary).not.toContain('expo-updates');
        const pkg = JSON.parse(read('package.json'));
        expect(pkg.dependencies['expo-updates']).toBeUndefined();
    });
});

describe('Main colour pairs pass 4.5:1', () => {
    test.each([
        ['#FFFFFF', '#047857', 'primary button (onboarding / error / calendar)'],
        ['#FFFFFF', '#0B3D2E', 'white on brand dark green'],
        ['#FFFFFF', '#064E3B', 'white on active card gradient end'],
        ['#451A03', '#F59E0B', 'calendar partial day'],
        ['#34D399', '#134E4A', 'home success text on gradient'],
        ['#FCA5A5', '#0B3D2E', 'error screen secondary button'],
    ])('%s on %s (%s) >= 4.5', (fg, bg) => {
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
    });

    test('onboarding primary button no longer uses the 2.54:1 green', () => {
        const onboarding = read('app/onboarding.tsx');
        const block = onboarding.match(/primaryButton: \{[\s\S]*?\}/)?.[0] ?? '';
        expect(block).toContain('backgroundColor: "#047857"');
        expect(block).not.toContain('backgroundColor: "#10B981"');
    });
});

describe('Bengali copy consistency', () => {
    const allBn = Object.values(bn).join('\n');

    test.each(['অ্যাফার্মেশন', 'সাবমিট', 'দাখিল', 'স্ট্রিক', 'সাইকেল', 'ধূমপানমুক্ত', 'ধূমপান-মুক্ত'])(
        'does not use the replaced word %s',
        (word) => {
            expect(allBn).not.toContain(word);
        }
    );

    test('uses শপথ / জমা / ধারাবাহিকতা / চক্র / ধোঁয়া-মুক্ত', () => {
        expect(allBn).toContain('শপথ');
        expect(bn['task.submit']).toBe('জমা দিন');
        expect(allBn).toContain('ধারাবাহিকতা');
        expect(bn['dashboard.cycle']).toContain('চক্র');
        expect(allBn).toContain('ধোঁয়া-মুক্ত');
    });

    test('notification copy addresses the user as আপনি', () => {
        expect(bn['notification.noon.body']).toContain('পূর্ণ করুন');
        expect(bn['notification.night.body']).toContain('আদায় করুন');
        expect(allBn).not.toContain('পূর্ণ করো');
        expect(allBn).not.toContain('আদায় করো');
    });

    test('no guaranteed-effect claims remain', () => {
        for (const claim of ['প্রোগ্রাম করবে', 'অবচেতন মন', 'কঠিনতম অংশ শেষ', 'সেরে উঠছে']) {
            expect(allBn).not.toContain(claim);
        }
        const allEn = Object.values(en).join('\n');
        for (const claim of ['rewire your mind', 'hardest part is over', 'already healing']) {
            expect(allEn).not.toContain(claim);
        }
    });

    test('rest-time copy does not claim the whole app is locked', () => {
        expect(bn['guide.rules.restDesc']).not.toContain('সকল কার্যক্রম বন্ধ');
        expect(en['guide.rules.restDesc']).not.toContain('app is locked');
    });

    test('locked-slot message can say tomorrow in both languages', () => {
        expect(bn['taskCard.opensTomorrow']).toContain('আগামীকাল');
        expect(bn['taskCard.opensTomorrow']).toContain('{{time}}');
        expect(en['taskCard.opensTomorrow']).toContain('tomorrow');
        const card = read('components/TaskCard.tsx');
        expect(card).toContain('opensTomorrow');
        expect(card).toContain('সকাল ৮টা');
    });
});

describe('Version and project health', () => {
    test('app.json and package.json agree on 1.0.2, versionCode 3', () => {
        const appJson = JSON.parse(read('app.json'));
        const pkg = JSON.parse(read('package.json'));
        expect(appJson.expo.version).toBe('1.0.2');
        expect(appJson.expo.android.versionCode).toBe(3);
        expect(pkg.version).toBe('1.0.2');
    });

    test('.gitignore covers plain .env', () => {
        expect(read('.gitignore').split('\n')).toContain('.env');
    });

    test('fast-check is a devDependency only', () => {
        const pkg = JSON.parse(read('package.json'));
        expect(pkg.devDependencies['fast-check']).toBeDefined();
        expect(pkg.dependencies['fast-check']).toBeUndefined();
    });
});
