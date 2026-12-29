import { Ionicons } from "@expo/vector-icons";
import { useClerk } from "@clerk/clerk-expo";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import DeletionReasonStep from "../components/account/DeletionReasonStep";
import {
  AccountDeletionError,
  DELETION_REASON_LABELS,
  clearLocalAccountData,
  deleteMyAccount,
  submitAccountDeletionReason,
  verifySessionAfterTimeout,
  type DeletionReason,
} from "../utils/accountDeletion";
import { authUtils, type LoginProvider } from "../utils/authUtils";
import TokenUtils from "../utils/tokenUtils";

type DeleteStep = "reason" | "confirm";

export default function DeleteAccountScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { signOut } = useClerk();

  const [step, setStep] = useState<DeleteStep>("reason");
  const [selectedReason, setSelectedReason] = useState<DeletionReason | null>(
    null
  );
  const [reasonDetails, setReasonDetails] = useState("");
  const [provider, setProvider] = useState<LoginProvider | null>(null);
  const [providerLoaded, setProviderLoaded] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rateLimited, setRateLimited] = useState(false);
  const [supportRequired, setSupportRequired] = useState(false);

  const submittingRef = useRef(false);
  const serverFailureCountRef = useRef(0);
  const submittedReasonSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    let mounted = true;
    authUtils
      .getLoginProvider()
      .then((storedProvider) => {
        if (!mounted) return;
        setProvider(storedProvider);
        setProviderLoaded(true);
      })
      .catch(() => {
        if (mounted) {
          setProvider(null);
          setProviderLoaded(true);
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  const requiresPassword = provider !== "clerk";
  const requiresReasonDetails = selectedReason === "other";
  const reasonReady =
    selectedReason !== null &&
    (!requiresReasonDetails || reasonDetails.trim().length > 0);
  const confirmationMatches = confirmation.trim().toUpperCase() === "DELETE";
  const passwordReady = !requiresPassword || password.length > 0;
  const canContinue =
    reasonReady && !submitting && !rateLimited && !supportRequired;
  const canSubmit =
    providerLoaded &&
    reasonReady &&
    confirmationMatches &&
    passwordReady &&
    !submitting &&
    !rateLimited &&
    !supportRequired;

  const finishDeletedSession = useCallback(async () => {
    await clearLocalAccountData(queryClient);
    try {
      await signOut();
    } catch {
      // Clerk session may not exist for email/password accounts
    }
    router.replace("/auth/login");
  }, [queryClient, router, signOut]);

  const performDelete = useCallback(async () => {
    if (submittingRef.current) return;
    if (!selectedReason) {
      setStep("reason");
      setError("Please choose a reason before deleting your account.");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const accessToken = await TokenUtils.getAuthToken();
      if (!accessToken) {
        await finishDeletedSession();
        return;
      }

      const trimmedDetails = reasonDetails.trim();
      const reasonSignature = `${selectedReason}::${trimmedDetails}`;
      if (submittedReasonSignatureRef.current !== reasonSignature) {
        const reasonSaved = await submitAccountDeletionReason({
          accessToken,
          reason: selectedReason,
          details: trimmedDetails || undefined,
        });
        if (reasonSaved) {
          submittedReasonSignatureRef.current = reasonSignature;
        }
      }

      const passwordForRequest = requiresPassword ? password : undefined;

      try {
        await deleteMyAccount({
          accessToken,
          confirmation: "DELETE",
          password: passwordForRequest,
        });
        await finishDeletedSession();
        return;
      } catch (err: any) {
        const status =
          err instanceof AccountDeletionError
            ? err.status
            : Number(err?.status) || 0;
        const code =
          err instanceof AccountDeletionError ? err.code : "HTTP";
        const message = err?.message || "Could not delete account";

        if (code === "TIMEOUT" || code === "NETWORK") {
          const verification = await verifySessionAfterTimeout(accessToken);
          if (verification === "gone") {
            await finishDeletedSession();
            return;
          }
          if (verification === "exists") {
            setError(
              "We couldn't confirm your request, and your account still exists. Please try again."
            );
          } else {
            setError(
              "We couldn't confirm whether your account was deleted. Please check your connection and try again."
            );
          }
          return;
        }

        if (status === 400) {
          if (/password/i.test(message)) {
            setProvider("email");
          }
          setError(message);
          return;
        }

        if (status === 401 || status === 404) {
          await finishDeletedSession();
          return;
        }

        if (status === 403) {
          setSupportRequired(true);
          setError(
            "Your account is currently restricted, so it cannot be deleted. Please contact support for help."
          );
          return;
        }

        if (status === 429) {
          setRateLimited(true);
          setError(
            message || "Too many attempts, please try again in an hour."
          );
          return;
        }

        if (status >= 500) {
          if (serverFailureCountRef.current >= 1) {
            setSupportRequired(true);
            setError(
              "We couldn't delete your account right now. Please contact support for assistance."
            );
          } else {
            serverFailureCountRef.current += 1;
            setError(`${message || "Server error."} Please try again once.`);
          }
          return;
        }

        setError(message);
      }
    } finally {
      // Never keep the password in component state after the request finishes.
      setPassword("");
      setShowPassword(false);
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [
    finishDeletedSession,
    password,
    reasonDetails,
    requiresPassword,
    selectedReason,
  ]);

  const handleContinue = useCallback(() => {
    if (!canContinue) return;
    Keyboard.dismiss();
    setError(null);
    setStep("confirm");
  }, [canContinue]);

  const handleChangeReason = useCallback(() => {
    if (submittingRef.current) return;
    Keyboard.dismiss();
    setError(null);
    setStep("reason");
  }, []);

  const handleDeletePress = useCallback(() => {
    if (!canSubmit || submittingRef.current) return;
    Alert.alert(
      "Delete account?",
      "This cannot be undone. Your profile, uploads, likes, comments, playlists, messages, and sessions will be permanently removed.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete permanently",
          style: "destructive",
          onPress: () => {
            void performDelete();
          },
        },
      ]
    );
  }, [canSubmit, performDelete]);

  const handleBack = useCallback(() => {
    if (submittingRef.current) return;
    if (step === "confirm") {
      Keyboard.dismiss();
      setError(null);
      setStep("reason");
      return;
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace("/screens/AccountScreen");
    }
  }, [router, step]);

  const inputsEditable = !submitting && !rateLimited && !supportRequired;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#F7F9F8" }}>
      <View className="flex-row items-center px-4 py-3 bg-white border-b border-[#EEF1F0]">
        <TouchableOpacity
          onPress={handleBack}
          disabled={submitting}
          className="p-2 -ml-2"
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="chevron-back" size={24} color="#0A332D" />
        </TouchableOpacity>
        <Text className="flex-1 ml-2 text-[17px] font-rubik-semibold text-[#0A332D]">
          Delete account
        </Text>
        <View className="rounded-full bg-[#F2F4F7] px-3 py-1.5">
          <Text className="text-[11px] font-rubik-semibold text-[#475467]">
            {step === "reason" ? "Step 1 of 2" : "Step 2 of 2"}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {step === "reason" ? (
          <>
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 24 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              scrollEnabled={!submitting}
            >
              <DeletionReasonStep
                selectedReason={selectedReason}
                onSelectReason={(reason) => {
                  setSelectedReason(reason);
                  if (error) setError(null);
                }}
                details={reasonDetails}
                onChangeDetails={(text) => {
                  setReasonDetails(text);
                  if (error) setError(null);
                }}
                editable={inputsEditable}
              />
            </ScrollView>

            <View className="px-5 pt-3 pb-4 bg-white border-t border-[#EEF1F0]">
              <TouchableOpacity
                onPress={handleContinue}
                disabled={!canContinue}
                activeOpacity={0.85}
                className={`h-14 rounded-2xl items-center justify-center ${
                  canContinue ? "bg-[#0A332D]" : "bg-[#CBD5D1]"
                }`}
              >
                <Text className="text-white text-base font-rubik-semibold">
                  Continue
                </Text>
              </TouchableOpacity>
            </View>
          </>
        ) : (
          <>
            <ScrollView
              style={{ flex: 1 }}
              contentContainerStyle={{ paddingBottom: 24 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              scrollEnabled={!submitting}
            >
              <View className="px-5 pt-6 pb-8">
                <View className="self-start rounded-full bg-[#FEE4E2] px-3 py-1 mb-3">
                  <Text className="text-[11px] font-rubik-semibold tracking-[1.2px] text-[#B42318]">
                    FINAL STEP
                  </Text>
                </View>
                <Text className="text-[27px] leading-[33px] font-rubik-semibold text-[#101828]">
                  Confirm deletion
                </Text>
                <Text className="mt-2 text-[15px] leading-6 font-rubik text-[#667085]">
                  Please review what will be removed before you continue.
                </Text>

                <View className="rounded-2xl border border-[#FEE4E2] bg-[#FFF6F5] p-4 mt-5 mb-5">
                  <View className="flex-row items-center mb-2">
                    <View className="w-9 h-9 rounded-full bg-[#FEE4E2] items-center justify-center mr-3">
                      <Ionicons
                        name="warning-outline"
                        size={20}
                        color="#B42318"
                      />
                    </View>
                    <Text className="text-base font-rubik-semibold text-[#912018]">
                      This cannot be undone
                    </Text>
                  </View>
                  <Text className="text-sm leading-5 font-rubik text-[#7A271A]">
                    Deleting your Jevah account permanently removes your
                    profile, uploads, likes, comments, bookmarks, playlists,
                    messages, and sessions. Your account cannot be restored.
                  </Text>
                </View>

                {selectedReason ? (
                  <View className="rounded-2xl border border-[#E7ECEA] bg-white p-4 mb-6">
                    <View className="flex-row items-center justify-between mb-1">
                      <Text className="text-xs font-rubik-semibold tracking-[0.6px] text-[#667085]">
                        YOUR REASON
                      </Text>
                      <TouchableOpacity
                        onPress={handleChangeReason}
                        disabled={!inputsEditable}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Text className="text-xs font-rubik-semibold text-[#0A332D]">
                          Change
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <Text className="text-[15px] font-rubik-medium text-[#101828]">
                      {DELETION_REASON_LABELS[selectedReason]}
                    </Text>
                    {reasonDetails.trim() ? (
                      <Text
                        numberOfLines={2}
                        className="mt-1 text-sm leading-5 font-rubik text-[#667085]"
                      >
                        "{reasonDetails.trim()}"
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                <Text className="text-sm font-rubik-semibold text-[#344054] mb-2">
                  Type DELETE to confirm
                </Text>
                <View className="flex-row rounded-2xl border border-[#D0D5DD] items-center px-4 h-14 mb-5 bg-white">
                  <TextInput
                    value={confirmation}
                    onChangeText={(text) => {
                      setConfirmation(text);
                      if (error) setError(null);
                    }}
                    placeholder="DELETE"
                    placeholderTextColor="#98A2B3"
                    autoCapitalize="characters"
                    autoCorrect={false}
                    editable={inputsEditable}
                    maxLength={20}
                    className="flex-1 text-base text-[#101828]"
                    style={{ color: "#101828", fontSize: 16 }}
                    returnKeyType="next"
                  />
                </View>

                {requiresPassword ? (
                  <>
                    <Text className="text-sm font-rubik-semibold text-[#344054] mb-2">
                      Current password
                    </Text>
                    <View className="flex-row rounded-2xl border border-[#D0D5DD] items-center px-4 h-14 mb-5 bg-white">
                      <TextInput
                        value={password}
                        onChangeText={(text) => {
                          setPassword(text);
                          if (error) setError(null);
                        }}
                        placeholder="Enter your current password"
                        placeholderTextColor="#98A2B3"
                        secureTextEntry={!showPassword}
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoComplete="password"
                        textContentType="password"
                        editable={inputsEditable}
                        className="flex-1 text-base text-[#101828]"
                        style={{ color: "#101828", fontSize: 16 }}
                        returnKeyType="done"
                        onSubmitEditing={handleDeletePress}
                      />
                      <TouchableOpacity
                        onPress={() => setShowPassword((visible) => !visible)}
                        disabled={!inputsEditable}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      >
                        <Ionicons
                          name={
                            showPassword ? "eye-off-outline" : "eye-outline"
                          }
                          size={20}
                          color="#667085"
                        />
                      </TouchableOpacity>
                    </View>
                  </>
                ) : null}

                {error ? (
                  <View className="rounded-2xl border border-[#FEE4E2] bg-[#FFF6F5] p-3 mb-2">
                    <Text className="text-sm leading-5 font-rubik text-[#B42318]">
                      {error}
                    </Text>
                  </View>
                ) : null}
              </View>
            </ScrollView>

            <View className="px-5 pt-3 pb-4 bg-white border-t border-[#EEF1F0]">
              <TouchableOpacity
                onPress={handleDeletePress}
                disabled={!canSubmit}
                activeOpacity={0.85}
                className={`h-14 rounded-2xl items-center justify-center ${
                  canSubmit ? "bg-[#D92D20]" : "bg-[#F5B5B0]"
                }`}
              >
                {submitting ? (
                  <View className="flex-row items-center">
                    <ActivityIndicator color="#FFFFFF" />
                    <Text className="ml-2 text-white font-rubik-semibold">
                      Deleting…
                    </Text>
                  </View>
                ) : (
                  <Text className="text-white font-rubik-semibold text-base">
                    Delete my account
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </>
        )}
      </KeyboardAvoidingView>

      {submitting ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 50,
            elevation: 50,
            backgroundColor: "rgba(255,255,255,0.9)",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <ActivityIndicator size="large" color="#D92D20" />
          <Text className="mt-3 text-[#344054] font-rubik-medium">
            Deleting your account…
          </Text>
          <Text className="mt-1 text-xs font-rubik text-[#667085]">
            Please do not close the app.
          </Text>
        </View>
      ) : null}
    </SafeAreaView>
  );
}
