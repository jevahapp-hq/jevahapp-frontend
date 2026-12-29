/**
 * useAllContentTikTokFeedData - Feed data, helpers, and hydration effects
 */
import { useCallback, useEffect, useMemo } from "react";
import { InteractionManager } from "react-native";
import { useInteractionStore } from "../../../../../app/store/useInteractionStore";
import { useLibraryStore } from "../../../../../app/store/useLibraryStore";
import { getPersistedStats, getViewed } from "../../../../../app/utils/persistentStorage";
import type { ContentType, MediaItem } from "../../../../shared/types";
import {
  categorizeContent,
  filterContentByType,
  getMostRecentItem,
} from "../../../../shared/utils/contentHelpers";

export interface UseAllContentTikTokFeedDataParams {
  mediaList: MediaItem[];
  contentType: ContentType | "ALL";
  setPreviouslyViewed: (v: any[]) => void;
  setIsLoadingContent: (v: boolean) => void;
}

export function useAllContentTikTokFeedData(
  params: UseAllContentTikTokFeedDataParams
) {
  const {
    mediaList,
    contentType,
    setPreviouslyViewed,
    setIsLoadingContent,
  } = params;

  const libraryStore = useLibraryStore();

  const filteredMediaList = useMemo(
    () => filterContentByType(mediaList, contentType),
    [mediaList, contentType]
  );

  const categorizedContent = useMemo(
    () => categorizeContent(filteredMediaList),
    [filteredMediaList]
  );

  const mostRecentItem = useMemo(() => {
    const allItems = [
      ...categorizedContent.videos,
      ...categorizedContent.music,
      ...categorizedContent.ebooks,
      ...categorizedContent.sermons,
    ];
    return getMostRecentItem(allItems);
  }, [categorizedContent]);

  const { firstFour, nextFour, rest } = useMemo(() => {
    const remaining = (filteredMediaList || []).filter(
      (item) => !mostRecentItem || item._id !== mostRecentItem._id
    );
    return {
      firstFour: remaining.slice(0, 4),
      nextFour: [], // Removed to leave more items for the list
      rest: remaining.slice(4),
    };
  }, [filteredMediaList, mostRecentItem]);

  // Seed like state from feed payloads; batch only for items missing viewer state
  useEffect(() => {
    const items = filteredMediaList || [];
    if (items.length === 0) return;

    const run = async () => {
      await new Promise((r) => setTimeout(r, 400));
      try {
        const store = useInteractionStore.getState();
        store.seedContentStats(items as any);

        const idsNeedingBatch = items
          .filter((item: any) => {
            const hasViewerState =
              item?.hasLiked !== undefined ||
              item?.liked !== undefined ||
              item?.userInteractions?.liked !== undefined;
            return !hasViewerState;
          })
          .map((i: any) => i?._id)
          .filter(Boolean) as string[];

        if (idsNeedingBatch.length === 0) return;

        await store.loadBatchContentStats(idsNeedingBatch, "media");
      } catch (e) {
        if (__DEV__)
          console.warn(
            "⚠️ Failed to corroborate feed stats:",
            e instanceof Error ? e.message : e
          );
      }
    };

    InteractionManager.runAfterInteractions(() => {
      void run();
    });
  }, [filteredMediaList]);

  // Load persisted data
  useEffect(() => {
    const loadAllData = async () => {
      setIsLoadingContent(true);
      try {
        const [stats, viewed] = await Promise.all([
          getPersistedStats(),
          getViewed(),
          libraryStore.isLoaded
            ? Promise.resolve()
            : libraryStore.loadSavedItems(),
        ]);
        setPreviouslyViewed(viewed || []);
      } catch (error) {
        if (__DEV__) console.error("❌ Error loading AllContent data:", error);
      } finally {
        setIsLoadingContent(false);
      }
    };

    if (mediaList.length > 0) {
      InteractionManager.runAfterInteractions(() => loadAllData());
    } else {
      setIsLoadingContent(false);
    }
  }, [mediaList.length, setPreviouslyViewed, setIsLoadingContent, libraryStore]);

  return {
    filteredMediaList,
    categorizedContent,
    mostRecentItem,
    firstFour,
    nextFour,
    rest,
  };
}

export function useContentStatsHelpers(contentStats: Record<string, any>) {
  const getUserLikeState = useCallback(
    (contentId: string) =>
      contentStats[contentId]?.userInteractions?.liked || false,
    [contentStats]
  );

  const getLikeCount = useCallback(
    (contentId: string) => contentStats[contentId]?.likes || 0,
    [contentStats]
  );

  const getUserSaveState = useCallback(
    (contentId: string) =>
      contentStats[contentId]?.userInteractions?.saved || false,
    [contentStats]
  );

  const getSaveCount = useCallback(
    (contentId: string) => contentStats[contentId]?.saves || 0,
    [contentStats]
  );

  const getCommentCount = useCallback(
    (contentId: string) => contentStats[contentId]?.comments || 0,
    [contentStats]
  );

  return {
    getUserLikeState,
    getLikeCount,
    getUserSaveState,
    getSaveCount,
    getCommentCount,
  };
}
