import { useRouter } from "expo-router";
import {
  getVideoPlaybackSnapshot,
  resolveRegisteredVideoKey,
  useGlobalVideoStore,
} from "@/store/useGlobalVideoStore";
import { useReelsStore } from "@/store/useReelsStore";
import { MediaItem } from "../types/media";
import { UserProfileCache } from "../utils/cache/UserProfileCache";
import { getUserDisplayNameFromContent } from "../utils/userValidation";
import { suspendFeedDecoders } from "../../src/features/media/video-feed/feedDecoderGate";
import { savePlayhead } from "../../src/features/media/video-feed/playheadCache";
import { getBestVideoUrl } from "../../src/shared/utils/videoUrlManager";
import { ensureTabPrefixedFeedKey, isHomeOriginReelsSource } from "../../src/features/media/video-feed";
import { rememberHomeFeedCategory } from "../../src/shared/media/homeFeedCategory";
import { isForgottenMedia } from "../../src/shared/media/ownUploads";

function uriString(value: unknown): string {
  if (typeof value === "string") return value;
  const uri = (value as { uri?: unknown } | null | undefined)?.uri;
  return typeof uri === "string" ? uri : "";
}

function withoutForgottenUploads<T>(list: T[]): T[] {
  return list.filter((item) => !isForgottenMedia(item));
}

interface VideoNavigationOptions {
  video: MediaItem;
  index: number;
  allVideos: MediaItem[];
  contentStats: Record<string, any>;
  globalFavoriteCounts: Record<string, number>;
  getContentKey: (item: MediaItem) => string;
  getTimeAgo: (createdAt: string) => string;
  getDisplayName: (speaker?: string, uploadedBy?: string | object) => string;
  source?: string; // Source component that navigated to reels
  category?: string; // Category context for proper back navigation
  /** Tab-prefixed FlashList/player key (`ALL::id`). Independent of fullscreen. */
  feedKey?: string;
}

function mapVideoForReels(
  v: MediaItem,
  idx: number,
  getContentKey: (item: MediaItem) => string,
  getTimeAgo: (createdAt: string) => string,
  contentStats: Record<string, any>,
  globalFavoriteCounts: Record<string, number>
) {
  const key = getContentKey(v);
  const stats = contentStats[key] || {};

  // Like metadata must survive the hop into Reels. Dropping it meant a Reels
  // item arrived with no like info at all, so a like made in the feed had
  // nothing to fall back on when the store entry was missing.
  const likeCount = Number(
    stats.likes ??
      globalFavoriteCounts[key] ??
      (v as any).likeCount ??
      (v as any).totalLikes ??
      (v as any).likes ??
      v.favorite ??
      0
  );
  const hasLiked =
    stats?.userInteractions?.liked ??
    (v as any).hasLiked ??
    (v as any).userHasLiked;

  return {
    title: v.title || "Untitled",
    speaker: v.speaker || "Unknown",
    timeAgo: v.createdAt ? getTimeAgo(v.createdAt) : "Recently",
    views: stats.views || v.views || 0,
    sheared: stats.sheared || v.sheared || 0,
    saved: stats.saved || v.saved || 0,
    favorite: globalFavoriteCounts[key] || v.favorite || 0,
    likeCount,
    totalLikes: likeCount,
    ...(typeof hasLiked === "boolean" ? { hasLiked } : {}),
    fileUrl: v.fileUrl || "",
    playbackUrl: (v as any).playbackUrl || "",
    hlsUrl: (v as any).hlsUrl || "",
    imageUrl: uriString(v.imageUrl) || uriString(v.thumbnailUrl) || v.fileUrl || "",
    thumbnailUrl: uriString(v.thumbnailUrl) || uriString(v.imageUrl) || "",
    speakerAvatar: v.speakerAvatar || null,
    _id: v._id || `temp-${idx}`,
    id: v.id ?? v._id ?? `temp-${idx}`,
    mediaId: (v as any).mediaId,
    videoUrl: (v as any).videoUrl || "",
    contentType: v.contentType || "video",
    description: v.description || "",
    createdAt: v.createdAt || new Date().toISOString(),
    uploadedBy: v.uploadedBy,
    authorInfo: v.authorInfo,
    author: v.author,
    duration: (v as any).duration,
    lite: (v as any).lite,
  };
}

export const useVideoNavigation = () => {
  const router = useRouter();
  const globalVideoStore = useGlobalVideoStore();
  const reelsStore = useReelsStore();

  const navigateToReels = ({
    video,
    index,
    allVideos,
    contentStats,
    globalFavoriteCounts,
    getContentKey,
    getTimeAgo,
    getDisplayName,
    source,
    category,
    feedKey: feedKeyOverride,
  }: VideoNavigationOptions) => {
    const contentId = String(video._id || (video as any).id || "").trim();
    const rawFeedKey = feedKeyOverride || getContentKey(video);
    const feedKey = isHomeOriginReelsSource(source)
      ? ensureTabPrefixedFeedKey(
          rawFeedKey,
          contentId || getContentKey(video),
          category
        )
      : rawFeedKey;
    if (category && isHomeOriginReelsSource(source)) {
      rememberHomeFeedCategory(category);
    }
    const registeredKey =
      resolveRegisteredVideoKey(contentId) || feedKey || null;
    const snapshot = registeredKey
      ? getVideoPlaybackSnapshot(registeredKey)
      : null;

    if (contentId && snapshot && snapshot.currentMs > 400) {
      reelsStore.setResumePlayback({
        contentId,
        positionMs: snapshot.currentMs,
        feedKey,
        reelsIndex: index,
        target: "reels",
      });
    } else if (contentId) {
      // Still remember which feed card to restore even at t≈0.
      reelsStore.setResumePlayback({
        contentId,
        positionMs: 0,
        feedKey,
        reelsIndex: index,
        target: "reels",
      });
    }

    const positionSec = snapshot && snapshot.currentMs > 150 ? snapshot.currentMs / 1000 : 0;
    if (positionSec > 0) {
      const variants = [
        video.fileUrl,
        (video as any).playbackUrl,
        (video as any).hlsUrl,
      ].filter((u): u is string => typeof u === "string" && u.length > 0);
      for (const variant of variants) {
        savePlayhead(variant, positionSec);
        savePlayhead(getBestVideoUrl(variant), positionSec);
      }
    }

    // Drop feed decoders before the reel screen creates its own.
    // Holding both is what turns the reel black and closes the app.
    suspendFeedDecoders();
    try {
      globalVideoStore.pauseAllVideos();
    } catch (e) {
      console.warn("Failed to pause videos before navigation", e);
    }

    const mapOne = (v: MediaItem, idx: number) =>
      mapVideoForReels(
        v,
        idx,
        getContentKey,
        getTimeAgo,
        contentStats,
        globalFavoriteCounts
      );

    const currentMapped = mapOne(video, index);
    const quickList = allVideos.map((v, idx) =>
      idx === index ? currentMapped : (v as any)
    );
    reelsStore.setVideoList(quickList);
    reelsStore.setCurrentIndex(index);

    const currentItem = currentMapped;
    if (!currentItem) return;

    const fallbackName = getDisplayName(video.speaker, video.uploadedBy);
    const speakerName = getUserDisplayNameFromContent(
      currentItem,
      /^(Unknown|Anonymous User)$/i.test(fallbackName || "")
        ? "Creator"
        : fallbackName || "Creator"
    );

    const videoKey = getContentKey(video);
    const vStats = contentStats[videoKey] || {};

    const navigationParams = {
      title: video.title || "Untitled",
      speaker: speakerName,
      timeAgo: video.createdAt ? getTimeAgo(video.createdAt) : "Recently",
      views: String(vStats.views || video.views || 0),
      sheared: String(vStats.sheared || video.sheared || 0),
      saved: String(vStats.saved || video.saved || 0),
      favorite: String(globalFavoriteCounts[videoKey] || video.favorite || 0),
      imageUrl:
        uriString(video.imageUrl) ||
        uriString(video.thumbnailUrl) ||
        video.fileUrl ||
        "",
      speakerAvatar:
        typeof video.speakerAvatar === "string" ? video.speakerAvatar : "",
      category: category || video.contentType || "ALL",
      currentIndex: String(index),
      source: source || "useVideoNavigation",
    };

    // Push first — enrichment is best-effort in the background
    try {
      router.push({
        pathname: "/reels/Reelsviewscroll",
        params: navigationParams,
      });
    } catch (e) {
      console.error("Navigation failed:", e);
      return;
    }

    void Promise.resolve().then(() => {
      const videoListForNavigation = withoutForgottenUploads(allVideos.map(mapOne));
      if (videoListForNavigation.length > 0) {
        reelsStore.setVideoList(videoListForNavigation);
      }
      void UserProfileCache.enrichContentArrayBatch(videoListForNavigation)
        .then((enrichedList) => {
          const visible = withoutForgottenUploads(enrichedList || []);
          if (visible.length > 0) {
            reelsStore.setVideoList(visible);
          }
        })
        .catch((err) => {
          console.warn("Failed to enrich content array in navigation:", err);
        });
    });
  };

  return {
    navigateToReels,
  };
};
