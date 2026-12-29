import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    Alert,
    Dimensions,
    Image,
    ImageBackground,
    InteractionManager,
    Modal,
    PanResponder,
    Platform,
    ScrollView,
    StatusBar,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import Animated, {
    useAnimatedStyle,
    useSharedValue,
    withSpring,
} from "react-native-reanimated";
import { AnimatedButton } from "../../src/shared/components/AnimatedButton";
import { UI_CONFIG } from "../../src/shared/constants";
import copyrightFreeMusicAPI from "../services/copyrightFreeMusicAPI";
import SocketManager from "../services/SocketManager";
import { usePlaylistStore, type Playlist } from "../store/usePlaylistStore";
import { useGlobalAudioPlayerStore } from "../store/useGlobalAudioPlayerStore";
import { getApiBaseUrl } from "../utils/api";
import { playlistAPI } from "../utils/playlistAPI";
import TokenUtils from "../utils/tokenUtils";

const { height: SCREEN_HEIGHT } = Dimensions.get("window");

interface CopyrightFreeSongModalProps {
  visible: boolean;
  song: any | null;
  onClose: () => void;
  onPlay?: (song: any) => void;
  isPlaying?: boolean;
  audioProgress?: number;
  audioDuration?: number;
  audioPosition?: number;
  isMuted?: boolean;
  onTogglePlay?: () => void;
  onToggleMute?: () => void;
  onSeek?: (progress: number) => void;
  formatTime?: (ms: number) => string;
}

export default function CopyrightFreeSongModal({
  visible,
  song,
  onClose,
  onPlay,
  isPlaying = false,
  audioProgress = 0,
  audioDuration = 0,
  audioPosition = 0,
  isMuted = false,
  onTogglePlay,
  onToggleMute,
  onSeek,
  formatTime = (ms: number) => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
  },
}: CopyrightFreeSongModalProps) {
  const [showPlaylistModal, setShowPlaylistModal] = useState(false);
  const [showCreatePlaylist, setShowCreatePlaylist] = useState(false);
  const [showPlaylistView, setShowPlaylistView] = useState(false); // New: View all playlists
  const [showPlaylistDetail, setShowPlaylistDetail] = useState(false); // New: View playlist songs
  const [selectedPlaylistForDetail, setSelectedPlaylistForDetail] = useState<Playlist | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [newPlaylistDescription, setNewPlaylistDescription] = useState("");
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
  const [isSeeking, setIsSeeking] = useState(false);
  const [seekProgress, setSeekProgress] = useState(0);
  const progressBarRef = useRef<View>(null);
  
  // Options modal state
  const [showOptionsModal, setShowOptionsModal] = useState(false);
  const [optionsSongData, setOptionsSongData] = useState<any | null>(null);
  const [loadingOptionsSong, setLoadingOptionsSong] = useState(false);
  
  // Like and Views state
  const [isLiked, setIsLiked] = useState(song?.isLiked || false);
  const [likeCount, setLikeCount] = useState(song?.likeCount || song?.likes || 0);
  const [viewCount, setViewCount] = useState(song?.viewCount || song?.views || 0);
  const [isTogglingLike, setIsTogglingLike] = useState(false);
  const isTogglingLikeRef = useRef(false);
  const [hasTrackedView, setHasTrackedView] = useState(false); // Track if view has been recorded
  const isRecordingViewRef = useRef(false); // Prevent concurrent view recording requests

  // Repeat and shuffle state from global store
  const repeatMode = useGlobalAudioPlayerStore((state) => state.repeatMode);
  const isShuffled = useGlobalAudioPlayerStore((state) => state.isShuffled);
  const setRepeatMode = useGlobalAudioPlayerStore((state) => state.setRepeatMode);
  const toggleShuffle = useGlobalAudioPlayerStore((state) => state.toggleShuffle);

  // Socket.IO manager for real-time updates (scoped to this modal)
  const socketManagerRef = useRef<SocketManager | null>(null);

  const {
    playlists,
    createPlaylist,
    deletePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    getAllPlaylists,
    loadPlaylistsFromBackend,
  } = usePlaylistStore();
  
  const [isLoadingPlaylists, setIsLoadingPlaylists] = useState(false);

  const translateY = useSharedValue(SCREEN_HEIGHT);
  const playlistViewTranslateY = useSharedValue(SCREEN_HEIGHT);
  const playlistDetailTranslateY = useSharedValue(SCREEN_HEIGHT);

  // NOTE: We no longer load playlists every time the song modal becomes visible.
  // Playlists are fetched lazily when the playlist UI is actually opened,
  // which makes opening the song modal faster and avoids unnecessary network calls.

  // Update like and view counts when song changes
  useEffect(() => {
    if (song) {
      setIsLiked(song.isLiked || false);
      setLikeCount(song.likeCount || song.likes || 0);
      setViewCount(song.viewCount || song.views || 0);
      // Reset view tracking when song changes
      setHasTrackedView(false);
      isRecordingViewRef.current = false;
    }
  }, [song]);

  // View tracking: Record view when engagement thresholds are met
  // Thresholds: 3 seconds OR 25% progress OR completion
  useEffect(() => {
    const songId = song?._id || song?.id;
    if (!visible || !songId || hasTrackedView || !isPlaying || isRecordingViewRef.current) {
      return;
    }

    const durationMs = audioDuration || (song?.duration ? song.duration * 1000 : 0);
    const positionMs = audioPosition || 0;
    const progressPct = audioProgress ? Math.round(audioProgress * 100) : 0;
    const isComplete = durationMs > 0 && audioProgress >= 0.999;

    // Check if engagement threshold is met
    const meetsThreshold =
      positionMs >= 3000 || // 3 seconds
      progressPct >= 25 || // 25% progress
      isComplete; // Song completed

    if (meetsThreshold) {
      // Record view with backend API
      (async () => {
        // Prevent concurrent calls
        if (isRecordingViewRef.current) {
          return;
        }
        isRecordingViewRef.current = true;

        try {
          if (__DEV__) {
            console.log(`📊 Recording view for song ${songId}:`, {
              positionMs,
              progressPct,
              isComplete,
              durationMs,
              threshold: "met",
            });
          }

          const result = await copyrightFreeMusicAPI.recordView(songId, {
            durationMs: isComplete ? durationMs : positionMs,
            progressPct: progressPct,
            isComplete: isComplete,
          });

          if (__DEV__) {
            console.log(`📡 API Response for view recording:`, result);
          }

          if (result.success && result.data) {
            // Update view count from backend response
            setViewCount(result.data.viewCount);
            setHasTrackedView(true);
            if (__DEV__) {
              console.log(`✅ View RECORDED and PERSISTED for song ${songId}:`, {
                viewCount: result.data.viewCount,
                hasViewed: result.data.hasViewed,
                songTitle: song?.title,
              });
            }
          } else {
            if (__DEV__) {
              console.warn(`⚠️ View recording returned unsuccessful:`, result);
            }
            // Set hasTrackedView to true to prevent infinite retries
            setHasTrackedView(true);
          }
        } catch (error) {
          // Log error details for debugging (only in dev, and throttle network errors)
          const errorMessage = error instanceof Error ? error.message : String(error);
          const isNetworkError = 
            errorMessage.includes("Network request failed") ||
            errorMessage.includes("Failed to fetch") ||
            errorMessage.includes("NetworkError");
          
          if (isNetworkError) {
            // Network errors are handled silently in production
            if (__DEV__) {
              const errorKey = `network_error_view_${songId}_${Date.now()}`;
              if (!(global as any).__loggedNetworkErrors) {
                (global as any).__loggedNetworkErrors = new Set();
              }
              if (!(global as any).__loggedNetworkErrors.has(errorKey)) {
                (global as any).__loggedNetworkErrors.add(errorKey);
                setTimeout(() => {
                  (global as any).__loggedNetworkErrors?.delete(errorKey);
                }, 10000);
                console.warn(`⚠️ Network error recording view for song ${songId} (offline or server unreachable)`);
              }
            }
          } else if (__DEV__) {
            console.error(`❌ Failed to record view for song ${songId}:`, error);
            console.error(`Error details:`, {
              message: errorMessage,
              songId,
              songTitle: song?.title,
            });
          }
          // Set hasTrackedView to true even on error to prevent infinite retry loops
          // This prevents spamming the backend with failed requests
          setHasTrackedView(true);
        } finally {
          isRecordingViewRef.current = false;
        }
      })();
    }
  }, [
    visible,
    song?._id,
    song?.id,
    song?.duration,
    isPlaying,
    audioPosition,
    audioProgress,
    audioDuration,
    hasTrackedView,
  ]);

  // Real-time updates via Socket.IO for this song
  useEffect(() => {
    const songId = song?._id || song?.id;
    if (!visible || !songId) {
      return;
    }

    let isActive = true;
    let socket: any = null;
    let handleRealtimeUpdate: ((data: any) => void) | null = null;
    let currentUserId: string | null = null;

    const initSocket = async () => {
      try {
        const rawUser = await AsyncStorage.getItem("user");
        if (rawUser) {
          const user = JSON.parse(rawUser);
          const id = user?._id || user?.id || user?.userId;
          currentUserId = id ? String(id) : null;
        }
      } catch {}

      try {
        const token = await TokenUtils.getAuthToken();
        if (!token || !isActive) return;

        const manager = new SocketManager({
          serverUrl: getApiBaseUrl(),
          authToken: token,
        });

        socketManagerRef.current = manager;

        await manager.connect();
        if (!isActive) {
          manager.disconnect();
          socketManagerRef.current = null;
          return;
        }

        // Access underlying socket instance for custom event
        socket = (manager as any).socket;
        if (!socket) {
          return;
        }

        // Join a content room so backend can target this song specifically
        try {
          manager.joinContentRoom(songId, "audio");
        } catch (e) {
          if (__DEV__) console.warn("⚠️ Failed to join real-time room for song:", e);
        }

        handleRealtimeUpdate = (data: any) => {
          try {
            if (!data || data.songId !== songId) return;

            // Counts are global: always apply likeCount
            if (typeof data.likeCount === "number") {
              setLikeCount((prev: number) =>
                Number.isFinite(data.likeCount) ? Math.max(0, data.likeCount) : prev
              );
            }

            if (typeof data.viewCount === "number") {
              setViewCount((prev: number) =>
                Number.isFinite(data.viewCount) ? data.viewCount : prev
              );
            }

            // Liked state is only for the acting user
            const incomingLiked =
              typeof data.userLiked === "boolean"
                ? data.userLiked
                : typeof data.liked === "boolean"
                  ? data.liked
                  : undefined;
            if (typeof incomingLiked === "boolean") {
              const isSelf = data.userId
                ? Boolean(
                    currentUserId &&
                      String(data.userId) === String(currentUserId)
                  )
                : typeof data.userLiked === "boolean";
              if (isSelf) {
                setIsLiked(incomingLiked);
              }
            }
          } catch (e) {
            if (__DEV__) console.warn("⚠️ Error applying real-time song update:", e);
          }
        };

        socket.on(
          "copyright-free-song-interaction-updated",
          handleRealtimeUpdate
        );
      } catch (error) {
        if (__DEV__) {
          console.warn(
            "⚠️ Failed to initialize real-time updates for copyright-free song:",
            error
          );
        }
      }
    };

    initSocket();

    return () => {
      isActive = false;

      if (socket && handleRealtimeUpdate) {
        socket.off(
          "copyright-free-song-interaction-updated",
          handleRealtimeUpdate
        );
      }

      // Disconnect and leave room when modal closes or song changes
      const manager = socketManagerRef.current;
      if (manager) {
        try {
          if (songId) {
            manager.leaveContentRoom(songId, "audio");
          }
        } catch {}
        manager.disconnect();
        socketManagerRef.current = null;
      }
    };
  }, [visible, song?._id, song?.id]);

  // Refresh playlists when playlist modal opens (only when opening, not closing)
  const prevShowPlaylistModalRef = useRef(false);
  useEffect(() => {
    // Only load when modal transitions from closed to open
    if (showPlaylistModal && !prevShowPlaylistModalRef.current) {
      // Defer the load to avoid blocking the modal opening animation
      InteractionManager.runAfterInteractions(() => {
        loadPlaylistsFromBackend();
      });
    }
    prevShowPlaylistModalRef.current = showPlaylistModal;
  }, [showPlaylistModal, loadPlaylistsFromBackend]);

  // Smooth modal animations - no bouncing
  useEffect(() => {
    if (showPlaylistView) {
      playlistViewTranslateY.value = withSpring(0, {
        damping: 30,
        stiffness: 300,
        mass: 0.8,
        overshootClamping: true,
      });
    } else {
      playlistViewTranslateY.value = withSpring(SCREEN_HEIGHT, {
        damping: 30,
        stiffness: 300,
        mass: 0.8,
      });
    }
  }, [showPlaylistView, playlistViewTranslateY]);

  useEffect(() => {
    if (showPlaylistDetail) {
      playlistDetailTranslateY.value = withSpring(0, {
        damping: 30,
        stiffness: 300,
        mass: 0.8,
        overshootClamping: true,
      });
    } else {
      playlistDetailTranslateY.value = withSpring(SCREEN_HEIGHT, {
        damping: 30,
        stiffness: 300,
        mass: 0.8,
      });
    }
  }, [showPlaylistDetail, playlistDetailTranslateY]);

  const playlistViewAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: playlistViewTranslateY.value }],
  }));

  const playlistDetailAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: playlistDetailTranslateY.value }],
  }));

  // Pan responder for seekable progress bar
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (evt) => {
        setIsSeeking(true);
        setSeekProgress(audioProgress);
      },
      onPanResponderMove: (evt, gestureState) => {
        if (progressBarRef.current) {
          progressBarRef.current.measure((x, y, width, height, pageX, pageY) => {
            const touchX = evt.nativeEvent.locationX;
            const progress = Math.max(0, Math.min(1, touchX / width));
            setSeekProgress(progress);
          });
        }
      },
      onPanResponderRelease: (evt) => {
        setIsSeeking(false);
        if (progressBarRef.current && onSeek) {
          progressBarRef.current.measure((x, y, width) => {
            const touchX = evt.nativeEvent.locationX;
            const progress = Math.max(0, Math.min(1, touchX / width));
            onSeek(progress);
          });
        }
      },
    })
  ).current;

  useEffect(() => {
    if (visible) {
      translateY.value = withSpring(0, {
        damping: 30,
        stiffness: 300,
        mass: 0.8,
        overshootClamping: true, // Prevents overshooting/bouncing
      });
    } else {
      translateY.value = withSpring(SCREEN_HEIGHT, {
        damping: 30,
        stiffness: 300,
        mass: 0.8,
      });
    }
  }, [visible, translateY]);

  const modalAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const handleAddToPlaylist = useCallback(() => {
    if (!song) return;
    setShowPlaylistModal(true);
  }, [song]);

  const handleOptionsPress = useCallback(() => {
    if (!song) return;
    setOptionsSongData(null); // Reset to force fresh fetch
    setShowOptionsModal(true);
  }, [song]);

  // Transform backend song format to frontend format
  const transformBackendSong = useCallback((backendSong: any): any => {
    const id = backendSong.id ?? backendSong._id ?? "";
    const audioUrl = backendSong.audioUrl ?? backendSong.fileUrl ?? "";
    const views = backendSong.views ?? backendSong.viewCount ?? 0;
    const likes = backendSong.likes ?? backendSong.likeCount ?? 0;
    const artist = backendSong.artist ?? backendSong.singer ?? "";

    return {
      id,
      title: backendSong.title,
      artist,
      year: backendSong.year,
      audioUrl,
      thumbnailUrl: backendSong.thumbnailUrl,
      category: backendSong.category,
      duration: backendSong.duration,
      contentType: backendSong.contentType,
      description: backendSong.description,
      speaker: backendSong.speaker ?? artist,
      uploadedBy: backendSong.uploadedBy,
      createdAt: backendSong.createdAt,
      views,
      viewCount: views,
      likes,
      likeCount: likes,
      isLiked: backendSong.isLiked ?? false,
      isInLibrary: backendSong.isInLibrary ?? false,
      isPublicDomain: backendSong.isPublicDomain ?? true,
    };
  }, []);

  // Fetch latest song data when options modal opens
  useEffect(() => {
    const fetchOptionsSongData = async () => {
      if (!showOptionsModal || !song) {
        return;
      }

      const songId = song.id || song._id;
      if (!songId) {
        return;
      }

      setLoadingOptionsSong(true);
      try {
        if (__DEV__) {
          console.log(`🔍 Fetching latest song data for options modal:`, { songId, songTitle: song?.title });
        }
        const response = await copyrightFreeMusicAPI.getSongById(songId);
        if (__DEV__) {
          console.log(`📥 Song data API response:`, {
            success: response.success,
            viewCount: response.data?.viewCount || response.data?.views,
            likeCount: response.data?.likeCount || response.data?.likes,
          });
        }
        
        if (response.success && response.data) {
          const transformedSong = transformBackendSong(response.data);
          setOptionsSongData(transformedSong);
          
          // Update the view count in the main state
          const newViewCount = transformedSong.views || transformedSong.viewCount || 0;
          setViewCount(newViewCount);
          if (__DEV__) {
            console.log(`✅ Updated view count from backend:`, {
              oldCount: viewCount,
              newCount: newViewCount,
              songTitle: song?.title,
            });
          }
        } else {
          if (__DEV__) {
            console.warn(`⚠️ Song data fetch unsuccessful:`, response);
          }
        }
      } catch (error) {
        if (__DEV__) {
          console.error("❌ Failed to fetch song data for options modal:", error);
        }
        // Fallback to using the existing song data
        setOptionsSongData(song);
      } finally {
        setLoadingOptionsSong(false);
      }
    };

    fetchOptionsSongData();
  }, [showOptionsModal, song, transformBackendSong, viewCount]);

  // Optimized close handler for playlist modal
  const handleClosePlaylistModal = useCallback(() => {
    // Immediately update state for instant UI feedback
    setShowPlaylistModal(false);
  }, []);

  const handleCreatePlaylist = async () => {
    if (!newPlaylistName.trim()) {
      Alert.alert("Error", "Please enter a playlist name");
      return;
    }

    try {
      setIsLoadingPlaylists(true);
      
      // Create playlist via backend API
      const result = await playlistAPI.createPlaylist({
        name: newPlaylistName.trim(),
        description: newPlaylistDescription.trim() || undefined,
        isPublic: false,
      });

      if (!result.success || !result.data) {
        Alert.alert("Error", result.error || "Failed to create playlist");
        setIsLoadingPlaylists(false);
        return;
      }

      const playlistId = result.data._id;
      
      // Clear form
      setNewPlaylistName("");
      setNewPlaylistDescription("");
      
      // Close create modal
      setShowCreatePlaylist(false);
      
      // Refresh playlists from backend FIRST to ensure new playlist is loaded
      await loadPlaylistsFromBackend();
      
      // Automatically add the current song to the new playlist if song exists
      if (song) {
        // Add song to the newly created playlist
        const songId = song._id || song.id;
        if (songId) {
          const addResult = await playlistAPI.addTrackToPlaylist(playlistId, {
            copyrightFreeSongId: songId,
            position: undefined,
          });

          if (addResult.success) {
            // Refresh playlists again to get updated song counts
            await loadPlaylistsFromBackend();
            // Close playlist modal and show success
            setShowPlaylistModal(false);
            Alert.alert("Success", "Playlist created and song added!");
          } else {
            // If adding song fails, still show playlist modal with new playlist
            setShowPlaylistModal(true);
            Alert.alert("Success", "Playlist created! But failed to add song.");
          }
        } else {
          // No valid song ID, just reopen playlist modal
          setShowPlaylistModal(true);
          Alert.alert("Success", "Playlist created!");
        }
      } else {
        // If no song, reopen the playlist selection modal to show the new playlist
        setShowPlaylistModal(true);
        Alert.alert("Success", "Playlist created!");
      }
      
      setIsLoadingPlaylists(false);
    } catch (error) {
      console.error("Error creating playlist:", error);
      Alert.alert("Error", "Failed to create playlist");
      setIsLoadingPlaylists(false);
    }
  };

  const handleAddToExistingPlaylist = async (playlistId: string) => {
    if (!song) return;

    try {
      setIsLoadingPlaylists(true);

      // Add track via backend API using copyrightFreeSongId
      // Handle both id and _id formats
      const songId = song._id || song.id;
      if (!songId) {
        Alert.alert("Error", "Invalid song ID");
        setIsLoadingPlaylists(false);
        return;
      }

      const result = await playlistAPI.addTrackToPlaylist(playlistId, {
        copyrightFreeSongId: songId,
        position: undefined, // Add to end
      });

      if (!result.success) {
        if (result.error?.includes("already in the playlist")) {
          Alert.alert("Info", "This song is already in the playlist");
        } else {
          Alert.alert("Error", result.error || "Failed to add song to playlist");
        }
        setIsLoadingPlaylists(false);
        return;
      }

      // Refresh playlists from backend
      await loadPlaylistsFromBackend();
      
      setNewPlaylistName("");
      setNewPlaylistDescription("");
      setShowCreatePlaylist(false);
      setShowPlaylistModal(false);
      Alert.alert("Success", "Song added to playlist!");
      setIsLoadingPlaylists(false);
    } catch (error) {
      console.error("Error adding song to playlist:", error);
      Alert.alert("Error", "Failed to add song to playlist");
      setIsLoadingPlaylists(false);
    }
  };

  // Optimized with useCallback for instant response
  const handleToggleLike = useCallback(async () => {
    if (!song || isTogglingLikeRef.current) return;

    const songId = song._id || song.id;
    if (!songId) {
      console.warn("⚠️ Cannot toggle like: Invalid song ID");
      return;
    }

    isTogglingLikeRef.current = true;
    setIsTogglingLike(true);

    // Optimistic update FIRST for instant UI feedback
    const previousLiked = isLiked;
    const previousLikeCount = likeCount;
    setIsLiked(!previousLiked);
    setLikeCount(
      previousLiked
        ? Math.max(0, previousLikeCount - 1)
        : previousLikeCount + 1
    );

    // Then call API in background
    try {
      const result = await copyrightFreeMusicAPI.toggleLike(songId);

      if (result.success && result.data) {
        setIsLiked(Boolean(result.data.liked));
        setLikeCount(
          Number.isFinite(Number(result.data.likeCount))
            ? Math.max(0, Number(result.data.likeCount))
            : previousLikeCount
        );
        if (result.data.viewCount !== undefined) {
          setViewCount(result.data.viewCount);
        }
      } else {
        // Revert optimistic update on error
        setIsLiked(previousLiked);
        setLikeCount(previousLikeCount);
        Alert.alert("Error", "Failed to update like");
      }
    } catch (error) {
      console.error("Error toggling like:", error);
      // Revert optimistic update
      setIsLiked(previousLiked);
      setLikeCount(previousLikeCount);
      Alert.alert("Error", "Failed to update like");
    } finally {
      isTogglingLikeRef.current = false;
      setIsTogglingLike(false);
    }
  }, [song, isLiked, likeCount]);

  const handleDeletePlaylist = async (playlistId: string) => {
    Alert.alert(
      "Delete Playlist",
      "Are you sure you want to delete this playlist?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              setIsLoadingPlaylists(true);
              const result = await playlistAPI.deletePlaylist(playlistId);
              
              if (result.success) {
                // Refresh playlists from backend
                await loadPlaylistsFromBackend();
                Alert.alert("Success", "Playlist deleted");
              } else {
                Alert.alert("Error", result.error || "Failed to delete playlist");
              }
              setIsLoadingPlaylists(false);
            } catch (error) {
              console.error("Error deleting playlist:", error);
              Alert.alert("Error", "Failed to delete playlist");
              setIsLoadingPlaylists(false);
            }
          },
        },
      ]
    );
  };

  // Skip forward/backward helper (in seconds)
  const handleSkip = useCallback(
    (seconds: number) => {
      if (!onSeek) {
        return;
      }

      const durationMs = audioDuration || (song?.duration ? song.duration * 1000 : 0);
      if (!durationMs || durationMs <= 0) {
        return;
      }

      const newPositionMs = Math.max(
        0,
        Math.min(durationMs, (audioPosition || 0) + seconds * 1000)
      );
      const newProgress = newPositionMs / durationMs;
      onSeek(newProgress);
    },
    [onSeek, audioDuration, audioPosition, song]
  );

  // Memoize image source for performance
  const imageSource = useMemo(() => {
    if (!song?.thumbnailUrl) return null;
    return typeof song.thumbnailUrl === "string"
      ? { uri: song.thumbnailUrl }
      : song.thumbnailUrl;
  }, [song?.thumbnailUrl]);

  // Memoize album art dimensions for performance
  const albumArtSize = useMemo(() => {
    const screenWidth = Dimensions.get("window").width;
    const screenHeight = Dimensions.get("window").height;
    // Reduce size to ensure everything fits on screen without scrolling
    return Math.min(screenWidth * 0.65, screenHeight * 0.35, 280); // Max 280px, 65% of screen width or 35% of height
  }, []);

  if (!song) return null;

  return (
    <>
      <Modal
        visible={visible}
        transparent
        animationType="none"
        onRequestClose={onClose}
        statusBarTranslucent
      >
        <StatusBar barStyle="light-content" />
        {/* Full-screen background with blurred album art */}
        <View style={{ flex: 1 }}>
          {imageSource && (
            <>
              {/* Blurred background image */}
              <ImageBackground
                source={imageSource}
                style={{
                  position: "absolute",
                  top: -100,
                  left: -100,
                  right: -100,
                  bottom: -100,
                  width: "150%",
                  height: "150%",
                }}
                resizeMode="cover"
                blurRadius={Platform.OS === "ios" ? 80 : 50}
              >
                {/* Dark overlay for better text readability */}
                <View
                  style={{
                    flex: 1,
                    backgroundColor: "rgba(0, 0, 0, 0.75)",
                  }}
                />
              </ImageBackground>
              {/* Additional gradient overlay for depth */}
              <LinearGradient
                colors={["rgba(0,0,0,0.4)", "rgba(0,0,0,0.8)", "rgba(0,0,0,0.95)"]}
                locations={[0, 0.5, 1]}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                }}
              />
            </>
          )}
          
          {/* Content Container */}
          <Animated.View
            style={[
              {
                flex: 1,
                paddingTop: Platform.OS === "ios" ? 50 : 40,
                paddingBottom: Platform.OS === "ios" ? 40 : 30,
              },
              modalAnimatedStyle,
            ]}
          >
            {/* Header - Minimal with close and options */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: UI_CONFIG.SPACING.LG,
                paddingVertical: UI_CONFIG.SPACING.MD,
                zIndex: 10,
              }}
            >
              <TouchableOpacity
                onPress={onClose}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  justifyContent: "center",
                  alignItems: "center",
                  backgroundColor: "rgba(255, 255, 255, 0.2)",
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons
                  name="chevron-down"
                  size={24}
                  color="#FFFFFF"
                />
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleOptionsPress}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  justifyContent: "center",
                  alignItems: "center",
                  backgroundColor: "rgba(255, 255, 255, 0.2)",
                }}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons
                  name="ellipsis-horizontal"
                  size={22}
                  color="#FFFFFF"
                />
              </TouchableOpacity>
            </View>

            <View
              style={{
                flex: 1,
                paddingHorizontal: UI_CONFIG.SPACING.LG,
                paddingTop: UI_CONFIG.SPACING.XL,
                paddingBottom: UI_CONFIG.SPACING.XL,
                justifyContent: "space-between",
              }}
            >
              {/* Large Album Artwork - Centered */}
              <View
                style={{
                  alignItems: "center",
                  marginBottom: UI_CONFIG.SPACING.MD,
                  marginTop: UI_CONFIG.SPACING.SM,
                }}
              >
                {imageSource && (
                  <View
                    style={{
                      width: albumArtSize,
                      height: albumArtSize,
                      borderRadius: 24,
                      overflow: "hidden",
                      shadowColor: "#000",
                      shadowOffset: { width: 0, height: 20 },
                      shadowOpacity: 0.5,
                      shadowRadius: 30,
                      elevation: 20,
                    }}
                  >
                    <Image
                      source={imageSource}
                      style={{
                        width: "100%",
                        height: "100%",
                      }}
                      resizeMode="cover"
                    />
                  </View>
                )}
              </View>

              {/* Song Info - Modern Style */}
              <View
                style={{
                  alignItems: "center",
                  marginBottom: UI_CONFIG.SPACING.MD,
                }}
              >
                <Text
                  style={{
                    fontSize: 24,
                    fontFamily: "Rubik-SemiBold",
                    color: "#FFFFFF",
                    marginBottom: 6,
                    textAlign: "center",
                    textShadowColor: "rgba(0, 0, 0, 0.5)",
                    textShadowOffset: { width: 0, height: 2 },
                    textShadowRadius: 4,
                  }}
                  numberOfLines={2}
                >
                  {song.title}
                </Text>
                <Text
                  style={{
                    fontSize: 16,
                    fontFamily: "Rubik",
                    color: "rgba(255, 255, 255, 0.8)",
                    marginBottom: 12,
                    textAlign: "center",
                    textShadowColor: "rgba(0, 0, 0, 0.3)",
                    textShadowOffset: { width: 0, height: 1 },
                    textShadowRadius: 2,
                  }}
                  numberOfLines={1}
                >
                  {song.artist}
                </Text>

                {/* Like and Views - Glassmorphic Pills */}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: UI_CONFIG.SPACING.MD,
                    marginTop: UI_CONFIG.SPACING.SM,
                  }}
                >
                  {/* Like Pill */}
                  <TouchableOpacity
                    onPress={handleToggleLike}
                    disabled={isTogglingLike}
                    activeOpacity={0.6}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      paddingHorizontal: UI_CONFIG.SPACING.LG,
                      paddingVertical: UI_CONFIG.SPACING.SM,
                      borderRadius: 20,
                      backgroundColor: "rgba(255, 255, 255, 0.15)",
                      borderWidth: 1,
                      borderColor: "rgba(255, 255, 255, 0.2)",
                    }}
                  >
                    <Ionicons
                      name={isLiked ? "heart" : "heart-outline"}
                      size={18}
                      color={isLiked ? "#FF6B6B" : "rgba(255, 255, 255, 0.9)"}
                    />
                    <Text
                      style={{
                        fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                        fontFamily: "Rubik-SemiBold",
                        color: "#FFFFFF",
                      }}
                    >
                      {likeCount > 0 ? likeCount.toLocaleString() : "0"}
                    </Text>
                  </TouchableOpacity>

                  {/* Views Pill */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      paddingHorizontal: UI_CONFIG.SPACING.LG,
                      paddingVertical: UI_CONFIG.SPACING.SM,
                      borderRadius: 20,
                      backgroundColor: "rgba(255, 255, 255, 0.15)",
                      borderWidth: 1,
                      borderColor: "rgba(255, 255, 255, 0.2)",
                    }}
                  >
                    <Ionicons
                      name="eye-outline"
                      size={18}
                      color="rgba(255, 255, 255, 0.9)"
                    />
                    <Text
                      style={{
                        fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                        fontFamily: "Rubik-SemiBold",
                        color: "#FFFFFF",
                      }}
                    >
                      {viewCount > 0 ? viewCount.toLocaleString() : "0"}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Progress + controls - Modern Style */}
              <View style={{ marginBottom: UI_CONFIG.SPACING.MD }}>
                {/* Time row - Above progress bar */}
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    marginBottom: 12,
                    paddingHorizontal: 4,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      fontFamily: "Rubik-Medium",
                      color: "rgba(255, 255, 255, 0.8)",
                    }}
                  >
                    {formatTime(
                      isSeeking
                        ? seekProgress * (audioDuration || song.duration * 1000)
                        : audioPosition
                    )}
                  </Text>
                  <Text
                    style={{
                      fontSize: 13,
                      fontFamily: "Rubik-Medium",
                      color: "rgba(255, 255, 255, 0.8)",
                    }}
                  >
                    {formatTime(audioDuration || song.duration * 1000)}
                  </Text>
                </View>

                {/* Progress bar with draggable thumb - Modern style */}
                <View
                  ref={progressBarRef}
                  style={{
                    height: 24, // Larger touch area
                    justifyContent: "center",
                    marginBottom: UI_CONFIG.SPACING.XL,
                  }}
                  {...panResponder.panHandlers}
                >
                  {/* Track */}
                  <View
                    style={{
                      height: 5,
                      borderRadius: 999,
                      backgroundColor: "rgba(255, 255, 255, 0.25)",
                      overflow: "hidden",
                    }}
                  >
                    <LinearGradient
                      colors={["#FEA74E", "#FF8C42"]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={{
                        height: "100%",
                        borderRadius: 999,
                        width: `${
                          (isSeeking ? seekProgress : audioProgress) * 100
                        }%`,
                      }}
                    />
                  </View>
                  {/* Thumb/handle - Larger and more visible */}
                  <View
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      left: `${
                        (isSeeking ? seekProgress : audioProgress) * 100
                      }%`,
                      transform: [{ translateX: -12 }],
                    }}
                  >
                    <View
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: 12,
                        backgroundColor: "#FFFFFF",
                        shadowColor: "#000",
                        shadowOffset: { width: 0, height: 4 },
                        shadowOpacity: 0.4,
                        shadowRadius: 6,
                        elevation: 8,
                      }}
                    />
                  </View>
                </View>

                {/* Transport controls - Modern large buttons */}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingHorizontal: UI_CONFIG.SPACING.XL,
                    marginBottom: UI_CONFIG.SPACING.MD,
                  }}
                >
                  {/* Skip back 15 seconds */}
                  <TouchableOpacity
                    onPress={() => handleSkip(-15)}
                    activeOpacity={0.6}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    delayPressIn={0}
                    style={{
                      width: 50,
                      height: 50,
                      borderRadius: 25,
                      justifyContent: "center",
                      alignItems: "center",
                      backgroundColor: "rgba(255, 255, 255, 0.15)",
                    }}
                  >
                    <Ionicons
                      name="play-skip-back"
                      size={26}
                      color="#FFFFFF"
                    />
                  </TouchableOpacity>

                  {/* Large Play/Pause Button */}
                  <TouchableOpacity
                    onPress={onTogglePlay || (() => onPlay?.(song))}
                    activeOpacity={0.7}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    delayPressIn={0}
                    style={{
                      width: 80,
                      height: 80,
                      borderRadius: 40,
                      backgroundColor: "#FFFFFF",
                      justifyContent: "center",
                      alignItems: "center",
                      shadowColor: "#000",
                      shadowOffset: { width: 0, height: 8 },
                      shadowOpacity: 0.4,
                      shadowRadius: 16,
                      elevation: 12,
                    }}
                  >
                    <Ionicons
                      name={isPlaying ? "pause" : "play"}
                      size={36}
                      color="#256E63"
                      style={{ marginLeft: isPlaying ? 0 : 3 }}
                    />
                  </TouchableOpacity>

                  {/* Skip forward 15 seconds */}
                  <TouchableOpacity
                    onPress={() => handleSkip(15)}
                    activeOpacity={0.6}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    delayPressIn={0}
                    style={{
                      width: 50,
                      height: 50,
                      borderRadius: 25,
                      justifyContent: "center",
                      alignItems: "center",
                      backgroundColor: "rgba(255, 255, 255, 0.15)",
                    }}
                  >
                    <Ionicons
                      name="play-skip-forward"
                      size={26}
                      color="#FFFFFF"
                    />
                  </TouchableOpacity>
                </View>

                {/* Repeat and Shuffle controls - Modern style */}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: UI_CONFIG.SPACING.XXL,
                    marginBottom: UI_CONFIG.SPACING.MD,
                  }}
                >
                  {/* Shuffle button */}
                  <TouchableOpacity
                    onPress={toggleShuffle}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      justifyContent: "center",
                      alignItems: "center",
                      backgroundColor: isShuffled
                        ? "rgba(255, 255, 255, 0.25)"
                        : "rgba(255, 255, 255, 0.15)",
                      borderWidth: isShuffled ? 1.5 : 1,
                      borderColor: isShuffled
                        ? "#FFFFFF"
                        : "rgba(255, 255, 255, 0.3)",
                    }}
                    activeOpacity={0.7}
                  >
                    <Ionicons
                      name="shuffle"
                      size={22}
                      color={isShuffled ? "#FFFFFF" : "rgba(255, 255, 255, 0.8)"}
                    />
                  </TouchableOpacity>

                  {/* Repeat button */}
                  <TouchableOpacity
                    onPress={() => {
                      // Cycle through: none -> all -> one -> none
                      if (repeatMode === "none") {
                        setRepeatMode("all");
                      } else if (repeatMode === "all") {
                        setRepeatMode("one");
                      } else {
                        setRepeatMode("none");
                      }
                    }}
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      justifyContent: "center",
                      alignItems: "center",
                      backgroundColor:
                        repeatMode !== "none"
                          ? "rgba(255, 255, 255, 0.25)"
                          : "rgba(255, 255, 255, 0.15)",
                      borderWidth: repeatMode !== "none" ? 1.5 : 1,
                      borderColor:
                        repeatMode !== "none"
                          ? "#FFFFFF"
                          : "rgba(255, 255, 255, 0.3)",
                      position: "relative",
                    }}
                    activeOpacity={0.7}
                  >
                    <Ionicons
                      name={
                        repeatMode === "one"
                          ? "repeat"
                          : repeatMode === "all"
                          ? "repeat"
                          : "repeat-outline"
                      }
                      size={22}
                      color={
                        repeatMode !== "none"
                          ? "#FFFFFF"
                          : "rgba(255, 255, 255, 0.8)"
                      }
                    />
                    {repeatMode === "one" && (
                      <View
                        style={{
                          position: "absolute",
                          top: 4,
                          right: 4,
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: "#FEA74E",
                          borderWidth: 2,
                          borderColor: "#FFFFFF",
                        }}
                      />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              {/* Bottom row: mute + playlist pill - Modern style */}
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingTop: UI_CONFIG.SPACING.SM,
                  marginTop: -UI_CONFIG.SPACING.MD,
                }}
              >
                <TouchableOpacity
                  onPress={onToggleMute}
                  activeOpacity={0.6}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  delayPressIn={0}
                  style={{
                    width: 50,
                    height: 50,
                    borderRadius: 25,
                    justifyContent: "center",
                    alignItems: "center",
                    backgroundColor: "rgba(255, 255, 255, 0.15)",
                    borderWidth: 1,
                    borderColor: "rgba(255, 255, 255, 0.2)",
                  }}
                >
                  <Ionicons
                    name={isMuted ? "volume-mute" : "volume-high"}
                    size={22}
                    color="#FFFFFF"
                  />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setShowPlaylistView(true)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    paddingHorizontal: UI_CONFIG.SPACING.LG,
                    paddingVertical: UI_CONFIG.SPACING.MD,
                    borderRadius: 25,
                    backgroundColor: "rgba(255, 255, 255, 0.2)",
                    borderWidth: 1,
                    borderColor: "rgba(255, 255, 255, 0.3)",
                  }}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name="list"
                    size={20}
                    color="#FFFFFF"
                  />
                  <Text
                    style={{
                      marginLeft: 8,
                      fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.MD,
                      fontFamily: "Rubik-SemiBold",
                      color: "#FFFFFF",
                    }}
                  >
                    Playlist
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </Animated.View>
        </View>
      </Modal>

      {/* Playlist Selection Modal */}
      <Modal
        visible={showPlaylistModal}
        transparent
        animationType="fade"
        onRequestClose={handleClosePlaylistModal}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={handleClosePlaylistModal}
          style={{ flex: 1 }}
        >
          <View className="flex-1 bg-black/50 justify-center items-center px-4">
            <TouchableOpacity
              activeOpacity={1}
              onPress={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl w-full max-w-md max-h-[80%]"
            >
              {/* Header */}
              <View className="flex-row items-center justify-between px-4 py-4 border-b border-gray-200">
                <Text className="text-lg font-rubik-bold text-gray-900">
                  Add to Playlist
                </Text>
                <TouchableOpacity 
                  onPress={handleClosePlaylistModal}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                >
                  <Ionicons name="close" size={24} color="#6B7280" />
                </TouchableOpacity>
              </View>

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ padding: 16 }}
            >
              {/* Create New Playlist Button - Matches app theme */}
              <AnimatedButton
                onPress={async () => {
                  // Refresh playlists before opening create modal
                  await loadPlaylistsFromBackend();
                  setShowCreatePlaylist(true);
                  setShowPlaylistModal(false);
                }}
                style={{
                  backgroundColor: UI_CONFIG.COLORS.SECONDARY,
                  paddingVertical: UI_CONFIG.SPACING.MD,
                  borderRadius: UI_CONFIG.BORDER_RADIUS.LG,
                  marginBottom: UI_CONFIG.SPACING.LG,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  ...UI_CONFIG.SHADOWS.MD,
                }}
              >
                <Ionicons name="add-circle" size={22} color="#FFFFFF" />
                <Text
                  style={{
                    color: "#FFFFFF",
                    fontFamily: "Rubik-SemiBold",
                    marginLeft: 8,
                    fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.MD,
                  }}
                >
                  Create New Playlist
                </Text>
              </AnimatedButton>

              {/* Existing Playlists */}
              {isLoadingPlaylists ? (
                <View className="py-8 items-center">
                  <Text className="text-center text-gray-500 font-rubik">
                    Loading playlists...
                  </Text>
                </View>
              ) : playlists.length === 0 ? (
                <Text className="text-center text-gray-500 font-rubik py-8">
                  No playlists yet. Create one to get started!
                </Text>
              ) : (
                <View className="gap-2">
                  {playlists.map((playlist) => (
                    <View
                      key={playlist.id}
                      className="flex-row items-center justify-between p-4 bg-white border border-gray-200 rounded-xl mb-3 shadow-sm"
                      style={{
                        shadowColor: "#000",
                        shadowOffset: { width: 0, height: 1 },
                        shadowOpacity: 0.05,
                        shadowRadius: 2,
                      }}
                    >
                      <View className="flex-1 mr-3">
                        <Text className="font-rubik-bold text-gray-900 text-base">
                          {playlist.name}
                        </Text>
                        {playlist.description && (
                          <Text className="text-sm text-gray-500 font-rubik mt-1">
                            {playlist.description}
                          </Text>
                        )}
                        <View className="flex-row items-center mt-2">
                          <Ionicons name="musical-notes" size={14} color="#9CA3AF" />
                          <Text className="text-xs text-gray-400 font-rubik ml-1">
                            {playlist.songs.length} song
                            {playlist.songs.length !== 1 ? "s" : ""}
                          </Text>
                        </View>
                      </View>
                      <View className="flex-row items-center gap-2">
                        <AnimatedButton
                          onPress={() => handleAddToExistingPlaylist(playlist.id)}
                          style={{
                            backgroundColor: UI_CONFIG.COLORS.SUCCESS,
                            paddingHorizontal: UI_CONFIG.SPACING.LG,
                            paddingVertical: 10,
                            borderRadius: UI_CONFIG.BORDER_RADIUS.MD,
                          }}
                        >
                          <Text
                            style={{
                              color: "#FFFFFF",
                              fontFamily: "Rubik-SemiBold",
                              fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                            }}
                          >
                            Add
                          </Text>
                        </AnimatedButton>
                        <AnimatedButton
                          onPress={() => handleDeletePlaylist(playlist.id)}
                          style={{
                            backgroundColor: UI_CONFIG.COLORS.ERROR,
                            paddingHorizontal: 14,
                            paddingVertical: 10,
                            borderRadius: UI_CONFIG.BORDER_RADIUS.MD,
                          }}
                        >
                          <Ionicons name="trash-outline" size={18} color="#FFFFFF" />
                        </AnimatedButton>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </ScrollView>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Create Playlist Modal - Sleek Spotify-like Design */}
      <Modal
        visible={showCreatePlaylist}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setShowCreatePlaylist(false);
          setNewPlaylistName("");
          setNewPlaylistDescription("");
        }}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => {
            setShowCreatePlaylist(false);
            setNewPlaylistName("");
            setNewPlaylistDescription("");
          }}
          style={{
            flex: 1,
            backgroundColor: "rgba(0, 0, 0, 0.7)",
            justifyContent: "center",
            alignItems: "center",
            paddingHorizontal: 24,
            paddingVertical: 40,
          }}
        >
          <TouchableOpacity
            activeOpacity={1}
            onPress={(e) => e.stopPropagation()}
            style={{
              backgroundColor: "#FFFFFF",
              borderRadius: 24,
              width: "100%",
              maxWidth: 420,
              paddingTop: 28,
              paddingBottom: 24,
              paddingHorizontal: 24,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.3,
              shadowRadius: 24,
              elevation: 16,
            }}
          >
            {/* Header with Close Button */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 24,
              }}
            >
              <Text
                style={{
                  fontSize: 24,
                  fontFamily: "Rubik-Bold",
                  color: "#111827",
                  letterSpacing: -0.5,
                }}
              >
                Create playlist
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setShowCreatePlaylist(false);
                  setNewPlaylistName("");
                  setNewPlaylistDescription("");
                }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: "#F3F4F6",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <Ionicons name="close" size={20} color="#6B7280" />
              </TouchableOpacity>
            </View>

            {/* Playlist Name Input */}
            <View style={{ marginBottom: 20 }}>
              <Text
                style={{
                  fontSize: 13,
                  fontFamily: "Rubik-SemiBold",
                  color: "#374151",
                  marginBottom: 8,
                  letterSpacing: 0.2,
                }}
              >
                Playlist name
              </Text>
              <TextInput
                value={newPlaylistName}
                onChangeText={setNewPlaylistName}
                placeholder="My playlist"
                placeholderTextColor="#9CA3AF"
                style={{
                  backgroundColor: "#F9FAFB",
                  borderWidth: 1,
                  borderColor: "#E5E7EB",
                  borderRadius: 12,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  fontSize: 16,
                  fontFamily: "Rubik",
                  color: "#111827",
                }}
                autoFocus
              />
            </View>

            {/* Description Input */}
            <View style={{ marginBottom: 28 }}>
              <Text
                style={{
                  fontSize: 13,
                  fontFamily: "Rubik-SemiBold",
                  color: "#374151",
                  marginBottom: 8,
                  letterSpacing: 0.2,
                }}
              >
                Description <Text style={{ color: "#9CA3AF", fontWeight: "400" }}>(optional)</Text>
              </Text>
              <TextInput
                value={newPlaylistDescription}
                onChangeText={setNewPlaylistDescription}
                placeholder="Add a description"
                placeholderTextColor="#9CA3AF"
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                style={{
                  backgroundColor: "#F9FAFB",
                  borderWidth: 1,
                  borderColor: "#E5E7EB",
                  borderRadius: 12,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  fontSize: 16,
                  fontFamily: "Rubik",
                  color: "#111827",
                  minHeight: 80,
                }}
              />
            </View>

            {/* Action Buttons */}
            <View style={{ flexDirection: "row", gap: 12 }}>
              <TouchableOpacity
                onPress={() => {
                  setShowCreatePlaylist(false);
                  setNewPlaylistName("");
                  setNewPlaylistDescription("");
                }}
                disabled={isLoadingPlaylists}
                style={{
                  flex: 1,
                  backgroundColor: "#F3F4F6",
                  paddingVertical: 14,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: isLoadingPlaylists ? 0.5 : 1,
                }}
              >
                <Text
                  style={{
                    fontSize: 16,
                    fontFamily: "Rubik-SemiBold",
                    color: "#374151",
                  }}
                >
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleCreatePlaylist}
                disabled={isLoadingPlaylists || !newPlaylistName.trim()}
                style={{
                  flex: 1,
                  backgroundColor: UI_CONFIG.COLORS.SECONDARY,
                  paddingVertical: 14,
                  borderRadius: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: isLoadingPlaylists || !newPlaylistName.trim() ? 0.6 : 1,
                  shadowColor: UI_CONFIG.COLORS.SECONDARY,
                  shadowOffset: { width: 0, height: 4 },
                  shadowOpacity: 0.3,
                  shadowRadius: 8,
                  elevation: 4,
                }}
              >
                {isLoadingPlaylists ? (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 8 }} />
                    <Text
                      style={{
                        fontSize: 16,
                        fontFamily: "Rubik-SemiBold",
                        color: "#FFFFFF",
                      }}
                    >
                      Creating...
                    </Text>
                  </View>
                ) : (
                  <Text
                    style={{
                      fontSize: 16,
                      fontFamily: "Rubik-SemiBold",
                      color: "#FFFFFF",
                    }}
                  >
                    Create
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Playlist View Modal - Shows all playlists */}
      <Modal
        visible={showPlaylistView}
        transparent
        animationType="fade"
        onRequestClose={() => setShowPlaylistView(false)}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(0, 0, 0, 0.5)",
            justifyContent: "flex-end",
          }}
        >
          <Animated.View
            style={[
              {
                backgroundColor: UI_CONFIG.COLORS.BACKGROUND,
                borderTopLeftRadius: UI_CONFIG.BORDER_RADIUS.XL,
                borderTopRightRadius: UI_CONFIG.BORDER_RADIUS.XL,
                maxHeight: SCREEN_HEIGHT * 0.85,
                paddingTop: UI_CONFIG.SPACING.MD,
              },
              playlistViewAnimatedStyle,
            ]}
          >
            {/* Header */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: UI_CONFIG.SPACING.MD,
                paddingVertical: UI_CONFIG.SPACING.MD,
                borderBottomWidth: 1,
                borderBottomColor: UI_CONFIG.COLORS.BORDER,
              }}
            >
              <Text
                style={{
                  fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.XL,
                  fontFamily: "Rubik-SemiBold",
                  color: UI_CONFIG.COLORS.TEXT_PRIMARY,
                }}
              >
                My Playlists
              </Text>
              <TouchableOpacity
                onPress={() => setShowPlaylistView(false)}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: UI_CONFIG.COLORS.SURFACE,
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

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                padding: UI_CONFIG.SPACING.MD,
                paddingBottom: UI_CONFIG.SPACING.XL,
              }}
            >
              {playlists.length === 0 ? (
                <View
                  style={{
                    alignItems: "center",
                    justifyContent: "center",
                    paddingVertical: UI_CONFIG.SPACING.XXL,
                  }}
                >
                  <Ionicons
                    name="musical-notes-outline"
                    size={64}
                    color={UI_CONFIG.COLORS.TEXT_SECONDARY}
                  />
                  <Text
                    style={{
                      fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.LG,
                      fontFamily: "Rubik-SemiBold",
                      color: UI_CONFIG.COLORS.TEXT_PRIMARY,
                      marginTop: UI_CONFIG.SPACING.MD,
                    }}
                  >
                    {isLoadingPlaylists ? "Loading playlists..." : "No Playlists Yet"}
                  </Text>
                  {!isLoadingPlaylists && (
                    <Text
                      style={{
                        fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                        fontFamily: "Rubik",
                        color: UI_CONFIG.COLORS.TEXT_SECONDARY,
                        marginTop: UI_CONFIG.SPACING.SM,
                        textAlign: "center",
                      }}
                    >
                      Create a playlist to organize your favorite songs
                    </Text>
                  )}
                </View>
              ) : (
                <View style={{ gap: UI_CONFIG.SPACING.MD }}>
                  {playlists.map((playlist) => (
                    <TouchableOpacity
                      key={playlist.id}
                      onPress={() => {
                        setSelectedPlaylistForDetail(playlist);
                        setShowPlaylistView(false);
                        setShowPlaylistDetail(true);
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        backgroundColor: UI_CONFIG.COLORS.SURFACE,
                        borderRadius: UI_CONFIG.BORDER_RADIUS.LG,
                        padding: UI_CONFIG.SPACING.MD,
                        borderWidth: 1,
                        borderColor: UI_CONFIG.COLORS.BORDER,
                        ...UI_CONFIG.SHADOWS.SM,
                      }}
                    >
                      {/* Playlist Thumbnail or Icon */}
                      <View
                        style={{
                          width: 60,
                          height: 60,
                          borderRadius: UI_CONFIG.BORDER_RADIUS.MD,
                          backgroundColor: UI_CONFIG.COLORS.SECONDARY + "20",
                          justifyContent: "center",
                          alignItems: "center",
                          marginRight: UI_CONFIG.SPACING.MD,
                          overflow: "hidden",
                        }}
                      >
                        {playlist.thumbnailUrl ? (
                          <Image
                            source={playlist.thumbnailUrl}
                            style={{
                              width: 60,
                              height: 60,
                              borderRadius: UI_CONFIG.BORDER_RADIUS.MD,
                            }}
                            resizeMode="cover"
                          />
                        ) : (
                          <Image
                            source={require("../../assets/images/Jevah.png")}
                            style={{
                              width: 60,
                              height: 60,
                              borderRadius: UI_CONFIG.BORDER_RADIUS.MD,
                            }}
                            resizeMode="cover"
                          />
                        )}
                      </View>

                      {/* Playlist Info */}
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.MD,
                            fontFamily: "Rubik-SemiBold",
                            color: UI_CONFIG.COLORS.TEXT_PRIMARY,
                          }}
                          numberOfLines={1}
                        >
                          {playlist.name}
                        </Text>
                        {playlist.description && (
                          <Text
                            style={{
                              fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                              fontFamily: "Rubik",
                              color: UI_CONFIG.COLORS.TEXT_SECONDARY,
                              marginTop: 4,
                            }}
                            numberOfLines={1}
                          >
                            {playlist.description}
                          </Text>
                        )}
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            marginTop: 4,
                          }}
                        >
                          <Ionicons
                            name="musical-note"
                            size={12}
                            color={UI_CONFIG.COLORS.TEXT_SECONDARY}
                          />
                          <Text
                            style={{
                              fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.XS,
                              fontFamily: "Rubik",
                              color: UI_CONFIG.COLORS.TEXT_SECONDARY,
                              marginLeft: 4,
                            }}
                          >
                            {playlist.songs.length} song
                            {playlist.songs.length !== 1 ? "s" : ""}
                          </Text>
                        </View>
                      </View>

                      {/* Arrow Icon */}
                      <Ionicons
                        name="chevron-forward"
                        size={20}
                        color={UI_CONFIG.COLORS.TEXT_SECONDARY}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>

      {/* Playlist Detail Modal - Shows songs in a playlist */}
      <Modal
        visible={showPlaylistDetail}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setShowPlaylistDetail(false);
          setSelectedPlaylistForDetail(null);
        }}
      >
        <View
          style={{
            flex: 1,
            backgroundColor: "rgba(0, 0, 0, 0.5)",
            justifyContent: "flex-end",
          }}
        >
          <Animated.View
            style={[
              {
                backgroundColor: UI_CONFIG.COLORS.BACKGROUND,
                borderTopLeftRadius: UI_CONFIG.BORDER_RADIUS.XL,
                borderTopRightRadius: UI_CONFIG.BORDER_RADIUS.XL,
                maxHeight: SCREEN_HEIGHT * 0.85,
                paddingTop: UI_CONFIG.SPACING.MD,
              },
              playlistDetailAnimatedStyle,
            ]}
          >
            {/* Header */}
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: UI_CONFIG.SPACING.MD,
                paddingVertical: UI_CONFIG.SPACING.MD,
                borderBottomWidth: 1,
                borderBottomColor: UI_CONFIG.COLORS.BORDER,
              }}
            >
              <TouchableOpacity
                onPress={() => {
                  setShowPlaylistDetail(false);
                  setSelectedPlaylistForDetail(null);
                  // Small delay to allow close animation before opening playlist view
                  setTimeout(() => {
                    setShowPlaylistView(true);
                  }, 100);
                }}
                style={{ marginRight: UI_CONFIG.SPACING.MD }}
              >
                <Ionicons
                  name="arrow-back"
                  size={24}
                  color={UI_CONFIG.COLORS.TEXT_PRIMARY}
                />
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.XL,
                    fontFamily: "Rubik-SemiBold",
                    color: UI_CONFIG.COLORS.TEXT_PRIMARY,
                  }}
                  numberOfLines={1}
                >
                  {selectedPlaylistForDetail?.name || "Playlist"}
                </Text>
                {selectedPlaylistForDetail?.description && (
                  <Text
                    style={{
                      fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                      fontFamily: "Rubik",
                      color: UI_CONFIG.COLORS.TEXT_SECONDARY,
                      marginTop: 4,
                    }}
                    numberOfLines={1}
                  >
                    {selectedPlaylistForDetail.description}
                  </Text>
                )}
              </View>
              <TouchableOpacity
                onPress={() => {
                  setShowPlaylistDetail(false);
                  setSelectedPlaylistForDetail(null);
                }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: UI_CONFIG.COLORS.SURFACE,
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

            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{
                padding: UI_CONFIG.SPACING.MD,
                paddingBottom: UI_CONFIG.SPACING.XL,
              }}
            >
              {!selectedPlaylistForDetail ||
              selectedPlaylistForDetail.songs.length === 0 ? (
                <View
                  style={{
                    alignItems: "center",
                    justifyContent: "center",
                    paddingVertical: UI_CONFIG.SPACING.XXL,
                  }}
                >
                  <Ionicons
                    name="musical-notes-outline"
                    size={64}
                    color={UI_CONFIG.COLORS.TEXT_SECONDARY}
                  />
                  <Text
                    style={{
                      fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.LG,
                      fontFamily: "Rubik-SemiBold",
                      color: UI_CONFIG.COLORS.TEXT_PRIMARY,
                      marginTop: UI_CONFIG.SPACING.MD,
                    }}
                  >
                    No Songs Yet
                  </Text>
                  <Text
                    style={{
                      fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                      fontFamily: "Rubik",
                      color: UI_CONFIG.COLORS.TEXT_SECONDARY,
                      marginTop: UI_CONFIG.SPACING.SM,
                      textAlign: "center",
                    }}
                  >
                    Add songs to this playlist to get started
                  </Text>
                </View>
              ) : (
                <View style={{ gap: UI_CONFIG.SPACING.SM }}>
                  {selectedPlaylistForDetail.songs.map((playlistSong, index) => (
                    <TouchableOpacity
                      key={playlistSong.id}
                      onPress={() => {
                        // Close playlist detail and trigger play for this song
                        setShowPlaylistDetail(false);
                        setSelectedPlaylistForDetail(null);
                        if (onPlay) {
                          onPlay({
                            ...playlistSong,
                            audioUrl: playlistSong.audioUrl,
                            thumbnailUrl: playlistSong.thumbnailUrl,
                          });
                        }
                      }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        backgroundColor: UI_CONFIG.COLORS.SURFACE,
                        borderRadius: UI_CONFIG.BORDER_RADIUS.MD,
                        padding: UI_CONFIG.SPACING.MD,
                        borderWidth: 1,
                        borderColor: UI_CONFIG.COLORS.BORDER,
                      }}
                    >
                      {/* Song Number */}
                      <Text
                        style={{
                          fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                          fontFamily: "Rubik-SemiBold",
                          color: UI_CONFIG.COLORS.TEXT_SECONDARY,
                          width: 24,
                          textAlign: "center",
                        }}
                      >
                        {index + 1}
                      </Text>

                      {/* Song Thumbnail */}
                      <Image
                        source={playlistSong.thumbnailUrl}
                        style={{
                          width: 50,
                          height: 50,
                          borderRadius: UI_CONFIG.BORDER_RADIUS.MD,
                          marginLeft: UI_CONFIG.SPACING.MD,
                          marginRight: UI_CONFIG.SPACING.MD,
                        }}
                        resizeMode="cover"
                      />

                      {/* Song Info */}
                      <View style={{ flex: 1 }}>
                        <Text
                          style={{
                            fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.MD,
                            fontFamily: "Rubik-SemiBold",
                            color: UI_CONFIG.COLORS.TEXT_PRIMARY,
                          }}
                          numberOfLines={1}
                        >
                          {playlistSong.title}
                        </Text>
                        <Text
                          style={{
                            fontSize: UI_CONFIG.TYPOGRAPHY.FONT_SIZES.SM,
                            fontFamily: "Rubik",
                            color: UI_CONFIG.COLORS.TEXT_SECONDARY,
                            marginTop: 2,
                          }}
                          numberOfLines={1}
                        >
                          {playlistSong.artist}
                        </Text>
                      </View>

                      {/* Play Icon */}
                      <AnimatedButton
                        onPress={() => {
                          if (onPlay) {
                            onPlay({
                              ...playlistSong,
                              audioUrl: playlistSong.audioUrl,
                              thumbnailUrl: playlistSong.thumbnailUrl,
                            });
                          }
                        }}
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: 20,
                          backgroundColor: UI_CONFIG.COLORS.SECONDARY,
                          justifyContent: "center",
                          alignItems: "center",
                          marginLeft: UI_CONFIG.SPACING.SM,
                        }}
                      >
                        <Ionicons name="play" size={20} color="#FFFFFF" />
                      </AnimatedButton>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>

      {/* Options Modal opened from three dots */}
      <Modal
        visible={showOptionsModal}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setShowOptionsModal(false);
          setOptionsSongData(null);
        }}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => {
            setShowOptionsModal(false);
            setOptionsSongData(null);
          }}
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.5)",
            justifyContent: "flex-end",
          }}
        >
          <View
            style={{
              backgroundColor: "#FFFFFF",
              borderTopLeftRadius: 24,
              borderTopRightRadius: 24,
              paddingHorizontal: 20,
              paddingTop: 16,
              paddingBottom: 28,
            }}
          >
            {/* Handle bar */}
            <View
              style={{
                alignSelf: "center",
                width: 40,
                height: 4,
                borderRadius: 999,
                backgroundColor: "#E5E7EB",
                marginBottom: 16,
              }}
            />

            {song && (
              <>
                <Text
                  style={{
                    fontSize: 16,
                    fontWeight: "600",
                    color: "#111827",
                    marginBottom: 4,
                    fontFamily: "Rubik-SemiBold",
                  }}
                  numberOfLines={1}
                >
                  {song.title}
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    color: "#6B7280",
                    marginBottom: 12,
                    fontFamily: "Rubik",
                  }}
                  numberOfLines={1}
                >
                  {song.artist}
                </Text>

                {/* Views Display with Icon */}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    marginBottom: 16,
                    paddingVertical: 12,
                    paddingHorizontal: 16,
                    backgroundColor: "#F9FAFB",
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: "#E5E7EB",
                  }}
                >
                  <Ionicons name="eye" size={20} color="#256E63" />
                  <View style={{ marginLeft: 12, flex: 1 }}>
                    <Text
                      style={{
                        fontSize: 12,
                        color: "#6B7280",
                        fontFamily: "Rubik",
                        marginBottom: 2,
                      }}
                    >
                      Total Views
                    </Text>
                    {loadingOptionsSong ? (
                      <ActivityIndicator size="small" color="#256E63" />
                    ) : (
                      <Text
                        style={{
                          fontSize: 18,
                          color: "#111827",
                          fontWeight: "600",
                          fontFamily: "Rubik-SemiBold",
                        }}
                      >
                        {(optionsSongData?.views || optionsSongData?.viewCount || viewCount || 0).toLocaleString()}
                      </Text>
                    )}
                  </View>
                </View>
              </>
            )}

            {/* Option: Add to playlist */}
            <TouchableOpacity
              onPress={() => {
                setShowOptionsModal(false);
                setOptionsSongData(null);
                setShowPlaylistModal(true);
              }}
              style={{
                flexDirection: "row",
                alignItems: "center",
                paddingVertical: 12,
              }}
              activeOpacity={0.7}
            >
              <View
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 16,
                  backgroundColor: "#EEF2FF",
                  justifyContent: "center",
                  alignItems: "center",
                  marginRight: 12,
                }}
              >
                <Ionicons name="list" size={18} color="#4F46E5" />
              </View>
              <Text
                style={{
                  fontSize: 15,
                  color: "#111827",
                  fontWeight: "500",
                  fontFamily: "Rubik-Medium",
                }}
              >
                Add to playlist
              </Text>
            </TouchableOpacity>

            {/* Option: Cancel */}
            <TouchableOpacity
              onPress={() => {
                setShowOptionsModal(false);
                setOptionsSongData(null);
              }}
              style={{
                marginTop: 8,
                paddingVertical: 12,
                alignItems: "center",
              }}
              activeOpacity={0.7}
            >
              <Text
                style={{
                  fontSize: 15,
                  color: "#6B7280",
                  fontWeight: "500",
                  fontFamily: "Rubik-Medium",
                }}
              >
                Cancel
              </Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </>
  );
}



