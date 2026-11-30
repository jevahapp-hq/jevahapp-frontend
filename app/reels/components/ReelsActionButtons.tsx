import React, { memo, useMemo } from "react";
import {
  ReelBookmarkIcon,
  ReelCommentIcon,
  ReelShareIcon,
} from "../../../src/shared/icons/reelRailIcons";
import { Text, View } from "react-native";
import { useContentSaveState } from "../../../src/shared/hooks/useContentSaveState";
import { InstantPressable } from "../../../src/shared/components/InstantPressable";
import {
  commentCountFromMetadata,
  resolveCommentDisplayCount,
} from "../../../src/shared/media/engagementDisplay";
import { LikeHeartButton } from "../../../src/shared/components/like";
import { formatCount } from "../../../src/shared/utils/formatCount";
import {
  useContentCount,
  useContentStats,
} from "@/store/useInteractionStore";

interface ReelsActionButtonsProps {
  videoKey: string;
  modalKey: string;
  contentId: string;
  screenHeight: number;
  activeIsLiked: boolean;
  activeLikesCount: number;
  canUseBackendLikes: boolean;
  videoStats: Record<string, any>;
  video: any;
  enrichedVideoData: any;
  onLike: () => void;
  onComment: (key: string) => void;
  onSave: (key: string) => void;
  onShare: (key: string) => void;
  getResponsiveSpacing: (small: number, medium: number, large: number) => number;
  getResponsiveSize: (small: number, medium: number, large: number) => number;
  getResponsiveFontSize: (small: number, medium: number, large: number) => number;
  getTouchTargetSize: () => number;
  triggerHapticFeedback: () => void;
}

export const ReelsActionButtons = memo(function ReelsActionButtons({
  videoKey,
  modalKey,
  contentId,
  screenHeight,
  activeIsLiked,
  activeLikesCount,
  canUseBackendLikes,
  videoStats,
  video,
  enrichedVideoData,
  onLike,
  onComment,
  onSave,
  onShare,
  getResponsiveSpacing,
  triggerHapticFeedback,
}: ReelsActionButtonsProps) {
  const likeDisplayCount = useMemo(() => {
    const raw = canUseBackendLikes
      ? activeLikesCount
      : enrichedVideoData?.likeCount ??
        enrichedVideoData?.likes ??
        enrichedVideoData?.favorite ??
        video.favorite ??
        0;
    return Number(raw) || 0;
  }, [
    canUseBackendLikes,
    activeLikesCount,
    enrichedVideoData,
    video.favorite,
  ]);

  const liveStats = useContentStats(contentId);
  const storeComments = useContentCount(contentId, "comments");
  const save = useContentSaveState(contentId, enrichedVideoData || video);
  const isSaved = save.saved;

  const commentDisplayCount = useMemo(() => {
    return resolveCommentDisplayCount({
      storeComments,
      commentsConfirmed: liveStats?.commentsConfirmed,
      fallback: commentCountFromMetadata(enrichedVideoData || video),
    });
  }, [storeComments, liveStats?.commentsConfirmed, enrichedVideoData, video]);

  const saveDisplayCount = save.saveCount;

  const shareDisplayCount = useMemo(() => {
    return videoStats[videoKey]?.sheared || video.sheared || 0;
  }, [videoStats, videoKey, video.sheared]);

  const iconSize = 34;
  const countStyle = {
    fontSize: 13,
    color: "#FFFFFF",
    marginTop: 4,
    fontFamily: "PlusJakartaSans-SemiBold",
    textShadowColor: "rgba(0, 0, 0, 0.45)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  } as const;

  return (
    <View
      style={{
        position: "absolute",
        right: getResponsiveSpacing(8, 10, 12),
        top: screenHeight * 0.3,
        flexDirection: "column",
        alignItems: "center",
        gap: 16,
        zIndex: 60,
        elevation: 60,
      }}
    >
      <LikeHeartButton
        liked={activeIsLiked}
        likeCount={likeDisplayCount}
        onPress={onLike}
        size={iconSize}
        glyph="stroke"
        idleColor="#FFFFFF"
        likedColor="#FF2D55"
        countColor="#FFFFFF"
        countFontSize={13}
        layout="vertical"
      />

      {/* Comment Button */}
      <InstantPressable
        onPress={() => {
          triggerHapticFeedback();
          onComment(videoKey);
        }}
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        style={{
          alignItems: "center",
          justifyContent: "center",
          minWidth: 44,
        }}
        accessibilityLabel="Add comment to this video"
        accessibilityRole="button"
      >
        <ReelCommentIcon size={iconSize} color="#FFFFFF" />
        <Text style={countStyle}>
          {formatCount(commentDisplayCount)}
        </Text>
      </InstantPressable>

      {/* Save Button */}
      <InstantPressable
        onPress={() => {
          triggerHapticFeedback();
          onSave(videoKey);
        }}
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        style={{
          alignItems: "center",
          justifyContent: "center",
          minWidth: 44,
        }}
        accessibilityLabel={`${isSaved ? "Remove from" : "Save to"} library`}
        accessibilityRole="button"
      >
        <ReelBookmarkIcon
          size={iconSize}
          color={isSaved ? "#FEA74E" : "#FFFFFF"}
          filled={isSaved}
        />
        {saveDisplayCount > 0 && (
          <Text style={countStyle}>
            {formatCount(saveDisplayCount)}
          </Text>
        )}
      </InstantPressable>

      {/* Share Button */}
      <InstantPressable
        onPress={() => {
          triggerHapticFeedback();
          onShare(videoKey);
        }}
        hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
        style={{
          alignItems: "center",
          justifyContent: "center",
          minWidth: 44,
        }}
        accessibilityLabel="Share this video"
        accessibilityRole="button"
      >
        <ReelShareIcon size={iconSize + 6} color="#FFFFFF" />
        {shareDisplayCount > 0 && (
          <Text style={countStyle}>
            {formatCount(shareDisplayCount)}
          </Text>
        )}
      </InstantPressable>
    </View>
  );
});

