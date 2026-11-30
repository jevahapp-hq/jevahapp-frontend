import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getSystemNavClearance } from "../../src/shared/layout/bottomChromeLayout";
import { playNavTapSound } from "../../src/shared/utils/uiSounds";
import { pausePlaybackSession } from "../../src/shared/audio/playOrToggleTrack";
import {
  retainBottomChrome,
  releaseBottomChrome,
} from "../../src/shared/layout/bottomChromeGate";
import {
  getBottomNavHeight,
  getResponsiveSpacing,
  JAKARTA,
} from "../../utils/responsive";
import { getFabOuterSize } from "../../src/shared/layout/bottomChromeLayout";
import { useGlobalAudioPlayerStore } from "@/store/useGlobalAudioPlayerStore";
import { useGlobalVideoStore } from "@/store/useGlobalVideoStore";
import { useMediaStore } from "@/store/useUploadStore";
import { prefetchCreateFlows } from "../utils/prefetchUploadScreen";

interface BottomNavProps {
  selectedTab: string;
  setSelectedTab: (tab: string) => void;
}

/** Single icon family (Ionicons) — already loaded in root useFonts. */
const tabConfig: Record<
  string,
  {
    outline: keyof typeof Ionicons.glyphMap;
    filled: keyof typeof Ionicons.glyphMap;
    label: string;
  }
> = {
  Home: { outline: "home-outline", filled: "home", label: "Home" },
  Community: { outline: "people-outline", filled: "people", label: "Community" },
  Library: {
    outline: "play-circle-outline",
    filled: "play-circle",
    label: "Library",
  },
  Bible: { outline: "book-outline", filled: "book", label: "Bible" },
};

const TAB_ORDER = ["Home", "Community", "Library", "Bible"] as const;

export default function BottomNav({
  selectedTab,
  setSelectedTab,
}: BottomNavProps) {
  const navBarHeight = getBottomNavHeight();
  const insets = useSafeAreaInsets();
  const systemNav = getSystemNavClearance(insets.bottom);
  const lastHomeVideoKeyRef = useRef<string | null>(null);

  useEffect(() => {
    retainBottomChrome();
    return () => releaseBottomChrome();
  }, []);

  // Idle warm: after first paint settles, pull Create flows into the JS cache
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const task = requestIdleCallback(() => {
      timeout = setTimeout(() => prefetchCreateFlows(), 1800);
    });
    return () => {
      cancelIdleCallback(task);
      if (timeout) clearTimeout(timeout);
    };
  }, []);

  const handleTabPress = useCallback(
    (tab: string) => {
      const previousTab = selectedTab;
      setSelectedTab(tab);
      queueMicrotask(() => playNavTapSound());
      if (tab === previousTab) return;

      requestIdleCallback(() => {
        try {
          useMediaStore.getState().stopAudioFn?.();
        } catch {
          // no-op
        }

        if (tab === "Bible") {
          try {
            void useGlobalAudioPlayerStore.getState().stop();
          } catch {
            // no-op
          }
          try {
            void pausePlaybackSession();
          } catch {
            // no-op
          }
        }

        if (tab === "Home") {
          try {
            const videoStore = useGlobalVideoStore.getState();
            const key =
              lastHomeVideoKeyRef.current || videoStore.currentlyPlayingVideo;
            if (key) videoStore.playVideoGlobally(key);
          } catch {
            // no-op
          }
          return;
        }

        if (previousTab === "Home") {
          try {
            const videoStore = useGlobalVideoStore.getState();
            lastHomeVideoKeyRef.current = videoStore.currentlyPlayingVideo;
            videoStore.pauseAllVideos();
          } catch {
            // no-op
          }
          return;
        }

        try {
          useGlobalVideoStore.getState().pauseAllVideos();
        } catch {
          // no-op
        }
      });
    },
    [selectedTab, setSelectedTab]
  );

  const tabPadH = getResponsiveSpacing(4, 6, 8, 10);
  const fabSlotWidth = getFabOuterSize() + 12;

  const renderTab = (tab: string) => {
    const { outline, filled, label } = tabConfig[tab];
    const isActive = selectedTab === tab;
    const color = isActive ? "#256E63" : "#1D2939";
    return (
      <View key={tab} style={{ flex: 1 }}>
        <Pressable
          onPressIn={() => handleTabPress(tab)}
          unstable_pressDelay={0}
          android_disableSound
          style={({ pressed }) => ({
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            paddingHorizontal: tabPadH,
            paddingVertical: 4,
            minHeight: 44,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <View style={{ alignItems: "center", justifyContent: "center" }}>
            <Ionicons
              name={isActive ? filled : outline}
              size={22}
              color={color}
            />
          </View>
          <View
            style={{
              alignItems: "center",
              justifyContent: "center",
              marginTop: 2,
            }}
          >
            <Text
              allowFontScaling={false}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              numberOfLines={1}
              style={{
                alignSelf: "stretch",
                fontFamily: isActive ? JAKARTA.semibold : JAKARTA.medium,
                fontSize: 11,
                lineHeight: 14,
                color,
                textAlign: "center",
                width: "100%",
                includeFontPadding: false,
              }}
            >
              {label}
            </Text>
          </View>
        </Pressable>
      </View>
    );
  };

  return (
    <>
    {systemNav > 0 ? (
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: systemNav,
          backgroundColor: "white",
        }}
      />
    ) : null}
    <View
      style={{
        position: "absolute",
        bottom: systemNav,
        left: 0,
        right: 0,
        height: navBarHeight,
        paddingTop: getResponsiveSpacing(8, 10, 12, 14),
        paddingBottom: getResponsiveSpacing(8, 10, 12, 14),
        paddingHorizontal: getResponsiveSpacing(8, 12, 16, 20),
        backgroundColor: "white",
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: "#EAECF0",
        flexDirection: "row",
        alignItems: "stretch",
        zIndex: 10,
      }}
    >
      {TAB_ORDER.slice(0, 2).map(renderTab)}
      <View style={{ width: fabSlotWidth }} />
      {TAB_ORDER.slice(2).map(renderTab)}
    </View>
    </>
  );
}
