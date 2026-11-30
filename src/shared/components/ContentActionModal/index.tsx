import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { useEffect, useRef, useState } from "react";
import {
  Dimensions,
  Modal,
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  GestureHandlerRootView,
  PanGestureHandler,
} from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import { UI_CONFIG } from "../../constants";
import { useMediaOwnership } from "../../hooks/useMediaOwnership";
import ActionRow from "./ActionRow";
import { ContentActionModalProps } from "./types";
import { useSheetTransition } from "./useSheetTransition";

const SCREEN_HEIGHT = Dimensions.get("window").height;
const SCREEN_WIDTH = Dimensions.get("window").width;

export type { ContentActionModalProps };

export default function ContentActionModal({
  isVisible,
  onClose,
  onViewDetails,
  onSaveToLibrary,
  onDownload,
  isSaved,
  isDownloaded,
  contentTitle = "Content",
  mediaId,
  uploadedBy,
  mediaItem,
  viewerId,
  onDelete,
  showDelete,
  onReport,
}: ContentActionModalProps) {
  const {
    internalVisible,
    requestClose,
    onGestureEvent,
    onGestureEnd,
    sheetStyle,
    backdropStyle,
  } = useSheetTransition(isVisible, onClose);

  const pendingAfterClose = useRef<(() => void) | null>(null);
  const [held, setHeld] = useState(isVisible);

  const flushPending = () => {
    const next = pendingAfterClose.current;
    if (!next) return;
    pendingAfterClose.current = null;
    next();
  };

  useEffect(() => {
    if (internalVisible) {
      setHeld(true);
      return;
    }
    if (Platform.OS === "ios") return;
    const timer = setTimeout(() => {
      setHeld(false);
      flushPending();
    }, 480);
    return () => clearTimeout(timer);
  }, [internalVisible]);

  const { isOwner: isOwnerFromHook } = useMediaOwnership({
    mediaItem: mediaItem || (uploadedBy ? { uploadedBy } : undefined),
    isModalVisible: internalVisible,
    checkOnModalOpen: true,
    viewerId,
  });

  const isOwner = showDelete === true || isOwnerFromHook;

  const shouldShowDelete = Boolean(onDelete) && isOwner;
  const shouldShowReport = !isOwner;

  const handleAction = (action: () => void) => {
    try {
      action();
    } catch (error) {
      console.error("ContentActionModal: action failed", error);
    }
    requestClose();
  };

  /** iOS cannot present a second RN Modal while this sheet is still open. */
  const presentAfterSheetClose = (action?: () => void) => {
    pendingAfterClose.current = action ?? null;
    requestClose();
  };

  if (!internalVisible && !held) return null;

  return (
    <Modal
      visible={internalVisible}
      transparent={true}
      animationType="none"
      onRequestClose={requestClose}
      onDismiss={() => {
        setHeld(false);
        flushPending();
      }}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <Animated.View
          style={[
            backdropStyle,
            {
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: "rgba(0, 0, 0, 0.3)",
            },
          ]}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={requestClose}
            style={{ flex: 1 }}
          />
        </Animated.View>

        <Animated.View
          style={[
            sheetStyle,
            {
              position: "absolute",
              bottom: 0,
              width: SCREEN_WIDTH,
              backgroundColor: "white",
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingHorizontal: 24,
              paddingTop: 8,
              paddingBottom: 24,
              maxHeight: SCREEN_HEIGHT * 0.7,
              minHeight: 340,
              zIndex: 1000,
              elevation: 1000,
            },
          ]}
        >
          {/* Drag zone: handle + header — pull down to close */}
          <PanGestureHandler
            activeOffsetY={8}
            failOffsetX={[-28, 28]}
            onGestureEvent={onGestureEvent}
            onHandlerStateChange={onGestureEnd}
            onEnded={onGestureEnd as any}
          >
            <Animated.View>
              <View
                style={{
                  alignItems: "center",
                  paddingTop: 8,
                  paddingBottom: 12,
                }}
                accessibilityRole="adjustable"
                accessibilityLabel="Drag down to close"
              >
                <View
                  style={{
                    width: 40,
                    height: 5,
                    backgroundColor: "#D1D5DB",
                    borderRadius: 3,
                  }}
                />
              </View>

              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 12,
                }}
              >
                <Text
                  style={{
                    fontSize: 20,
                    fontWeight: "600",
                    color: UI_CONFIG.COLORS.TEXT_PRIMARY,
                    fontFamily: "PlusJakartaSans-SemiBold",
                  }}
                >
                  Content Actions
                </Text>
                <TouchableOpacity
                  onPress={requestClose}
                  style={{
                    width: 32,
                    height: 32,
                    backgroundColor: UI_CONFIG.COLORS.BORDER,
                    borderRadius: 16,
                    justifyContent: "center",
                    alignItems: "center",
                  }}
                >
                  <Ionicons
                    name="close"
                    size={20}
                    color={UI_CONFIG.COLORS.TEXT_SECONDARY}
                  />
                </TouchableOpacity>
              </View>

              <Text
                style={{
                  fontSize: 14,
                  color: UI_CONFIG.COLORS.TEXT_SECONDARY,
                  fontFamily: "PlusJakartaSans",
                  marginBottom: 8,
                  textAlign: "center",
                }}
                numberOfLines={2}
              >
                {contentTitle}
              </Text>
            </Animated.View>
          </PanGestureHandler>

          <ScrollView
            bounces={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingBottom: 24, paddingTop: 8 }}
          >
            <ActionRow
              label="View Details"
              icon={<Ionicons name="eye-outline" size={20} color="#FEA74E" />}
              onPress={() => handleAction(onViewDetails)}
            />

            <ActionRow
              label={isSaved ? "Remove from Library" : "Save to Library"}
              icon={
                <MaterialIcons
                  name={isSaved ? "bookmark" : "bookmark-border"}
                  size={20}
                  color={isSaved ? "#FEA74E" : "#98A2B3"}
                />
              }
              onPress={() => handleAction(onSaveToLibrary)}
            />

            {onDelete && shouldShowDelete && (
              <ActionRow
                label="Delete"
                destructive
                icon={
                  <Ionicons
                    name="trash-outline"
                    size={18}
                    color={UI_CONFIG.COLORS.ERROR}
                  />
                }
                onPress={() => presentAfterSheetClose(onDelete)}
              />
            )}

            {onReport && shouldShowReport && (
              <ActionRow
                label="Report"
                destructive
                icon={
                  <Ionicons
                    name="flag-outline"
                    size={18}
                    color={UI_CONFIG.COLORS.ERROR}
                  />
                }
                onPress={() => presentAfterSheetClose(onReport)}
              />
            )}

            <ActionRow
              label={isDownloaded ? "Remove Download" : "Download"}
              icon={
                <Ionicons
                  name={isDownloaded ? "checkmark-circle" : "download-outline"}
                  size={20}
                  color={isDownloaded ? "#FF8A00" : "#FEA74E"}
                />
              }
              onPress={() => handleAction(onDownload)}
            />
          </ScrollView>
        </Animated.View>
      </GestureHandlerRootView>
    </Modal>
  );
}
