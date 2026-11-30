/**
 * AllLibrary - User's saved content (videos, audio, ebooks)
 * Modular: uses hooks and components for maintainability
 */
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useCallback, useRef, useState, useEffect } from "react";
import { FlatList, Text, View } from "react-native";
import { ListSkeletonStack } from "../../../src/features/media/AllContentTikTok/components/FeedMediaCardSkeleton";
import { DeleteMediaConfirmation } from "../../components/DeleteMediaConfirmation";
import SuccessCard from "../../components/SuccessCard";
import { useVideoNavigation } from "../../hooks/useVideoNavigation";
import { convertToDownloadableItem } from "../../utils/downloadUtils";
import { AllLibraryBookModal } from "./AllLibrary/components/AllLibraryBookModal";
import { AllLibraryMediaCard } from "./AllLibrary/components/AllLibraryMediaCard";
import {
  useAllLibraryData,
  useAllLibraryHandlers,
  useAllLibraryPlayback,
} from "./AllLibrary/hooks";
import { isEbookContent, isVideoContent } from "./AllLibrary/utils/libraryHelpers";
import { mapMediaItemToTrack } from "../../../src/shared/audio/mapToAudioTrack";
import { rememberSessionAudioQueue } from "../../../src/shared/audio/sessionAudioQueue";

export default function AllLibrary({ contentType }: { contentType?: string }) {
  const router = useRouter();
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [showSuccessCard, setShowSuccessCard] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  const data = useAllLibraryData({ contentType });
  const {
    filteredItems,
    loading,
    error,
    refreshing,
    onRefresh,
    savedItemIds,
    setSavedItemIds,
    showOverlay,
    setShowOverlay,
    isItemSaved,
    refreshSavedState,
    setSavedItems,
  } = data;

  useEffect(() => {
    const tracks = filteredItems
      .filter((item: any) => !isVideoContent(item) && !isEbookContent(item))
      .map((item: any) => mapMediaItemToTrack(item, "library"))
      .filter((t): t is NonNullable<typeof t> => !!t);
    rememberSessionAudioQueue(tracks);
  }, [filteredItems]);

  const { navigateToReels } = useVideoNavigation();

  const dotsRefs = useRef<Record<string, any>>({});
  const playback = useAllLibraryPlayback();
  const {
    playingVideos,
    playingAudio,
    videoRefs,
    togglePlay,
    toggleAudioPlay,
    seekVideo,
    seekAudio,
    toggleAudioMute,
  } = playback;

  const handlers = useAllLibraryHandlers({
    savedItems: data.savedItems,
    setSavedItems,
    savedItemIds,
    setSavedItemIds,
    setShowOverlay,
    isItemSaved,
    refreshSavedState,
    setSuccessMessage,
    setShowSuccessCard,
    setMenuOpenId,
  });

  const { handleDownload } = handlers;

  const renderMediaCard = useCallback(
    ({ item }: any) => {
      const itemId = item._id || item.id;
      return (
        <AllLibraryMediaCard
          item={item}
          isPlaying={playingVideos[itemId] ?? false}
          isAudioPlaying={playingAudio === itemId}
          showVideoOverlay={showOverlay[itemId] ?? true}
          videoRefs={videoRefs}
          dotsRefs={dotsRefs}
          menuOpenId={menuOpenId}
          setMenuOpenId={setMenuOpenId}
          setMenuPos={setMenuPos}
          onTogglePlay={(id) => {
            if (isVideoContent(item)) {
              const allVideos = filteredItems.filter((v: any) => isVideoContent(v));
              const videoIndex = allVideos.findIndex((v: any) => (v._id || v.id) === id);

              navigateToReels({
                video: item,
                index: videoIndex >= 0 ? videoIndex : 0,
                allVideos: allVideos,
                contentStats: {},
                globalFavoriteCounts: {},
                getContentKey: (v: any) => String(v._id || v.id),
                getTimeAgo: () => "Recent",
                getDisplayName: (speaker, uploadedBy) => speaker || "Creator",
                source: "AllLibrary",
                category: "videos"
              });
            } else {
              togglePlay(id, setShowOverlay);
            }
          }}
          onToggleAudioPlay={toggleAudioPlay}
          onOpenBook={handlers.openBook}
          onOpenBookInPdfViewer={handlers.openBookInPdfViewer}
          onCheckOwnership={handlers.checkItemOwnership}
          onShare={handlers.handleShare}
          onDownloadRequest={async (i: any) => {
            const ct = i.contentType === "music" ? "audio" : i.contentType;
            await handleDownload(convertToDownloadableItem(i, ct as any));
          }}
          onRemoveFromLibrary={handlers.handleRemoveFromLibrary}
          onDeletePress={handlers.handleDeletePress}
          isOwner={handlers.isOwnerMap[itemId] ?? false}
          setPlayingVideos={playback.setPlayingVideos}
          setShowOverlay={setShowOverlay}
          router={router}
        />
      );
    },
    [
      playingVideos,
      playingAudio,
      showOverlay,
      menuOpenId,
      togglePlay,
      toggleAudioPlay,
      setShowOverlay,
      handlers,
      playback.setPlayingVideos,
      handleDownload,
      router,
      videoRefs,
      dotsRefs,
      filteredItems,
      navigateToReels,
    ]
  );

  const keyExtractor = useCallback(
    (item: any, index: number) => item._id || item.id || `item-${index}`,
    []
  );

  const renderErrorBanner = () =>
    error ? (
      <View className="mx-4 mb-4 p-3 bg-yellow-50 border border-yellow-200 rounded-lg">
        <View className="flex-row items-center">
          <Ionicons name="warning-outline" size={20} color="#F59E0B" />
          <Text className="text-yellow-800 text-sm font-jakarta ml-2 flex-1">
            {error}
          </Text>
        </View>
      </View>
    ) : null;

  const renderEmptyState = () => (
    <View className="flex-1 justify-center items-center py-10">
      <Ionicons name="bookmark-outline" size={48} color="#98A2B3" />
      <Text className="text-[#98A2B3] text-lg font-jakarta-medium mt-4">
        Nothing in your library yet
      </Text>
      <Text className="text-[#D0D5DD] text-sm font-jakarta text-center mt-2 px-6">
        Content you upload and content you save will appear here
      </Text>
    </View>
  );

  const renderLoadingState = () => <ListSkeletonStack rows={6} />;

  return (
    <View style={{ flex: 1, backgroundColor: "#FFFFFF" }}>
      {showSuccessCard && (
        <SuccessCard
          message={successMessage}
          onClose={() => setShowSuccessCard(false)}
          duration={3000}
        />
      )}

      {loading ? (
        renderLoadingState()
      ) : filteredItems.length === 0 ? (
        <>
          {renderErrorBanner()}
          {renderEmptyState()}
        </>
      ) : (
        <FlatList
          data={filteredItems}
          renderItem={renderMediaCard}
          keyExtractor={keyExtractor}
          numColumns={2}
          columnWrapperStyle={{ justifyContent: "space-between" }}
          refreshing={refreshing}
          onRefresh={onRefresh}
          ListHeaderComponent={renderErrorBanner}
          contentContainerStyle={{ paddingBottom: 60, paddingHorizontal: 12 }}
          showsVerticalScrollIndicator={false}
          removeClippedSubviews={true}
          initialNumToRender={8}
          maxToRenderPerBatch={10}
          windowSize={7}
        />
      )}

      {handlers.selectedItemForDelete && (
        <DeleteMediaConfirmation
          visible={handlers.showDeleteModal}
          mediaId={
            handlers.selectedItemForDelete._id ||
            handlers.selectedItemForDelete.id ||
            ""
          }
          mediaTitle={
            handlers.selectedItemForDelete.title || "this media"
          }
          onClose={() => {
            handlers.setShowDeleteModal(false);
            handlers.setSelectedItemForDelete(null);
          }}
          onSuccess={handlers.handleDeleteConfirm}
        />
      )}

      <AllLibraryBookModal
        visible={handlers.bookModalVisible}
        selectedBook={handlers.selectedBook}
        bookAnimation={handlers.bookAnimation}
        onClose={handlers.closeBook}
        onReadNow={handlers.openBookInPdfViewer}
      />
    </View>
  );
}
