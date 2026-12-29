import type { ContentStats } from "../../../utils/contentInteractionAPI";
import type { StoreGet, StoreSet } from "../types";

export function createLikeActions(set: StoreSet, get: StoreGet, api: any) {
  return {
    toggleLike: async (contentId: string, contentType: string): Promise<{ liked: boolean; totalLikes: number }> => {
      const key = `${contentId}_like`;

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
            userInteractions: { ...get().contentStats[contentId].userInteractions },
          }
        : {
            contentId,
            likes: 0,
            saves: 0,
            shares: 0,
            views: 0,
            comments: 0,
            userInteractions: { liked: false, saved: false, shared: false, viewed: false },
            source: "server",
            updatedAt: Date.now(),
          };

      const nextLiked = !previous.userInteractions.liked;
      const optimisticLikes = Math.max(0, (previous.likes || 0) + (nextLiked ? 1 : -1));

      set((state: any) => ({
        contentStats: {
          ...state.contentStats,
          [contentId]: {
            ...previous,
            likes: optimisticLikes,
            userInteractions: { ...previous.userInteractions, liked: nextLiked },
            source: "optimistic",
            updatedAt: Date.now(),
          },
        },
        loadingInteraction: { ...state.loadingInteraction, [key]: true },
      }));

      try {
        const result = await api.setLike(contentId, contentType, nextLiked);
        set((state: any) => {
          const s = state.contentStats[contentId] || previous;
          return {
            contentStats: {
              ...state.contentStats,
              [contentId]: {
                ...s,
                likes: Math.max(0, result.totalLikes),
                userInteractions: { ...s.userInteractions, liked: result.liked },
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
        set((state: any) => ({
          contentStats: { ...state.contentStats, [contentId]: previous },
          loadingInteraction: { ...state.loadingInteraction, [key]: false },
        }));
        return { liked: previous.userInteractions.liked, totalLikes: previous.likes };
      }
    },
  };
}
