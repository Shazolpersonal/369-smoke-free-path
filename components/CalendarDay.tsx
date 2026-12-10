import React, { useEffect } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import Animated, {
    FadeIn,
    useSharedValue,
    useAnimatedStyle,
    withSpring,
    withRepeat,
    withSequence,
    withTiming,
    Easing,
} from 'react-native-reanimated';
import { DayStatus } from '../types';
import { COLORS } from '../utils/theme';
import { SPRING_CONFIG } from '../utils/animations';
import { useLanguage } from '../contexts/LanguageContext';
import { getFontFamily } from '../utils/fonts';
import { formatNumberByLanguage } from '../utils/bengaliNumber';

interface CalendarDayProps {
    day: number;
    status: DayStatus;
    isToday: boolean;
    onPress?: () => void;
    index?: number;
}

// Vibrant heatmap colors optimized for dark calendar background
// Text/background pairs all pass 4.5:1 (white on the old bright
// emerald/amber was 2.54:1 / ~2.2:1).
const HEATMAP_STYLES: Record<DayStatus, { bg: string; text: string }> = {
    complete: { bg: '#047857', text: '#FFFFFF' },         // deep emerald, 5.48:1
    partial: { bg: '#F59E0B', text: '#451A03' },          // warm amber, dark text 6.97:1
    missed: { bg: 'rgba(244, 63, 94, 0.7)', text: '#FFFFFF' }, // rose
    future: { bg: 'rgba(30, 41, 59, 0.5)', text: '#94A3B8' },  // dark slate
    pending: { bg: 'rgba(51, 65, 85, 0.6)', text: '#CBD5E1' }, // mid slate
};

function CalendarDayComponent({ day, status, isToday, onPress, index = 0 }: CalendarDayProps) {
    const { bg, text } = HEATMAP_STYLES[status];
    const { language } = useLanguage();

    // Animations
    const scale = useSharedValue(1);
    const glowPulse = useSharedValue(isToday ? 1 : 0);

    useEffect(() => {
        if (isToday) {
            glowPulse.value = withRepeat(
                withSequence(
                    withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.ease) }),
                    withTiming(0.3, { duration: 1800, easing: Easing.inOut(Easing.ease) })
                ),
                -1,
                true
            );
        } else {
            glowPulse.value = 0;
        }
    }, [isToday]);

    const rStyle = useAnimatedStyle(() => ({
        transform: [{ scale: scale.value }],
    }));

    const rGlowStyle = useAnimatedStyle(() => ({
        opacity: glowPulse.value,
        borderWidth: 2.5,
        borderColor: '#D4A847',
        ...StyleSheet.absoluteFillObject,
        borderRadius: 22,
    }));

    // Outer glow ring for today
    const rOuterGlowStyle = useAnimatedStyle(() => ({
        opacity: glowPulse.value * 0.4,
        borderWidth: 1,
        borderColor: '#D4A847',
        ...StyleSheet.absoluteFillObject,
        borderRadius: 24,
        top: -3,
        left: -3,
        right: -3,
        bottom: -3,
    }));

    const handlePressIn = () => {
        if (onPress) scale.value = withSpring(0.82, SPRING_CONFIG);
    };

    const handlePressOut = () => {
        if (onPress) scale.value = withSpring(1, SPRING_CONFIG);
    };

    const content = (
        <Animated.View
            entering={FadeIn.delay(index * 12).duration(300)}
            style={[styles.container, rStyle]}
            accessible={!onPress}
            accessibilityLabel={!onPress ? `Day ${day}, status: ${status}` : undefined}
        >
            <View style={[styles.circle, { backgroundColor: bg }]}>
                {isToday && <Animated.View style={rGlowStyle} />}
                {isToday && <Animated.View style={rOuterGlowStyle} />}
                <Text style={[
                    styles.dayText,
                    {
                        color: text,
                        fontWeight: isToday ? '800' : '600',
                        fontFamily: getFontFamily(language, isToday ? 'bold' : 'semibold'),
                    }
                ]}>
                    {formatNumberByLanguage(day, language)}
                </Text>
            </View>
        </Animated.View>
    );

    if (onPress) {
        return (
            <Pressable
                onPress={onPress}
                onPressIn={handlePressIn}
                onPressOut={handlePressOut}
                style={styles.pressable}
                accessible={true}
                accessibilityLabel={`Day ${day}, status: ${status}`}
                accessibilityRole="button"
            >
                {content}
            </Pressable>
        );
    }

    return content;
}

export const CalendarDay = React.memo(CalendarDayComponent, (prevProps, nextProps) => {
    return (
        prevProps.day === nextProps.day &&
        prevProps.status === nextProps.status &&
        prevProps.isToday === nextProps.isToday &&
        prevProps.index === nextProps.index
    );
});

const styles = StyleSheet.create({
    pressable: {
        alignItems: 'center',
        justifyContent: 'center',
        marginVertical: 3,
    },
    container: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    circle: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
    },
    dayText: {
        fontSize: 14,
    }
});
