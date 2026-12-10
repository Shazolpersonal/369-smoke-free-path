import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { Heart, X } from 'lucide-react-native';

import { useLanguage } from '../contexts/LanguageContext';
import {
    getDonationBannerMessage,
    getDonationBannerDismissedAt,
    markDonationBannerDismissed,
    shouldShowDonationBanner,
} from '../utils/donationConfig';
import { useProgress } from '../contexts/ProgressContext';
import { getFontFamily } from '../utils/fonts';
import { DonationSheet, DONATION_COLORS } from './DonationSheet';

/**
 * A calm, dismissible Sadaqah banner on the home screen.
 * - Never during the first 7 days of the journey.
 * - The × button hides it for at least 30 days (stored dismissal date).
 * - Tapping the banner opens the shared DonationSheet.
 * Messages rotate daily and stay truthful and pressure-free.
 */
export function DonationBanner() {
    const { t, language } = useLanguage();
    const { totalElapsedDays } = useProgress();
    const [sheetVisible, setSheetVisible] = useState(false);
    // null = dismissal state not loaded yet; render nothing meanwhile
    // so the banner never flashes for someone who dismissed it.
    const [dismissedAt, setDismissedAt] = useState<number | null | undefined>(undefined);
    const f = (weight: 'regular' | 'medium' | 'semibold' | 'bold') =>
        getFontFamily(language, weight);

    useEffect(() => {
        let mounted = true;
        getDonationBannerDismissedAt().then((value) => {
            if (mounted) setDismissedAt(value);
        });
        return () => {
            mounted = false;
        };
    }, []);

    if (dismissedAt === undefined) return null;
    if (!shouldShowDonationBanner(totalElapsedDays, dismissedAt)) return null;

    const message = getDonationBannerMessage(totalElapsedDays, language);

    const onDismiss = async () => {
        const now = Date.now();
        setDismissedAt(now);
        await markDonationBannerDismissed(now);
    };

    return (
        <>
            <Animated.View entering={FadeIn.delay(600).duration(500)} style={styles.banner}>
                <TouchableOpacity
                    onPress={() => setSheetVisible(true)}
                    activeOpacity={0.85}
                    style={styles.mainTap}
                    accessibilityRole="button"
                    accessibilityLabel={t('donation.bannerTitle')}
                >
                    <View style={styles.iconWrap}>
                        <Heart
                            size={20}
                            color={DONATION_COLORS.gold}
                            fill={DONATION_COLORS.gold}
                        />
                    </View>
                    <View style={styles.textWrap}>
                        <Text style={[styles.bannerTitle, { fontFamily: f('bold') }]}>
                            {t('donation.bannerTitle')}
                        </Text>
                        <Text style={[styles.bannerMessage, { fontFamily: f('regular') }]}>
                            {message}
                        </Text>
                        <Text style={[styles.tapHintText, { fontFamily: f('semibold') }]}>
                            {t('donation.tapToSupport')}
                        </Text>
                    </View>
                </TouchableOpacity>
                <TouchableOpacity
                    onPress={onDismiss}
                    activeOpacity={0.7}
                    style={styles.dismissButton}
                    accessibilityRole="button"
                    accessibilityLabel={t('donation.dismissBanner')}
                >
                    <X size={20} color={DONATION_COLORS.cream} />
                </TouchableOpacity>
            </Animated.View>

            <DonationSheet visible={sheetVisible} onClose={() => setSheetVisible(false)} />
        </>
    );
}

const styles = StyleSheet.create({
    banner: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginHorizontal: 24,
        marginTop: 16,
        marginBottom: 8,
        backgroundColor: DONATION_COLORS.green,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: 'rgba(212, 168, 71, 0.35)',
        paddingLeft: 16,
        paddingRight: 4,
        paddingVertical: 8,
    },
    mainTap: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'flex-start',
        minHeight: 48,
        paddingVertical: 8,
    },
    iconWrap: {
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: DONATION_COLORS.deepGreen,
        borderWidth: 1,
        borderColor: 'rgba(212, 168, 71, 0.4)',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    textWrap: {
        flex: 1,
    },
    bannerTitle: {
        fontSize: 15,
        lineHeight: 22,
        color: DONATION_COLORS.gold,
        marginBottom: 4,
    },
    bannerMessage: {
        fontSize: 14,
        color: DONATION_COLORS.cream,
        lineHeight: 22,
        marginBottom: 6,
    },
    tapHintText: {
        fontSize: 13,
        lineHeight: 20,
        color: DONATION_COLORS.paleGold,
    },
    dismissButton: {
        width: 48,
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
