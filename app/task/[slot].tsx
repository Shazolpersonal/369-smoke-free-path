/**
 * Task Input Screen — Complete Rebuild
 *
 * The core screen where users type affirmations.
 * Dark theme with real-time highlighting, circular progress,
 * confetti animations, and donation prompt.
 *
 * Features:
 * - Custom header with golden back button, slot emoji, counter badge
 * - Affirmation display card with dark background and left accent bar
 * - Real-time 3-color highlighting (green/red/faded)
 * - Animated border color on input (green/red/neutral)
 * - Accuracy % display with contextual hints
 * - Auto-submit at 100%, manual submit at 80%+
 * - Brief success flash between repetitions
 * - Final success screen with confetti and donation prompt
 * - Haptic feedback on completion
 */

import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  KeyboardAvoidingView,
  ScrollView,
  Pressable,
  Keyboard,
  StyleSheet,
  TouchableOpacity,
  AppState,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Platform } from "react-native";
import { useLocalSearchParams, useRouter, Stack } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  useAnimatedProps,
  withSpring,
  withSequence,
  withTiming,
  withDelay,
  runOnJS,
  FadeIn,
  FadeOut,
  interpolateColor,
} from "react-native-reanimated";
import { ArrowLeft, CheckCircle } from "lucide-react-native";
import * as Haptics from "expo-haptics";
import { useProgress } from "../../contexts/ProgressContext";
import { getAffirmationByLanguage } from "../../utils/contentCycler";
import { getTargetCount } from "../../utils/repetitionTarget";
import {
  getValidationInfo,
  getHighlightSegments,
  getDisplayText,
} from "../../utils/textValidator";
import { RepetitionCounter } from "../../components/RepetitionCounter";
import { ConfettiBurst } from "../../components/ConfettiBurst";
import { DonationPrompt } from "../../components/DonationPrompt";
import { TimeSlot } from "../../types";
import { formatNumberByLanguage } from "../../utils/bengaliNumber";
import { getFontFamily } from "../../utils/fonts";
import {
  COLORS,
  GRADIENTS,
  SLOT_EMOJIS,
  SLOT_ACCENT_COLORS,
  SHADOWS,
  SPACING,
} from "../../utils/theme";
import {
  SPRING_CONFIG,
  AUTO_SUBMIT_DELAY,
  BRIEF_SUCCESS_DURATION,
  CONFETTI_PARTICLES,
  BRIEF_CONFETTI_DURATION,
  FINAL_CONFETTI_DURATION,
} from "../../utils/animations";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  getCurrentSlot,
  getTodayEffectiveDateKey,
  getSlotStartTimeColloquial,
} from "../../utils/timeSlotManager";
import {
  loadTaskDraft,
  saveTaskDraft,
  clearTaskDraft,
} from "../../utils/taskDraft";
import { getTaskAccess, isValidTimeSlot, isBulkInsert } from "../../utils/taskGuard";

// Minimum accuracy percentage to enable submit button
const MIN_ACCURACY_PERCENT = 80;

export default function TaskInputScreen() {
  const { slot } = useLocalSearchParams<{ slot: string }>();
  const router = useRouter();
  const progress = useProgress();
  const { totalElapsedDays, completeTask } = progress;
  const isProgressLoading = progress.isLoading === true;
  const { t, language } = useLanguage();
  const isBn = language === "bn";

  // ===== 1. DATA & STATE SETUP =====
  // ভুল স্লট নাম এলে পর্দা ভাঙবে না — নিচে সহজ ভাষায় কারণ দেখানো হবে।
  // হিসাবের জন্য নিরাপদ মান ধরা হয়, কিন্তু লেখা/জমা বন্ধ থাকে।
  const slotIsValid = isValidTimeSlot(slot);
  const timeSlot: TimeSlot = slotIsValid ? slot : "morning";
  const targetCount = getTargetCount(timeSlot);
  // Memoize targetText with language as explicit dependency so affirmation
  // always reflects the current app language (Bug 3 fix: language prop propagation)
  const targetText = useMemo(
    () => getAffirmationByLanguage(totalElapsedDays, timeSlot, language),
    [totalElapsedDays, timeSlot, language],
  );

  // Core states
  const [inputText, setInputText] = useState("");
  const [completedCount, setCompletedCount] = useState(0);
  const [showSuccess, setShowSuccess] = useState(false);
  const [showBriefFlash, setShowBriefFlash] = useState(false);
  const [showConfetti, setShowConfetti] = useState(false);
  const [showFinalConfetti, setShowFinalConfetti] = useState(false);
  // খসড়া ফিরিয়ে আনা হয়েছে কিনা / একবারে বড় লেখা বসানোর চেষ্টা হয়েছে কিনা
  const [draftRestored, setDraftRestored] = useState(false);
  const [pasteRejected, setPasteRejected] = useState(false);
  // বেলার যাচাই আবার চালানোর জন্য ঘড়ির টিক (প্রতি ৩০ সেকেন্ডে)
  const [clockTick, setClockTick] = useState(0);

  // Ref to prevent duplicate submissions
  const isSubmitting = useRef(false);
  // খসড়া: একবারই ফেরানো হবে, ফেরানোর আগে সংরক্ষণ চালু হবে না
  const draftLoadAttempted = useRef(false);
  const [draftReady, setDraftReady] = useState(false);
  const userEditedRef = useRef(false);
  const sessionFinishedRef = useRef(false);
  // অ্যাপ পেছনে গেলে তৎক্ষণাৎ সংরক্ষণের জন্য সর্বশেষ মান
  const latestDraftRef = useRef({ completedCount: 0, inputText: "" });
  latestDraftRef.current = { completedCount, inputText };

  // Animation values
  const successOpacity = useSharedValue(0);
  const successScale = useSharedValue(0.5);
  const contentOpacity = useSharedValue(1);
  const borderColorProgress = useSharedValue(0); // 0=neutral, 1=green, 2=red

  // ===== 2. SINGLE SOURCE OF TRUTH (useMemo) =====
  const displayText = useMemo(() => getDisplayText(targetText), [targetText]);

  const validation = useMemo(() => {
    const info = getValidationInfo(inputText, displayText);
    return {
      isCorrectPrefix: info.isCorrectSoFar,
      isCompleteMatch: info.isCompleteMatch,
      progressPercent: info.percent,
    };
  }, [inputText, displayText]);

  const highlightSegments = useMemo(() => {
    return getHighlightSegments(inputText, displayText);
  }, [inputText, displayText]);

  // ===== বেলার যাচাই =====
  // স্লট এখন খোলা ও আজকের এই বেলা অসম্পন্ন না হলে লেখা/জমা যাবে না।
  // শেষ সফল পর্দা দেখানোর সময় এই যাচাই সাফল্যের পর্দা লুকাবে না।
  useEffect(() => {
    const timer = setInterval(() => setClockTick((n) => n + 1), 30000);
    // টেস্ট পরিবেশে টাইমার যেন প্রক্রিয়া আটকে না রাখে (ফোনে কোনো প্রভাব নেই)
    (timer as unknown as { unref?: () => void })?.unref?.();
    return () => clearInterval(timer);
  }, []);

  const completedToday = slotIsValid
    ? progress.getProgressForDate?.(getTodayEffectiveDateKey())?.[timeSlot] === true
    : false;

  const access = useMemo(() => {
    if (showSuccess || sessionFinishedRef.current) {
      return { allowed: true as const, slot: timeSlot };
    }
    return getTaskAccess(slot, {
      currentSlot: getCurrentSlot(),
      completedToday,
    });
    // clockTick বদলালে সময় আবার যাচাই হয়
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, timeSlot, completedToday, showSuccess, clockTick]);

  // ===== অর্ধেক সেশনের খসড়া ফিরিয়ে আনা =====
  useEffect(() => {
    if (draftLoadAttempted.current) return;
    if (!slotIsValid || isProgressLoading) return;
    if (!access.allowed) {
      // বেলা বন্ধ/সম্পন্ন হলে খসড়া ফেরানো হবে না;
      // সম্পন্ন বেলার পুরনো খসড়া থাকলে মুছে ফেলা হয়
      if (access.reason === "completed") {
        clearTaskDraft();
      }
      draftLoadAttempted.current = true;
      setDraftReady(true);
      return;
    }
    draftLoadAttempted.current = true;
    let cancelled = false;
    (async () => {
      const draft = await loadTaskDraft({
        dateKey: getTodayEffectiveDateKey(),
        slot: timeSlot,
        targetCount,
      });
      if (cancelled) return;
      // খসড়া আসার আগেই ব্যবহারকারী লিখতে শুরু করলে তার লেখা মোছা হবে না
      if (draft && !userEditedRef.current) {
        setCompletedCount(draft.completedCount);
        // ভাষা বদলে গেলে আগের ভাষার চলতি লেখা ফেরানো হয় না, বার সংখ্যা থাকে
        setInputText(draft.language === language ? draft.inputText : "");
        setDraftRestored(true);
      }
      setDraftReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [slotIsValid, isProgressLoading, access, timeSlot, targetCount, language]);

  // ===== খসড়া সংরক্ষণ (লেখা বদলালে, অল্প দেরিতে) =====
  useEffect(() => {
    if (!draftReady || !slotIsValid || sessionFinishedRef.current) return;
    const timer = setTimeout(() => {
      if (sessionFinishedRef.current) return;
      if (completedCount === 0 && inputText.length === 0) {
        clearTaskDraft();
        return;
      }
      saveTaskDraft({
        version: 1,
        dateKey: getTodayEffectiveDateKey(),
        slot: timeSlot,
        language,
        completedCount,
        inputText,
        updatedAt: Date.now(),
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [draftReady, slotIsValid, timeSlot, language, completedCount, inputText]);

  // অ্যাপ পেছনে গেলে বা পর্দা ছাড়লে তৎক্ষণাৎ সংরক্ষণ
  useEffect(() => {
    const saveNow = () => {
      if (!draftReady || !slotIsValid || sessionFinishedRef.current) return;
      const { completedCount: count, inputText: text } = latestDraftRef.current;
      if (count === 0 && text.length === 0) return;
      saveTaskDraft({
        version: 1,
        dateKey: getTodayEffectiveDateKey(),
        slot: timeSlot,
        language,
        completedCount: count,
        inputText: text,
        updatedAt: Date.now(),
      });
    };
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" || state === "inactive") saveNow();
    });
    return () => {
      subscription.remove();
      saveNow();
    };
  }, [draftReady, slotIsValid, timeSlot, language]);

  // Shake animation for incorrect input
  const shakeOffset = useSharedValue(0);
  const triggerShake = useCallback(() => {
    shakeOffset.value = withSequence(
      withTiming(-8, { duration: 50 }),
      withTiming(8, { duration: 50 }),
      withTiming(-8, { duration: 50 }),
      withTiming(8, { duration: 50 }),
      withTiming(0, { duration: 50 }),
    );
  }, [shakeOffset]);

  useEffect(() => {
    if (!validation.isCorrectPrefix && inputText.length > 0) {
      triggerShake();
    }
  }, [validation.isCorrectPrefix, inputText.length, triggerShake]);

  // ===== BORDER COLOR ANIMATION =====
  useEffect(() => {
    if (inputText.length === 0) {
      borderColorProgress.value = withTiming(0, { duration: 200 });
    } else if (!validation.isCorrectPrefix) {
      borderColorProgress.value = withTiming(2, { duration: 200 });
    } else {
      borderColorProgress.value = withTiming(1, { duration: 200 });
    }
  }, [inputText, validation.isCorrectPrefix]);

  const inputBorderStyle = useAnimatedStyle(() => {
    const borderColor = interpolateColor(
      borderColorProgress.value,
      [0, 1, 2],
      [COLORS.darkBorder, COLORS.success, COLORS.error],
    );
    return {
      borderColor,
      transform: [{ translateX: shakeOffset.value }],
    };
  });

  // ===== NAVIGATION CALLBACK =====
  const navigateBack = useCallback(() => {
    if (router.canGoBack?.()) {
      router.back();
    } else if (router.replace) {
      router.replace("/");
    } else {
      router.back();
    }
  }, [router]);

  // ===== লেখা বদল: একবারে বড় লেখা বসানো আটকানো =====
  // স্বাভাবিক টাইপিং ও শব্দ-পরামর্শ চলবে; পুরো বাক্য পেস্ট/ভয়েসে
  // একবারে বসালে প্রত্যাখ্যান করা হয় (সীমা utils/taskGuard.ts-এ)।
  const handleChangeText = useCallback(
    (next: string) => {
      if (isBulkInsert(inputText, next)) {
        setPasteRejected(true);
        return;
      }
      setPasteRejected(false);
      userEditedRef.current = true;
      setInputText(next);
    },
    [inputText],
  );

  // ===== 4. SUBMISSION LOGIC =====
  const handleSubmission = useCallback(async () => {
    // জমা দেওয়ার মুহূর্তেও বেলা যাচাই — বন্ধ/সম্পন্ন বেলায় জমা হবে না
    const accessNow = getTaskAccess(slot, {
      currentSlot: getCurrentSlot(),
      completedToday:
        progress.getProgressForDate?.(getTodayEffectiveDateKey())?.[timeSlot] ===
        true,
    });
    if (!accessNow.allowed) {
      setClockTick((n) => n + 1);
      return;
    }
    const newCount = completedCount + 1;
    isSubmitting.current = true;
    if (newCount >= targetCount) {
      // সেশন শেষ — খসড়া আর সংরক্ষণ হবে না, পুরনোটা মুছে যাবে
      sessionFinishedRef.current = true;
      clearTaskDraft();
    }

    // Clear input
    setInputText("");

    // Haptic feedback
    try {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      // Haptics not available (e.g., simulator)
    }

    // ===== 5. FINAL COMPLETION FLOW =====
    if (newCount >= targetCount) {
      // Final completion — dismiss keyboard only here
      Keyboard.dismiss();

      setShowSuccess(true);
      setShowFinalConfetti(true);

      // Fade out content and show success
      contentOpacity.value = withTiming(0, { duration: 300 });
      successOpacity.value = withTiming(1, { duration: 400 });
      successScale.value = withSpring(1, SPRING_CONFIG);

      // Mark task as complete
      await completeTask(timeSlot);

      // Update count
      setCompletedCount(newCount);
    } else {
      // Brief success flash — keyboard stays up
      setShowBriefFlash(true);
      setShowConfetti(true);
      setCompletedCount(newCount);

      // Hide flash after duration
      setTimeout(() => {
        setShowBriefFlash(false);
        setShowConfetti(false);
        isSubmitting.current = false;
      }, BRIEF_SUCCESS_DURATION);
    }
  }, [
    completedCount,
    targetCount,
    timeSlot,
    slot,
    progress,
    completeTask,
    contentOpacity,
    successOpacity,
    successScale,
  ]);

  // ===== AUTO-SUBMIT ON COMPLETE MATCH =====
  useEffect(() => {
    if (
      validation.isCompleteMatch &&
      inputText.length > 0 &&
      !isSubmitting.current
    ) {
      const timer = setTimeout(() => {
        if (!isSubmitting.current) {
          handleSubmission();
        }
      }, AUTO_SUBMIT_DELAY);
      return () => clearTimeout(timer);
    }
  }, [validation.isCompleteMatch, inputText.length, handleSubmission]);

  // Button enabled at >= 80%, but disabled when complete match triggers auto-submit
  const isButtonEnabled =
    access.allowed &&
    validation.isCorrectPrefix &&
    validation.progressPercent >= MIN_ACCURACY_PERCENT &&
    !isSubmitting.current &&
    !showSuccess &&
    !validation.isCompleteMatch;

  // ===== MANUAL SUBMIT =====
  const handleManualSubmit = () => {
    if (isButtonEnabled && !isSubmitting.current) {
      handleSubmission();
    }
  };

  // ===== HINT MESSAGE =====
  const getHintMessage = () => {
    if (validation.progressPercent === 100 && validation.isCompleteMatch) {
      return t("task.autoSubmitting");
    }
    if (validation.progressPercent >= MIN_ACCURACY_PERCENT) {
      return t("task.readyToSubmit");
    }
    if (inputText.length === 0) {
      return t("task.accuracyHint");
    }
    return t("task.needPercent", {
      n: formatNumberByLanguage(MIN_ACCURACY_PERCENT, language),
    });
  };

  // ===== ACCENT COLORS =====
  const accentColors = SLOT_ACCENT_COLORS[timeSlot];

  // ===== অপেক্ষা / বন্ধ বেলার পর্দা =====
  // তথ্য লোড হওয়ার আগে বা বেলা বন্ধ/সম্পন্ন হলে লেখার জায়গা দেখানো হয় না;
  // সহজ ভাষায় কারণ ও ফেরার পথ দেখানো হয়।
  if ((isProgressLoading || !access.allowed) && !showSuccess) {
    const slotNameBn =
      timeSlot === "morning" ? "সকাল" : timeSlot === "noon" ? "দুপুর" : "রাত";
    const slotNameEn =
      timeSlot === "morning" ? "Morning" : timeSlot === "noon" ? "Noon" : "Night";
    const startTimeEn =
      timeSlot === "morning"
        ? "8:00 AM"
        : timeSlot === "noon"
          ? "1:00 PM"
          : "6:00 PM";

    let title: string;
    let body: string;
    if (isProgressLoading) {
      title = isBn ? "অপেক্ষা করুন" : "Please wait";
      body = isBn ? "তথ্য লোড হচ্ছে..." : "Loading your progress...";
    } else if (!access.allowed && access.reason === "invalid-slot") {
      title = isBn ? "এই পর্দা খোলা যাচ্ছে না" : "This screen cannot be opened";
      body = isBn
        ? "লেখার বেলা ঠিকমতো বোঝা যাচ্ছে না। হোম থেকে চলতি বেলার কার্ডে চাপ দিয়ে আবার আসুন।"
        : "The writing time could not be identified. Please go back home and tap the current time card.";
    } else if (!access.allowed && access.reason === "completed") {
      title = isBn
        ? `আজকের ${slotNameBn}ের লেখা সম্পন্ন`
        : `${slotNameEn} writing is complete for today`;
      body = isBn
        ? "আলহামদুলিল্লাহ, এই বেলার লেখা আজ ইতিমধ্যে শেষ হয়েছে। পরের বেলায় আবার আসুন।"
        : "Alhamdulillah, this session is already done today. Please come back at the next time.";
    } else {
      title = isBn
        ? `এখন ${slotNameBn}ের লেখার সময় নয়`
        : `It is not time for the ${slotNameEn.toLowerCase()} writing`;
      body = isBn
        ? `${slotNameBn}ের লেখা ${getSlotStartTimeColloquial(timeSlot)}য় খুলবে। তখন এসে লিখুন, ইনশাআল্লাহ।`
        : `The ${slotNameEn.toLowerCase()} writing opens at ${startTimeEn}. Please come back then, in shaa Allah.`;
    }

    return (
      <LinearGradient colors={GRADIENTS.taskScreenBg} style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1 }}>
          <View style={styles.header}>
            <TouchableOpacity
              onPress={navigateBack}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <ArrowLeft size={24} color={COLORS.goldLight} />
            </TouchableOpacity>
          </View>
          <View style={styles.blockedContainer}>
            <View style={styles.blockedCard}>
              <Text
                style={[
                  styles.blockedTitle,
                  { fontFamily: getFontFamily("bold", language) },
                ]}
              >
                {title}
              </Text>
              <Text
                style={[
                  styles.blockedBody,
                  { fontFamily: getFontFamily("regular", language) },
                ]}
              >
                {body}
              </Text>
              <TouchableOpacity
                onPress={navigateBack}
                style={styles.blockedButton}
                accessibilityRole="button"
                accessibilityLabel={t("task.backToDashboard")}
                activeOpacity={0.8}
              >
                <LinearGradient
                  colors={GRADIENTS.emerald}
                  style={styles.blockedButtonGradient}
                >
                  <Text
                    style={[
                      styles.blockedButtonText,
                      { fontFamily: getFontFamily("bold", language) },
                    ]}
                  >
                    {t("task.backToDashboard")}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </View>
        </SafeAreaView>
      </LinearGradient>
    );
  }

  return (
    <>
      <LinearGradient colors={GRADIENTS.taskScreenBg} style={{ flex: 1 }}>
        <SafeAreaView style={{ flex: 1 }}>
          {/* ===== CUSTOM HEADER ===== */}
          <View style={styles.header}>
            <TouchableOpacity
              onPress={navigateBack}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <ArrowLeft size={24} color={COLORS.goldLight} />
            </TouchableOpacity>
            <View style={styles.headerCenter}>
              <Text style={styles.headerEmoji}>{SLOT_EMOJIS[timeSlot]}</Text>
              <Text
                style={[
                  styles.headerTitle,
                  { fontFamily: getFontFamily("semibold", language) },
                ]}
              >
                {timeSlot === "morning"
                  ? t("task.morningAffirmation")
                  : timeSlot === "noon"
                    ? t("task.afternoonAffirmation")
                    : t("task.eveningAffirmation")}
              </Text>
            </View>
            <View style={styles.counterBadge}>
              <Text
                style={[
                  styles.counterText,
                  { fontFamily: getFontFamily("bold", language) },
                ]}
              >
                {formatNumberByLanguage(completedCount, language)}/
                {formatNumberByLanguage(targetCount, language)}
              </Text>
            </View>
          </View>

          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            style={{ flex: 1 }}
            keyboardVerticalOffset={0}
          >
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ flexGrow: 1 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* ===== MAIN CONTENT ===== */}
              {!showSuccess && (
                <Animated.View style={[{ flex: 1, opacity: contentOpacity }]}>
                  {/* Circular Progress Ring */}
                  <RepetitionCounter
                    completed={completedCount}
                    total={targetCount}
                  />

                  {/* Affirmation Display Card */}
                  <View style={styles.cardContainer}>
                    <View style={styles.affirmationCard}>
                      {/* Left accent bar */}
                      <LinearGradient
                        colors={[accentColors.start, accentColors.end]}
                        style={styles.cardAccentBar}
                      />
                      <View style={styles.cardContent}>
                        <Text
                          style={[
                            styles.cardLabel,
                            { fontFamily: getFontFamily("regular", language) },
                          ]}
                        >
                          {t("task.instruction")}
                        </Text>
                        {inputText.length > 0 ? (
                          <Text
                            style={[
                              styles.affirmationText,
                              { fontFamily: getFontFamily("medium", language) },
                            ]}
                          >
                            <Text style={styles.correctText}>
                              {highlightSegments.correct}
                            </Text>
                            {highlightSegments.incorrect ? (
                              <Text
                                style={styles.incorrectText}
                                accessibilityHint={t("task.errorHint")}
                              >
                                {highlightSegments.incorrect}
                              </Text>
                            ) : null}
                            <Text style={styles.remainingText}>
                              {highlightSegments.remaining}
                            </Text>
                          </Text>
                        ) : (
                          <Text
                            style={[
                              styles.affirmationText,
                              { fontFamily: getFontFamily("medium", language) },
                            ]}
                          >
                            {displayText}
                          </Text>
                        )}
                      </View>
                    </View>
                  </View>

                  {/* Progress Feedback */}
                  {inputText.length > 0 && (
                    <Animated.View
                      entering={FadeIn.duration(200)}
                      style={styles.progressFeedback}
                    >
                      {validation.isCorrectPrefix ? (
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          {validation.progressPercent >=
                            MIN_ACCURACY_PERCENT && (
                            <Animated.View entering={FadeIn}>
                              <CheckCircle size={14} color={COLORS.success} />
                            </Animated.View>
                          )}
                          <Text
                            style={[
                              styles.progressCorrect,
                              { fontFamily: getFontFamily("medium", language) },
                            ]}
                          >
                            {t("task.accuracy")}{" "}
                            {formatNumberByLanguage(
                              validation.progressPercent,
                              language,
                            )}
                            %
                          </Text>
                        </View>
                      ) : (
                        <Text
                          style={[
                            styles.progressError,
                            { fontFamily: getFontFamily("medium", language) },
                          ]}
                        >
                          {t("task.errorHint")}
                        </Text>
                      )}
                    </Animated.View>
                  )}

                  {/* Text Input */}
                  <View style={styles.inputContainer}>
                    <Animated.View
                      style={[styles.inputWrapper, inputBorderStyle]}
                    >
                      <TextInput
                        style={[
                          styles.textInput,
                          { fontFamily: getFontFamily("medium", language) },
                        ]}
                        placeholder={t("task.placeholder")}
                        placeholderTextColor="rgba(255,255,255,0.72)"
                        value={inputText}
                        onChangeText={handleChangeText}
                        multiline
                        textAlignVertical="top"
                        autoFocus
                        editable={!showSuccess}
                        // Security/Integrity props to prevent bypassing the core typing task
                        // and to prevent sensitive affirmation phrasing from leaking to keyboard learning algorithms
                        autoComplete="off"
                        autoCorrect={false}
                        autoCapitalize="none"
                        contextMenuHidden={true}
                        spellCheck={false}
                        importantForAutofill="no"
                        dataDetectorTypes="none"
                        maxLength={displayText.length + 40} // বাক্যের চেয়ে অনেক বেশি লেখা জমতে দেওয়া হয় না
                        keyboardAppearance="dark"
                        accessibilityLabel={t("task.placeholder")}
                        accessibilityHint={
                          t("task.inputHint") ||
                          "Enter the affirmation exactly as shown above"
                        }
                      />
                    </Animated.View>
                  </View>

                  {/* খসড়া / পেস্টের বার্তা */}
                  {(draftRestored || pasteRejected || completedCount > 0) && (
                    <View style={styles.noticeContainer}>
                      {pasteRejected ? (
                        <Text
                          style={[
                            styles.noticeTextWarning,
                            { fontFamily: getFontFamily("medium", language) },
                          ]}
                        >
                          {isBn
                            ? "একবারে অনেকটা লেখা বসানো যাবে না। অনুগ্রহ করে নিজে টাইপ করুন।"
                            : "A large amount of text cannot be pasted at once. Please type it yourself."}
                        </Text>
                      ) : draftRestored ? (
                        <Text
                          style={[
                            styles.noticeText,
                            { fontFamily: getFontFamily("medium", language) },
                          ]}
                        >
                          {isBn
                            ? "আগের অর্ধেক লেখা ফিরিয়ে আনা হয়েছে — এখান থেকে চালিয়ে যান।"
                            : "Your unfinished writing was restored — continue from here."}
                        </Text>
                      ) : (
                        <Text
                          style={[
                            styles.noticeText,
                            { fontFamily: getFontFamily("regular", language) },
                          ]}
                        >
                          {isBn
                            ? "লেখা নিজে থেকে সংরক্ষিত হচ্ছে; মাঝপথে বের হলেও আবার এখান থেকে শুরু হবে।"
                            : "Your writing is saved automatically; you can leave and continue from here."}
                        </Text>
                      )}
                    </View>
                  )}

                  {/* Accuracy & Submit */}
                  <View style={styles.submitArea}>
                    <View style={styles.hintContainer}>
                      <Text
                        style={[
                          styles.hintText,
                          { fontFamily: getFontFamily("regular", language) },
                        ]}
                      >
                        {getHintMessage()}
                      </Text>
                    </View>

                    <Pressable
                      onPress={handleManualSubmit}
                      disabled={!isButtonEnabled}
                      accessibilityRole="button"
                      accessibilityLabel={t("task.submit")}
                      accessibilityHint={
                        t("task.submitHint") ||
                        "Submits your current text and advances the counter"
                      }
                      accessibilityState={{ disabled: !isButtonEnabled }}
                      style={({ pressed }) => [
                        styles.submitButton,
                        !isButtonEnabled && styles.submitButtonDisabled,
                        pressed &&
                          isButtonEnabled &&
                          styles.submitButtonPressed,
                        isButtonEnabled && SHADOWS.glow,
                      ]}
                    >
                      {isButtonEnabled ? (
                        <LinearGradient
                          colors={GRADIENTS.emerald}
                          style={styles.submitGradient}
                        >
                          <Text
                            style={[
                              styles.submitText,
                              {
                                fontFamily: getFontFamily("semibold", language),
                              },
                            ]}
                          >
                            {t("task.submit")}
                          </Text>
                        </LinearGradient>
                      ) : (
                        <View style={styles.submitGradientDisabled}>
                          <Text
                            style={[
                              styles.submitTextDisabled,
                              {
                                fontFamily: getFontFamily("semibold", language),
                              },
                            ]}
                          >
                            {t("task.submit")}
                          </Text>
                        </View>
                      )}
                    </Pressable>
                  </View>
                </Animated.View>
              )}

              {/* Deleted duplicate success screens from inside ScrollView */}
            </ScrollView>
          </KeyboardAvoidingView>

          {/* ===== BRIEF SUCCESS FLASH ===== */}
          {showBriefFlash && (
            <Animated.View
              entering={FadeIn.duration(200)}
              exiting={FadeOut.duration(200)}
              style={styles.briefFlash}
            >
              <Text style={styles.briefFlashEmoji}>✨</Text>
              <Text
                style={[
                  styles.briefFlashTitle,
                  { fontFamily: getFontFamily("bold", language) },
                ]}
              >
                {t("task.mashaAllah")}
              </Text>
              <Text
                style={[
                  styles.briefFlashCounter,
                  { fontFamily: getFontFamily("medium", language) },
                ]}
              >
                {formatNumberByLanguage(completedCount, language)}/
                {formatNumberByLanguage(targetCount, language)}{" "}
                {t("task.completedNiyyah")}
              </Text>
            </Animated.View>
          )}

          {/* ===== FINAL SUCCESS SCREEN ===== */}
          {showSuccess && (
            <Animated.View
              entering={FadeIn.duration(400)}
              style={[
                StyleSheet.absoluteFill,
                styles.successContainer,
                {
                  opacity: successOpacity,
                  transform: [{ scale: successScale }],
                  backgroundColor: COLORS.primary,
                },
              ]}
            >
              <LinearGradient
                colors={GRADIENTS.emerald}
                style={styles.successCircle}
              >
                <CheckCircle size={50} color="#FFFFFF" strokeWidth={2.5} />
              </LinearGradient>

              <Text
                style={[
                  styles.successTitle,
                  { fontFamily: getFontFamily("bold", language) },
                ]}
              >
                {t("task.alhamdulillahComplete")}
              </Text>

              <Text
                style={[
                  styles.successMessage,
                  { fontFamily: getFontFamily("medium", language) },
                ]}
              >
                {t("task.completeDua")}
              </Text>

              <View
                style={{
                  flex: 1,
                  justifyContent: "flex-end",
                  paddingBottom: 24,
                  width: "100%",
                  alignItems: "center",
                }}
              >
                <DonationPrompt />
                <TouchableOpacity
                  style={styles.dashboardButton}
                  onPress={navigateBack}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={t("task.backToDashboard")}
                >
                  <LinearGradient
                    colors={GRADIENTS.emerald}
                    style={styles.dashboardButtonGradient}
                  >
                    <Text
                      style={[
                        styles.dashboardButtonText,
                        { fontFamily: getFontFamily("bold", language) },
                      ]}
                    >
                      {t("task.backToDashboard")}
                    </Text>
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            </Animated.View>
          )}

          {/* ===== CONFETTI ===== */}
          {showConfetti && (
            <ConfettiBurst
              count={CONFETTI_PARTICLES.brief}
              duration={BRIEF_CONFETTI_DURATION}
            />
          )}
          {showFinalConfetti && (
            <ConfettiBurst
              count={CONFETTI_PARTICLES.final}
              duration={FINAL_CONFETTI_DURATION}
            />
          )}
        </SafeAreaView>
      </LinearGradient>
    </>
  );
}

const styles = StyleSheet.create({
  // ===== HEADER =====
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: SPACING.md,
    paddingVertical: 12,
  },
  backButton: {
    padding: 8,
  },
  headerCenter: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  headerEmoji: {
    fontSize: 20,
    marginRight: 8,
  },
  headerTitle: {
    fontSize: 16,
    color: COLORS.textWhite,
  },
  counterBadge: {
    backgroundColor: "rgba(16, 185, 129, 0.15)",
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  counterText: {
    fontSize: 14,
    color: COLORS.success,
  },

  // ===== AFFIRMATION CARD =====
  cardContainer: {
    paddingHorizontal: 20,
    paddingTop: 4,
  },
  affirmationCard: {
    backgroundColor: COLORS.darkCard,
    borderRadius: 16,
    flexDirection: "row",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    ...SHADOWS.md,
  },
  cardAccentBar: {
    width: 5,
  },
  cardContent: {
    flex: 1,
    padding: 20,
  },
  cardLabel: {
    fontSize: 12,
    // গাঢ় কার্ডের ওপর contrast প্রায় ৯.৬:১ (আগে ০.৪-এ ছিল ৩.৮:১)
    color: "rgba(255,255,255,0.72)",
    marginBottom: 12,
  },
  affirmationText: {
    fontSize: 19,
    color: COLORS.textWhite,
    lineHeight: 32,
  },
  correctText: {
    color: COLORS.success,
  },
  incorrectText: {
    color: COLORS.error,
    textDecorationLine: "underline",
  },
  remainingText: {
    // পড়ে লিখতে হয় বলে বাকি অংশ স্পষ্ট: গাঢ় কার্ড (#0F172A)-এর ওপর
    // সাদা ০.৭৫-এর contrast প্রায় ১০.৩:১ (আগে ০.৩৫-এ ছিল মাত্র ৩.২:১)
    color: "rgba(255,255,255,0.75)",
  },

  // ===== PROGRESS FEEDBACK =====
  progressFeedback: {
    paddingHorizontal: SPACING.lg,
    paddingTop: 8,
    flexDirection: "row",
    justifyContent: "center",
  },
  progressCorrect: {
    fontSize: 14,
    color: COLORS.success,
  },
  progressError: {
    fontSize: 14,
    color: COLORS.error,
  },

  // ===== INPUT =====
  inputContainer: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 8,
  },
  inputWrapper: {
    backgroundColor: COLORS.darkInput,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: COLORS.darkBorder,
  },
  textInput: {
    fontSize: 17,
    color: COLORS.textWhite,
    padding: 20,
    minHeight: 130,
    textAlignVertical: "top",
  },

  // ===== SUBMIT AREA =====
  submitArea: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    marginTop: "auto" as any,
  },
  hintContainer: {
    marginBottom: 12,
  },
  hintText: {
    fontSize: 13,
    color: "rgba(255,255,255,0.72)",
    textAlign: "center",
  },
  submitButton: {
    borderRadius: 16,
    overflow: "hidden",
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitButtonPressed: {
    transform: [{ scale: 0.96 }],
  },
  submitGradient: {
    paddingVertical: SPACING.md,
    alignItems: "center",
    borderRadius: 16,
    minHeight: 52,
    justifyContent: "center",
  },
  submitGradientDisabled: {
    paddingVertical: SPACING.md,
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.1)",
    borderRadius: 16,
    minHeight: 52,
    justifyContent: "center",
  },
  submitText: {
    fontSize: 18,
    color: COLORS.textWhite,
  },
  submitTextDisabled: {
    fontSize: 18,
    color: "rgba(255,255,255,0.65)",
  },

  // ===== NOTICES (খসড়া / পেস্ট) =====
  noticeContainer: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 8,
  },
  noticeText: {
    fontSize: 13,
    color: "rgba(255,255,255,0.75)",
    textAlign: "center",
    lineHeight: 20,
  },
  noticeTextWarning: {
    fontSize: 13,
    // গাঢ় পটভূমিতে contrast ৪.৫:১-এর বেশি
    color: "#FCD34D",
    textAlign: "center",
    lineHeight: 20,
  },

  // ===== BLOCKED / LOADING =====
  blockedContainer: {
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingBottom: 48,
  },
  blockedCard: {
    backgroundColor: COLORS.darkCard,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.06)",
    padding: 24,
    ...SHADOWS.md,
  },
  blockedTitle: {
    fontSize: 20,
    color: COLORS.textWhite,
    textAlign: "center",
    lineHeight: 30,
  },
  blockedBody: {
    fontSize: 15,
    color: "rgba(255,255,255,0.8)",
    textAlign: "center",
    lineHeight: 24,
    marginTop: 12,
  },
  blockedButton: {
    marginTop: 24,
    borderRadius: 16,
    overflow: "hidden",
  },
  blockedButtonGradient: {
    paddingVertical: SPACING.md,
    alignItems: "center",
    borderRadius: 16,
    minHeight: 52,
    justifyContent: "center",
  },
  blockedButtonText: {
    fontSize: 17,
    color: COLORS.textWhite,
  },

  // ===== FINAL SUCCESS =====
  successContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: SPACING.lg,
  },
  successCircle: {
    width: 100,
    height: 100,
    borderRadius: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  successTitle: {
    fontSize: 28,
    color: COLORS.textWhite,
    marginTop: SPACING.lg,
    textAlign: "center",
  },
  successMessage: {
    fontSize: 17,
    color: COLORS.textMuted,
    marginTop: 12,
    textAlign: "center",
    lineHeight: 26,
  },
  dashboardButton: {
    marginTop: 32,
    width: "100%",
    borderRadius: 16,
    overflow: "hidden",
  },
  dashboardButtonGradient: {
    paddingVertical: SPACING.md,
    alignItems: "center",
    borderRadius: 16,
  },
  dashboardButtonText: {
    fontSize: 18,
    color: COLORS.textWhite,
  },

  // ===== BRIEF FLASH =====
  briefFlash: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: "rgba(16, 185, 129, 0.92)",
    paddingVertical: 14,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 100,
    gap: 10,
  },
  briefFlashEmoji: {
    fontSize: 20,
  },
  briefFlashTitle: {
    fontSize: 16,
    color: COLORS.textWhite,
  },
  briefFlashCounter: {
    fontSize: 14,
    color: "rgba(255,255,255,0.8)",
  },
});
