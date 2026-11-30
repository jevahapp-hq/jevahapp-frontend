/**
 * Shared MediaCard shell — layout only (media slot + footer + modals).
 */
import React from "react";
import { View, type LayoutChangeEvent, type HostInstance } from "react-native";

/** Space between one feed post and the next. */
export const FEED_ITEM_GAP = 28;

export function MediaCardShell(props: {
  children: React.ReactNode;
  onLayout?: (event: LayoutChangeEvent) => void;
  /** Used by feed focus loop (measureInWindow) */
  focusRef?: (node: HostInstance | null) => void;
  className?: string;
  style?: object;
}) {
  const {
    children,
    onLayout,
    focusRef,
    className = "flex flex-col",
    style = { marginBottom: FEED_ITEM_GAP, overflow: "visible" as const },
  } = props;

  return (
    <View
      ref={focusRef}
      className={className}
      style={[{ overflow: "visible" }, style]}
      onLayout={onLayout}
      collapsable={false}
    >
      {children}
    </View>
  );
}
