import { Ionicons } from "@expo/vector-icons";
import React from "react";
import { Text, ViewStyle } from "react-native";
import { UI_CONFIG } from "../../constants";
import { CommentIconProps } from "../../types/comment.types";
import { triggerHapticFeedback } from "../../utils";
import { formatCount } from "../../utils/formatCount";
import {
    getResponsiveFontSize,
    getResponsiveSize,
    getResponsiveSpacing,
    getTouchTargetSize,
} from "../../utils/responsive";
import { ReelCommentIcon } from "../../icons/reelRailIcons";
import { InstantPressable } from "../InstantPressable";

// Re-export types for convenience
export type { CommentIconProps } from "../../types/comment.types";

export const CommentIcon: React.FC<CommentIconProps> = ({
  comments,
  size = 24,
  color = UI_CONFIG.COLORS.TEXT_SECONDARY,
  showCount = false,
  count,
  layout = "horizontal",
  contentId,
  onPress,
  style,
  useAnimatedButton: _useAnimatedButton = true,
  compact = false,
  glyph = "bubble",
}) => {
  const handlePress = () => {
    triggerHapticFeedback();
    if (onPress) {
      onPress();
    }
  };

  const isVertical = layout === "vertical";
  const iconSize =
    size ||
    (isVertical ? getResponsiveSize(28, 32, 36) : getResponsiveSize(24, 26, 28));
  const padding = compact
    ? 2
    : isVertical
      ? getResponsiveSpacing(8, 10, 12)
      : getResponsiveSpacing(6, 8, 10);

  const containerStyle: ViewStyle = {
    flexDirection: isVertical ? "column" : "row",
    alignItems: "center",
    justifyContent: "center",
    padding,
    ...(compact
      ? {}
      : {
          minWidth: getTouchTargetSize(),
          minHeight: getTouchTargetSize(),
        }),
  };

  const textStyle = {
    marginLeft: isVertical ? 0 : getResponsiveSpacing(4, 6, 8),
    marginTop: isVertical ? getResponsiveSpacing(2, 4, 5) : 0,
    fontSize: isVertical
      ? getResponsiveFontSize(9, 10, 11)
      : getResponsiveFontSize(10, 11, 12),
    color,
    fontFamily: "PlusJakartaSans-SemiBold",
    textAlign: "center" as const,
    textShadowColor:
      isVertical && color.toLowerCase() === "#ffffff"
        ? "rgba(0, 0, 0, 0.5)"
        : "transparent",
    textShadowOffset:
      isVertical && color.toLowerCase() === "#ffffff"
        ? { width: 0, height: 1 }
        : { width: 0, height: 0 },
    textShadowRadius:
      isVertical && color.toLowerCase() === "#ffffff" ? 2 : 0,
  };

  const ButtonComponent = InstantPressable;
  const buttonProps = {};

  return (
    <ButtonComponent
      onPress={handlePress}
      hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
      style={[containerStyle, style]}
      accessibilityRole="button"
      accessibilityLabel="Open comments"
      {...buttonProps}
    >
      {glyph === "reel" ? (
        <ReelCommentIcon size={iconSize} color={color} />
      ) : (
        <Ionicons name="chatbubble-outline" size={iconSize} color={color} />
      )}
      {showCount && (() => {
        const displayCount = count !== undefined ? count : comments.length;
        if (displayCount > 0) {
          return (
            <Text style={textStyle} pointerEvents="none">
              {formatCount(displayCount)}
            </Text>
          );
        }
        return null;
      })()}
    </ButtonComponent>
  );
};

export default CommentIcon;
