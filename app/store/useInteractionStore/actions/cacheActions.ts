import type { ContentStats } from "../../utils/contentInteractionAPI";
import type { StoreGet, StoreSet } from "../types";

export function createCacheActions(set: StoreSet, get: StoreGet) {
  return {
    clearCache: () =>
      set({
        contentStats: {},
        loadingStats: {},
        loadingInteraction: {},
        comments: {},
        loadingComments: {},
        savedContent: [],
      }),

    refreshContentStats: async (contentId: string) => {
      await get().loadContentStats(contentId);
    },

    refreshAllStatsAfterLogin: async (contentIds?: string[]) => {
      const state = get();
      let idsToRefresh = contentIds || Object.keys(state.contentStats);

      if (idsToRefresh.length === 0) {
        try {
          const { useContentCacheStore } = await import("../../useContentCacheStore");
          const cache = useContentCacheStore.getState().cache;
          const ids = new Set<string>();
          for (const entry of Object.values(cache)) {
            for (const item of entry?.items || []) {
              const id = item?._id || item?.id;
              if (id) ids.add(String(id));
            }
          }
          idsToRefresh = Array.from(ids);
        } catch {}
      }

      if (idsToRefresh.length === 0) return;

      try {
        await state.loadBatchContentStats(idsToRefresh, "media", { forceRefresh: true });
      } catch (error) {
        // Batch endpoint is best-effort; never fan out into per-item metadata calls
        console.warn("⚠️ Failed to refresh stats after login:", error);
      }
    },

    hydrateUserInteractionsFromFeed: (
      items: Array<{ contentId: string; hasLiked?: boolean; hasBookmarked?: boolean }>
    ) => {
      if (!items?.length) return;
      set((state: any) => {
        const next = { ...state.contentStats };
        for (const { contentId, hasLiked, hasBookmarked } of items) {
          if (!contentId) continue;
          const existing = next[contentId];
          const base: ContentStats =
            existing ??
            ({
              contentId,
              likes: 0,
              saves: 0,
              shares: 0,
              views: 0,
              comments: 0,
              userInteractions: { liked: false, saved: false, shared: false, viewed: false },
            } as ContentStats);
          next[contentId] = {
            ...base,
            userInteractions: {
              ...base.userInteractions,
              liked: hasLiked ?? base.userInteractions.liked,
              saved: hasBookmarked ?? base.userInteractions.saved,
            },
          };
        }
        return { contentStats: next };
      });
    },

    seedContentStats: (items: any[]) => {
      if (!Array.isArray(items) || items.length === 0) return;

      set((state: any) => {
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

          const likedValue = item.userInteractions?.liked ?? item.hasLiked ?? item.liked;

          next[id] = {
            contentId: id,
            likes: toNum(item.likeCount ?? item.likes ?? item.totalLikes, 0),
            saves: toNum(item.saves ?? item.saved, 0),
            shares: toNum(item.shares ?? item.shears, 0),
            views: toNum(item.views ?? item.viewCount ?? item.totalViews, 0),
            comments: toNum(item.comments ?? item.comment ?? item.commentCount, 0),
            userInteractions: {
              liked: Boolean(likedValue ?? false),
              saved: Boolean(item.userInteractions?.saved ?? item.hasSaved ?? false),
              shared: Boolean(item.userInteractions?.shared ?? item.hasShared ?? false),
              viewed: Boolean(item.userInteractions?.viewed ?? item.hasViewed ?? false),
            },
            source: "feed",
            updatedAt: Date.now(),
          };
          changed = true;
        }

        return changed ? { contentStats: next } : state;
      });
    },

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
    ) => {
      const id = String(data?.contentId || "");
      if (!id) return;

      set((state: any) => {
        const base: ContentStats =
          state.contentStats[id] || {
            contentId: id,
            likes: 0,
            saves: 0,
            shares: 0,
            views: 0,
            comments: 0,
            userInteractions: { liked: false, saved: false, shared: false, viewed: false },
          };

        const incomingCountRaw = data.likeCount ?? data.totalLikes;
        const incomingCount = Number(incomingCountRaw);
        const likes =
          incomingCountRaw != null && Number.isFinite(incomingCount)
            ? Math.max(0, incomingCount)
            : base.likes;

        // Counts are global; liked state only applies to the acting user
        const isSelf = Boolean(
          currentUserId && data.userId && String(data.userId) === String(currentUserId)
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
  };
}
