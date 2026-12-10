import React, { Component, ReactNode, ErrorInfo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { logError } from '../utils/logger';

interface Props {
    children: ReactNode;
}

interface State {
    hasError: boolean;
    error: Error | null;
    // Incremented on every retry so the children remount from scratch
    // (providers reload their saved state) instead of reusing the
    // tree that just crashed.
    retryCount: number;
}

/**
 * Last-resort screen shown when a render error would otherwise leave
 * the user on a blank screen or a closed app. Bengali first, with a
 * plain retry path; clearing saved data is offered only as a clearly
 * warned last step. No network/OTA reload is used — the app is fully
 * offline, so retry simply remounts the app tree.
 */
export class ErrorBoundary extends Component<Props, State> {
    constructor(props: Props) {
        super(props);
        this.state = { hasError: false, error: null, retryCount: 0 };
    }

    static getDerivedStateFromError(error: Error): Partial<State> {
        return { hasError: true, error };
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        logError('ErrorBoundary caught an error:', error, errorInfo);
        // If the crash happened before the splash screen was hidden,
        // hide it now so this message is actually visible.
        try {
            const SplashScreen = require('expo-splash-screen');
            SplashScreen.hideAsync().catch(() => undefined);
        } catch (e) {
            // Splash module unavailable — nothing to hide.
        }
    }

    handleRetry = () => {
        this.setState((prev) => ({
            hasError: false,
            error: null,
            retryCount: prev.retryCount + 1,
        }));
    };

    handleReset = () => {
        Alert.alert(
            'সব তথ্য মুছে ফেলবেন?',
            'এতে আপনার সব অগ্রগতি মুছে যাবে এবং ফিরিয়ে আনা যাবে না। শুধু “আবার চেষ্টা করুন” বারবার ব্যর্থ হলেই এটি করুন। আপনি কি নিশ্চিত?\n\nThis clears all your progress and cannot be undone.',
            [
                {
                    text: 'না, ফিরে যাই',
                    style: 'cancel',
                },
                {
                    text: 'হ্যাঁ, মুছে ফেলুন',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            const keys = await AsyncStorage.getAllKeys();
                            await AsyncStorage.multiRemove(keys);
                        } catch (e) {
                            logError('Failed to reset app data:', e);
                        }
                        this.handleRetry();
                    },
                },
            ]
        );
    };

    render() {
        if (this.state.hasError) {
            return (
                <SafeAreaView style={styles.container}>
                    <View style={styles.content}>
                        <Text style={styles.emoji}>🌿</Text>
                        <Text style={styles.title}>কিছু একটা সমস্যা হয়েছে</Text>
                        <Text style={styles.description}>
                            দুঃখিত, অ্যাপটি হঠাৎ থেমে গেছে। আপনার সংরক্ষিত অগ্রগতি
                            সাধারণত নিরাপদ থাকে। নিচের বোতামে আবার চেষ্টা করুন।
                        </Text>
                        <Text style={styles.descriptionEn}>
                            Something went wrong. Your saved progress is usually
                            safe — please try again.
                        </Text>

                        <View style={styles.buttonContainer}>
                            <TouchableOpacity
                                style={styles.primaryButton}
                                onPress={this.handleRetry}
                                accessibilityRole="button"
                                accessibilityLabel="আবার চেষ্টা করুন"
                            >
                                <Text style={styles.primaryButtonText}>আবার চেষ্টা করুন</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={styles.secondaryButton}
                                onPress={this.handleReset}
                                accessibilityRole="button"
                                accessibilityLabel="সব তথ্য মুছে নতুন করে শুরু করুন"
                            >
                                <Text style={styles.secondaryButtonText}>
                                    সব তথ্য মুছে নতুন করে শুরু
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </SafeAreaView>
            );
        }

        return (
            <React.Fragment key={this.state.retryCount}>
                {this.props.children}
            </React.Fragment>
        );
    }
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#0B3D2E' },
    content: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 },
    emoji: { fontSize: 48, marginBottom: 16 },
    title: { fontSize: 24, fontWeight: '700', color: '#FFFFFF', textAlign: 'center', marginBottom: 12 },
    // rgba(255,255,255,0.85) on brand green #0B3D2E is well above 4.5:1.
    description: { fontSize: 16, color: 'rgba(255, 255, 255, 0.85)', textAlign: 'center', marginBottom: 12, lineHeight: 26 },
    descriptionEn: { fontSize: 14, color: 'rgba(255, 255, 255, 0.75)', textAlign: 'center', marginBottom: 32, lineHeight: 22 },
    buttonContainer: { width: '100%', gap: 16 },
    // White on #047857 = 5.48:1 (the old #10B981 was only 2.54:1).
    primaryButton: { backgroundColor: '#047857', paddingVertical: 16, borderRadius: 16, alignItems: 'center', minHeight: 52, justifyContent: 'center' },
    primaryButtonText: { color: '#FFFFFF', fontWeight: '700', fontSize: 17 },
    secondaryButton: { paddingVertical: 16, borderRadius: 16, alignItems: 'center', minHeight: 52, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(248, 113, 113, 0.55)', backgroundColor: 'rgba(248, 113, 113, 0.08)' },
    // #FCA5A5 on brand green #0B3D2E is above 4.5:1.
    secondaryButtonText: { color: '#FCA5A5', fontWeight: '600', fontSize: 16 },
});
