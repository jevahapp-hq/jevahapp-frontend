import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import contentInteractionAPI, {
    CommentData,
    ContentStats,
} from "../utils/contentInteractionAPI";

type ToggleSaveOptions = {
  initialSaves?: number;
  initialLikes?: number;
  initialViews?: number;
  initialComments?: number;
  initialShares?: number;
  initialLiked?: boolean;
  initialShared?: boolean;
  initialViewed?: boolean;
  initialSaved?: boolean;
};

// Types for the interaction store
interface InteractionState {
  // Content stats cache
  contentStats: Record<string, ContentStats>;

  // Loading states
  loadingStats: Record<string, boolean>;
  loadingInteraction: Record<string, boolean>;

  // Comments cache
  comments: Record<string, CommentData[]>;
  loadingComments: Record<string, boolean>;

  // User's saved content
  savedContent: any[];
  savedContentLoading: boolean;

  // Actions
  toggleLike: (contentId: string, contentType: string) => Promise<{ liked: boolean; totalLikes: number }>;
  toggleSave: (
    contentId: string,
    contentType: string,
    options?: ToggleSaveOptions
  ) => Promise<{ saved: boolean; totalSaves: number }>;
  recordShare: (
    contentId: string,
    contentType: string,
    shareMethod?: string
  ) => Promise<void>;
  recordView: (
    contentId: string,
    contentType: string,
    duration?: number
  ) => Promise<void>;

  // Comment actions
  addComment: (
    contentId: string,
    comment: string,
    contentType?: string,
    parentCommentId?: string
  ) => Promise<void>;
  loadComments: (
    contentId: string,
    contentType?: string,
    page?: number
  ) => Promise<void>;
  toggleCommentLike: (commentId: string, contentId: string) => Promise<void>;

  // Stats actions
  loadContentStats: (contentId: string, contentType?: string, options?: { forceRefresh?: boolean }) => Promise<void>;
  loadBatchContentStats: (
    contentIds: string[],
    contentType?: string,
    options?: { forceRefresh?: boolean }
  ) => Promise<void>;
  seedContentStats: (
    items: Array<{
      id?: string;
      _id?: string;
      likeCount?: number;
      likes?: number;
      totalLikes?: number;
      saves?: number;
      saved?: number;
      shares?: number;
      shears?: number;
      views?: number;
      viewCount?: number;
      totalViews?: number;
      comments?: number;
      comment?: number;
      commentCount?: number;
      hasLiked?: boolean;
      liked?: boolean;
      hasSaved?: boolean;
      hasShared?: boolean;
      hasViewed?: boolean;
      userInteractions?: Partial<ContentStats["userInteractions"]>;
    }>
  ) => void;
  applySocketLikeUpdate: (
    data: {
      contentId?: string;
      likeCount?: number;
      totalLikes?: number;
      liked?: boolean;
      userLiked?: boolean;
      userId?: string;
    },
    currentUserId?: string | null
  ) => void;
  // Optimistic mutation helper
  mutateStats: (
    contentId: string,
    fn: (
      s: ContentStats
    ) => Partial<ContentStats | ContentStats["userInteractions"]>
  ) => void;

  // User content actions
  loadUserSavedContent: (contentType?: string, page?: number) => Promise<void>;

  // Utility actions
  getContentStat: (
    contentId: string,
    statType: keyof ContentStats["userInteractions"]
  ) => boolean;
  getContentCount: (
    contentId: string,
    countType: "likes" | "saves" | "shares" | "views" | "comments"
  ) => number;

  // Cache management
  clearCache: () => void;
  refreshContentStats: (contentId: string) => Promise<void>;
  refreshAllStatsAfterLogin: () => Promise<void>;
}

export const useInteractionStore = create<InteractionState>()(
  subscribeWithSelector((set, get) => ({
    // Initial state
    contentStats: {},
    loadingStats: {},
    loadingInteraction: {},
    comments: {},
    loadingComments: {},
    savedContent: [],
    savedContentLoading: false,

    // ============= LIKE ACTIONS =============
    toggleLike: async (
      contentId: string,
      contentType: string
    ): Promise<{ liked: boolean; totalLikes: number }> => {
      const key = `${contentId}_like`;

      // Ignore repeat taps while the request is in flight
      if (get().loadingInteraction[key] === true) {
        const current = get().contentStats[contentId];
        return {
          liked: current?.userInteractions?.liked ?? false,
          totalLikes: current?.likes ?? 0,
        };
      }

      const previous: ContentStats = get().contentStats[contentId]
        ? {
            ...get().contentStats[contentId],
            userInteractions: {
              ...get().contentStats[contentId].userInteractions,
            },
          }
        : {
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
            source: "server",
            updatedAt: Date.now(),
          };

      const nextLiked = !previous.userInteractions.liked;
      const optimisticLikes = Math.max(
        0,
        (previous.likes || 0) + (nextLiked ? 1 : -1)
      );

      // Optimistic UI
      set((state) => ({
        contentStats: {
          ...state.contentStats,
          [contentId]: {
            ...previous,
            likes: optimisticLikes,
            userInteractions: {
              ...previous.userInteractions,
              liked: nextLiked,
            },
            source: "optimistic",
            updatedAt: Date.now(),
          },
        },
        loadingInteraction: { ...state.loadingInteraction, [key]: true },
      }));

      try {
        const result = await contentInteractionAPI.setLike(
          contentId,
          contentType,
          nextLiked
        );
        // Reconcile with server truth
        set((state) => {
          const s = state.contentStats[contentId] || previous;
          return {
            contentStats: {
              ...state.contentStats,
              [contentId]: {
                ...s,
                likes: Math.max(0, result.totalLikes),
                userInteractions: {
                  ...s.userInteractions,
                  liked: result.liked,
                },
                source: "server",
                updatedAt: Date.now(),
              },
            },
            loadingInteraction: { ...state.loadingInteraction, [key]: false },
          };
        });
        const latest = get().contentStats[contentId];
        return {
          liked: latest?.userInteractions?.liked ?? result.liked,
          totalLikes: latest?.likes ?? result.totalLikes,
        };
      } catch (error: any) {
        console.warn(
          `⚠️ Like failed (status ${error?.status ?? "unknown"}), rolling back:`,
          error?.message || error
        );
        // Roll back to the last corroborated state
        set((state) => ({
          contentStats: {
            ...state.contentStats,
            [contentId]: previous,
          },
          loadingInteraction: { ...state.loadingInteraction, [key]: false },
        }));
        return {
          liked: previous.userInteractions.liked,
          totalLikes: previous.likes,
        };
      }
    },

    // ============= SAVE ACTIONS =============
    toggleSave: async (
      contentId: string,
      contentType: string,
      options: ToggleSaveOptions = {}
    ): Promise<{ saved: boolean; totalSaves: number }> => {
      const key = `${contentId}_save`;
      const previousStats = get().contentStats[contentId];
      const previousSaved =
        previousStats?.userInteractions?.saved ?? options.initialSaved ?? false;
      const previousSaves =
        previousStats?.saves ?? options.initialSaves ?? 0;

      set((state) => ({
        loadingInteraction: { ...state.loadingInteraction, [key]: true },
      }));

      try {
        set((state) => {
          const existing = state.contentStats[contentId];
          const currentlySaved =
            existing?.userInteractions?.saved ??
            options.initialSaved ??
            false;
          const baseSaves =
            existing?.saves ?? options.initialSaves ?? 0;
          const baseLikes =
            existing?.likes ?? options.initialLikes ?? 0;
          const baseViews =
            existing?.views ?? options.initialViews ?? 0;
          const baseComments =
            existing?.comments ?? options.initialComments ?? 0;
          const baseShares =
            existing?.shares ?? options.initialShares ?? 0;
          const baseLiked =
            existing?.userInteractions?.liked ??
            options.initialLiked ??
            false;
          const baseShared =
            existing?.userInteractions?.shared ??
            options.initialShared ??
            false;
          const baseViewed =
            existing?.userInteractions?.viewed ??
            options.initialViewed ??
            false;

          const nextSaved = !currentlySaved;
          const nextSaves = Math.max(
            0,
            baseSaves + (nextSaved ? 1 : -1)
          );

          const baseStats: ContentStats =
            existing ||
            ({
              contentId,
              likes: baseLikes,
              saves: baseSaves,
              shares: baseShares,
              views: baseViews,
              comments: baseComments,
              userInteractions: {
                liked: baseLiked,
                saved: currentlySaved,
                shared: baseShared,
                viewed: baseViewed,
              },
            } as ContentStats);

          return {
            contentStats: {
              ...state.contentStats,
              [contentId]: {
                ...baseStats,
                saves: nextSaves,
                userInteractions: {
                  ...baseStats.userInteractions,
                  saved: nextSaved,
                },
              },
            },
            loadingInteraction: {
              ...state.loadingInteraction,
              [key]: true,
            },
          };
        });

        const result = await contentInteractionAPI.toggleSave(
          contentId,
          contentType
        );

        set((state) => {
          const currentStats = state.contentStats[contentId];
          const updatedStats: ContentStats = {
            ...currentStats,
            contentId,
            likes:
              currentStats?.likes ??
              options.initialLikes ??
              0,
            saves: result.totalSaves,
            shares:
              currentStats?.shares ??
              options.initialShares ??
              0,
            views:
              currentStats?.views ??
              options.initialViews ??
              0,
            comments:
              currentStats?.comments ??
              options.initialComments ??
              0,
            userInteractions: {
              liked:
                currentStats?.userInteractions?.liked ??
                options.initialLiked ??
                false,
              saved: result.saved,
              shared:
                currentStats?.userInteractions?.shared ??
                options.initialShared ??
                false,
              viewed:
                currentStats?.userInteractions?.viewed ??
                options.initialViewed ??
                false,
            },
          };

          return {
            contentStats: { ...state.contentStats, [contentId]: updatedStats },
            loadingInteraction: { ...state.loadingInteraction, [key]: false },
          };
        });

        if (result.saved) {
          get().loadUserSavedContent();
        }

        const latest = get().contentStats[contentId];
        return {
          saved: latest?.userInteractions?.saved ?? result.saved,
          totalSaves: latest?.saves ?? result.totalSaves,
        };
      } catch (error) {
        console.error("Error toggling save:", error);
        set((state) => {
          const nextContentStats = { ...state.contentStats };
          if (previousStats) {
            nextContentStats[contentId] = previousStats;
          } else {
            delete nextContentStats[contentId];
          }
          return {
            contentStats: nextContentStats,
            loadingInteraction: { ...state.loadingInteraction, [key]: false },
          };
        });
        return {
          saved: previousSaved,
          totalSaves: previousSaves,
        };
      }
    },

    // ============= SHARE ACTIONS =============
    recordShare: async (
      contentId: string,
      contentType: string,
      shareMethod: string = "generic"
    ) => {
      try {
        const result = await contentInteractionAPI.recordShare(
          contentId,
          contentType,
          shareMethod
        );

        set((state) => {
          const currentStats = state.contentStats[contentId];
          const updatedStats: ContentStats = {
            ...currentStats,
            contentId,
            likes: currentStats?.likes || 0,
            saves: currentStats?.saves || 0,
            shares: result.totalShares,
            views: currentStats?.views || 0,
            comments: currentStats?.comments || 0,
            userInteractions: {
              ...currentStats?.userInteractions,
              liked: currentStats?.userInteractions?.liked || false,
              saved: currentStats?.userInteractions?.saved || false,
              shared: true,
              viewed: currentStats?.userInteractions?.viewed || false,
            },
          };

          return {
            contentStats: { ...state.contentStats, [contentId]: updatedStats },
          };
        });
      } catch (error) {
        console.error("Error recording share:", error);
      }
    },

    // ============= VIEW ACTIONS =============
    recordView: async (
      contentId: string,
      contentType: string,
      duration?: number
    ) => {
      try {
        const payload =
          typeof duration === "number" ? { durationMs: duration } : undefined;
        const result = await contentInteractionAPI.recordView(
          contentId,
          contentType,
          payload
        );

        set((state) => {
          const currentStats = state.contentStats[contentId];
          const updatedStats: ContentStats = {
            ...currentStats,
            contentId,
            likes: currentStats?.likes || 0,
            saves: currentStats?.saves || 0,
            shares: currentStats?.shares || 0,
            views: result.totalViews,
            comments: currentStats?.comments || 0,
            userInteractions: {
              ...currentStats?.userInteractions,
              liked: currentStats?.userInteractions?.liked || false,
              saved: currentStats?.userInteractions?.saved || false,
              shared: currentStats?.userInteractions?.shared || false,
              viewed: true,
            },
          };

          return {
            contentStats: { ...state.contentStats, [contentId]: updatedStats },
          };
        });
      } catch (error) {
        console.error("Error recording view:", error);
      }
    },

    // ============= COMMENT ACTIONS =============
    addComment: async (
      contentId: string,
      comment: string,
      contentType: string = "media",
      parentCommentId?: string
    ) => {
      try {
        const newComment = await contentInteractionAPI.addComment(
          contentId,
          comment,
          contentType,
          parentCommentId
        );

        set((state) => {
          const currentComments = state.comments[contentId] || [];
          const updatedComments = [newComment, ...currentComments];

          // Update comment count in stats
          const currentStats = state.contentStats[contentId];
          const updatedStats: ContentStats = {
            ...currentStats,
            contentId,
            likes: currentStats?.likes || 0,
            saves: currentStats?.saves || 0,
            shares: currentStats?.shares || 0,
            views: currentStats?.views || 0,
            comments: updatedComments.length,
            userInteractions: currentStats?.userInteractions || {
              liked: false,
              saved: false,
              shared: false,
              viewed: false,
            },
          };

          return {
            comments: { ...state.comments, [contentId]: updatedComments },
            contentStats: { ...state.contentStats, [contentId]: updatedStats },
          };
        });
      } catch (error) {
        console.error("Error adding comment:", error);
        throw error;
      }
    },

    loadComments: async (
      contentId: string,
      contentType: string = "media",
      page: number = 1
    ) => {
      if (!contentId) return;
      const key = `${contentId}_comments`;

      set((state) => ({
        loadingComments: { ...state.loadingComments, [key]: true },
      }));

      try {
        const result = await contentInteractionAPI.getComments(
          contentId,
          contentType,
          page
        );

        set((state) => {
          const existingComments =
            page === 1 ? [] : state.comments[contentId] || [];
          const allComments = [...existingComments, ...result.comments];

          // Update comment count in stats
          const currentStats = state.contentStats[contentId];
          const updatedStats: ContentStats = {
            ...currentStats,
            contentId,
            likes: currentStats?.likes || 0,
            saves: currentStats?.saves || 0,
            shares: currentStats?.shares || 0,
            views: currentStats?.views || 0,
            comments: result.totalComments,
            userInteractions: currentStats?.userInteractions || {
              liked: false,
              saved: false,
              shared: false,
              viewed: false,
            },
          };

          return {
            comments: { ...state.comments, [contentId]: allComments },
            contentStats: { ...state.contentStats, [contentId]: updatedStats },
            loadingComments: { ...state.loadingComments, [key]: false },
          };
        });
      } catch (error) {
        console.error("Error loading comments:", error);
        set((state) => ({
          loadingComments: { ...state.loadingComments, [key]: false },
        }));
      }
    },

    toggleCommentLike: async (commentId: string, contentId: string) => {
      try {
        const result = await contentInteractionAPI.toggleCommentLike(commentId);

        set((state) => {
          const contentComments = state.comments[contentId] || [];
          const updatedComments = contentComments.map((comment) =>
            comment.id === commentId
              ? { ...comment, likes: result.totalLikes }
              : comment
          );

          return {
            comments: { ...state.comments, [contentId]: updatedComments },
          };
        });
      } catch (error) {
        console.error("Error toggling comment like:", error);
      }
    },

    // ============= STATS ACTIONS =============
    loadContentStats: async (
      contentId: string,
      contentType: string = "media",
      _options?: { forceRefresh?: boolean }
    ) => {
      const key = `${contentId}_stats`;
      set((state) => ({
        loadingStats: { ...state.loadingStats, [key]: true },
      }));

      try {
        const stats = await contentInteractionAPI.getContentMetadata(
          contentId,
          contentType
        );
        set((state) => {
          const existing = state.contentStats[contentId];

          // Preserve in-flight optimistic like/save state; otherwise server wins
          const likeKey = `${contentId}_like`;
          const saveKey = `${contentId}_save`;
          const hasActiveLike = state.loadingInteraction[likeKey] === true;
          const hasActiveSave = state.loadingInteraction[saveKey] === true;

          const existingLiked = existing?.userInteractions?.liked ?? false;
          const existingSaved = existing?.userInteractions?.saved ?? false;

          const merged: ContentStats = {
            contentId,
            likes: hasActiveLike ? (existing?.likes ?? stats.likes) : stats.likes,
            saves: hasActiveSave ? (existing?.saves ?? stats.saves) : stats.saves,
            shares: stats.shares,
            views: stats.views,
            comments: stats.comments,
            userInteractions: {
              liked: hasActiveLike ? existingLiked : stats.userInteractions.liked,
              saved: hasActiveSave ? existingSaved : stats.userInteractions.saved,
              shared: stats.userInteractions.shared,
              viewed: stats.userInteractions.viewed,
            },
            source: "server",
            updatedAt: Date.now(),
          };

          return {
            contentStats: { ...state.contentStats, [contentId]: merged },
            loadingStats: { ...state.loadingStats, [key]: false },
          };
        });
      } catch (error) {
        console.warn("⚠️ Error loading content stats, keeping previous state:", error);
        set((state) => {
          const existing = state.contentStats[contentId];
          const fallback: ContentStats =
            existing ||
            ({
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
            } as ContentStats);
          return {
            contentStats: { ...state.contentStats, [contentId]: fallback },
            loadingStats: { ...state.loadingStats, [key]: false },
          };
        });
      }
    },

    loadBatchContentStats: async (
      contentIds: string[],
      contentType: string = "media",
      _options?: { forceRefresh?: boolean }
    ) => {
      try {
        const fromBatch = await contentInteractionAPI.getBatchMetadata(
          contentIds,
          contentType
        );
        if (Object.keys(fromBatch).length === 0) return;

        set((state) => {
          const merged = { ...state.contentStats } as Record<
            string,
            ContentStats
          >;
          for (const [id, stats] of Object.entries(fromBatch)) {
            const existing = state.contentStats[id];
            const likeKey = `${id}_like`;
            const saveKey = `${id}_save`;
            const hasActiveLike = state.loadingInteraction[likeKey] === true;
            const hasActiveSave = state.loadingInteraction[saveKey] === true;

            merged[id] = {
              contentId: id,
              likes: hasActiveLike
                ? (existing?.likes ?? stats.likes)
                : stats.likes,
              saves: hasActiveSave
                ? (existing?.saves ?? stats.saves)
                : stats.saves,
              shares: stats.shares,
              views: stats.views,
              comments: stats.comments,
              userInteractions: {
                liked: hasActiveLike
                  ? (existing?.userInteractions?.liked ?? false)
                  : stats.userInteractions.liked,
                saved: hasActiveSave
                  ? (existing?.userInteractions?.saved ?? false)
                  : stats.userInteractions.saved,
                shared: stats.userInteractions.shared,
                viewed: stats.userInteractions.viewed,
              },
              source: "server",
              updatedAt: Date.now(),
            } as ContentStats;
          }
          return { contentStats: merged };
        });
      } catch (e) {
        // Do not fan out into per-item metadata calls (N+1)
        console.warn("⚠️ Batch metadata failed; keeping current state", e);
      }
    },

    seedContentStats: (items) => {
      if (!Array.isArray(items) || items.length === 0) return;

      set((state) => {
        const next = { ...state.contentStats };
        let changed = false;

        for (const item of items) {
          const id = String(item?.id || item?._id || "");
          if (!id) continue;

          // Never overwrite existing (optimistic/server/socket) state with feed data
          if (state.contentStats[id]) continue;
          if (
            state.loadingInteraction[`${id}_like`] === true ||
            state.loadingInteraction[`${id}_save`] === true
          ) {
            continue;
          }

          const toNum = (value: any, fallback = 0) => {
            const n = Number(value);
            return Number.isFinite(n) && n >= 0 ? n : fallback;
          };

          const likedValue =
            item.userInteractions?.liked ?? item.hasLiked ?? item.liked;

          next[id] = {
            contentId: id,
            likes: toNum(item.likeCount ?? item.likes ?? item.totalLikes, 0),
            saves: toNum(item.saves ?? item.saved, 0),
            shares: toNum(item.shares ?? item.shears, 0),
            views: toNum(item.views ?? item.viewCount ?? item.totalViews, 0),
            comments: toNum(
              item.comments ?? item.comment ?? item.commentCount,
              0
            ),
            userInteractions: {
              liked: Boolean(likedValue ?? false),
              saved: Boolean(
                item.userInteractions?.saved ?? item.hasSaved ?? false
              ),
              shared: Boolean(
                item.userInteractions?.shared ?? item.hasShared ?? false
              ),
              viewed: Boolean(
                item.userInteractions?.viewed ?? item.hasViewed ?? false
              ),
            },
            source: "feed",
            updatedAt: Date.now(),
          };
          changed = true;
        }

        return changed ? { contentStats: next } : state;
      });
    },

    applySocketLikeUpdate: (data, currentUserId) => {
      const id = String(data?.contentId || "");
      if (!id) return;

      set((state) => {
        const base: ContentStats =
          state.contentStats[id] || {
            contentId: id,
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

        const incomingCountRaw = data.likeCount ?? data.totalLikes;
        const incomingCount = Number(incomingCountRaw);
        const likes =
          incomingCountRaw != null && Number.isFinite(incomingCount)
            ? Math.max(0, incomingCount)
            : base.likes;

        // Counts are global; liked state only applies to the acting user
        const isSelf = Boolean(
          currentUserId &&
            data.userId &&
            String(data.userId) === String(currentUserId)
        );
        const incomingLiked =
          typeof data.liked === "boolean" ? data.liked : data.userLiked;
        const hasActiveLike = state.loadingInteraction[`${id}_like`] === true;
        const liked =
          isSelf && typeof incomingLiked === "boolean" && !hasActiveLike
            ? incomingLiked
            : base.userInteractions.liked;

        return {
          contentStats: {
            ...state.contentStats,
            [id]: {
              ...base,
              contentId: id,
              likes,
              userInteractions: { ...base.userInteractions, liked },
              source: "socket",
              updatedAt: Date.now(),
            },
          },
        };
      });
    },

    mutateStats: (contentId, fn) => {
      set((state) => {
        const s = state.contentStats[contentId];
        if (!s) return state;
        const patch = fn(s) as any;
        return {
          contentStats: {
            ...state.contentStats,
            [contentId]: { ...s, ...patch },
          },
        };
      });
    },

    // ============= USER CONTENT ACTIONS =============
    loadUserSavedContent: async (contentType?: string, page: number = 1) => {
      set({ savedContentLoading: true });

      try {
        const result = await contentInteractionAPI.getUserSavedContent(
          contentType,
          page
        );

        set((state) => ({
          savedContent:
            page === 1
              ? result.content
              : [...state.savedContent, ...result.content],
          savedContentLoading: false,
        }));
      } catch (error) {
        console.error("Error loading saved content:", error);
        set({ savedContentLoading: false });
      }
    },

    // ============= UTILITY ACTIONS =============
    getContentStat: (
      contentId: string,
      statType: keyof ContentStats["userInteractions"]
    ) => {
      const stats = get().contentStats[contentId];
      return stats?.userInteractions?.[statType] || false;
    },

    getContentCount: (
      contentId: string,
      countType: "likes" | "saves" | "shares" | "views" | "comments"
    ) => {
      const stats = get().contentStats[contentId];
      return stats?.[countType] || 0;
    },

    refreshContentStats: async (contentId: string) => {
      await get().loadContentStats(contentId);
    },

    /**
     * Refresh interaction stats for all currently cached content after login
     * This ensures likes/bookmarks persist across logout/login sessions
     * @param contentIds Optional array of content IDs to refresh. If not provided, refreshes all cached content.
     */
    refreshAllStatsAfterLogin: async (contentIds?: string[]) => {
      const state = get();
      const idsToRefresh = contentIds || Object.keys(state.contentStats);
      
      if (idsToRefresh.length === 0) {
        return;
      }
      
      // Group by content type (we'll need to infer or use a default)
      // For now, refresh all as "media" type (most common)
      // Components can call loadBatchContentStats with proper types
      try {
        await state.loadBatchContentStats(idsToRefresh, "media");
      } catch (error) {
        console.warn("⚠️ Failed to refresh all stats after login:", error);
      }
    },

    clearCache: () => {
      set({
        contentStats: {},
        loadingStats: {},
        loadingInteraction: {},
        comments: {},
        loadingComments: {},
        savedContent: [],
      });
    },
  }))
);

// Selector hooks for better performance
export const useContentStats = (contentId: string) => {
  return useInteractionStore((state) => state.contentStats[contentId]);
};

export const useContentLoading = (contentId: string) => {
  return useInteractionStore((state) => state.loadingStats[contentId] || false);
};

export const useUserInteraction = (
  contentId: string,
  interactionType: keyof ContentStats["userInteractions"]
) => {
  return useInteractionStore((state) =>
    state.getContentStat(contentId, interactionType)
  );
};

export const useContentCount = (
  contentId: string,
  countType: "likes" | "saves" | "shares" | "views" | "comments"
) => {
  return useInteractionStore((state) =>
    state.getContentCount(contentId, countType)
  );
};

export const useComments = (contentId: string) => {
  return useInteractionStore((state) => state.comments[contentId] || []);
};

export const useCommentsLoading = (contentId: string) => {
  const key = `${contentId}_comments`;
  return useInteractionStore((state) => state.loadingComments[key] || false);
};

export default useInteractionStore;
