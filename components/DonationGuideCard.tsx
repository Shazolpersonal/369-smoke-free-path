import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Heart } from 'lucide-react-native';

import { useLanguage } from '../contexts/LanguageContext';
import { getFontFamily } from '../utils/fonts';
import { DonationSheet, DONATION_COLORS } from './DonationSheet';

/**
 * Always-available Sadaqah card on the guide screen. It never pushes
 * itself anywhere else; whoever wishes to give can find it here, and
 * tapping opens the same shared DonationSheet as everywhere else.
 */
export function DonationGuideCard() {
    const { t, language } = useLanguage();
    const [sheetVisible, setSheetVisible] = useState(false);
    const f = (weight: 'regular' | 'medium' | 'semibold' | 'bold') =>
        getFontFamily(language, weight);

    return (
        <>
            <View style={styles.section}>
                <Text style={[styles.title, { fontFamily: f('bold') }]}>
                    {t('donation.guideTitle')}
                </Text>
                <View style={styles.card}>
                    <Text style={[styles.body, { fontFamily: f('regular') }]}>
                        {t('donation.guideBody')}
                    </Text>
                    <TouchableOpacity
                        onPress={() => setSheetVisible(true)}
                        activeOpacity={0.85}
                        style={styles.button}
                        accessibilityRole="button"
                        accessibilityLabel={t('donation.supportButton')}
                    >
                        <Heart size={16} color={DONATION_COLORS.green} />
                        <Text style={[styles.buttonText, { fontFamily: f('bold') }]}>
                            {t('donation.supportButton')}
                        </Text>
                    </TouchableOpacity>
                </View>
            </View>

            <DonationSheet visible={sheetVisible} onClose={() => setSheetVisible(false)} />
        </>
    );
}

const styles = StyleSheet.create({
    section: {
        paddingHorizontal: 24,
        paddingTop: 24,
    },
    title: {
        fontSize: 20,
        lineHeight: 28,
        color: '#FFFFFF',
        marginBottom: 12,
    },
    card: {
        backgroundColor: DONATION_COLORS.green,
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(212, 168, 71, 0.35)',
    },
    body: {
        fontSize: 15,
        color: DONATION_COLORS.cream,
        lineHeight: 24,
        marginBottom: 16,
    },
    button: {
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
    buttonText: {
        fontSize: 15,
        color: DONATION_COLORS.green,
    },
});
