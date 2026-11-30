/**
 * Library data: paint disk cache on frame 0, reconcile network in the background.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import allMediaAPI from "../../../../utils/allMediaAPI";
import copyrightFreeMusicAPI from "../../../../services/copyrightFreeMusicAPI";
import { apiClient } from "../../../../utils/dataFetching";
import { useLibraryStore } from "@/store/useLibraryStore";
import {
  getOwnUploads,
  hydrateOwnUploads,
  isForgottenMedia,
} from "@/shared/media/ownUploads";
import { filterItemsByType } from "../utils/libraryHelpers";

interface UseAllLibraryDataProps {
  contentType?: string;
}

function localSnapshot(): any[] {
  try {
    return useLibraryStore.getState().getAllSavedItems() || [];
  } catch {
    return [];
  }
}

function itemId(item: any): string {
  return String(item?._id || item?.id || "").trim();
}

function mergeById(primary: any[], extra: any[]): any[] {
  const map = new Map<string, any>();
  for (const item of [...primary, ...extra]) {
    const id = itemId(item);
    if (!id || map.has(id)) continue;
    map.set(id, item);
  }
  return [...map.values()];
}

function isRejectedUpload(item: any): boolean {
  const status = String(item?.moderationStatus || item?.status || "").toLowerCase();
  return status === "rejected";
}

function inferContentType(row: any): string {
  const explicit = String(row?.contentType || row?.type || "").trim();
  if (explicit && explicit !== "media") return explicit;
  const mime = String(row?.mimeType || row?.fileMimeType || "").toLowerCase();
  const url = String(row?.fileUrl || row?.mediaUrl || row?.url || "").toLowerCase();
  if (mime.includes("pdf") || url.includes(".pdf")) return "ebook";
  if (mime.startsWith("audio/") || /\.(mp3|m4a|wav|aac|ogg)(\?|$)/.test(url)) return "audio";
  if (mime.startsWith("video/") || /\.(mp4|mov|m3u8|webm)(\?|$)/.test(url)) return "videos";
  return explicit || "videos";
}

/** Bookmark rows are `{ media }`; account videos use `url` / `thumbnail`. */
function asLibraryMedia(row: any, origin?: "upload"): any | null {
  if (!row || typeof row !== "object") return null;
  const nested =
    row.media && typeof row.media === "object"
      ? row.media
      : row.content && typeof row.content === "object"
        ? row.content
        : null;
  const source = nested && (nested._id || nested.id || nested.title || nested.fileUrl)
    ? nested
    : row;
  const id = itemId(source);
  if (!id || isForgottenMedia(source) || isRejectedUpload(source)) return null;
  const fileUrl = source.fileUrl || source.mediaUrl || source.url || source.playbackUrl || "";
  const thumb = source.thumbnailUrl || source.thumbnail || source.imageUrl || "";
  return {
    ...source,
    _id: id,
    fileUrl,
    mediaUrl: source.mediaUrl || fileUrl,
    thumbnailUrl: typeof thumb === "string" ? thumb : source.thumbnailUrl,
    imageUrl: source.imageUrl || (typeof thumb === "string" ? thumb : ""),
    contentType: source.contentType,
    ...(origin === "upload" ? { libraryOrigin: "upload" as const } : {}),
    ...(nested ? { isInLibrary: true } : {}),
  };
}

async function currentUserId(): Promise<string> {
  try {
    const raw = await AsyncStorage.getItem("user");
    const user = raw ? JSON.parse(raw) : null;
    return String(user?._id || user?.id || "").trim();
  } catch {
    return "";
  }
}

async function fetchOwnUploads(): Promise<any[]> {
  const userId = await currentUserId();
  const collected: any[] = [];
  if (/^[0-9a-fA-F]{24}$/.test(userId)) {
    const [mediaResult, videoResult] = await Promise.allSettled([
      apiClient.getUserMedia(userId, 1, 100),
      apiClient.getUserVideos(userId, 1, 100),
    ]);
    if (mediaResult.status === "fulfilled" && mediaResult.value?.success) {
      const rows = mediaResult.value.data?.media;
      if (Array.isArray(rows)) {
        for (const row of rows) {
          const item = asLibraryMedia(
            { ...row, contentType: inferContentType(row) },
            "upload"
          );
          if (item) collected.push(item);
        }
      }
    }
    if (videoResult.status === "fulfilled" && videoResult.value?.success) {
      const rows = videoResult.value.data?.videos;
      if (Array.isArray(rows)) {
        for (const row of rows) {
          const item = asLibraryMedia(
            { ...row, contentType: inferContentType(row) },
            "upload"
          );
          if (item) collected.push(item);
        }
      }
    }
  }

  try {
    await hydrateOwnUploads();
    for (const pin of getOwnUploads()) {
      const item = asLibraryMedia({ ...pin, contentType: pin.contentType || "videos" }, "upload");
      if (item) collected.push(item);
    }
  } catch {
    // Disk pins are optional; the account lists are the source of truth.
  }

  return collected;
}

export function useAllLibraryData({ contentType }: UseAllLibraryDataProps) {
  const libraryStore = useLibraryStore();
  const cached = localSnapshot();

  const [savedItems, setSavedItems] = useState<any[]>(cached);
  const [loading, setLoading] = useState(cached.length === 0);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [savedItemIds, setSavedItemIds] = useState<Set<string>>(
    () => new Set(cached.map(itemId).filter(Boolean))
  );
  const [likedItems, setLikedItems] = useState<Record<string, boolean>>({});
  const [likeCounts, setLikeCounts] = useState<Record<string, number>>({});
  const [showOverlay, setShowOverlay] = useState<Record<string, boolean>>({});

  const applyItemsToState = useCallback((apiItems: any[]) => {
    const userBookmarks = apiItems.filter((item: any) => {
      if (item?.isDefaultContent || item?.isOnboardingContent) return false;
      if (isForgottenMedia(item) || isRejectedUpload(item)) return false;
      if (item?.libraryOrigin === "upload") return true;
      return item.isInLibrary !== false;
    });
    if (userBookmarks.length === 0) return false;

    const overlayState: Record<string, boolean> = {};
    const likeState: Record<string, boolean> = {};
    const likeCountState: Record<string, number> = {};
    const savedIds = new Set<string>();

    userBookmarks.forEach((item: any) => {
      const id = itemId(item);
      if (!id) return;
      const bookmarked =
        item.libraryOrigin !== "upload" ||
        item.isInLibrary === true ||
        item.isSaved === true;
      if (bookmarked) savedIds.add(id);
      if (item.contentType === "videos") overlayState[id] = true;
      likeState[id] = item.isLiked || false;
      likeCountState[id] = item.likeCount || item.likes || 0;
    });

    setSavedItems(userBookmarks);
    setShowOverlay(overlayState);
    setLikedItems(likeState);
    setLikeCounts(likeCountState);
    setSavedItemIds(savedIds);
    setError(null);
    return true;
  }, []);

  const hydrateFromDisk = useCallback(async () => {
    try {
      if (!useLibraryStore.getState().isLoaded) {
        await useLibraryStore.getState().loadSavedItems();
      }
      const localItems = useLibraryStore.getState().getAllSavedItems();
      if (localItems.length === 0) return false;
      applyItemsToState(localItems);
      return true;
    } catch {
      return false;
    }
  }, [applyItemsToState]);

  const fetchRemote = useCallback(async () => {
    const [audioResult, savedResult, uploadsResult] = await Promise.allSettled([
      copyrightFreeMusicAPI.getLibrary(),
      allMediaAPI.getSavedContent(1, 50),
      fetchOwnUploads(),
    ]);

    let remote: any[] = [];

    if (audioResult.status === "fulfilled") {
      const audioLib = audioResult.value;
      if (audioLib?.success && audioLib.data?.items?.length) {
        remote = mergeById(
          remote,
          audioLib.data.items.map((row: any) => asLibraryMedia(row)).filter(Boolean)
        );
      }
    }

    if (savedResult.status === "fulfilled") {
      const response = savedResult.value;
      if (response?.success && response.data) {
        const d = response.data;
        const parsed = d.data?.media || d.media || (Array.isArray(d.data) ? d.data : null) || (Array.isArray(d) ? d : []);
        if (Array.isArray(parsed) && parsed.length) {
          remote = mergeById(
            remote,
            parsed.map((row: any) => asLibraryMedia(row)).filter(Boolean)
          );
        }
      }
    }

    if (uploadsResult.status === "fulfilled" && uploadsResult.value.length) {
      remote = mergeById(remote, uploadsResult.value);
    }

    try {
      if (!useLibraryStore.getState().isLoaded) {
        await useLibraryStore.getState().loadSavedItems();
      }
      const local = (useLibraryStore.getState().getAllSavedItems() || [])
        .map((row: any) => asLibraryMedia(row))
        .filter(Boolean);
      remote = mergeById(remote, local);
    } catch {
      // Saved items already on the server list still show.
    }

    if (remote.length > 0) {
      applyItemsToState(remote);
      return true;
    }
    return false;
  }, [applyItemsToState]);

  const loadSavedItems = useCallback(async () => {
    const hasPaint = savedItems.length > 0 || localSnapshot().length > 0;
    if (!hasPaint) setLoading(true);
    setError(null);

    try {
      const disk = await hydrateFromDisk();
      if (disk) setLoading(false);
      const remote = await fetchRemote();
      if (!remote && !disk) {
        setError("Failed to load library content.");
        setSavedItems([]);
      }
    } catch (err) {
      console.error("Error loading saved items:", err);
      setError("Failed to load library content. Showing saved items on this device.");
      await hydrateFromDisk();
    } finally {
      setLoading(false);
    }
  }, [fetchRemote, hydrateFromDisk, savedItems.length]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const remote = await fetchRemote();
      if (!remote) await hydrateFromDisk();
    } catch (err) {
      console.error("Error refreshing saved items:", err);
      await hydrateFromDisk();
    } finally {
      setRefreshing(false);
    }
  }, [fetchRemote, hydrateFromDisk]);

  useEffect(() => {
    void loadSavedItems();
    // Disk first, then one background reconcile — chips filter locally.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredItems = useMemo(
    () => filterItemsByType(savedItems, contentType),
    [savedItems, contentType]
  );

  const isItemSaved = useCallback(
    (id: string) => savedItemIds.has(id) || libraryStore.isItemSaved(id),
    [savedItemIds, libraryStore]
  );

  const refreshSavedState = useCallback(() => {
    const currentSavedIds = new Set<string>();
    savedItems.forEach((item: any) => {
      const id = itemId(item);
      if (id) currentSavedIds.add(id);
    });
    libraryStore.getAllSavedItems().forEach((item: any) => {
      if (item.id) currentSavedIds.add(item.id);
    });
    setSavedItemIds(currentSavedIds);
  }, [savedItems, libraryStore]);

  return {
    savedItems,
    setSavedItems,
    filteredItems,
    loading,
    error,
    refreshing,
    onRefresh,
    savedItemIds,
    setSavedItemIds,
    likedItems,
    setLikedItems,
    likeCounts,
    setLikeCounts,
    showOverlay,
    setShowOverlay,
    isItemSaved,
    refreshSavedState,
    loadFromLocalStorage: hydrateFromDisk,
  };
}
