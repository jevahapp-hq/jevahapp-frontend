import type { ContentStats } from "../../../utils/contentInteractionAPI";
import type { StoreGet, StoreSet } from "../types";

export function createStatsActions(set: StoreSet, get: StoreGet, api: any) {
  return {
    loadContentStats: async (
      contentId: string,
      contentType: string = "media",
      _options?: { forceRefresh?: boolean }
    ) => {
      const key = `${contentId}_stats`;
      set((state: any) => ({ loadingStats: { ...state.loadingStats, [key]: true } }));

      try {
        const stats = await api.getContentMetadata(contentId, contentType);
        set((state: any) => {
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
        set((state: any) => {
          const existing = state.contentStats[contentId];
          const fallback: ContentStats =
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
        const fromBatch = await api.getBatchMetadata(contentIds, contentType);
        if (Object.keys(fromBatch).length === 0) return;

        set((state: any) => {
          const merged = { ...state.contentStats } as Record<string, ContentStats>;
          for (const [id, stats] of Object.entries(fromBatch) as Array<[string, ContentStats]>) {
            const existing = state.contentStats[id];
            const likeKey = `${id}_like`;
            const saveKey = `${id}_save`;
            const hasActiveLike = state.loadingInteraction[likeKey] === true;
            const hasActiveSave = state.loadingInteraction[saveKey] === true;

            merged[id] = {
              contentId: id,
              likes: hasActiveLike ? (existing?.likes ?? stats.likes) : stats.likes,
              saves: hasActiveSave ? (existing?.saves ?? stats.saves) : stats.saves,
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

    mutateStats: (contentId: string, fn: (s: ContentStats) => Partial<ContentStats | ContentStats["userInteractions"]>) => {
      set((state: any) => {
        const s = state.contentStats[contentId];
        if (!s) return state;
        const patch = fn(s) as any;
        return {
          contentStats: { ...state.contentStats, [contentId]: { ...s, ...patch } },
        };
      });
    },

    loadUserSavedContent: async (contentType?: string, page: number = 1) => {
      set({ savedContentLoading: true });
      try {
        const result = await api.getUserSavedContent(contentType, page);
        set((state: any) => ({
          savedContent: page === 1 ? result.content : [...state.savedContent, ...result.content],
          savedContentLoading: false,
        }));
      } catch (error) {
        console.error("Error loading saved content:", error);
        set({ savedContentLoading: false });
      }
    },
  };
}
