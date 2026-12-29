// Content Interaction API Service
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Platform } from "react-native";
import { API_BASE_URL } from "./api";

// Perf: avoid console overhead in production (73+ logs per session)
const devLog = __DEV__ ? (...a: any[]) => console.log(...a) : () => {};
const devWarn = __DEV__ ? (...a: any[]) => console.warn(...a) : () => {};

const RECORD_VIEW_MIN_INTERVAL_MS = 2500;
const recordViewThrottle: { lastTime?: number; backoffUntil?: number } = {};

// Types for content interactions
export interface ContentInteraction {
  contentId: string;
  contentType: "video" | "audio" | "ebook" | "sermon" | "live";
  userId: string;
  interactionType: "like" | "save" | "share" | "view" | "comment";
  timestamp: string;
}

export interface ContentStats {
  contentId: string;
  likes: number;
  saves: number;
  shares: number;
  views: number;
  comments: number;
  userInteractions: {
    liked: boolean;
    saved: boolean;
    shared: boolean;
    viewed: boolean;
  };
  source?: "feed" | "optimistic" | "server" | "socket";
  updatedAt?: number;
}

export interface CommentData {
  id: string;
  contentId: string;
  userId: string;
  username: string;
  userAvatar?: string;
  comment: string;
  timestamp: string;
  likes: number;
  isLiked?: boolean; // Whether current user liked this comment
  replies?: CommentData[];
}

class ContentInteractionService {
  private baseURL: string;

  constructor() {
    this.baseURL = API_BASE_URL || "https://api.jevahapp.com"; // Fallback for development
  }

  private isValidObjectId(id?: string): boolean {
    return typeof id === "string" && /^[a-f\d]{24}$/i.test(id);
  }

  // Get authorization header with user token
  private async getAuthHeaders(): Promise<HeadersInit> {
    try {
      const userStr = await AsyncStorage.getItem("user");

      // Try multiple token keys since your app uses different ones
      let token = await AsyncStorage.getItem("userToken"); // From api.ts
      if (!token) {
        token = await AsyncStorage.getItem("token"); // From login.tsx, codeVerification.tsx
      }
      if (!token) {
        // Try SecureStore for OAuth tokens
        try {
          const { default: SecureStore } = await import("expo-secure-store");
          token = await SecureStore.getItemAsync("jwt"); // From OAuth flow
        } catch (secureStoreError) {
          devLog("SecureStore not available or no JWT token");
        }
      }

      if (token) {
        return {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "expo-platform": Platform.OS,
        };
      }

      devWarn("⚠️ No token found in AsyncStorage or SecureStore");
      return {
        "Content-Type": "application/json",
        "expo-platform": Platform.OS,
      };
    } catch (error) {
      console.error("Error getting auth headers:", error);
      return {
        "Content-Type": "application/json",
        "expo-platform": Platform.OS,
      };
    }
  }

  // Get current user ID
  private async getCurrentUserId(): Promise<string> {
    try {
      const userStr = await AsyncStorage.getItem("user");
      if (userStr) {
        const user = JSON.parse(userStr);
        return user._id || user.id || user.email || "anonymous";
      }
      return "anonymous";
    } catch (error) {
      console.error("Error getting current user ID:", error);
      return "anonymous";
    }
  }

  // Map frontend content types to backend expected types
  // Per Like State Persistence Integration Guide (backend supports: media, devotional, artist, merch, ebook, podcast)
  private mapContentTypeToBackend(contentType: string): string {
    const normalized = (contentType || "").toLowerCase();

    if (normalized === "artist") return "artist";
    if (normalized === "merch") return "merch";
    if (normalized === "devotional" || normalized === "sermon" || normalized === "sermons")
      return "devotional";
    if (
      normalized === "ebook" ||
      normalized === "e-books" ||
      normalized === "ebooks" ||
      normalized === "books"
    )
      return "ebook";
    if (normalized === "podcast" || normalized === "podcasts") return "podcast";

    // video, videos, audio, music, live, image, teachings, etc. → media
    return "media";
  }

  // ============= LIKE INTERACTIONS =============
  private createLikeError(status: number, message: string): Error & { status: number } {
    const error = new Error(message) as Error & { status: number };
    error.status = status;
    return error;
  }

  private async requestLike(
    contentId: string,
    contentType: string,
    method: "PUT" | "DELETE" | "POST"
  ): Promise<{ liked: boolean; totalLikes: number }> {
    const backendContentType = this.mapContentTypeToBackend(contentType);
    const endpoint = `/api/content/${backendContentType}/${contentId}/like`;

    if (!this.isValidObjectId(contentId)) {
      throw this.createLikeError(400, "Invalid content id");
    }

    try {
      const headers = await this.getAuthHeaders();
      const requestUrl = `${this.baseURL}${endpoint}`;

      const response = await fetch(requestUrl, {
        method,
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        let errorData: any = {};
        try {
          errorData = JSON.parse(errorText);
        } catch {
          // Non-JSON error body
        }

        const serverMessage =
          errorData?.message || errorData?.error || errorText || undefined;

        if (response.status === 401) {
          throw this.createLikeError(
            401,
            serverMessage || "Authentication required. Please log in again."
          );
        }
        if (response.status === 400) {
          throw this.createLikeError(
            400,
            serverMessage || `Invalid request: ${errorText}`
          );
        }
        if (response.status === 404) {
          throw this.createLikeError(
            404,
            serverMessage || "Content not found"
          );
        }
        if (response.status === 429) {
          throw this.createLikeError(
            429,
            serverMessage ||
              "Too many requests. Please wait a moment before liking again."
          );
        }

        throw this.createLikeError(
          response.status,
          serverMessage || `HTTP error! status: ${response.status}`
        );
      }

      const result = await response.json();
      const data = result?.data || {};

      if (result?.success === false || !result?.data) {
        throw this.createLikeError(
          response.status,
          result?.message || "Invalid like response"
        );
      }

      const liked =
        typeof data.liked === "boolean"
          ? data.liked
          : method === "DELETE"
            ? false
            : method === "PUT"
              ? true
              : false;
      const parsedCount = Number(data.likeCount);
      const totalLikes = Number.isFinite(parsedCount) ? parsedCount : 0;

      return { liked, totalLikes };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.warn(`⚠️ LIKE ${method} failed (${endpoint}):`, errorMessage);
      throw error;
    }
  }

  // Preferred idempotent write: PUT = like, DELETE = unlike
  async setLike(
    contentId: string,
    contentType: string,
    liked: boolean
  ): Promise<{ liked: boolean; totalLikes: number }> {
    return this.requestLike(contentId, contentType, liked ? "PUT" : "DELETE");
  }

  // Compatible toggle endpoint (non-idempotent). Prefer setLike.
  async toggleLike(
    contentId: string,
    contentType: string
  ): Promise<{ liked: boolean; totalLikes: number }> {
    return this.requestLike(contentId, contentType, "POST");
  }

  // ============= SAVE INTERACTIONS =============
  async toggleSave(
    contentId: string,
    contentType: string
  ): Promise<{ saved: boolean; totalSaves: number }> {
    devLog("🔍 TOGGLE SAVE: Starting toggle save for:", {
      contentId,
      contentType,
    });

    try {
      const headers = await this.getAuthHeaders();
      const backendContentType = this.mapContentTypeToBackend(contentType);

      devLog(`🔄 Attempting to toggle bookmark for ${contentId} (contentType: ${backendContentType})`);
      devLog(
        `📡 TOGGLE SAVE: Making request to: ${this.baseURL}/api/bookmark/${contentId}/toggle`
      );

      // Backend may require contentType in body to resolve content (e.g. sermons in media collection)
      const response = await fetch(
        `${this.baseURL}/api/bookmark/${contentId}/toggle`,
        {
          method: "POST",
          headers: {
            ...headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ contentType: backendContentType }),
        }
      );

      devLog(
        "📡 TOGGLE SAVE: Response status:",
        response.status,
        response.statusText
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`❌ Bookmark toggle failed:`, response.status, errorText);
        throw new Error(
          `HTTP error! status: ${response.status}, body: ${errorText}`
        );
      }

      const result = await response.json();
      devLog(
        `📡 TOGGLE SAVE: API Response:`,
        JSON.stringify(result, null, 2)
      );

      // FIXED: Parse response strictly per backend format
      const isSaved = result.data?.bookmarked ?? false;
      const bookmarkCount = result.data?.bookmarkCount ?? 0;

      devLog(`✅ TOGGLE SAVE: Parsed result:`, { isSaved, bookmarkCount });

      // Track analytics for backend consolidation
      const analyticsData = {
        action: "save_toggle",
        contentId,
        contentType,
        saved: isSaved,
        totalSaves: bookmarkCount,
        endpoint: `/api/bookmark/${contentId}/toggle`,
        responseTime: Date.now(),
        success: true,
      };
      devLog(
        "📊 USER_INTERACTION:",
        JSON.stringify(analyticsData, null, 2)
      );

      // Sync with library store - this will handle user-specific saves
      await this.syncWithLibraryStore(contentId, isSaved);

      return {
        saved: isSaved,
        totalSaves: bookmarkCount,
      };
    } catch (error) {
      console.error("❌ TOGGLE SAVE: Error toggling save:", error);
      const errorMessage =
        error instanceof Error ? error.message : String(error);

      // Track error analytics for backend consolidation
      const errorAnalyticsData = {
        action: "save_toggle_error",
        contentId,
        contentType,
        error: errorMessage || "Unknown error",
        endpoint: `/api/bookmark/${contentId}/toggle`,
        responseTime: Date.now(),
        success: false,
      };
      devLog(
        "📊 USER_INTERACTION_ERROR:",
        JSON.stringify(errorAnalyticsData, null, 2)
      );

      return this.fallbackToggleSave(contentId);
    }
  }

  // Add method to get initial save state from backend
  async getContentSaveState(
    contentId: string
  ): Promise<{ saved: boolean; totalSaves: number }> {
    try {
      const headers = await this.getAuthHeaders();

      // DEBUG: Log the request details
      devLog(
        `🔍 GET SAVE STATE: Making request to ${this.baseURL}/api/bookmark/${contentId}/status`
      );
      devLog(`🔍 GET SAVE STATE: Headers:`, headers);

      const response = await fetch(
        `${this.baseURL}/api/bookmark/${contentId}/status`,
        {
          headers,
        }
      );

      // DEBUG: Log response details
      devLog(`🔍 GET SAVE STATE: Response status: ${response.status}`);

      if (!response.ok) {
        const errorText = await response.text();
        console.error(`🔍 GET SAVE STATE: Error response body:`, errorText);

        // If it's a 500 error, use fallback
        if (response.status === 500) {
          return this.fallbackGetSaveState(contentId);
        }

        throw new Error(
          `HTTP error! status: ${response.status}, body: ${errorText}`
        );
      }

      const data = await response.json();
      devLog(`🔍 GET SAVE STATE: Success response:`, data);
      // FIXED: Use correct response structure
      return {
        saved: data.data?.isBookmarked ?? false,
        totalSaves: data.data?.bookmarkCount ?? 0,
      };
    } catch (error) {
      console.error("Error getting save state:", error);
      return this.fallbackGetSaveState(contentId);
    }
  }

  // Fallback method for getting save state when backend fails
  private async fallbackGetSaveState(
    contentId: string
  ): Promise<{ saved: boolean; totalSaves: number }> {
    try {
      const userId = await this.getCurrentUserId();
      const key = `userSaves_${userId}`;
      const savesStr = await AsyncStorage.getItem(key);
      const saves = savesStr ? JSON.parse(savesStr) : {};

      const isSaved = saves[contentId] || false;
      const totalSaves = Object.values(saves).filter(Boolean).length;

      devLog(
        `🔍 FALLBACK SAVE STATE: User ${userId}, content ${contentId}, saved: ${isSaved}, totalSaves: ${totalSaves}`
      );

      return {
        saved: isSaved,
        totalSaves: totalSaves,
      };
    } catch (error) {
      console.error("Fallback get save state failed:", error);
      return { saved: false, totalSaves: 0 };
    }
  }

  // Synchronize save state with library store
  private async syncWithLibraryStore(
    contentId: string,
    isSaved: boolean
  ): Promise<void> {
    try {
      const { useLibraryStore } = await import("../store/useLibraryStore");
      const libraryStore = useLibraryStore.getState();

      if (isSaved) {
        // Item was saved but library store management is handled in components
        // This ensures the API and library store stay in sync
        devLog(
          `✅ Content ${contentId} saved - library sync handled by component`
        );
      } else {
        // Item was unsaved, remove from library store
        await libraryStore.removeFromLibrary(contentId);
        devLog(`🗑️ Content ${contentId} removed from library`);
      }
    } catch (error) {
      console.error("Error syncing with library store:", error);
    }
  }

  // ============= CONTENT METADATA =============
  private parseMetadataRow(contentId: string, row: any): ContentStats {
    const stats = row?.stats || {};
    const userInteractions = row?.userInteractions || {};
    const legacyInteraction = row?.userInteraction || {};

    const toCount = (value: any): number => {
      const n = Number(value);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };

    return {
      contentId,
      likes: toCount(row?.likes ?? stats.likes ?? row?.likeCount ?? row?.totalLikes),
      saves: toCount(
        row?.saves ?? stats.saves ?? row?.bookmarkCount ?? row?.savedCount
      ),
      shares: toCount(
        row?.shares ?? stats.shares ?? row?.shareCount ?? row?.totalShares
      ),
      views: toCount(row?.views ?? stats.views ?? row?.viewCount ?? row?.totalViews),
      comments: toCount(
        row?.comments ?? stats.comments ?? row?.commentCount ?? row?.totalComments
      ),
      userInteractions: {
        liked: Boolean(
          userInteractions.liked ??
            legacyInteraction.hasLiked ??
            row?.hasLiked ??
            row?.liked ??
            false
        ),
        saved: Boolean(
          userInteractions.saved ??
            legacyInteraction.hasBookmarked ??
            row?.hasBookmarked ??
            row?.hasSaved ??
            false
        ),
        shared: Boolean(
          userInteractions.shared ??
            legacyInteraction.hasShared ??
            row?.hasShared ??
            row?.hasSharedContent ??
            false
        ),
        viewed: Boolean(
          userInteractions.viewed ??
            legacyInteraction.hasViewed ??
            row?.hasViewed ??
            row?.viewed ??
            false
        ),
      },
    };
  }

  async getBatchMetadata(
    contentIds: string[],
    contentType: string = "media"
  ): Promise<Record<string, ContentStats>> {
    try {
      const uniqueIds = Array.from(
        new Set((contentIds || []).filter((id) => this.isValidObjectId(id)))
      );
      if (uniqueIds.length === 0) return {};

      const headers = await this.getAuthHeaders();
      const backendContentType = this.mapContentTypeToBackend(contentType);
      const result: Record<string, ContentStats> = {};

      // Contract max: 100 IDs per request
      for (let i = 0; i < uniqueIds.length; i += 100) {
        const chunk = uniqueIds.slice(i, i + 100);

        try {
          const response = await fetch(
            `${this.baseURL}/api/content/batch-metadata`,
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                contentIds: chunk,
                contentType: backendContentType,
              }),
            }
          );

          if (!response.ok) {
            console.warn(
              `⚠️ batch-metadata failed (${response.status}) for ${chunk.length} ids`
            );
            continue;
          }

          const payload = await response.json();
          if (payload?.success === false) continue;

          const data = payload?.data;
          if (Array.isArray(data)) {
            // Legacy array shape
            for (const item of data) {
              const id = String(item?.contentId || item?.id || item?._id || "");
              if (!id) continue;
              result[id] = this.parseMetadataRow(id, item);
            }
          } else if (data && typeof data === "object") {
            // Contract shape: map keyed by contentId
            for (const [key, row] of Object.entries<any>(data)) {
              if (!row || typeof row !== "object") continue;
              const id = String(row.contentId || row.id || key);
              if (!id) continue;
              result[id] = this.parseMetadataRow(id, row);
            }
          }
        } catch (chunkError) {
          console.warn("⚠️ batch-metadata chunk failed:", chunkError);
        }
      }

      return result;
    } catch (error) {
      console.warn("⚠️ Error in getBatchMetadata:", error);
      return {};
    }
  }

  async getContentMetadata(
    contentId: string,
    contentType: string
  ): Promise<ContentStats> {
    const backendContentType = this.mapContentTypeToBackend(contentType);

    if (!this.isValidObjectId(contentId)) {
      throw this.createLikeError(400, "Invalid content id");
    }

    try {
      const headers = await this.getAuthHeaders();
      const response = await fetch(
        `${this.baseURL}/api/content/${backendContentType}/${contentId}/metadata`,
        {
          method: "GET",
          headers,
        }
      );

      if (!response.ok) {
        throw this.createLikeError(
          response.status,
          `Metadata request failed (${response.status})`
        );
      }

      const result = await response.json();
      if (result?.success === false) {
        throw new Error(result?.message || "Metadata request failed");
      }

      return this.parseMetadataRow(contentId, result?.data || {});
    } catch (error) {
      console.warn("⚠️ Error getting content metadata:", error);
      throw error;
    }
  }

  // ============= SHARE INTERACTIONS =============
  async recordShare(
    contentId: string,
    contentType: string,
    shareMethod: string = "generic",
    message?: string
  ): Promise<{ totalShares: number }> {
    try {
      if (!this.isValidObjectId(contentId)) {
        // No server call; just return 0 to avoid noise
        return { totalShares: 0 };
      }
      const headers = await this.getAuthHeaders();

      devLog(`🔄 Attempting to record share for ${contentId}`);

      // Use the correct backend endpoint from documentation
      const response = await fetch(`${this.baseURL}/api/interactions/share`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          contentId,
          contentType: contentType === "videos" ? "media" : contentType,
          platform: shareMethod === "generic" ? "internal" : "external",
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const result = await response.json();
      devLog(`✅ Share recorded successfully for ${contentId}:`, result);

      return { totalShares: result.data?.shareCount || 0 };
    } catch (error) {
      console.error("Error recording share:", error);
      return { totalShares: 0 };
    }
  }

  // ============= VIEW INTERACTIONS =============
  async recordView(
    contentId: string,
    contentType: string,
    payload?: {
      durationMs?: number;
      progressPct?: number;
      isComplete?: boolean;
    }
  ): Promise<{ totalViews: number; hasViewed?: boolean }> {
    const now = Date.now();
    if (now - (recordViewThrottle.lastTime || 0) < RECORD_VIEW_MIN_INTERVAL_MS) {
      return { totalViews: 0 };
    }
    if (recordViewThrottle.backoffUntil && now < recordViewThrottle.backoffUntil) {
      return { totalViews: 0 };
    }
    recordViewThrottle.lastTime = now;

    try {
      const headers = await this.getAuthHeaders();
      const backendContentType = this.mapContentTypeToBackend(contentType);
      const response = await fetch(
        `${this.baseURL}/api/content/${backendContentType}/${contentId}/view`,
        {
          method: "POST",
          headers,
          body: JSON.stringify(payload || {}),
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();
      const viewCount = data?.data?.viewCount ?? data?.totalViews ?? 0;
      const hasViewed = data?.data?.hasViewed ?? undefined;

      // Track view analytics for backend consolidation
      const viewAnalyticsData = {
        action: "view_record",
        contentId,
        contentType: backendContentType,
        totalViews: Number(viewCount) || 0,
        hasViewed,
        durationMs: payload?.durationMs,
        progressPct: payload?.progressPct,
        isComplete: payload?.isComplete,
        endpoint: `/api/content/${backendContentType}/${contentId}/view`,
        responseTime: Date.now(),
        success: true,
      };
      return { totalViews: Number(viewCount) || 0, hasViewed };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const is429 = errorMessage.includes("429");
      if (is429) {
        recordViewThrottle.backoffUntil = Date.now() + 60000;
      }
      
      // Handle network errors gracefully - don't spam logs
      const isNetworkError = 
        errorMessage.includes("Network request failed") ||
        errorMessage.includes("Failed to fetch") ||
        errorMessage.includes("NetworkError");
      
      if (isNetworkError) {
        // Only log network errors in development, and throttle them
        if (__DEV__) {
          const errorKey = `network_error_view_${contentId}_${Date.now()}`;
          if (!(global as any).__loggedNetworkErrors) {
            (global as any).__loggedNetworkErrors = new Set();
          }
          if (!(global as any).__loggedNetworkErrors.has(errorKey)) {
            (global as any).__loggedNetworkErrors.add(errorKey);
            setTimeout(() => {
              (global as any).__loggedNetworkErrors?.delete(errorKey);
            }, 10000); // 10 second throttle
            devWarn("⚠️ Network error recording view (offline or server unreachable)");
          }
        }
      } else if (__DEV__ && !is429) {
        // Log non-network, non-429 errors in dev (429 is rate limit, expected when scrolling fast)
        console.error("Error recording view:", error);
      }
      
      // Return gracefully - view tracking failure shouldn't break the app
      return { totalViews: 0 };
    }
  }

  // ============= COMMENT INTERACTIONS =============
  async addComment(
    contentId: string,
    comment: string,
    contentType: string = "media",
    parentCommentId?: string
  ): Promise<CommentData> {
    try {
      if (!this.isValidObjectId(contentId)) {
        throw new Error("Invalid content ID");
      }
      const headers = await this.getAuthHeaders();
      const backendContentType = this.mapContentTypeToBackend(contentType);

      // New unified comments endpoint: POST /api/comments
      const response = await fetch(`${this.baseURL}/api/comments`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          contentId,
          contentType: backendContentType,
          content: comment,
          parentCommentId,
        }),
      });

      if (!response.ok) {
        let errorMessage = "Failed to create comment";
        let errorBody: any = {};
        
        try {
          const errorText = await response.text();
          errorBody = JSON.parse(errorText);
          errorMessage = errorBody?.message || errorBody?.error || errorMessage;
        } catch {
          // If error text is not JSON, use the raw text
        }
        
        // Create a more descriptive error with status code
        const error = new Error(errorMessage) as Error & { 
          status: number; 
          statusText: string;
          body?: any;
        };
        error.status = response.status;
        error.statusText = response.statusText;
        error.body = errorBody;
        
        // Log detailed error info for debugging (only in dev)
        if (__DEV__) {
          console.error("❌ Comment submission failed:", {
            status: response.status,
            statusText: response.statusText,
            message: errorMessage,
            body: errorBody,
            contentId,
            contentType: backendContentType,
          });
        }
        
        throw error;
      }

      const raw = await response.json();
      // Backend spec: { success, message, data: { ...comment } }
      const data = raw?.data || raw;
      const user = data?.user || {};

      const firstName =
        user.firstName || user.given_name || user.first_name || "";
      const lastName =
        user.lastName || user.family_name || user.last_name || "";
      const fullName = `${String(firstName).trim()} ${String(
        lastName
      ).trim()}`.trim();

      const transformed: CommentData = {
        id: String(data?.id || data?._id),
        contentId: String(contentId),
        userId: String(user.id || user._id || data?.userId || ""),
        username:
          fullName ||
          user.username ||
          data?.username ||
          user.email ||
          "User",
        userAvatar: user.avatar || user.avatarUrl || data?.avatar || "",
        comment: String(data?.content || data?.comment || ""),
        timestamp: String(data?.createdAt || data?.timestamp || new Date().toISOString()),
        likes: Number(data?.likesCount ?? data?.likes ?? data?.reactionsCount ?? 0),
        isLiked: Boolean(data?.isLiked || false),
        replies: [], // replies are loaded separately when needed
      };
      return transformed;
    } catch (error) {
      console.error("Error adding comment:", error);
      throw error;
    }
  }

  async getComments(
    contentId: string,
    contentType: string = "media",
    page: number = 1,
    limit: number = 20,
    sortBy: "newest" | "oldest" | "top" = "newest"
  ): Promise<{
    comments: CommentData[];
    totalComments: number;
    hasMore: boolean;
  }> {
    try {
      if (!this.isValidObjectId(contentId)) {
        return { comments: [], totalComments: 0, hasMore: false };
      }
      
      // GET comments is PUBLIC - token is optional (only for isLiked status)
      // Try to get token but don't fail if not available
      let headers: HeadersInit = {
        "Content-Type": "application/json",
        "expo-platform": Platform.OS,
      };
      
      try {
        const token = await AsyncStorage.getItem("userToken") || 
                     await AsyncStorage.getItem("token");
        if (token) {
          headers["Authorization"] = `Bearer ${token}`;
        }
      } catch (e) {
        // Token not available - that's fine, comments are public
      }
      
      const backendContentType = this.mapContentTypeToBackend(contentType);

      // Build query params
      const params = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
      });
      if (sortBy) {
        params.append("sortBy", sortBy);
      }

      const response = await fetch(
        `${this.baseURL}/api/content/${backendContentType}/${contentId}/comments?${params.toString()}`,
        { headers }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const raw = await response.json();
      const payload = raw && raw.data ? raw.data : raw;
      const serverComments: any[] =
        payload?.comments || payload?.items || payload?.data || [];
      const total = Number(
        payload?.total || payload?.totalCount || serverComments.length || 0
      );
      const hasMore = Boolean(payload?.hasMore || page * limit < total);
      
      // Helper function to transform a single comment (including nested replies)
      const transformComment = (c: any): CommentData => {
        // Extract user name - support multiple formats from backend
        const firstName = c?.user?.firstName || c?.author?.firstName || c?.userFirstName || "";
        const lastName = c?.user?.lastName || c?.author?.lastName || c?.userLastName || "";
        const fullName = `${String(firstName).trim()} ${String(lastName).trim()}`.trim();
        const username = fullName || c?.username || c?.user?.username || "User";
        
        return {
          id: String(c?._id || c?.id),
          contentId: String(contentId),
          userId: String(c?.userId || c?.user?._id || c?.author?._id || c?.authorId || ""),
          username: username,
          userAvatar: c?.userAvatar || c?.user?.avatar || c?.user?.avatarUrl || c?.author?.avatar || "",
          comment: String(c?.content || c?.comment || ""),
          timestamp: String(
            c?.createdAt || c?.timestamp || new Date().toISOString()
          ),
          likes: Number(c?.likesCount || c?.likes || c?.reactionsCount || 0),
          isLiked: Boolean(c?.isLiked || false), // Backend should provide this
          replies: Array.isArray(c?.replies)
            ? c.replies.map((r: any) => transformComment(r))
            : undefined,
        };
      };

      const comments: CommentData[] = serverComments.map(transformComment);
      return { comments, totalComments: total, hasMore };
    } catch (error) {
      console.error("Error getting comments:", error);
      return { comments: [], totalComments: 0, hasMore: false };
    }
  }

  async toggleCommentLike(
    commentId: string
  ): Promise<{ liked: boolean; totalLikes: number }> {
    try {
      if (!this.isValidObjectId(commentId)) {
        return { liked: false, totalLikes: 0 };
      }
      const headers = await this.getAuthHeaders();
      // New spec: POST /api/comments/:commentId/like
      const response = await fetch(
        `${this.baseURL}/api/comments/${commentId}/like`,
        {
          method: "POST",
          headers,
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const raw = await response.json();
      const data = raw && raw.data ? raw.data : raw;
      return {
        liked: Boolean(data?.liked ?? false),
        totalLikes: Number(
          data?.likesCount ?? data?.totalLikes ?? data?.reactionsCount ?? 0
        ),
      };
    } catch (error) {
      console.error("Error toggling comment like:", error);
      return { liked: false, totalLikes: 0 };
    }
  }

  // ============= GET CONTENT STATS =============
  async getContentStats(contentId: string): Promise<ContentStats> {
    try {
      // If ID is not a valid ObjectId, skip server call and use fallback
      if (!this.isValidObjectId(contentId)) {
        return this.fallbackGetStats(contentId);
      }

      const headers = await this.getAuthHeaders();
      const response = await fetch(
        `${this.baseURL}/api/content/${contentId}/stats`,
        {
          headers,
        }
      );

      if (response.ok) {
        return await response.json();
      }

      // Gracefully fallback on 404 or any non-OK
      if (response.status === 404) {
        devWarn(
          `⚠️ content stats 404 for ${contentId}. Falling back to local stats.`
        );
      }
      return this.fallbackGetStats(contentId);
    } catch (error) {
      console.error("Error getting content stats:", error);
      return this.fallbackGetStats(contentId);
    }
  }

  // ============= BATCH OPERATIONS =============
  async getBatchContentStats(
    contentIds: string[]
  ): Promise<Record<string, ContentStats>> {
    try {
      // Filter to valid IDs only; if none, return empty to avoid server errors
      const validIds = (contentIds || []).filter((id) =>
        this.isValidObjectId(id)
      );
      if (validIds.length === 0) {
        return {};
      }

      const headers = await this.getAuthHeaders();
      const response = await fetch(`${this.baseURL}/api/content/batch-stats`, {
        method: "POST",
        headers,
        body: JSON.stringify({ contentIds: validIds }),
      });

      if (response.ok) {
        return await response.json();
      }

      // If endpoint not found or other non-OK, gracefully fall back to per-id fetches
      if (response.status === 404) {
        devWarn(
          "⚠️ batch-stats endpoint not found (404). Falling back to individual stats requests."
        );
      } else {
        devWarn(
          `⚠️ batch-stats request failed with status ${response.status}. Falling back.`
        );
      }

      const entries = await Promise.all(
        validIds.map(async (id) => {
          try {
            const stats = await this.getContentStats(id);
            return [id, stats] as [string, ContentStats];
          } catch {
            return [id, undefined] as unknown as [string, ContentStats];
          }
        })
      );

      return entries.reduce((acc, [id, stats]) => {
        if (stats) acc[id] = stats;
        return acc;
      }, {} as Record<string, ContentStats>);
    } catch (error) {
      console.error("Error getting batch content stats:", error);
      return {};
    }
  }

  // ============= USER'S SAVED CONTENT =============
  async getUserSavedContent(
    contentType?: string,
    page: number = 1,
    limit: number = 20
  ): Promise<{
    content: any[];
    totalCount: number;
    hasMore: boolean;
  }> {
    devLog("🔍 Getting user saved content with params:", {
      contentType,
      page,
      limit,
    });

    try {
      const headers = await this.getAuthHeaders();
      const queryParams = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
        ...(contentType && { contentType }),
      });

      devLog("📡 Using endpoint: /api/bookmark/user");
      devLog("📡 Request headers:", headers);
      devLog("📡 Query params:", queryParams.toString());

      const response = await fetch(
        `${this.baseURL}/api/bookmark/user?${queryParams}`,
        {
          headers,
        }
      );

      devLog("📡 Response status:", response.status, response.statusText);

      if (!response.ok) {
        const errorText = await response.text();
        console.error("❌ API Error:", response.status, errorText);

        // Handle 500 errors gracefully - don't crash the app
        if (response.status === 500) {
          devWarn(
            "⚠️ Backend server error (500) - returning empty saved content"
          );
          devWarn("⚠️ This usually means:");
          devWarn("   - Database connection issues");
          devWarn("   - User authentication problems");
          devWarn("   - Backend code errors in bookmark retrieval");
          return { content: [], totalCount: 0, hasMore: false };
        }

        throw new Error(
          `HTTP error! status: ${response.status} - ${errorText}`
        );
      }

      const payload = await response.json();
      devLog("📡 API Response:", JSON.stringify(payload, null, 2));

      const items: any[] =
        payload?.data?.media || payload?.data || payload?.media || [];
      const total: number =
        payload?.data?.pagination?.total || payload?.total || items.length || 0;
      const totalPages: number =
        payload?.data?.pagination?.totalPages ||
        Math.ceil(total / Math.max(limit, 1));

      devLog("✅ Parsed saved content:", {
        itemCount: items.length,
        total,
        totalPages,
      });

      return {
        content: items,
        totalCount: total,
        hasMore: page < totalPages,
      };
    } catch (error) {
      console.error("❌ Error getting user saved content:", error);

      // Don't crash the app - return empty result
      devWarn("⚠️ Returning empty saved content to prevent app crash");
      return { content: [], totalCount: 0, hasMore: false };
    }
  }

  // ============= ANALYTICS =============
  async getUserInteractionHistory(
    page: number = 1,
    limit: number = 50,
    interactionType?: string
  ): Promise<{
    interactions: ContentInteraction[];
    totalCount: number;
    hasMore: boolean;
  }> {
    try {
      const headers = await this.getAuthHeaders();
      const queryParams = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
        ...(interactionType && { interactionType }),
      });

      const response = await fetch(
        `${this.baseURL}/api/user/interaction-history?${queryParams}`,
        {
          headers,
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      console.error("Error getting interaction history:", error);
      return { interactions: [], totalCount: 0, hasMore: false };
    }
  }

  // ============= FALLBACK METHODS (LOCAL STORAGE) =============
  private async fallbackToggleSave(
    contentId: string
  ): Promise<{ saved: boolean; totalSaves: number }> {
    try {
      const userId = await this.getCurrentUserId();
      const key = `userSaves_${userId}`;
      const savesStr = await AsyncStorage.getItem(key);
      const saves = savesStr ? JSON.parse(savesStr) : {};

      const isSaved = saves[contentId] || false;
      const newSavedState = !isSaved;
      saves[contentId] = newSavedState;

      await AsyncStorage.setItem(key, JSON.stringify(saves));

      // Sync with library store
      await this.syncWithLibraryStore(contentId, newSavedState);

      return {
        saved: newSavedState,
        totalSaves: Object.values(saves).filter(Boolean).length,
      };
    } catch (error) {
      console.error("Fallback save toggle failed:", error);
      return { saved: false, totalSaves: 0 };
    }
  }

  private async fallbackGetStats(contentId: string): Promise<ContentStats> {
    try {
      const userId = await this.getCurrentUserId();
      const likesStr = await AsyncStorage.getItem(`userLikes_${userId}`);
      const savesStr = await AsyncStorage.getItem(`userSaves_${userId}`);

      const likes = likesStr ? JSON.parse(likesStr) : {};
      const saves = savesStr ? JSON.parse(savesStr) : {};

      return {
        contentId,
        likes: 0,
        saves: 0,
        shares: 0,
        views: 0,
        comments: 0,
        userInteractions: {
          liked: likes[contentId] || false,
          saved: saves[contentId] || false,
          shared: false,
          viewed: false,
        },
      };
    } catch (error) {
      console.error("Fallback get stats failed:", error);
      return {
        contentId,
        likes: 0,
        saves: 0,
        shares: 0,
        views: 0,
        comments: 0,
        userInteractions: {
          liked: false,
          saved: false,
          shared: false,
          viewed: false,
        },
      };
    }
  }
}

// Export singleton instance
export const contentInteractionAPI = new ContentInteractionService();
export default contentInteractionAPI;
