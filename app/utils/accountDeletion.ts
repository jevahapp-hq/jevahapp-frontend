import AsyncStorage from "@react-native-async-storage/async-storage";
import type { QueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import SocketManager from "../services/SocketManager";
import { useContentCacheStore } from "../store/useContentCacheStore";
import { useCurrentPlayingAudioStore } from "../store/useCurrentPlayingAudioStore";
import { useDownloadStore } from "../store/useDownloadStore";
import { useGlobalAudioPlayerStore } from "../store/useGlobalAudioPlayerStore";
import { useGlobalMediaStore } from "../store/useGlobalMediaStore";
import { useGlobalVideoStore } from "../store/useGlobalVideoStore";
import { useInteractionStore } from "../store/useInteractionStore";
import { useLibraryStore } from "../store/useLibraryStore";
import { useMediaPlaybackStore } from "../store/useMediaPlaybackStore";
import { usePlaylistStore } from "../store/usePlaylistStore";
import { useReelsStore } from "../store/useReelsStore";
import { useMediaStore } from "../store/useUploadStore";
import { getApiBaseUrl } from "./api";
import { TokenManager } from "./api/TokenManager";
import { authUtils } from "./authUtils";
import { clearAllPersistedData } from "./persistentStorage";
import TokenUtils from "./tokenUtils";

const REQUEST_TIMEOUT_MS = 30000;
const VERIFY_TIMEOUT_MS = 20000;
const REASON_TIMEOUT_MS = 8000;

export type DeletionReason =
  | "not_using"
  | "content_not_relevant"
  | "bugs_or_performance"
  | "too_many_notifications"
  | "privacy_concerns"
  | "found_alternative"
  | "other";

export const DELETION_REASON_LABELS: Record<DeletionReason, string> = {
  not_using: "I don't use Jevah anymore",
  content_not_relevant: "The content isn't relevant to me",
  bugs_or_performance: "The app isn't working properly",
  too_many_notifications: "Too many notifications or emails",
  privacy_concerns: "Privacy or data concerns",
  found_alternative: "I found a better alternative",
  other: "Something else",
};

export type DeleteAccountInput = {
  accessToken: string;
  confirmation: string;
  password?: string;
};

export type DeletionReasonInput = {
  accessToken: string;
  reason: DeletionReason;
  details?: string;
};

export type DeleteAccountResponse = {
  success: true;
  message: string;
};

export type SessionVerificationResult = "exists" | "gone" | "unknown";

export class AccountDeletionError extends Error {
  status: number;
  code: "TIMEOUT" | "NETWORK" | "HTTP";

  constructor(
    message: string,
    status: number,
    code: "TIMEOUT" | "NETWORK" | "HTTP" = "HTTP"
  ) {
    super(message);
    Object.setPrototypeOf(this, AccountDeletionError.prototype);
    this.name = "AccountDeletionError";
    this.status = status;
    this.code = code;
  }
}

function buildApiUrl(path: string): string {
  const base = getApiBaseUrl().replace(/\/+$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return base.endsWith("/api")
    ? `${base}${normalizedPath}`
    : `${base}/api${normalizedPath}`;
}

function getUsersMeUrl(): string {
  return buildApiUrl("/users/me");
}

function getDeletionFeedbackUrl(): string {
  return buildApiUrl("/users/me/deletion-feedback");
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
}

function fallbackErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return "Invalid request. Check your confirmation and password.";
    case 401:
      return "Session expired. Please login again.";
    case 403:
      return "Your account is currently restricted. Please contact support.";
    case 404:
      return "Account not found.";
    case 429:
      return "Too many attempts, please try again in an hour.";
    default:
      return status >= 500
        ? "Server error. Please try again."
        : "Failed to delete account.";
  }
}

export async function deleteMyAccount({
  accessToken,
  confirmation,
  password,
}: DeleteAccountInput): Promise<DeleteAccountResponse> {
  try {
    const response = await fetchWithTimeout(
      getUsersMeUrl(),
      {
        method: "DELETE",
        credentials: "include",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          confirmation,
          ...(password ? { password } : {}),
        }),
      },
      REQUEST_TIMEOUT_MS
    );

    const json = await response.json().catch(() => ({}));

    if (!response.ok || !json?.success) {
      throw new AccountDeletionError(
        json?.message || fallbackErrorMessage(response.status),
        response.status
      );
    }

    return json as DeleteAccountResponse;
  } catch (error: any) {
    if (error instanceof AccountDeletionError) {
      throw error;
    }
    const isTimeout =
      error?.name === "AbortError" || error?.name === "TimeoutError";
    throw new AccountDeletionError(
      isTimeout
        ? "Request timed out. We will check whether your account was deleted."
        : "Network error. Please check your connection and try again.",
      0,
      isTimeout ? "TIMEOUT" : "NETWORK"
    );
  }
}

export async function submitAccountDeletionReason({
  accessToken,
  reason,
  details,
}: DeletionReasonInput): Promise<boolean> {
  const trimmedDetails = details?.trim().slice(0, 500);
  try {
    const response = await fetchWithTimeout(
      getDeletionFeedbackUrl(),
      {
        method: "POST",
        credentials: "include",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          reason,
          ...(trimmedDetails ? { details: trimmedDetails } : {}),
        }),
      },
      REASON_TIMEOUT_MS
    );

    if (!response.ok && __DEV__) {
      console.warn(
        `[accountDeletion] Deletion feedback endpoint returned ${response.status}; continuing with deletion`
      );
    }
    return response.ok;
  } catch (error) {
    if (__DEV__) {
      console.warn(
        "[accountDeletion] Deletion feedback request failed; continuing with deletion"
      );
    }
    return false;
  }
}

export async function verifySessionAfterTimeout(
  accessToken: string
): Promise<SessionVerificationResult> {
  try {
    const response = await fetchWithTimeout(
      getUsersMeUrl(),
      {
        method: "GET",
        credentials: "include",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
      VERIFY_TIMEOUT_MS
    );

    if (response.ok) {
      return "exists";
    }
    if (response.status === 401 || response.status === 404) {
      return "gone";
    }
    return "unknown";
  } catch {
    return "unknown";
  }
}

async function runCleanup(
  label: string,
  cleanup: () => unknown | Promise<unknown>
): Promise<void> {
  try {
    await cleanup();
  } catch (error) {
    if (__DEV__) {
      console.warn(`[accountDeletion] ${label} failed`, error);
    }
  }
}

export async function clearLocalAccountData(
  queryClient?: QueryClient
): Promise<void> {
  await runCleanup("disconnect sockets", () => SocketManager.disconnectAll());

  if (queryClient) {
    await runCleanup("cancel queries", () => queryClient.cancelQueries());
    await runCleanup("clear query cache", () => queryClient.clear());
  }

  await runCleanup("stop global audio", () =>
    useGlobalAudioPlayerStore.getState().clear()
  );
  await runCleanup("clear audio persist", () =>
    (useGlobalAudioPlayerStore as any).persist?.clearStorage?.()
  );
  await runCleanup("pause global media", () =>
    useGlobalMediaStore.getState().pauseAllMedia()
  );
  await runCleanup("pause media playback", () =>
    useMediaPlaybackStore.getState().pauseAllMedia()
  );
  await runCleanup("pause global video", () => {
    useGlobalVideoStore.getState().pauseAllVideosImperatively();
    useGlobalVideoStore.getState().pauseAllVideos();
  });
  await runCleanup("clear current audio", () =>
    useCurrentPlayingAudioStore.getState().clearCurrentAudio()
  );
  await runCleanup("clear reels cache", () =>
    useReelsStore.getState().clearReelsData()
  );

  await runCleanup("clear interaction cache", () =>
    useInteractionStore.getState().clearCache()
  );
  await runCleanup("clear downloads", () =>
    useDownloadStore.getState().clearAllDownloads()
  );
  await runCleanup("clear library", () =>
    useLibraryStore.getState().clearLibrary()
  );
  await runCleanup("clear uploads and feeds", () => {
    useMediaStore.getState().clearMediaList();
    useMediaStore.setState({
      defaultContent: [],
      defaultContentError: null,
      allContent: [],
      allContentTotal: 0,
      allContentError: null,
      showServerUnavailableModal: false,
    });
  });
  await runCleanup("clear playlists", () => {
    usePlaylistStore.getState().clearAll();
    return (usePlaylistStore as any).persist?.clearStorage?.();
  });
  await runCleanup("clear content cache", () => {
    useContentCacheStore.getState().clear();
    return (useContentCacheStore as any).persist?.clearStorage?.();
  });

  await runCleanup("clear auth data", () => authUtils.clearAuthData());
  await runCleanup("clear auth tokens", () => TokenUtils.clearAuthTokens());
  await runCleanup("clear token manager", () => TokenManager.clearToken());
  await runCleanup("clear secure jwt", () =>
    SecureStore.deleteItemAsync("jwt")
  );
  await runCleanup("clear persisted storage", () => clearAllPersistedData());
  await runCleanup("remove auth keys", () =>
    AsyncStorage.multiRemove(["token", "userToken", "user", "loginProvider"])
  );
}
