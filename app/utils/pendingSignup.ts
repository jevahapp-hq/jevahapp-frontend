export type PendingSignup = {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
};

let pending: PendingSignup | null = null;

function firstParam(value: unknown): string {
  if (Array.isArray(value)) return String(value[0] ?? "");
  if (value == null) return "";
  return String(value);
}

export function normalizeAuthEmail(email: string): string {
  return String(email || "").trim().toLowerCase();
}

export function normalizeVerificationCode(code: string): string {
  return String(code || "").trim();
}

/** Keep the emailed code as-is. Full OTP autofill always fills boxes 0–5. */
export function fillVerificationBoxes(
  current: string[],
  text: string,
  index: number
): string[] {
  const sanitized = String(text || "").replace(/[^A-Za-z0-9]/g, "");
  if (sanitized.length >= 6) {
    return sanitized.slice(0, 6).split("");
  }
  if (sanitized.length > 1) {
    const next = current.slice();
    let writeIndex = index;
    for (let i = 0; i < sanitized.length && writeIndex < 6; i += 1) {
      next[writeIndex] = sanitized[i];
      writeIndex += 1;
    }
    return next;
  }
  const next = current.slice();
  if (index >= 0 && index < 6) {
    next[index] = sanitized.slice(-1);
  }
  return next;
}

export function shouldLoginAfterVerifyFailure(
  status: number,
  message?: string
): boolean {
  const m = String(message || "").toLowerCase();
  return (
    status === 429 ||
    m.includes("too many") ||
    m.includes("already verified") ||
    m.includes("already been verified")
  );
}

export const PENDING_SIGNUP_PROFILE_KEY = "jevah_pending_signup_v1";
export const PENDING_SIGNUP_PASSWORD_KEY = "jevah_pending_signup_password";

export type PendingSignupProfile = {
  email: string;
  firstName: string;
  lastName: string;
};

export function parsePendingProfile(
  raw: string | null | undefined
): PendingSignupProfile | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as {
      email?: string;
      firstName?: string;
      lastName?: string;
    };
    const email = normalizeAuthEmail(data?.email || "");
    if (!email.includes("@")) return null;
    return {
      email,
      firstName: String(data?.firstName || "").trim(),
      lastName: String(data?.lastName || "").trim(),
    };
  } catch {
    return null;
  }
}

export function authErrorMessage(result?: {
  data?: { message?: string; error?: string; data?: { message?: string } };
  error?: string;
} | null): string {
  return String(
    result?.data?.message ||
      result?.data?.error ||
      result?.data?.data?.message ||
      result?.error ||
      ""
  );
}

/** Register/login copy that means this email already has an account. */
export function isExistingAccountMessage(message?: string): boolean {
  const m = String(message || "").toLowerCase();
  return (
    m.includes("already in use") ||
    m.includes("already exists") ||
    m.includes("already registered") ||
    m.includes("already been registered") ||
    m.includes("email is taken") ||
    m.includes("email taken") ||
    m.includes("duplicate") ||
    (m.includes("already") && m.includes("email"))
  );
}

/** Account exists but the email code has not been confirmed. */
export function isPendingVerificationMessage(message?: string): boolean {
  const m = String(message || "").toLowerCase();
  if (isAlreadyVerifiedMessage(m)) return false;
  return (
    m.includes("not verified") ||
    m.includes("isn't verified") ||
    m.includes("isnt verified") ||
    m.includes("unverified") ||
    m.includes("verify your email") ||
    m.includes("verify email") ||
    m.includes("email verification") ||
    m.includes("pending verification") ||
    m.includes("confirm your email") ||
    m.includes("verification code") ||
    m.includes("not been verified") ||
    m.includes("awaiting verification")
  );
}

export function isAlreadyVerifiedMessage(message?: string): boolean {
  const m = String(message || "").toLowerCase();
  return (
    m.includes("already verified") ||
    m.includes("already been verified")
  );
}

function assignPending(data: PendingSignup): PendingSignup {
  pending = {
    email: normalizeAuthEmail(data.email),
    password: data.password,
    firstName: String(data.firstName || "").trim(),
    lastName: String(data.lastName || "").trim(),
  };
  return pending;
}

function isReactNativeRuntime() {
  return (
    typeof navigator !== "undefined" &&
    (navigator as { product?: string }).product === "ReactNative"
  );
}

function writeProfileSync(profile: PendingSignupProfile) {
  if (!isReactNativeRuntime()) return;
  try {
    const { appMmkv } = require("../../src/shared/cache/mmkvStorage") as {
      appMmkv: { set: (key: string, value: string) => void };
    };
    appMmkv.set(PENDING_SIGNUP_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Memory-only builds still persist through AsyncStorage in writeSecretsAsync.
  }
}

async function writeSecretsAsync(data: PendingSignup) {
  if (!isReactNativeRuntime()) return;
  const profile = JSON.stringify({
    email: data.email,
    firstName: data.firstName,
    lastName: data.lastName,
  });
  try {
    const AsyncStorage = (
      await import("@react-native-async-storage/async-storage")
    ).default;
    await AsyncStorage.setItem(PENDING_SIGNUP_PROFILE_KEY, profile);
  } catch {
    // Profile is already in MMKV when that store exists.
  }

  try {
    const SecureStore = await import("expo-secure-store");
    if (typeof SecureStore.setItemAsync === "function") {
      await SecureStore.setItemAsync(PENDING_SIGNUP_PASSWORD_KEY, data.password);
      try {
        const AsyncStorage = (
          await import("@react-native-async-storage/async-storage")
        ).default;
        await AsyncStorage.removeItem(PENDING_SIGNUP_PASSWORD_KEY);
      } catch {
        // SecureStore holds the password.
      }
      return;
    }
  } catch {
    // Fall through to AsyncStorage when secure storage is unavailable.
  }

  try {
    const AsyncStorage = (
      await import("@react-native-async-storage/async-storage")
    ).default;
    await AsyncStorage.setItem(PENDING_SIGNUP_PASSWORD_KEY, data.password);
  } catch {
    // In-memory copy still covers the current process.
  }
}

async function clearDiskAsync() {
  if (!isReactNativeRuntime()) return;
  try {
    const { appMmkv } = require("../../src/shared/cache/mmkvStorage") as {
      appMmkv: { remove: (key: string) => void };
    };
    appMmkv.remove(PENDING_SIGNUP_PROFILE_KEY);
  } catch {
    // continue
  }
  try {
    const AsyncStorage = (
      await import("@react-native-async-storage/async-storage")
    ).default;
    await AsyncStorage.multiRemove([
      PENDING_SIGNUP_PROFILE_KEY,
      PENDING_SIGNUP_PASSWORD_KEY,
    ]);
  } catch {
    // continue
  }
  try {
    const SecureStore = await import("expo-secure-store");
    if (typeof SecureStore.deleteItemAsync === "function") {
      await SecureStore.deleteItemAsync(PENDING_SIGNUP_PASSWORD_KEY);
    }
  } catch {
    // continue
  }
}

/** Synchronous email retained across process death when MMKV is available. */
export function readPendingSignupProfileSync(): PendingSignupProfile | null {
  if (pending?.email) {
    return {
      email: pending.email,
      firstName: pending.firstName,
      lastName: pending.lastName,
    };
  }
  if (!isReactNativeRuntime()) return null;
  try {
    const { appMmkv } = require("../../src/shared/cache/mmkvStorage") as {
      appMmkv: { getString: (key: string) => string | undefined };
    };
    return parsePendingProfile(appMmkv.getString(PENDING_SIGNUP_PROFILE_KEY));
  } catch {
    return null;
  }
}

export function setPendingSignup(data: PendingSignup) {
  const next = assignPending(data);
  writeProfileSync({
    email: next.email,
    firstName: next.firstName,
    lastName: next.lastName,
  });
  void writeSecretsAsync(next);
}

/** Await this before leaving the signup screen so a killed process can resume. */
export async function savePendingSignup(data: PendingSignup) {
  const next = assignPending(data);
  writeProfileSync({
    email: next.email,
    firstName: next.firstName,
    lastName: next.lastName,
  });
  await writeSecretsAsync(next);
}

export async function loadPendingSignup(): Promise<PendingSignup | null> {
  if (pending?.email && pending.password) return pending;
  if (!isReactNativeRuntime()) return pending;

  let profile = readPendingSignupProfileSync();
  if (!profile) {
    try {
      const AsyncStorage = (
        await import("@react-native-async-storage/async-storage")
      ).default;
      profile = parsePendingProfile(
        await AsyncStorage.getItem(PENDING_SIGNUP_PROFILE_KEY)
      );
    } catch {
      profile = null;
    }
  }
  if (!profile) return pending;

  let password = pending?.email === profile.email ? pending.password : "";
  if (!password) {
    try {
      const SecureStore = await import("expo-secure-store");
      if (typeof SecureStore.getItemAsync === "function") {
        password = (await SecureStore.getItemAsync(PENDING_SIGNUP_PASSWORD_KEY)) || "";
      }
    } catch {
      password = "";
    }
  }
  if (!password) {
    try {
      const AsyncStorage = (
        await import("@react-native-async-storage/async-storage")
      ).default;
      password = (await AsyncStorage.getItem(PENDING_SIGNUP_PASSWORD_KEY)) || "";
    } catch {
      password = "";
    }
  }

  return assignPending({
    email: profile.email,
    password,
    firstName: profile.firstName,
    lastName: profile.lastName,
  });
}

export function getPendingSignup(): PendingSignup | null {
  return pending;
}

export function clearPendingSignup() {
  pending = null;
  void clearDiskAsync();
}

export async function clearPendingSignupAsync() {
  pending = null;
  await clearDiskAsync();
}

export function resolveSignupCredentials(params: Record<string, unknown>) {
  const stored = getPendingSignup();
  const email =
    stored?.email || normalizeAuthEmail(firstParam(params.emailAddress));
  const password = stored?.password || firstParam(params.password);
  const firstName = stored?.firstName || firstParam(params.firstName);
  const lastName = stored?.lastName || firstParam(params.lastName);
  return { email, password, firstName, lastName };
}
