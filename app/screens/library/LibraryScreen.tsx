import { Ionicons } from "@expo/vector-icons";
import { lazy, memo, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Dimensions, ScrollView, Text, TextInput, TouchableOpacity, View, type ScrollViewInstance } from "react-native";
import { ListSkeletonStack } from "../../../src/features/media/AllContentTikTok/components/FeedMediaCardSkeleton";
import {
    getResponsiveShadow,
    getResponsiveSpacing,
    JAKARTA,
} from "../../../utils/responsive";
import BottomNavOverlay from "../../components/layout/BottomNavOverlay";
import { navigateMainTab } from "../../utils/navigation";
import AllLibrary from "./AllLibrary";

const Music = lazy(() => import("../../categories/music"));
const Hymns = lazy(() => import("../../categories/hymns"));
const PlaylistsLibrary = lazy(() => import("./PlaylistsLibrary"));

const ContentLoadingFallback = () => <ListSkeletonStack rows={7} />;

const categories = ["ALL", "SERMON", "MUSIC", "HYMNS", "E-BOOKS", "VIDEO", "PLAYLISTS"];
const GRID_CATEGORIES = new Set(["ALL", "SERMON", "E-BOOKS", "VIDEO"]);

function LibraryScreen({
  embedded = false,
  active = true,
}: {
  /** When true (Home keep-alive tab), hide nested BottomNav — parent owns chrome */
  embedded?: boolean;
  /** False while another main tab is in front. */
  active?: boolean;
}) {
  const [selectedCategory, setSelectedCategory] = useState("ALL");
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<string>("Library");
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const buttonLayouts = useRef<{ [key: string]: { x: number; width: number } }>({});

  // Scroll to selected category button when category changes
  useEffect(() => {
    if (selectedCategory && scrollViewRef.current) {
      // Small delay to ensure layout is complete
      setTimeout(() => {
        const selectedIndex = categories.indexOf(selectedCategory);
        if (selectedIndex !== -1 && scrollViewRef.current) {
          const scrollView = scrollViewRef.current;
          const screenWidth = Dimensions.get('window').width;
          const parentPadding = getResponsiveSpacing(16, 20, 24, 32);
          const scrollViewWidth = screenWidth - parentPadding * 2;
          
          // Try to use stored position if available
          if (buttonLayouts.current[selectedCategory]) {
            const buttonLayout = buttonLayouts.current[selectedCategory];
            // Calculate scroll position to center the button in the viewport
            const buttonCenter = buttonLayout.x + (buttonLayout.width / 2);
            const viewportCenter = scrollViewWidth / 2;
            const scrollPosition = buttonCenter - viewportCenter;
            
            scrollView.scrollTo({
              x: Math.max(0, scrollPosition),
              animated: true,
            });
          } else {
            // Fallback: scroll based on approximate position
            const buttonWidth = 100; // Approximate button width including padding
            const buttonMargin = getResponsiveSpacing(4, 6, 8, 10) * 2; // Left + right margin
            
            // Calculate approximate button position
            let accumulatedWidth = 0;
            for (let i = 0; i < selectedIndex; i++) {
              accumulatedWidth += buttonWidth + buttonMargin;
            }
            
            // Center the button
            const scrollPosition = accumulatedWidth - (scrollViewWidth / 2) + (buttonWidth / 2) - parentPadding;
            
            scrollView.scrollTo({
              x: Math.max(0, scrollPosition),
              animated: true,
            });
          }
        }
      }, 200);
    }
  }, [selectedCategory]);

  const handleCategoryPress = useCallback(
    (category: string) => {
      // Immediate visual feedback
      setSelectedCategory(category);
    },
    []
  );

  const renderContent = () => {
    if (GRID_CATEGORIES.has(selectedCategory)) {
      return <AllLibrary contentType={selectedCategory} />;
    }
    if (selectedCategory === "MUSIC") {
      return (
        <Suspense fallback={<ContentLoadingFallback />}>
          <Music active={active && selectedCategory === "MUSIC"} />
        </Suspense>
      );
    }
    if (selectedCategory === "HYMNS") {
      return (
        <Suspense fallback={<ContentLoadingFallback />}>
          <Hymns embedded />
        </Suspense>
      );
    }
    if (selectedCategory === "PLAYLISTS") {
      return (
        <Suspense fallback={<ContentLoadingFallback />}>
          <PlaylistsLibrary />
        </Suspense>
      );
    }
    return null;
  };

  const pagePad = getResponsiveSpacing(16, 20, 24, 32);

  return (
    <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
      <Text
        className="mt-12 text-[24px] font-jakarta-semibold text-[#344054]"
        style={{ paddingHorizontal: pagePad }}
      >
        My Library
      </Text>
      <View style={{ paddingHorizontal: pagePad, marginTop: 12 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            backgroundColor: "#E5E5EA",
            borderRadius: 12,
            height: 42,
            paddingHorizontal: 12,
          }}
        >
          <Ionicons name="search" size={20} color="#666" />
          <TextInput
            placeholder="Search for anything..."
            className="ml-3 flex-1 text-base font-jakarta"
            value={query}
            onChangeText={setQuery}
          />
        </View>
      </View>

      {/* Category tabs - matching AllContent style exactly */}
      <View
        style={{
          height: 41,
          marginTop: 8,
          paddingHorizontal: getResponsiveSpacing(16, 20, 24, 32),
          backgroundColor: "#FCFCFD",
          justifyContent: "center",
        }}
      >
        <ScrollView
          ref={scrollViewRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ height: 41 }}
          contentContainerStyle={{ alignItems: "center" }}
        >
          {categories.map((category) => (
            <TouchableOpacity
              key={category}
              onPressIn={() => handleCategoryPress(category)}
              delayPressIn={0}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                buttonLayouts.current[category] = { x, width };
              }}
              activeOpacity={0.7}
              style={{
                paddingHorizontal: 12,
                marginHorizontal: 4,
                borderRadius: 12,
                backgroundColor:
                  selectedCategory === category ? "black" : "white",
                borderWidth: selectedCategory === category ? 0 : 1,
                borderColor:
                  selectedCategory === category ? "transparent" : "#6B6E7C",
                ...getResponsiveShadow(),
                height: 25,
                flexShrink: 0,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Text
                allowFontScaling={false}
                style={{
                  fontFamily: JAKARTA.semibold,
                  fontSize: 11,
                  lineHeight: 14,
                  includeFontPadding: false,
                  paddingRight: 8,
                  color: selectedCategory === category ? "white" : "#1D2939",
                }}
              >
                {category}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {selectedCategory === "PLAYLISTS" ? (
        <View style={{ flex: 1, marginTop: 8 }}>{renderContent()}</View>
      ) : (
        <View style={{ flex: 1, width: "100%", backgroundColor: "#FCFCFD" }}>
          {renderContent()}
        </View>
      )}
      {!embedded ? (
        <BottomNavOverlay
          selectedTab={activeTab}
          onTabChange={(tab) => {
            setActiveTab(tab);
            navigateMainTab(tab as any);
          }}
        />
      ) : null}
    </View>
  );
}

export default memo(LibraryScreen);
