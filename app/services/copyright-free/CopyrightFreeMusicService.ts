/**
 * Copyright-free music API service
 * Handles fetching, search, likes, saves, and view tracking for copyright-free songs.
 */
import { mmkvGetJson, mmkvSetJson } from "../../../src/shared/cache/mmkvStorage";
import { CF_API_CACHE_DISK_KEY } from "../../../src/shared/cache/persistKeys";
import { getFeedStaleMs } from "../../../src/shared/config/feedCachePolicy";
import { getApiBaseUrl } from "../../utils/api";
import TokenUtils from "../../utils/tokenUtils";
import { mapCopyrightFreeSong } from "./mapCopyrightFreeSong";
import type {
  CopyrightFreeSongResponse,
  CopyrightFreeSongsResponse,
  CopyrightFreeSongCategoriesResponse,
  AudioLibraryResponse,
} from "./types";

class CopyrightFreeMusicAPI {
  private baseUrl: string;
  private pendingRequests: Map<string, Promise<any>> = new Map();
  private cache: Map<string, { data: any; timestamp: number }> = new Map();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private errorLogTimes: Map<string, number> = new Map();
  private readonly ERROR_LOG_THROTTLE = 10000; // 10 seconds between error logs

  constructor() {
    this.baseUrl = `${getApiBaseUrl()}/api/audio/copyright-free`;
    this.hydrateFromDisk();
  }

  rehydrateFromDisk(): void {
    this.hydrateFromDisk();
  }

  private get cacheTtlMs(): number {
    return getFeedStaleMs();
  }

  private shouldLogError(key: string): boolean {
    const now = Date.now();
    const lastLogTime = this.errorLogTimes.get(key) || 0;
    if (now - lastLogTime > this.ERROR_LOG_THROTTLE) {
      this.errorLogTimes.set(key, now);
      return true;
    }
    return false;
  }

  private hydrateFromDisk(): void {
    const disk = mmkvGetJson<Record<string, { data: any; timestamp: number }>>(
      CF_API_CACHE_DISK_KEY
    );
    if (!disk || typeof disk !== "object") return;
    const now = Date.now();
    const ttl = this.cacheTtlMs;
    for (const [key, value] of Object.entries(disk)) {
      if (value && now - value.timestamp < ttl) {
        this.cache.set(key, value);
      }
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      const out: Record<string, { data: any; timestamp: number }> = {};
      for (const [key, value] of this.cache) out[key] = value;
      mmkvSetJson(CF_API_CACHE_DISK_KEY, out);
    }, 400);
  }

  private getCached<T>(key: string): T | null {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.timestamp < this.cacheTtlMs) {
      return cached.data as T;
    }
    if (cached) this.cache.delete(key);
    return null;
  }

  private setCache<T>(key: string, data: T): void {
    this.cache.set(key, { data, timestamp: Date.now() });
    this.schedulePersist();
  }

  private clearExpiredCache(): void {
    const now = Date.now();
    const ttl = this.cacheTtlMs;
    for (const [key, value] of this.cache.entries()) {
      if (now - value.timestamp >= ttl) this.cache.delete(key);
    }
  }

  async getAllSongs(options: {
    page?: number;
    limit?: number;
    category?: string;
    search?: string;
    sort?: "popular" | "newest" | "oldest" | "title";
  } = {}): Promise<CopyrightFreeSongsResponse> {
    try {
      const { page = 1, limit = 20, category, search, sort = "popular" } = options;
      const params = new URLSearchParams({
        page: page.toString(),
        limit: limit.toString(),
        sortBy: sort,
      });
      if (category) params.append("category", category);
      if (search) params.append("search", search);

      const token = await TokenUtils.getAuthToken();
      const headers: HeadersInit = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch(`${this.baseUrl}?${params.toString()}`, {
        method: "GET",
        headers,
      });

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      let data: CopyrightFreeSongsResponse;
      try {
        data = await response.json();
      } catch (parseError) {
        if (__DEV__) console.warn("Failed to parse JSON response:", parseError);
        return { success: false, data: { songs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } };
      }
      if (data.success && Array.isArray(data.data?.songs)) {
        data = {
          ...data,
          data: {
            ...data.data,
            songs: data.data.songs.map((s) =>
              mapCopyrightFreeSong(s)
            ) as CopyrightFreeSongResponse[],
          },
        };
      }
      return data;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isNetworkError =
        errorMessage.includes("Network request failed") ||
        errorMessage.includes("Failed to fetch") ||
        errorMessage.includes("NetworkError");

      if (isNetworkError && !__DEV__) {
        return { success: false, data: { songs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } };
      }
      if (__DEV__) console.error("Error fetching copyright-free songs:", error);
      throw error;
    }
  }

  async getSongById(songId: string): Promise<{
    success: boolean;
    data: CopyrightFreeSongResponse;
  }> {
    try {
      const token = await TokenUtils.getAuthToken();
      const headers: HeadersInit = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch(`${this.baseUrl}/${songId}`, { method: "GET", headers });

      if (response.status === 404) {
        return { success: false, data: {} as CopyrightFreeSongResponse };
      }
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      let result: any;
      try {
        result = await response.json();
      } catch (parseError) {
        if (__DEV__) console.warn("Failed to parse JSON response:", parseError);
        return { success: false, data: {} as CopyrightFreeSongResponse };
      }
      return {
        success: result.success,
        data: mapCopyrightFreeSong(result.data) as CopyrightFreeSongResponse,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isNetworkError =
        errorMessage.includes("Network request failed") ||
        errorMessage.includes("Failed to fetch") ||
        errorMessage.includes("NetworkError");

      if (isNetworkError && !__DEV__) {
        return { success: false, data: {} as CopyrightFreeSongResponse };
      }
      if (__DEV__) console.error(`Error fetching song ${songId}:`, error);
      throw error;
    }
  }

  async searchSongs(
    query: string,
    options: { category?: string; limit?: number; page?: number; sort?: "relevance" | "popular" | "newest" | "oldest" | "title" } = {}
  ): Promise<CopyrightFreeSongsResponse> {
    const requestKey = `searchSongs_${query}_${options.category || ""}_${options.page || 1}_${options.limit || 20}_${options.sort || "relevance"}`;

    const pendingRequest = this.pendingRequests.get(requestKey);
    if (pendingRequest) return pendingRequest;

    const requestPromise = this._searchSongsWithRetry(query, options, requestKey);
    this.pendingRequests.set(requestKey, requestPromise);

    try {
      return await requestPromise;
    } finally {
      this.pendingRequests.delete(requestKey);
    }
  }

  private async _searchSongsWithRetry(
    query: string,
    options: { category?: string; limit?: number; page?: number; sort?: string },
    requestKey: string,
    retryCount = 0
  ): Promise<CopyrightFreeSongsResponse> {
    const maxRetries = 2;
    const retryableStatuses = [500, 502, 503, 504, 520];
    const { category, limit = 20, page = 1, sort = "relevance" } = options;

    try {
      const baseUrl = `${getApiBaseUrl()}/api/search`;
      const params = new URLSearchParams({
        q: query.trim(),
        contentType: "copyright-free",
        page: page.toString(),
        limit: limit.toString(),
        sort,
      });
      if (category) params.append("category", category);

      const token = await TokenUtils.getAuthToken();
      const headers: HeadersInit = { "Content-Type": "application/json" };
      if (token) headers.Authorization = `Bearer ${token}`;

      const response = await fetch(`${baseUrl}?${params.toString()}`, { method: "GET", headers });

      if (!response.ok) {
        const status = response.status;
        const isRetryable = retryableStatuses.includes(status) && retryCount < maxRetries;

        if (isRetryable) {
          const delay = Math.min(1000 * Math.pow(2, retryCount), 5000);
          if (this.shouldLogError(`search_retry_${status}`)) {
            console.warn(`Search API returned ${status}, retrying in ${delay}ms (attempt ${retryCount + 1}/${maxRetries + 1})`);
          }
          await new Promise((r) => setTimeout(r, delay));
          return this._searchSongsWithRetry(query, options, requestKey, retryCount + 1);
        }

        if (this.shouldLogError(`search_error_${status}`)) console.error(`Error searching copyright-free songs: HTTP ${status}`);
        return { success: false, data: { songs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } };
      }

      let unifiedData: any;
      try {
        unifiedData = await response.json();
      } catch (parseError) {
        if (__DEV__) console.warn("Failed to parse JSON response:", parseError);
        return { success: false, data: { songs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } };
      }

      if (unifiedData.success && unifiedData.data) {
        const songs = (unifiedData.data.results || []).map((item: any) =>
          mapCopyrightFreeSong(item)
        );

        return { success: true, data: { songs, pagination: unifiedData.data.pagination } };
      }

      return { success: false, data: { songs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isNetworkError =
        errorMessage.includes("Network request failed") ||
        errorMessage.includes("Failed to fetch") ||
        errorMessage.includes("NetworkError");

      if (isNetworkError && retryCount < maxRetries) {
        const delay = Math.min(1000 * Math.pow(2, retryCount), 5000);
        if (this.shouldLogError(`search_network_retry`))
          console.warn(`Network error searching songs, retrying in ${delay}ms (attempt ${retryCount + 1}/${maxRetries + 1})`);
        await new Promise((r) => setTimeout(r, delay));
        return this._searchSongsWithRetry(query, options, requestKey, retryCount + 1);
      }

      if (this.shouldLogError(`search_error`)) {
        if (isNetworkError) console.warn("Network error searching copyright-free songs (offline or server unreachable)");
        else console.error("Error searching copyright-free songs:", error);
      }

      return { success: false, data: { songs: [], pagination: { page: 1, limit: 20, total: 0, totalPages: 0 } } };
    }
  }

  async getCategories(): Promise<CopyrightFreeSongCategoriesResponse> {
    const cacheKey = "categories";
    const requestKey = "getCategories";

    const cached = this.getCached<CopyrightFreeSongCategoriesResponse>(cacheKey);
    if (cached) return cached;

    const pendingRequest = this.pendingRequests.get(requestKey);
    if (pendingRequest) return pendingRequest;

    const requestPromise = this._fetchCategoriesWithRetry(cacheKey, requestKey);
    this.pendingRequests.set(requestKey, requestPromise);

    try {
      const result = await requestPromise;
      return result;
    } finally {
      this.pendingRequests.delete(requestKey);
      this.clearExpiredCache();
    }
  }

  private async _fetchCategoriesWithRetry(
    cacheKey: string,
    requestKey: string,
    retryCount = 0
  ): Promise<CopyrightFreeSongCategoriesResponse> {
    const maxRetries = 2;
    const retryableStatuses = [500, 502, 503, 504, 520];

    try {
      const response = await fetch(`${this.baseUrl}/categories`, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });

      if (!response.ok) {
        const status = response.status;
        const isRetryable = retryableStatuses.includes(status) && retryCount < maxRetries;

        if (isRetryable) {
          const delay = Math.min(1000 * Math.pow(2, retryCount), 5000);
          if (this.shouldLogError(`categories_retry_${status}`)) {
            console.warn(`Categories API returned ${status}, retrying in ${delay}ms (attempt ${retryCount + 1}/${maxRetries + 1})`);
          }
          await new Promise((r) => setTimeout(r, delay));
          return this._fetchCategoriesWithRetry(cacheKey, requestKey, retryCount + 1);
        }

        if (__DEV__ && this.shouldLogError(`categories_error_${status}`)) console.error(`Error fetching categories: HTTP ${status}`);
        return { success: false, data: { categories: [] } };
      }

      let data: CopyrightFreeSongCategoriesResponse;
      try {
        data = await response.json();
      } catch (parseError) {
        if (__DEV__) console.warn("Failed to parse JSON response:", parseError);
        return { success: false, data: { categories: [] } };
      }

      if (data.success) this.setCache(cacheKey, data);
      return data;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isNetworkError =
        errorMessage.includes("Network request failed") ||
        errorMessage.includes("Failed to fetch") ||
        errorMessage.includes("NetworkError");

      if (isNetworkError && retryCount < maxRetries) {
        const delay = Math.min(1000 * Math.pow(2, retryCount), 5000);
        if (this.shouldLogError(`categories_network_retry`)) {
          console.warn(`Network error fetching categories, retrying in ${delay}ms (attempt ${retryCount + 1}/${maxRetries + 1})`);
        }
        await new Promise((r) => setTimeout(r, delay));
        return this._fetchCategoriesWithRetry(cacheKey, requestKey, retryCount + 1);
      }

      if (this.shouldLogError(`categories_error`)) {
        if (isNetworkError) console.warn("Network error fetching categories (offline or server unreachable)");
        else console.error("Error fetching categories:", error);
      }

      return { success: false, data: { categories: [] } };
    }
  }

  async toggleLike(songId: string): Promise<{
    success: boolean;
    data: { liked: boolean; likeCount: number; viewCount: number; listenCount: number } | null;
  }> {
    try {
      const token = await TokenUtils.getAuthToken();
      if (!token) throw new Error("Authentication required");

      const response = await fetch(`${this.baseUrl}/${songId}/like`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      let data: any;
      try {
        data = await response.json();
      } catch (parseError) {
        if (__DEV__) console.warn("Failed to parse JSON response:", parseError);
        return { success: false, data: null };
      }
      return data;
    } catch (error) {
      console.error(`Error toggling like for song ${songId}:`, error);
      throw error;
    }
  }

  async recordShare(
    songId: string,
    platform: string = "internal"
  ): Promise<{
    success: boolean;
    data: {
      shared?: boolean;
      shareCount: number;
      likeCount?: number;
      viewCount?: number;
      shareUrl?: string;
      platform?: string;
    };
  }> {
    try {
      const token = await TokenUtils.getAuthToken();
      if (!token) throw new Error("Authentication required");

      const response = await fetch(`${this.baseUrl}/${songId}/share`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ platform }),
      });

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      const data = await response.json();
      return data;
    } catch (error) {
      console.error(`Error recording share for song ${songId}:`, error);
      throw error;
    }
  }

  async toggleSave(songId: string): Promise<{
    success: boolean;
    data: {
      saved?: boolean;
      saveCount?: number;
      bookmarked?: boolean;
      bookmarkCount?: number;
      isInLibrary?: boolean;
    };
  }> {
    try {
      const token = await TokenUtils.getAuthToken();
      if (!token) throw new Error("Authentication required");

      const response = await fetch(`${this.baseUrl}/${songId}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      });

      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);

      let data: any;
      try {
        data = await response.json();
      } catch (parseError) {
        if (__DEV__) console.warn("Failed to parse JSON response:", parseError);
        return { success: false, data: null as any };
      }
      // Normalize aliases
      if (data?.data) {
        const d = data.data;
        const saved = d.saved ?? d.bookmarked ?? d.isInLibrary ?? false;
        const saveCount = d.saveCount ?? d.bookmarkCount ?? 0;
        data.data = {
          ...d,
          saved,
          bookmarked: d.bookmarked ?? saved,
          isInLibrary: d.isInLibrary ?? saved,
          saveCount,
          bookmarkCount: d.bookmarkCount ?? saveCount,
        };
      }
      return data;
    } catch (error) {
      console.error(`Error toggling save for song ${songId}:`, error);
      throw error;
    }
  }

  async recordView(
    songId: string,
    payload?: { durationMs?: number; progressPct?: number; isComplete?: boolean }
  ): Promise<{
    success: boolean;
    data: {
      viewCount: number;
      hasViewed?: boolean;
      counted?: boolean;
      isNewView?: boolean;
    };
  }> {
    try {
      const token = await TokenUtils.getAuthToken();
      if (!token) throw new Error("Authentication required");

      const url = `${this.baseUrl}/${songId}/view`;
      if (__DEV__) console.log(`🌐 Calling POST ${url}`, { songId, payload, hasToken: !!token });

      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(payload || {}),
      });

      if (__DEV__) console.log(`📥 Response status: ${response.status} ${response.statusText}`);

      if (!response.ok) {
        const errorText = await response.text();
        if (__DEV__) console.error(`❌ API Error Response:`, { status: response.status, body: errorText });
        throw new Error(`HTTP error! status: ${response.status}, body: ${errorText}`);
      }

      const data = await response.json();
      if (__DEV__) {
        console.log(`✅ View API Success:`, {
          success: data.success,
          viewCount: data.data?.viewCount,
          counted: data.data?.counted,
        });
      }
      return data;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      const isNetworkError =
        errorMessage.includes("Network request failed") ||
        errorMessage.includes("Failed to fetch") ||
        errorMessage.includes("NetworkError");

      if (isNetworkError) {
        if (__DEV__) console.warn("Network error recording view (offline)");
        return { success: false, data: { viewCount: 0, counted: false } };
      }
      console.error(`Error recording view for song ${songId}:`, error);
      throw error;
    }
  }

  async recordPlay(songId: string): Promise<{ success: boolean; data?: { playCount?: number } }> {
    try {
      const token = await TokenUtils.getAuthToken();
      if (!token) throw new Error("Authentication required");
      const response = await fetch(`${this.baseUrl}/${songId}/play`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });
      if (!response.ok) {
        return { success: false };
      }
      return await response.json();
    } catch {
      return { success: false };
    }
  }

  /**
   * Unified audio library: CF saves + bookmarked media music/audio/podcast/sermon.
   * GET /api/audio/library
   */
  async getLibrary(): Promise<AudioLibraryResponse> {
    try {
      const token = await TokenUtils.getAuthToken();
      if (!token) throw new Error("Authentication required");

      const response = await fetch(`${getApiBaseUrl()}/api/audio/library`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
      });

      if (!response.ok) {
        return { success: false, data: { items: [], songs: [], total: 0 } };
      }

      const json = await response.json();
      const payload = json?.data ?? json;
      const rawItems =
        payload?.items ||
        payload?.songs ||
        (Array.isArray(payload) ? payload : []);
      const items = (rawItems as any[]).map((item) =>
        mapCopyrightFreeSong({
          ...item,
          source: item.source || "copyright-free",
        })
      ) as CopyrightFreeSongResponse[];

      return {
        success: Boolean(json?.success !== false),
        data: {
          items,
          songs: items,
          total: Number(payload?.total ?? items.length) || items.length,
        },
      };
    } catch (error) {
      if (__DEV__) console.warn("getLibrary failed:", error);
      return { success: false, data: { items: [], songs: [], total: 0 } };
    }
  }
}

export default new CopyrightFreeMusicAPI();
