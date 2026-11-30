import BottomNav from "@/app/components/BottomNav";
import { useLocalSearchParams } from "expo-router";
import { Suspense, lazy, memo, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { StyleSheet, View } from "react-native";
import { useCommentModal } from "../context/CommentModalContext";
import { dismissReadingNarration } from "../../src/shared/audio/dismissReadingNarration";
import {
  releaseMiniPlayer,
  setMiniPlayerSuppression,
} from "../../src/shared/audio/miniPlayerGate";
import { hideAppSplash } from "../../src/shared/utils/appSplash";
import { useNewUserLoginTour } from "../components/loginTour/useNewUserLoginTour";
import LibraryTabSkeleton from "../screens/library/LibraryTabSkeleton";
import { ContentErrorBoundary } from "../components/ContentErrorBoundary";
import HomeTabContentBase from "./HomeTabContent";

const HomeTabContent = memo(HomeTabContentBase);
import { prefetchHomeTabModules } from "../utils/prefetchHomeTabs";
import {
  isBibleReadingNavHidden,
  setBibleTabActive,
  subscribeBibleReadingNav,
} from "../../src/shared/layout/bibleReadingNav";

const NewUserLoginTour = lazy(
  () => import("../components/loginTour/NewUserLoginTour")
);
const LibraryScreen = lazy(() => import("../screens/library/LibraryScreen"));
const CommunityScreen = lazy(() => import("../screens/CommunityScreen"));
const BibleScreen = lazy(() => import("../screens/BibleScreen"));

const tabList = ["Home", "Community", "Library", "Bible"] as const;
type MainShellTab = (typeof tabList)[number];

/** Native VideoView ignores opacity and transform — park with layout `left`. */
const OFFSCREEN_X = 4000;

function paneStyle(active: boolean) {
  return [
    styles.tabPane,
    active ? styles.tabPaneOn : styles.tabPaneOff,
  ];
}

function TabFallback() {
  return <View style={styles.tabFallback} />;
}

/**
 * Keep visited tabs mounted so returning to Home/Community is instant.
 * Inactive panes are translated off-screen because VideoView still paints
 * when opacity is 0. Community / Library / Bible stay unmounted until first tap.
 */
export default function HomeScreen() {
  const [selectedTab, setSelectedTab] = useState<MainShellTab>("Home");
  const [visitedTabs, setVisitedTabs] = useState<Set<MainShellTab>>(
    () => new Set(["Home"])
  );
  const { isVisible: isCommentSheetOpen } = useCommentModal();
  const readingBible = useSyncExternalStore(
    subscribeBibleReadingNav,
    isBibleReadingNavHidden,
    isBibleReadingNavHidden
  );
  const hideBottomNav = isCommentSheetOpen || readingBible;
  const loginTour = useNewUserLoginTour();
  const { default: defaultTabParamRaw, defaultCategory: defaultCategoryParamRaw } =
    useLocalSearchParams();
  const defaultTabParam = Array.isArray(defaultTabParamRaw)
    ? defaultTabParamRaw[0]
    : defaultTabParamRaw;
  const defaultCategoryParam = Array.isArray(defaultCategoryParamRaw)
    ? defaultCategoryParamRaw[0]
    : defaultCategoryParamRaw;

  const handleTabChange = useCallback((tab: string) => {
    if (!tabList.includes(tab as MainShellTab)) return;
    const next = tab as MainShellTab;
    setSelectedTab(next);
    setVisitedTabs((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  }, []);

  useEffect(() => {
    setBibleTabActive(selectedTab === "Bible");
    return () => setBibleTabActive(false);
  }, [selectedTab]);

  useEffect(() => {
    if (selectedTab !== "Bible") dismissReadingNarration();
    setMiniPlayerSuppression("bible-tab", selectedTab === "Bible");
  }, [selectedTab]);

  useEffect(() => {
    return () => releaseMiniPlayer("bible-tab");
  }, []);

  useEffect(() => {
    const task = requestIdleCallback(() => {
      prefetchHomeTabModules();
    });
    return () => cancelIdleCallback(task);
  }, []);

  useEffect(() => {
    if (defaultTabParam && tabList.includes(defaultTabParam as MainShellTab)) {
      handleTabChange(defaultTabParam);
      return;
    }
    if (defaultCategoryParam) {
      handleTabChange("Home");
    }
  }, [defaultTabParam, defaultCategoryParam, handleTabChange]);

  return (
    <View style={styles.root} onLayout={hideAppSplash}>
      <View style={styles.tabHost}>
        <View style={paneStyle(selectedTab === "Home")} collapsable={false}>
          <HomeTabContent isTabActive={selectedTab === "Home"} />
        </View>

        {visitedTabs.has("Community") ? (
          <View
            style={paneStyle(selectedTab === "Community")}
            collapsable={false}
          >
            <Suspense fallback={<TabFallback />}>
              <ContentErrorBoundary>
                <CommunityScreen embedded />
              </ContentErrorBoundary>
            </Suspense>
          </View>
        ) : null}

        {visitedTabs.has("Library") ? (
          <View
            style={paneStyle(selectedTab === "Library")}
            collapsable={false}
          >
            <Suspense fallback={<LibraryTabSkeleton />}>
              <ContentErrorBoundary>
                <LibraryScreen embedded active={selectedTab === "Library"} />
              </ContentErrorBoundary>
            </Suspense>
          </View>
        ) : null}

        {visitedTabs.has("Bible") ? (
          <View style={paneStyle(selectedTab === "Bible")} collapsable={false}>
            <Suspense fallback={<TabFallback />}>
              <BibleScreen />
            </Suspense>
          </View>
        ) : null}
      </View>

      <View
        style={[
          styles.navWrap,
          hideBottomNav ? styles.navHidden : undefined,
          loginTour.elevateNav ? styles.navElevated : undefined,
        ]}
        pointerEvents={
          hideBottomNav || loginTour.elevateNav ? "none" : "auto"
        }
      >
        <BottomNav
          selectedTab={selectedTab}
          setSelectedTab={handleTabChange}
        />
      </View>

      {loginTour.visible ? (
        <Suspense fallback={null}>
          <NewUserLoginTour
            firstName={loginTour.firstName}
            onSpotlightChange={loginTour.setElevateNav}
            onDone={loginTour.dismiss}
          />
        </Suspense>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FCFCFD" },
  tabHost: { flex: 1, backgroundColor: "#FCFCFD", overflow: "hidden" },
  tabFallback: { flex: 1, backgroundColor: "#FCFCFD" },
  tabPane: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: "100%",
  },
  tabPaneOn: {
    left: 0,
    zIndex: 2,
    elevation: 2,
    opacity: 1,
  },
  tabPaneOff: {
    left: OFFSCREEN_X,
    zIndex: 0,
    elevation: 0,
    opacity: 0,
  },
  navWrap: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "#fff",
    zIndex: 60000,
    elevation: 20,
  },
  navElevated: {
    zIndex: 90000,
    elevation: 90,
  },
  navHidden: {
    opacity: 0,
    transform: [{ translateY: 28 }],
  },
});
