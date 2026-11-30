import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "../utils/dataFetching";
import {
  readHeaderProfile,
  startHeaderProfileHydrate,
  writeHeaderProfile,
  type HeaderProfileSnapshot,
} from "../utils/headerProfileCache";
import { pickDisplayAvatarUrl } from "../utils/persistUserAvatar";
import TokenUtils from "../utils/tokenUtils";

function userFromSnapshot(snap: HeaderProfileSnapshot | null): User | null {
  if (!snap) return null;
  if (!snap.firstName && !snap.lastName && !snap.avatar) return null;
  return {
    id: snap.id,
    firstName: snap.firstName || "",
    lastName: snap.lastName || "",
    avatar: snap.avatar || null,
    section: snap.section || "adult",
  };
}

// User type based on the new API response structure
export type User = {
  _id?: string;
  id?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  fullName?: string;
  avatar?: string | null;
  avatarUpload?: string | null;
  avatarUpdatedAt?: number | null;
  bio?: string | null;
  location?: string | null;
  section?: string;
  role?: string;
  isProfileComplete?: boolean;
  isEmailVerified?: boolean;
  isOnline?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export const useUserProfile = () => {
  const queryClient = useQueryClient();
  
  // Paint the header from the snapshot that started loading at app boot.
  const [initialUser, setInitialUser] = useState<User | null>(() =>
    userFromSnapshot(readHeaderProfile())
  );
  const [storageLoaded, setStorageLoaded] = useState(false);
  const [hasAuthToken, setHasAuthToken] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [snap, token] = await Promise.all([
          startHeaderProfileHydrate(),
          TokenUtils.getAuthToken(),
        ]);
        if (cancelled) return;
        setHasAuthToken(Boolean(token));
        if (!token) {
          setInitialUser(null);
          return;
        }
        const painted = userFromSnapshot(snap);
        if (painted) setInitialUser(painted);
      } catch {
        // Keep whatever the first frame already painted.
      } finally {
        if (!cancelled) setStorageLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Use React Query for automatic caching (0ms on revisit!)
  const {
    data: user,
    isLoading: queryLoading,
    error: queryError,
    refetch: refetchQuery,
  } = useQuery({
    queryKey: ["user-profile", initialUser?.id || initialUser?._id || "session"],
    queryFn: async (): Promise<User> => {
      const userData = await apiClient.getUserProfile();

      if (!userData || !userData.user) {
        throw new Error("No user data received");
      }

      let storedUser: User | null = null;
      try {
        const raw = await AsyncStorage.getItem("user");
        if (raw) storedUser = JSON.parse(raw);
      } catch {}

      const incomingAvatar =
        userData.user.avatar || userData.user.avatarUpload || null;
      const localAvatar = storedUser?.avatar || storedUser?.avatarUpload || null;
      const localIsFresh =
        Boolean(localAvatar) &&
        typeof storedUser?.avatarUpdatedAt === "number" &&
        Date.now() - storedUser.avatarUpdatedAt < 120000;
      const avatar =
        localIsFresh && localAvatar && localAvatar !== incomingAvatar
          ? localAvatar
          : incomingAvatar || localAvatar || null;

      // Ensure section is set if missing and handle optional fields
      const userWithSection = {
        ...userData.user,
        id: userData.user.id || userData.user._id || "",
        firstName: userData.user.firstName || "",
        lastName: userData.user.lastName || "",
        email: userData.user.email || "",
        section: userData.user.section || "adult",
        role: userData.user.role || "learner",
        isProfileComplete: userData.user.isProfileComplete || false,
        isEmailVerified: userData.user.isEmailVerified || false,
        avatar,
        avatarUpload: avatar,
        avatarUpdatedAt: localIsFresh
          ? storedUser?.avatarUpdatedAt
          : storedUser?.avatarUpdatedAt || null,
        isOnline: userData.user.isOnline || false,
        createdAt: userData.user.createdAt || "",
        updatedAt: userData.user.updatedAt || "",
      };

      // Only accept if it has at least one of first/last name to avoid seeded defaults
      if (
        !userWithSection.firstName &&
        !userWithSection.lastName &&
        !userWithSection.email
      ) {
        throw new Error("Incomplete user profile (to avoid stale default)");
      }

      // Save to AsyncStorage for persistence
      await AsyncStorage.setItem("user", JSON.stringify(userWithSection));
      writeHeaderProfile({
        id: userWithSection.id,
        firstName: userWithSection.firstName,
        lastName: userWithSection.lastName,
        avatar: avatar,
        section: userWithSection.section,
      });

      // Cache user profile by userId for content enrichment
      const userId = userWithSection.id || userWithSection._id;
      if (userId) {
        try {
          const { setSessionCacheUserId } = await import(
            "../../src/shared/cache/sessionCacheScope"
          );
          setSessionCacheUserId(String(userId));
        } catch {
          // ignore
        }
        try {
          const { userProfileCache } = await import("../utils/dataFetching");
          userProfileCache.cacheUserProfile(userId, userWithSection);
        } catch (error) {
          console.warn("⚠️ Failed to cache user profile:", error);
        }
      }

      // Refresh any media that was stuck with "Anonymous User"
      try {
        const { useMediaStore } = await import("@/store/useUploadStore");
        await useMediaStore.getState().forceRefreshWithCompleteUserData();
      } catch (error) {
        console.error("❌ Failed to trigger media refresh:", error);
      }

      // Refresh interaction stats after profile fetch
      try {
        const { useInteractionStore } = await import(
          "@/store/useInteractionStore"
        );
        await useInteractionStore.getState().refreshAllStatsAfterLogin();
      } catch (error) {
        console.warn("⚠️ Failed to refresh interaction stats after profile fetch:", error);
      }

      return userWithSection;
    },
    enabled: storageLoaded && hasAuthToken, // Skip /auth/me when logged out
    staleTime: 15 * 60 * 1000, // 15 minutes - matches backend cache
    gcTime: 30 * 60 * 1000, // 30 minutes
    retry: 1,
    refetchOnMount: false, // Use cache if available - 0ms on revisit!
    refetchOnWindowFocus: false,
    // Use initial data from AsyncStorage for instant display
    initialData: initialUser || undefined,
    // Fallback to AsyncStorage on error
    retryOnMount: false,
  });

  // Use React Query data, fallback to initialUser from storage
  const finalUser = user || initialUser;
  const loading = !storageLoaded || (queryLoading && !initialUser);
  
  // Handle errors with fallback to storage
  const error = queryError
    ? (() => {
        const errorMessage = (queryError as Error).message || "Failed to fetch user profile";
        
        // Handle specific error types
        if (
          errorMessage.includes("Unauthorized") ||
          errorMessage.includes("401")
        ) {
          return "Session expired. Please login again.";
        } else if (errorMessage.includes("Network error")) {
          return "Network error. Please check your connection and try again.";
        } else if (errorMessage.includes("User profile not found")) {
          return "User profile not found. Please contact support.";
        } else if (errorMessage.includes("Authentication failed")) {
          return "Authentication failed. Please login again.";
        }
        
        return errorMessage;
      })()
    : null;

  const getToken = async (): Promise<string | null> => {
    let token = await AsyncStorage.getItem("userToken");
    if (!token) {
      token = await AsyncStorage.getItem("token");
    }
    if (!token) {
      try {
        const { default: SecureStore } = await import("expo-secure-store");
        token = await SecureStore.getItemAsync("jwt");
      } catch (secureStoreError) {
        // Silent fallback
      }
    }
    return token;
  };

  const clearTokens = async () => {
    await AsyncStorage.removeItem("userToken");
    await AsyncStorage.removeItem("token");
    try {
      const { default: SecureStore } = await import("expo-secure-store");
      await SecureStore.deleteItemAsync("jwt");
    } catch (secureStoreError) {
      // Silent fallback
    }
  };

  const fetchUserProfile = useCallback(async () => {
    await refetchQuery();
  }, [refetchQuery]);

  const refreshUserProfile = useCallback(async () => {
    await refetchQuery();
  }, [refetchQuery]);

  const updateUserProfile = useCallback((updatedUser: Partial<User>) => {
    if (finalUser) {
      const newUser = { ...finalUser, ...updatedUser };
      queryClient.setQueriesData({ queryKey: ["user-profile"] }, newUser);
      AsyncStorage.setItem("user", JSON.stringify(newUser));
      writeHeaderProfile({
        id: newUser.id || newUser._id,
        firstName: newUser.firstName,
        lastName: newUser.lastName,
        avatar: newUser.avatar || newUser.avatarUpload,
        section: newUser.section,
      });
    }
  }, [finalUser, queryClient]);

  const clearUserProfile = useCallback(async () => {
    queryClient.setQueriesData({ queryKey: ["user-profile"] }, null);
    queryClient.removeQueries({ queryKey: ["user-profile"] });
    await AsyncStorage.removeItem("user");
    writeHeaderProfile(null);
    await clearTokens();
  }, [queryClient]);

  const getAvatarUrl = useCallback((user: User) => {
    return pickDisplayAvatarUrl(user);
  }, []);

  const getFullName = useCallback((user: User) => {
    return `${user.firstName || ""} ${user.lastName || ""}`.trim();
  }, []);

  const isProfileComplete = useCallback(() => {
    return finalUser?.isProfileComplete || false;
  }, [finalUser]);

  const isEmailVerified = useCallback(() => {
    return finalUser?.isEmailVerified || false;
  }, [finalUser]);

  const getUserSection = useCallback(() => {
    return finalUser?.section || "adult";
  }, [finalUser]);

  const getUserRole = useCallback(() => {
    return finalUser?.role || "learner";
  }, [finalUser]);

  return {
    user: finalUser,
    loading,
    error,
    fetchUserProfile,
    refreshUserProfile,
    updateUserProfile,
    clearUserProfile,
    getAvatarUrl,
    getFullName,
    isProfileComplete,
    isEmailVerified,
    getUserSection,
    getUserRole,
  };
};
