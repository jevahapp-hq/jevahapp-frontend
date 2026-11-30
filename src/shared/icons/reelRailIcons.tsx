/**
 * Action glyphs on a reel. Drawn to match the TikTok rail:
 * outline heart, comment bubble with three dots, bookmark, curved share arrow.
 */
import React from "react";
import Svg, { Circle, Path } from "react-native-svg";

type IconProps = {
  size: number;
  color: string;
  filled?: boolean;
};

const STROKE = 1.7;

export function ReelHeartIcon({ size, color, filled }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 20.4C12 20.4 3.7 15.3 3.7 9.5C3.7 6.7 5.8 4.6 8.4 4.6C9.9 4.6 11.2 5.4 12 6.7C12.8 5.4 14.1 4.6 15.6 4.6C18.2 4.6 20.3 6.7 20.3 9.5C20.3 15.3 12 20.4 12 20.4Z"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={filled ? color : "none"}
      />
    </Svg>
  );
}

export function ReelCommentIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3.7C7.5 3.7 3.9 6.9 3.9 10.9C3.9 13.2 5 15.2 6.7 16.5C6.4 17.9 5.5 19.4 4.6 20.5C6.8 19.8 8.7 18.5 9.6 17.6C10.4 17.9 11.2 18.1 12 18.1C16.5 18.1 20.1 14.9 20.1 10.9C20.1 6.9 16.5 3.7 12 3.7Z"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
      <Circle cx="8.35" cy="10.9" r="1.15" fill={color} />
      <Circle cx="12" cy="10.9" r="1.15" fill={color} />
      <Circle cx="15.65" cy="10.9" r="1.15" fill={color} />
    </Svg>
  );
}

export function ReelBookmarkIcon({ size, color, filled }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M7.2 3.6H16.8C17.5 3.6 18.1 4.2 18.1 4.9V20.2L12 16.3L5.9 20.2V4.9C5.9 4.2 6.5 3.6 7.2 3.6Z"
        stroke={color}
        strokeWidth={STROKE}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={filled ? color : "none"}
      />
    </Svg>
  );
}

export function ReelShareIcon({ size, color }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M13.4 4.8L20.4 10.2L13.4 15.6V12.4H12C8.4 12.4 6.2 14.8 6.2 18.2C6.2 19.4 4.4 19.3 4.6 17.6C5.1 13.2 8.2 8.8 12 8.8H13.4V4.8Z"
        fill={color}
      />
    </Svg>
  );
}
