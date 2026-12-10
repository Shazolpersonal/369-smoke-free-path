/**
 * BackupSection — অগ্রগতির ব্যাকআপ (গাইড পর্দায় বসে)
 *
 * Offline backup with no new native dependency:
 *  - Export: the phone's own Share sheet (WhatsApp/Drive/Notes — send it
 *    to yourself) or copy to clipboard. The backup is a short text token.
 *  - Import: one tap reads the copied backup from the clipboard, or the
 *    user pastes it. It is validated and confirmed before anything changes;
 *    a wrong/incomplete backup never touches existing progress.
 */

import { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Share,
  Alert,
  ActivityIndicator,
} from "react-native";
import * as Clipboard from "expo-clipboard";
import { useProgress } from "../contexts/ProgressContext";
import { getFontFamily } from "../utils/fonts";
import { COLORS } from "../utils/theme";
import { formatDateKeyHumanReadable } from "../utils/timeSlotManager";
import { toBengaliNumber } from "../utils/bengaliNumber";

const f = (weight: "regular" | "semibold" | "bold") => getFontFamily(weight, "bn");

export function BackupSection() {
  const {
    storageWarning,
    dataIssue,
    journeyComplete,
    exportBackupText,
    previewBackupText,
    importBackupText,
    exportCorruptedData,
    resetAfterDataIssue,
    startNewJourney,
    retryLoad,
  } = useProgress();

  const [pasteText, setPasteText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const onShareBackup = () =>
    run(async () => {
      const text = exportBackupText();
      if (!text) {
        setMessage("এখন ব্যাকআপ নেওয়ার মতো অগ্রগতি নেই।");
        return;
      }
      try {
        await Share.share({ message: text, title: "ধোঁয়া-মুক্ত পথ — অগ্রগতির ব্যাকআপ" });
        setMessage("ব্যাকআপ পাঠানো হলে সেটি যত্নে রাখুন — নিজের WhatsApp-এ পাঠিয়ে রাখলেই চলবে।");
      } catch {
        setMessage("ব্যাকআপ পাঠানো যায়নি। “ব্যাকআপ কপি করুন” চেপে কোথাও রেখে দিন।");
      }
    });

  const onCopyBackup = () =>
    run(async () => {
      const text = exportBackupText();
      if (!text) {
        setMessage("এখন ব্যাকআপ নেওয়ার মতো অগ্রগতি নেই।");
        return;
      }
      try {
        await Clipboard.setStringAsync(text);
        setMessage("ব্যাকআপ কপি হয়েছে। এখন WhatsApp-এ নিজেকে পাঠিয়ে বা নোটে রেখে দিন।");
      } catch {
        setMessage("কপি করা যায়নি। আবার চেষ্টা করুন।");
      }
    });

  const confirmAndImport = (text: string) => {
    const preview = previewBackupText(text);
    if (!preview.ok || !preview.summary) {
      setMessage(preview.error || "ব্যাকআপের লেখা ঠিক নেই।");
      return;
    }
    const { startDate, completedDays, recordedDays } = preview.summary;
    Alert.alert(
      "ব্যাকআপ ফিরিয়ে আনবেন?",
      `শুরুর তারিখ: ${formatDateKeyHumanReadable(startDate, "bn")}\n` +
        `সম্পূর্ণ দিন: ${toBengaliNumber(completedDays)}টি (মোট ${toBengaliNumber(recordedDays)} দিনের তথ্য)\n\n` +
        "এটি বসালে এখনকার অগ্রগতি বদলে যাবে। আগের তথ্য আলাদা করে রাখা হবে।",
      [
        { text: "না, থাক", style: "cancel" },
        {
          text: "হ্যাঁ, ফিরিয়ে আনুন",
          onPress: () =>
            run(async () => {
              const result = await importBackupText(text);
              if (result.ok) {
                setPasteText("");
                setMessage("আলহামদুলিল্লাহ, আপনার অগ্রগতি ফিরে এসেছে।");
              } else {
                setMessage(result.error || "ব্যাকআপ বসানো যায়নি। আগের অগ্রগতি ঠিক আছে।");
              }
            }),
        },
      ]
    );
  };

  const onImportFromClipboard = () =>
    run(async () => {
      try {
        const text = await Clipboard.getStringAsync();
        if (!text || !text.trim()) {
          setMessage("কপি করা কিছু পাওয়া যায়নি। আগে ব্যাকআপ লেখাটা কপি করুন, তারপর এই বোতাম চাপুন।");
          return;
        }
        confirmAndImport(text);
      } catch {
        setMessage("কপি করা লেখা পড়া যায়নি। নিচের বাক্সে লেখাটা বসিয়ে চেষ্টা করুন।");
      }
    });

  const onShareCorrupted = () =>
    run(async () => {
      const raw = await exportCorruptedData();
      if (!raw) {
        setMessage("আলাদা করে রাখা তথ্য পাওয়া যায়নি।");
        return;
      }
      try {
        await Share.share({
          message: `ধোঁয়া-মুক্ত পথ (৩৬৯) — সমস্যাযুক্ত অগ্রগতির তথ্য:\n${raw}`,
          title: "অগ্রগতির তথ্য",
        });
      } catch {
        try {
          await Clipboard.setStringAsync(raw);
          setMessage("তথ্য কপি হয়েছে। যিনি সাহায্য করবেন, তাঁকে পাঠিয়ে দিন।");
        } catch {
          setMessage("তথ্য পাঠানো বা কপি করা যায়নি। আবার চেষ্টা করুন।");
        }
      }
    });

  const onResetAfterIssue = () => {
    Alert.alert(
      "নতুন করে শুরু করবেন?",
      "আগের তথ্য আলাদা করে রাখা থাকবে, মোছা হবে না। তবে অ্যাপে নতুন যাত্রা শুরু হবে। ব্যাকআপ থাকলে আগে সেটি ফিরিয়ে আনার চেষ্টা করুন।",
      [
        { text: "না, থাক", style: "cancel" },
        {
          text: "হ্যাঁ, নতুন শুরু",
          style: "destructive",
          onPress: () =>
            run(async () => {
              const ok = await resetAfterDataIssue();
              setMessage(
                ok
                  ? "নতুন যাত্রা শুরু হয়েছে। আল্লাহ ভরসা।"
                  : "নতুন শুরু করা যায়নি। আবার চেষ্টা করুন।"
              );
            }),
        },
      ]
    );
  };

  const onStartNewJourney = () => {
    Alert.alert(
      "নতুন যাত্রা শুরু করবেন?",
      "শেষ যাত্রাটা আলাদা করে রাখা হবে। তবু আগে ব্যাকআপ নিয়ে রাখা ভালো। নতুন যাত্রা আজ থেকে শুরু হবে।",
      [
        { text: "না, থাক", style: "cancel" },
        {
          text: "হ্যাঁ, নতুন যাত্রা",
          onPress: () =>
            run(async () => {
              const ok = await startNewJourney();
              setMessage(
                ok
                  ? "নতুন যাত্রা শুরু হয়েছে। বিসমিল্লাহ।"
                  : "নতুন যাত্রা শুরু করা যায়নি। আগে ব্যাকআপ নিয়ে আবার চেষ্টা করুন।"
              );
            }),
        },
      ]
    );
  };

  return (
    <View style={s.section}>
      <Text style={[s.title, { fontFamily: f("bold") }]}>আমার অগ্রগতির ব্যাকআপ</Text>
      <View style={s.card}>
        {storageWarning ? (
          <View style={s.warningBox} accessibilityRole="alert">
            <Text style={[s.warningText, { fontFamily: f("semibold") }]}>{storageWarning}</Text>
          </View>
        ) : null}

        {journeyComplete ? (
          <View style={s.doneBox}>
            <Text style={[s.doneTitle, { fontFamily: f("bold") }]}>
              মাশাআল্লাহ! ৩৬৯ দিনের যাত্রা সম্পূর্ণ
            </Text>
            <Text style={[s.body, { fontFamily: f("regular") }]}>
              আপনার অগ্রগতি ব্যাকআপ নিয়ে যত্নে রাখুন। চাইলে নতুন যাত্রাও শুরু করতে
              পারেন। মনে করিয়ে দেওয়ার বার্তা আর না চাইলে ওপরের সুইচটি বন্ধ করে দিন।
            </Text>
            <TouchableOpacity
              style={s.secondaryBtn}
              onPress={onStartNewJourney}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="নতুন যাত্রা শুরু করুন"
            >
              <Text style={[s.secondaryBtnText, { fontFamily: f("bold") }]}>
                নতুন যাত্রা শুরু করুন
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        <Text style={[s.body, { fontFamily: f("regular") }]}>
          ফোন বদলালে বা অ্যাপ মুছে গেলে অগ্রগতি হারিয়ে যেতে পারে। মাঝে মাঝে
          ব্যাকআপ নিয়ে নিজের WhatsApp-এ পাঠিয়ে রাখুন। নতুন ফোনে সেই লেখাটা
          কপি করে এখানে ফিরিয়ে আনলেই অগ্রগতি ফিরে আসবে।
        </Text>

        <TouchableOpacity
          style={s.primaryBtn}
          onPress={onShareBackup}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="ব্যাকআপ পাঠান বা সেভ করুন"
        >
          <Text style={[s.primaryBtnText, { fontFamily: f("bold") }]}>
            ব্যাকআপ পাঠান / সেভ করুন
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={s.secondaryBtn}
          onPress={onCopyBackup}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="ব্যাকআপ কপি করুন"
        >
          <Text style={[s.secondaryBtnText, { fontFamily: f("bold") }]}>ব্যাকআপ কপি করুন</Text>
        </TouchableOpacity>

        <Text style={[s.subTitle, { fontFamily: f("bold") }]}>ব্যাকআপ ফিরিয়ে আনা</Text>
        <Text style={[s.body, { fontFamily: f("regular") }]}>
          আগের ব্যাকআপ লেখাটা কপি করুন, তারপর নিচের বোতাম চাপুন। ভুল লেখা দিলে
          এখনকার অগ্রগতির কিছু হবে না।
        </Text>
        <TouchableOpacity
          style={s.primaryBtn}
          onPress={onImportFromClipboard}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="কপি করা ব্যাকআপ থেকে ফিরিয়ে আনুন"
        >
          <Text style={[s.primaryBtnText, { fontFamily: f("bold") }]}>
            কপি করা ব্যাকআপ থেকে ফিরিয়ে আনুন
          </Text>
        </TouchableOpacity>

        <TextInput
          style={[s.input, { fontFamily: f("regular") }]}
          value={pasteText}
          onChangeText={setPasteText}
          placeholder="অথবা ব্যাকআপের লেখা এখানে বসান"
          placeholderTextColor="rgba(255,255,255,0.4)"
          multiline
          accessibilityLabel="ব্যাকআপের লেখা বসানোর বাক্স"
        />
        <TouchableOpacity
          style={[s.secondaryBtn, !pasteText.trim() && s.disabledBtn]}
          onPress={() => confirmAndImport(pasteText)}
          disabled={busy || !pasteText.trim()}
          accessibilityRole="button"
          accessibilityLabel="বসানো লেখা থেকে ফিরিয়ে আনুন"
        >
          <Text style={[s.secondaryBtnText, { fontFamily: f("bold") }]}>
            এই লেখা থেকে ফিরিয়ে আনুন
          </Text>
        </TouchableOpacity>

        {dataIssue ? (
          <View style={s.issueBox}>
            <Text style={[s.body, { fontFamily: f("regular") }]}>
              আগের তথ্যে সমস্যা আছে, তবে তা মোছা হয়নি। ব্যাকআপ থাকলে ওপরে থেকে
              ফিরিয়ে আনুন। না থাকলে তথ্যটা পাঠিয়ে সাহায্য নিতে পারেন, অথবা
              নতুন করে শুরু করতে পারেন।
            </Text>
            {dataIssue === "read-error" ? (
              <TouchableOpacity
                style={s.secondaryBtn}
                onPress={() => run(async () => retryLoad())}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="আবার পড়ার চেষ্টা করুন"
              >
                <Text style={[s.secondaryBtnText, { fontFamily: f("bold") }]}>
                  আবার পড়ার চেষ্টা করুন
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={s.secondaryBtn}
                onPress={onShareCorrupted}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel="আলাদা করে রাখা তথ্য পাঠান"
              >
                <Text style={[s.secondaryBtnText, { fontFamily: f("bold") }]}>
                  আলাদা করে রাখা তথ্য পাঠান
                </Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={s.dangerBtn}
              onPress={onResetAfterIssue}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel="নতুন করে শুরু করুন"
            >
              <Text style={[s.dangerBtnText, { fontFamily: f("bold") }]}>
                নতুন করে শুরু করুন
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {busy ? <ActivityIndicator color={COLORS.success} style={{ marginTop: 12 }} /> : null}
        {message ? (
          <Text style={[s.message, { fontFamily: f("semibold") }]} accessibilityRole="alert">
            {message}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  section: { paddingHorizontal: 24, paddingTop: 24 },
  title: { fontSize: 20, color: COLORS.textWhite, marginBottom: 12 },
  card: {
    backgroundColor: "rgba(255, 255, 255, 0.05)",
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.08)",
  },
  body: { fontSize: 15, color: "rgba(255,255,255,0.75)", lineHeight: 24 },
  subTitle: { fontSize: 17, color: COLORS.textWhite, marginTop: 20, marginBottom: 8 },
  warningBox: {
    backgroundColor: "rgba(245, 158, 11, 0.15)",
    borderColor: "rgba(245, 158, 11, 0.5)",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  warningText: { fontSize: 15, color: "#FCD34D", lineHeight: 23 },
  doneBox: {
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    borderColor: "rgba(16, 185, 129, 0.4)",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    gap: 8,
  },
  doneTitle: { fontSize: 17, color: COLORS.success, lineHeight: 25 },
  issueBox: { marginTop: 20, gap: 4 },
  primaryBtn: {
    backgroundColor: COLORS.success,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: "center",
    marginTop: 12,
    minHeight: 52,
    justifyContent: "center",
  },
  primaryBtnText: { fontSize: 16, color: "#06281C" },
  secondaryBtn: {
    borderColor: "rgba(255,255,255,0.35)",
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: "center",
    marginTop: 12,
    minHeight: 52,
    justifyContent: "center",
  },
  secondaryBtnText: { fontSize: 16, color: COLORS.textWhite },
  dangerBtn: {
    borderColor: "rgba(239, 68, 68, 0.6)",
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: "center",
    marginTop: 12,
    minHeight: 52,
    justifyContent: "center",
  },
  dangerBtnText: { fontSize: 16, color: "#FCA5A5" },
  disabledBtn: { opacity: 0.45 },
  input: {
    marginTop: 16,
    minHeight: 64,
    borderColor: "rgba(255,255,255,0.25)",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    color: COLORS.textWhite,
    fontSize: 14,
    textAlignVertical: "top",
  },
  message: { fontSize: 15, color: COLORS.goldLight, lineHeight: 23, marginTop: 16 },
});
