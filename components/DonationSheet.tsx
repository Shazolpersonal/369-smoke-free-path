import React, { useEffect, useState } from 'react';
import {
    View,
    Text,
    TouchableOpacity,
    StyleSheet,
    ScrollView,
    Dimensions,
} from 'react-native';
import { Heart, Copy, Check } from 'lucide-react-native';
import * as Clipboard from 'expo-clipboard';

import { useLanguage } from '../contexts/LanguageContext';
import { PAYMENT_METHODS } from '../utils/donationConfig';
import { getFontFamily } from '../utils/fonts';
import { formatNumberByLanguage } from '../utils/bengaliNumber';
import { BottomSheet } from './BottomSheet';
import { showToast } from './Toast';
import { logError } from '../utils/logger';

/**
 * Brand colours for the whole donation system (sheet, banner, prompt,
 * guide card). Every text/background pair here passes WCAG 4.5:1 —
 * verified by __tests__/donationSystem.test.ts:
 *   cream #FFF8E7 on green #0B3D2E        ≈ 11.52:1
 *   gold  #D4A847 on green #0B3D2E        ≈  5.51:1
 *   pale gold #F5D98C on green #0B3D2E    ≈  8.82:1
 *   cream #FFF8E7 on deep green #082E22   ≈ 13.93:1
 *   gold  #D4A847 on deep green #082E22   ≈  6.66:1
 *   pale gold #F5D98C on deep green       ≈ 10.66:1
 *   slate #E2E8F0 on deep green #082E22   ≈ 11.96:1
 *   green #0B3D2E on gold #D4A847 (button)≈  5.51:1
 */
export const DONATION_COLORS = {
    green: '#0B3D2E',
    deepGreen: '#082E22',
    gold: '#D4A847',
    paleGold: '#F5D98C',
    cream: '#FFF8E7',
    slate: '#E2E8F0',
} as const;

interface DonationSheetProps {
    visible: boolean;
    onClose: () => void;
}

/**
 * The one shared Sadaqah sheet. The home banner, the milestone prompt
 * and the guide card all open this exact sheet — no duplicated copies.
 * Copy is truthful (the app is part of the package), the invitation is
 * optional, and closing is always one respectful tap away.
 */
export function DonationSheet({ visible, onClose }: DonationSheetProps) {
    const { t, language } = useLanguage();
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const f = (weight: 'regular' | 'medium' | 'semibold' | 'bold') =>
        getFontFamily(language, weight);

    // Fresh state every time the sheet opens.
    useEffect(() => {
        if (visible) setCopiedId(null);
    }, [visible]);

    const copyNumber = async (method: (typeof PAYMENT_METHODS)[number]) => {
        try {
            // Always copy the original digits, even when the number is
            // displayed in Bengali numerals.
            await Clipboard.setStringAsync(method.number);
            setCopiedId(method.id);
            // Confirmation never echoes the number itself.
            showToast({ message: t('donation.copiedMessage'), type: 'success' });
        } catch (error) {
            logError('[DonationSheet] Clipboard.setStringAsync failed', error);
            showToast({ message: t('donation.copyFailed'), type: 'error' });
        }
    };

    return (
        <BottomSheet
            visible={visible}
            onClose={onClose}
            snapPoint={Dimensions.get('window').height * 0.88}
        >
            <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
            >
                <View style={styles.panel}>
                    <View style={styles.iconWrap}>
                        <Heart
                            size={28}
                            color={DONATION_COLORS.gold}
                            fill={DONATION_COLORS.gold}
                        />
                    </View>
                    <Text style={[styles.title, { fontFamily: f('bold') }]}>
                        {t('donation.sheetTitle')}
                    </Text>
                    <Text style={[styles.description, { fontFamily: f('regular') }]}>
                        {t('donation.sheetDescription')}
                    </Text>

                    <View style={styles.methodsContainer}>
                        {PAYMENT_METHODS.map((method) => {
                            const methodName =
                                language === 'bn' ? method.labelBn : method.label;
                            const copied = copiedId === method.id;
                            return (
                                <View key={method.id} style={styles.methodCard}>
                                    <View style={styles.methodHeader}>
                                        <Text style={styles.methodEmoji}>{method.emoji}</Text>
                                        <Text
                                            style={[
                                                styles.methodLabel,
                                                { fontFamily: f('bold') },
                                            ]}
                                        >
                                            {methodName}
                                        </Text>
                                        <Text
                                            style={[
                                                styles.methodType,
                                                { fontFamily: f('medium') },
                                            ]}
                                        >
                                            ({language === 'bn' ? method.typeBn : method.type})
                                        </Text>
                                    </View>
                                    <Text
                                        selectable
                                        style={[styles.methodNumber, { fontFamily: f('bold') }]}
                                    >
                                        {formatNumberByLanguage(method.number, language)}
                                    </Text>
                                    <TouchableOpacity
                                        onPress={() => copyNumber(method)}
                                        activeOpacity={0.8}
                                        style={styles.copyButton}
                                        accessibilityRole="button"
                                        accessibilityLabel={t('donation.copyNumberFor', {
                                            method: methodName,
                                        })}
                                    >
                                        {copied ? (
                                            <Check size={18} color={DONATION_COLORS.green} />
                                        ) : (
                                            <Copy size={18} color={DONATION_COLORS.green} />
                                        )}
                                        <Text
                                            style={[
                                                styles.copyButtonText,
                                                { fontFamily: f('bold') },
                                            ]}
                                        >
                                            {copied
                                                ? t('donation.copied')
                                                : t('donation.copyNumber')}
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                            );
                        })}
                    </View>

                    <Text style={[styles.howToText, { fontFamily: f('regular') }]}>
                        {t('donation.howToSend')}
                    </Text>

                    <Text style={[styles.dua, { fontFamily: f('medium') }]}>
                        {t('donation.dua')}
                    </Text>

                    <TouchableOpacity
                        onPress={onClose}
                        activeOpacity={0.8}
                        style={styles.closeButton}
                        accessibilityRole="button"
                        accessibilityLabel={t('donation.close')}
                    >
                        <Text style={[styles.closeButtonText, { fontFamily: f('bold') }]}>
                            {t('donation.close')}
                        </Text>
                    </TouchableOpacity>
                </View>
            </ScrollView>
        </BottomSheet>
    );
}

const styles = StyleSheet.create({
    scrollContent: {
        paddingBottom: 8,
    },
    panel: {
        backgroundColor: DONATION_COLORS.green,
        borderRadius: 24,
        borderWidth: 1,
        borderColor: 'rgba(212, 168, 71, 0.35)',
        paddingHorizontal: 20,
        paddingVertical: 24,
        alignItems: 'center',
    },
    iconWrap: {
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: DONATION_COLORS.deepGreen,
        borderWidth: 1,
        borderColor: 'rgba(212, 168, 71, 0.4)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    title: {
        fontSize: 21,
        lineHeight: 30,
        color: DONATION_COLORS.cream,
        marginBottom: 12,
        textAlign: 'center',
    },
    description: {
        fontSize: 15,
        color: DONATION_COLORS.cream,
        lineHeight: 24,
        textAlign: 'center',
        marginBottom: 20,
    },
    methodsContainer: {
        width: '100%',
        gap: 12,
        marginBottom: 16,
    },
    methodCard: {
        width: '100%',
        alignItems: 'center',
        backgroundColor: DONATION_COLORS.deepGreen,
        paddingVertical: 16,
        paddingHorizontal: 16,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: 'rgba(212, 168, 71, 0.3)',
    },
    methodHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
    },
    methodEmoji: {
        fontSize: 18,
    },
    methodLabel: {
        fontSize: 17,
        color: DONATION_COLORS.cream,
    },
    methodType: {
        fontSize: 14,
        color: DONATION_COLORS.slate,
    },
    methodNumber: {
        fontSize: 22,
        color: DONATION_COLORS.gold,
        letterSpacing: 0.5,
        marginBottom: 14,
        textAlign: 'center',
    },
    copyButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        width: '100%',
        minHeight: 52,
        borderRadius: 14,
        backgroundColor: DONATION_COLORS.gold,
        paddingHorizontal: 20,
    },
    copyButtonText: {
        fontSize: 16,
        color: DONATION_COLORS.green,
    },
    howToText: {
        fontSize: 14,
        color: DONATION_COLORS.cream,
        lineHeight: 22,
        textAlign: 'center',
        marginBottom: 16,
    },
    dua: {
        fontSize: 14,
        color: DONATION_COLORS.paleGold,
        lineHeight: 22,
        textAlign: 'center',
        marginBottom: 20,
    },
    closeButton: {
        width: '100%',
        minHeight: 52,
        borderRadius: 14,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: DONATION_COLORS.gold,
        paddingHorizontal: 20,
    },
    closeButtonText: {
        color: DONATION_COLORS.paleGold,
        fontSize: 16,
    },
});
