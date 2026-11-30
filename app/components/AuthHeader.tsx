import { Feather, Ionicons } from "@expo/vector-icons";
import React from "react";
import { StatusBar, Text, TouchableOpacity, View } from "react-native";
import {
  initialWindowMetrics,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { safeGoBack } from "../../src/shared/navigation/safeGoBack";
import { JAKARTA } from "../../utils/responsive";

interface AuthHeaderProps {
  title?: string;
  showCancel?: boolean;
  showBack?: boolean;
  onBackPress?: () => void;
  onCancelPress?: () => void;
  rightComponent?: React.ReactNode;
}

const SIDE = 40;
const ROW = 48;

/**
 * Back, title, and cancel on one row. The top inset is applied once so the
 * bar sits in the same place on notched and flat phones.
 */
export default function AuthHeader({
  title,
  showCancel = true,
  showBack = true,
  onBackPress,
  onCancelPress,
  rightComponent,
}: AuthHeaderProps) {
  const insets = useSafeAreaInsets();
  const topInset = insets.top || initialWindowMetrics?.insets.top || 0;

  const handleBackPress = () => {
    if (onBackPress) {
      onBackPress();
    } else {
      safeGoBack();
    }
  };

  const handleCancelPress = () => {
    if (onCancelPress) {
      onCancelPress();
    } else {
      safeGoBack();
    }
  };

  return (
    <View style={{ backgroundColor: "white", paddingTop: topInset }}>
      <StatusBar barStyle="dark-content" />
      <View
        style={{
          height: ROW,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 16,
        }}
      >
        <View style={{ width: SIDE, height: SIDE, justifyContent: "center" }}>
          {showBack ? (
            <TouchableOpacity
              onPress={handleBackPress}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Back"
            >
              <Ionicons name="arrow-back" size={22} color="#111111" />
            </TouchableOpacity>
          ) : null}
        </View>

        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            textAlign: "center",
            fontFamily: JAKARTA.semibold,
            fontSize: 17,
            lineHeight: 22,
            color: "#3B3B3B",
          }}
        >
          {title}
        </Text>

        <View
          style={{
            width: SIDE,
            height: SIDE,
            alignItems: "flex-end",
            justifyContent: "center",
          }}
        >
          {rightComponent ? (
            rightComponent
          ) : showCancel ? (
            <TouchableOpacity
              onPress={handleCancelPress}
              activeOpacity={0.7}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Cancel"
            >
              <Feather name="x" size={22} color="#111111" />
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
}
