import { useAuth, useUser } from "@clerk/clerk-expo";
import { router, useLocalSearchParams } from "expo-router";

import FontAwesome6 from "@expo/vector-icons/FontAwesome6";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Image,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { authToast } from "../components/auth/authToastBus";
import AuthHeader from "../components/AuthHeader";
import authService from "../services/authService";
import { loginDebugger } from "../utils/loginDebugger";
import {
  authErrorMessage,
  clearPendingSignup,
  isPendingVerificationMessage,
  loadPendingSignup,
  normalizeAuthEmail,
  savePendingSignup,
} from "../utils/pendingSignup";
import { restoreBackendSessionFromClerk } from "../utils/restoreClerkSession";

export default function LoginScreen() {
  const params = useLocalSearchParams();
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();
  const userRef = useRef(user);
  userRef.current = user;
  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  const isSignedInRef = useRef(isSignedIn);
  isSignedInRef.current = isSignedIn;
  const [emailAddress, setEmailAddress] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  // Debug password visibility
  // console.log("Password visibility state:", showPassword);

  const [emailError, setEmailError] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [pendingEmail, setPendingEmail] = useState("");

  // Restore email prefs. If a real session or Google/Apple sign-in is still
  // on this phone, leave this form and open Home.
  useEffect(() => {
    if (!isLoaded) return;
    let cancelled = false;

    const hydrateFromStorage = async () => {
      try {
        const { resetSessionExpiredGate } = await import(
          "../utils/sessionExpired"
        );
        resetSessionExpiredGate();

        const [storedEmail, storedRemember, sessionToken] = await Promise.all([
          AsyncStorage.getItem("lastEmail"),
          AsyncStorage.getItem("rememberMe"),
          (await import("../utils/sessionAuth")).getSessionToken(),
        ]);

        if (cancelled) return;

        const pending = await loadPendingSignup();
        if (cancelled) return;
        if (pending?.email) setPendingEmail(pending.email);

        const routeEmail = Array.isArray(params.emailAddress)
          ? params.emailAddress[0]
          : params.emailAddress;
        if (routeEmail) {
          setEmailAddress(String(routeEmail));
        } else if (storedEmail) {
          setEmailAddress(storedEmail);
        } else if (pending?.email) {
          setEmailAddress(pending.email);
        }

        const rememberFlag = storedRemember === "true";
        if (rememberFlag) setRememberMe(true);

        // A saved backend token means they are still signed in. Do not
        // keep the form up just because Remember Me was off.
        if (sessionToken) {
          try {
            const { getApiBaseUrl } = await import(
              "../utils/environmentManager"
            );
            const meRes = await fetch(`${getApiBaseUrl()}/api/auth/me`, {
              method: "GET",
              headers: {
                Authorization: `Bearer ${sessionToken}`,
                "Content-Type": "application/json",
              },
            });
            if (cancelled) return;
            if (meRes.ok) {
              const { markBackendSessionPresent } = await import(
                "../utils/sessionAuth"
              );
              markBackendSessionPresent();
              router.replace("/categories/HomeScreen");
              return;
            }
          } catch {
            // Network blip — stay on login; do not auto-enter with unknown session
          }
        }

        if (isSignedInRef.current) {
          const restored = await restoreBackendSessionFromClerk(
            () => userRef.current,
            () => getTokenRef.current(),
            { forceExchange: true }
          );
          if (cancelled) return;
          if (restored) router.replace("/categories/HomeScreen");
        }
      } catch (err) {
        // console.warn("Failed to restore login prefs from storage:", err);
      }
    };

    hydrateFromStorage();

    return () => {
      cancelled = true;
    };
  }, [isLoaded]);

  const validateEmail = (email: string) => {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  };

  const handleLoginValidation = useCallback(async () => {
    let isValid = true;

    setEmailError("");
    setPasswordError("");

    if (!emailAddress.trim()) {
      setEmailError("Email is required");
      authToast.validation("Email required", "Enter the email for your account.");
      isValid = false;
    } else if (!validateEmail(emailAddress.trim().toLowerCase())) {
      setEmailError("Invalid email format");
      authToast.validation("Invalid email", "Use a valid email address to sign in.");
      isValid = false;
    }

    if (!password) {
      setPasswordError("Password is required");
      authToast.validation("Password required", "Enter your password to continue.");
      isValid = false;
    } else if (!validatePassword(password)) {
      setPasswordError(
        "Password must be at least 6 characters with letters and numbers"
      );
      authToast.validation(
        "Weak password",
        "Use at least 6 characters with letters and numbers."
      );
      isValid = false;
    }

    if (!isValid) return;

    setIsLoading(true);
    try {
      await loginDebugger.validateEmail(emailAddress.trim().toLowerCase());
      await loginDebugger.validatePassword(password.trim());

      const loginPromise = loginDebugger.debugLogin(
        emailAddress.trim().toLowerCase(),
        password.trim(),
        rememberMe
      );
      const timeout = new Promise<never>((_, reject) => {
        setTimeout(
          () =>
            reject(
              new Error(
                "Sign in is taking too long. Check your connection and try again."
              )
            ),
          25000
        );
      });
      const result = await Promise.race([loginPromise, timeout]);

      if (result.success && "data" in result && result.data?.token) {
        // console.log("✅ Login successful");

        // Persist last login details for future sessions (non-blocking - fire and forget)
        // Don't await - navigate immediately for instant UI response
        Promise.all([
          AsyncStorage.setItem("lastEmail", emailAddress.trim().toLowerCase()),
          AsyncStorage.setItem("rememberMe", rememberMe ? "true" : "false"),
          AsyncStorage.setItem("lastLoginAt", new Date().toISOString()),
        ]).catch(() => {
          // Non-critical, continue with navigation
        });

        clearPendingSignup();
        // Navigate immediately without waiting for storage
        router.replace("/categories/HomeScreen");
      } else {
        // console.log("❌ Login failed:", result);
        const errorMessage =
          ("data" in result && authErrorMessage(result)) ||
          ("data" in result && result.data?.message) ||
          result.error ||
          "Invalid email or password";
        const typedEmail = emailAddress.trim().toLowerCase();
        const pending = await loadPendingSignup();
        const samePendingEmail =
          !!pending?.email &&
          normalizeAuthEmail(pending.email) === normalizeAuthEmail(typedEmail);
        if (isPendingVerificationMessage(errorMessage) || samePendingEmail) {
          await savePendingSignup({
            email: typedEmail,
            password,
            firstName: pending?.firstName || "",
            lastName: pending?.lastName || "",
          });
          if (isPendingVerificationMessage(errorMessage)) {
            try {
              await authService.resendEmailVerification(typedEmail);
            } catch {
              // The verification screen can resend.
            }
          }
          router.replace("/auth/codeVerification");
          return;
        }
        const lower = String(errorMessage).toLowerCase();
        if (
          lower.includes("password") ||
          lower.includes("credentials") ||
          lower.includes("invalid") ||
          lower.includes("incorrect") ||
          lower.includes("unauthorized")
        ) {
          authToast.wrongPassword();
        } else {
          authToast.loginFailed(errorMessage);
        }
      }
    } catch (error) {
      const message =
        error instanceof Error && error.message
          ? error.message
          : "Something went wrong. Please try again.";
      authToast.loginFailed(message);
    } finally {
      setIsLoading(false);
    }
  }, [emailAddress, password, rememberMe, router]);

  const validatePassword = (password: string) => {
    return (
      password.length >= 6 && /[A-Za-z]/.test(password) && /\d/.test(password)
    );
  };

  return (
    <View className="flex-1 bg-white">
      <View className="px-4 mt-6">
        <AuthHeader
          title="Sign In"
          showBack={false} // Prevent navigating back into the app after logout
        />
      </View>
      <View className="flex flex-col justify-center items-center mx-auto px-4 mt-0 w-[333px] bg-white">
        <View className="flex flex-col justify-center items-start h-[160px] w-[333px] mt-3">
          <Text className="font-jakarta-extrabold text-[#1D2939] text-left text-[40px]">
            Great to see you {"\n"}again{" "}
            <Image
              source={{
                uri: "https://fonts.gstatic.com/s/e/notoemoji/latest/1f44b/512.gif",
              }}
              style={{ width: 32, height: 32 }}
              resizeMode="contain"
            />
          </Text>
          <Text className="mt-2 font-jakarta text-[14px] w-full text-[#344054] text-start">
            Log in to pick up where you left off. Your sermons, playlists, and
            community await.
          </Text>
          {pendingEmail ? (
            <TouchableOpacity
              onPress={() => router.replace("/auth/codeVerification")}
              className="mt-3"
              accessibilityRole="button"
              accessibilityLabel="Finish email verification"
            >
              <Text className="font-jakarta-semibold text-[14px] text-[#256E63]">
                Finish verifying {pendingEmail}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View className="flex flex-col justify-center mt-6 items-center w-[333px] h-[157px]">
          {/* Email Field */}
          <View className="flex flex-col w-[333px] mt-2">
            <View className="flex flex-row rounded-[15px] h-[56px] border border-[#9D9FA7] items-center px-3">
              <Image
                source={require("../../assets/images/mail.png")}
                className="w-[20px] h-[18px]"
              />
              <TextInput
                placeholder="Email"
                value={emailAddress}
                onChangeText={(t) => {
                  setEmailAddress(t);
                  if (emailError) setEmailError("");
                }}
                autoCapitalize="none"
                keyboardType="email-address"
                autoComplete="email"
                textContentType="emailAddress"
                className="ml-3 w-full"
                placeholderTextColor="#090E24"
                returnKeyType="next"
                onSubmitEditing={() => {}}
              />
            </View>
            {emailError && (
              <Text className="text-red-500 text-sm mt-1">{emailError}</Text>
            )}
          </View>

          {/* Password Field */}
          <View className="flex flex-col w-[333px] mt-3">
            <View className="flex flex-row rounded-[15px] h-[56px] border border-[#9D9FA7] items-center px-3">
              <Image
                source={require("../../assets/images/lock.png")}
                className="w-[20px] h-[18px]"
              />
              <TextInput
                placeholder="Password"
                value={password}
                onChangeText={(t) => {
                  setPassword(t);
                  if (passwordError) setPasswordError("");
                }}
                secureTextEntry={!showPassword}
                className="ml-4 flex-1 text-[#090E24]"
                placeholderTextColor="#090E24"
                style={{
                  color: "#090E24",
                  fontSize: 16,
                  fontWeight: "400",
                }}
                autoComplete="password"
                textContentType="password"
                returnKeyType="go"
                onSubmitEditing={() => {}}
              />
              <TouchableOpacity onPress={() => setShowPassword(!showPassword)}>
                <FontAwesome6
                  name={showPassword ? "eye-slash" : "eye"}
                  size={18}
                  color="#666666"
                />
              </TouchableOpacity>
            </View>
            {passwordError && (
              <Text className="text-red-500 text-sm mt-1">{passwordError}</Text>
            )}
          </View>

          <View className="mt-2 flex flex-row w-[333px] items-center justify-between">
            <TouchableOpacity
              onPress={() => setRememberMe((prev) => !prev)}
              className="flex flex-row items-center"
            >
              <View
                className={`w-4 h-4 rounded-[4px] border ${
                  rememberMe ? "bg-[#090E24] border-[#090E24]" : "border-[#9D9FA7]"
                } flex items-center justify-center`}
              >
                {rememberMe && (
                  <FontAwesome6 name="check" size={10} color="#FFFFFF" />
                )}
              </View>
              <Text className="ml-2 text-[#344054] text-[14px] font-jakarta">
                Remember me
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => router.push("/auth/forgetPassword")}
              className="flex flex-row ml-2"
            >
              <Text
                className="text-[#FEA74E] text-[14px] font-jakarta-semibold"
                style={{ textDecorationLine: "none" }}
              >
                Forgot password?
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        <View className="flex flex-col mt-32 justify-center items-center w-full">
          <TouchableOpacity
            onPress={handleLoginValidation}
            disabled={isLoading}
            className="bg-[#090E24] p-2 rounded-full mt-0 w-[333px] h-[45px] flex-row items-center justify-center"
            style={{ opacity: isLoading ? 0.7 : 1 }}
          >
            {isLoading ? (
              <>
                <Text className="text-white text-center text-base font-jakarta-semibold">
                  Signing in…
                </Text>
                <ActivityIndicator size="small" color="#FFFFFF" style={{ marginLeft: 8 }} />
              </>
            ) : (
              <Text className="text-white text-center text-base font-jakarta-semibold">
                Sign In
              </Text>
            )}
          </TouchableOpacity>

          <Text className="text-1xl font-jakarta-bold mt-6 text-[#1D2939]">
            DON'T HAVE AN ACCOUNT?
          </Text>

          <TouchableOpacity
            onPress={() => router.replace("/auth/signup")}
            className="mt-6"
          >
            <Text className="text-[#344054] text-sm font-jakarta-semibold mt-4">
              Sign Up
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}
