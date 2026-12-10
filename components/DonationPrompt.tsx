import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Animated, { SlideInUp } from 'react-native-reanimated';
import { Heart } from 'lucide-react-native';

import { useLanguage } from '../contexts/LanguageContext';
import { useProgress } from '../contexts/ProgressContext';
import { getDonationMilestonePrompt } from '../utils/donationConfig';
import { isDayComplete, requiredMaskForDate } from '../utils/progressData';
import { formatNumberByLanguage } from '../utils/bengaliNumber';
import { getFontFamily } from '../utils/fonts';
import { DonationSheet, DONATION_COLORS } from './DonationSheet';

/**
 * A calm Sadaqah invitation on the task-completion screen — only when
 * a completed-days milestone (7, 21, 41, 82, 123, 205, 287, 369) is
 * reached, and only once per milestone. Never daily. "Later" is always
 * there, and the milestone is recorded as shown either way, so the
 * invitation never repeats or nags.
 */
export function DonationPrompt() {
    const { t, language } = useLanguage();
    const { dailyProgress, startDate, firstDayRequiredMask } = useProgress();
    const [milestone, setMilestone] = useState<number | null>(null);
    const [dismissed, setDismissed] = useState(false);
    const [sheetVisible, setSheetVisible] = useState(false);
    const f = (weight: 'regular' | 'medium' | 'semibold' | 'bold') =>
        getFontFamily(language, weight);

    const completedDays = useMemo(
        () =>
            Object.entries(dailyProgress).filter(([dateKey, progress]) =>
                isDayComplete(
                    progress,
                    requiredMaskForDate(dateKey, startDate, firstDayRequiredMask)
                )
            ).length,
        [dailyProgress, startDate, firstDayRequiredMask]
    );

    useEffect(() => {
        let mounted = true;
        getDonationMilestonePrompt(completedDays).then((due) => {
            if (mounted && due !== null) setMilestone(due);
        });
        return () => {
            mounted = false;
        };
        // Re-decide when completedDays changes: the success screen can
        // appear a moment before today's completion is recorded, and
        // the milestone must not be missed because of that ordering.
        // The stored tracker guarantees each milestone shows only once.
    }, [completedDays]);

    if (milestone === null || dismissed) return null;

    return (
        <>
            <Animated.View
                entering={SlideInUp.delay(800).duration(500).springify()}
                style={styles.container}
            >
                <View style={styles.iconRow}>
                    <Heart
                        size={20}
                        color={DONATION_COLORS.gold}
                        fill={DONATION_COLORS.gold}
                    />
                </View>
                <Text style={[styles.message, { fontFamily: f('regular') }]}>
                    {t('donation.milestoneMessage', {
                        days: formatNumberByLanguage(milestone, language),
                    })}
                </Text>
                <TouchableOpacity
                    onPress={() => setSheetVisible(true)}
                    activeOpacity={0.85}
                    style={styles.supportButton}
                    accessibilityRole="button"
                    accessibilityLabel={t('donation.supportButton')}
                >
                    <Heart size={16} color={DONATION_COLORS.green} />
                    <Text style={[styles.supportButtonText, { fontFamily: f('bold') }]}>
                        {t('donation.supportButton')}
                    </Text>
                </TouchableOpacity>
                <TouchableOpacity
                    onPress={() => setDismissed(true)}
                    activeOpacity={0.8}
                    style={styles.laterButton}
                    accessibilityRole="button"
                    accessibilityLabel={t('donation.later')}
                >
                    <Text style={[styles.laterButtonText, { fontFamily: f('semibold') }]}>
                        {t('donation.later')}
                    </Text>
                </TouchableOpacity>
            </Animated.View>

            <DonationSheet visible={sheetVisible} onClose={() => setSheetVisible(false)} />
        </>
    );
}

const styles = StyleSheet.create({
    container: {
        alignItems: 'center',
        width: '100%',
        marginTop: 20,
        backgroundColor: DONATION_COLORS.green,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: 'rgba(212, 168, 71, 0.35)',
        paddingHorizontal: 20,
        paddingVertical: 20,
    },
    iconRow: {
        marginBottom: 10,
    },
    message: {
        fontSize: 14,
        color: DONATION_COLORS.cream,
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 16,
    },
    supportButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        width: '100%',
        minHeight: 52,
        backgroundColor: DONATION_COLORS.gold,
        paddingHorizontal: 20,
        borderRadius: 14,
    },
    supportButtonText: {
        fontSize: 15,
        color: DONATION_COLORS.green,
    },
    laterButton: {
        width: '100%',
        minHeight: 48,
        alignItems: 'center',
        justifyContent: 'center',
        marginTop: 6,
        borderRadius: 14,
    },
    laterButtonText: {
        fontSize: 15,
        color: DONATION_COLORS.paleGold,
    },
});
