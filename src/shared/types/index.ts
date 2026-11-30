// Core entity interfaces
export interface BaseEntity {
  _id?: string;
  createdAt: string;
  updatedAt?: string;
}

// Media item interface - matches the original AllContentTikTok interface
export interface MediaItem extends BaseEntity {
  id?: string;
  contentType: string;
  fileUrl: string;
  title: string;
  speaker?: string;
  uploadedByName?: string;
  /** Optional MIME from upload / API — preferred over title for type detection */
  mimeType?: string;
  fileMimeType?: string;
  uploadedBy?: string | {
    _id: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    avatar?: string;
    name?: string;
  };
  userId?: string;
  description?: string;
  speakerAvatar?: string | number | { uri: string };
  views?: number;
  sheared?: number;
  saved?: number;
  comment?: number;
  favorite?: number;
  imageUrl?: string | { uri: string };
  thumbnailUrl?: string | { uri: string };
  duration?: number; // Duration in seconds from backend
  /** Displayed picture size after rotation. Set when the file is uploaded. */
  videoWidth?: number;
  videoHeight?: number;
  // Additional fields from API
  likes?: number;
  shares?: number;
  saves?: number;
  comments?: number;
  authorInfo?: {
    _id: string;
    firstName: string;
    lastName: string;
    fullName?: string;
    avatar?: string;
  };
  author?: {
    _id: string;
    firstName: string;
    lastName: string;
    fullName?: string;
    avatar?: string;
  };
  viewCount?: number;
  totalViews?: number;
  shareCount?: number;
  totalShares?: number;
  likeCount?: number;
  totalLikes?: number;
  commentCount?: number;
  /** Set from API when user is authenticated; keeps like state after login */
  hasLiked?: boolean;
  hasBookmarked?: boolean;
  hasViewed?: boolean;
  hasShared?: boolean;
  moderationStatus?: "approved" | "under_review" | "pending" | "rejected";
  /** Kept so a live post is not labeled under review when a review field is stale. */
  publicationState?: string | null;
  isHidden?: boolean;
  /** Async media worker status — seekable only when ready + duration > 0 */
  processingStatus?: "ready" | "processing" | "pending" | "failed" | string;
  /** audio | video from typed catalogs — sermons can be either */
  mediaType?: "audio" | "video" | string;
  playbackUrl?: string; // HLS or processed playback URL from backend
  hlsUrl?: string; // Legacy HLS field
  /** PDF source from ebook catalogs */
  pdfUrl?: string;
  /** Compact feed playback hints when `profile=lite` */
  lite?: {
    preferHls?: boolean;
    maxVideoHeight?: number;
    prefetchCount?: number;
    imageMaxEdge?: number;
  };
  category?: string[];
  artistName?: string;
}

// Content type definitions
export type ContentType = "video" | "audio" | "ebook" | "sermon" | "music"
  | "hymns" | "live" | "videos" | "books" | "teachings" | "e-books" | "image";

export interface UserInfo {
  _id: string;
  id?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  avatar?: string;
  name?: string;
}

// Content filtering options
export interface ContentFilter {
  contentType?: ContentType | "ALL";
  page?: number;
  limit?: number;
  search?: string;
}

// Media playback state
export interface MediaPlaybackState {
  isPlaying: boolean;
  isMuted: boolean;
  progress: number; // 0-1
  duration: number; // milliseconds
  position: number; // milliseconds
}

// Video-specific interfaces
export interface VideoCardProps {
  video: MediaItem;
  index: number;
  modalKey: string;
  contentStats: Record<string, any>;
  userFavorites: Record<string, boolean>;
  globalFavoriteCounts: Record<string, number>;
  videoVolume: number;
  currentlyVisibleVideo: string | null;
  onVideoTap: (key: string, video: MediaItem, index: number) => void;
  onTogglePlay: (key: string) => void;
  onToggleMute: (key: string) => void;
  onLike: (key: string, item: MediaItem) => void;
  onComment: (
    key: string,
    item: MediaItem,
    anchor?: { mediaBottomY: number; mediaHeight?: number } | null
  ) => void;
  onSave: (key: string, item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onShare: (key: string, item: MediaItem) => void;
  onDelete?: (item: MediaItem) => void;
  onModalToggle: (key: string | null) => void;
  modalVisible: string | null;
  comments?: Record<string, any[]>;
  checkIfDownloaded: (id: string) => boolean;
  getContentKey: (item: MediaItem) => string;
  getTimeAgo: (createdAt: string) => string;
  getUserDisplayNameFromContent: (item: MediaItem) => string;
  getUserAvatarFromContent: (item: MediaItem) => any;
  onLayout?: (event: any, key: string, type: "video" | "music", uri?: string) => void;
  isAutoPlayEnabled?: boolean;
  shouldRenderPlayer?: boolean;
  /** Feed focus loop — measureInWindow host */
  focusRef?: (node: any) => void;
  /** Scoped key for global playback store (prevents echo across feed tabs). */
  playbackKey?: string;
  /** When false, player stays paused and muted (hidden category pane). */
  isFeedActive?: boolean;
  /** Logged-in viewer — owner-only delete; must not hide the ⋮ menu. */
  viewerId?: string | null;
}

// Music/Audio-specific interfaces
export interface MusicCardProps {
  audio: MediaItem;
  index: number;
  onLike: (item: MediaItem) => void;
  onComment: (
    item: MediaItem,
    anchor?: { mediaBottomY: number; mediaHeight?: number } | null
  ) => void;
  onSave: (item: MediaItem) => void;
  onShare: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onDelete?: (item: MediaItem) => void;
  onPlay?: (uri: string, id: string) => void;
  isPlaying?: boolean;
  progress?: number;
  onLayout?: (event: any, key: string, type: "video" | "music", uri?: string) => void;
  onPause?: (id: string) => void;
  focusRef?: (node: any) => void;
  viewerId?: string | null;
}

// Ebook-specific interfaces
export interface EbookCardProps {
  ebook: MediaItem;
  index: number;
  onLike: (item: MediaItem) => void;
  onComment: (
    item: MediaItem,
    anchor?: { mediaBottomY: number; mediaHeight?: number } | null
  ) => void;
  onSave: (item: MediaItem) => void;
  onShare: (item: MediaItem) => void;
  onDownload: (item: MediaItem) => void;
  onDelete?: (item: MediaItem) => void;
  checkIfDownloaded: (itemId: string) => boolean;
  viewerId?: string | null;
}

// Shared media card interface
export interface MediaCardProps {
  item: MediaItem;
  index: number;
  onPress?: (item: MediaItem, index: number) => void;
  onLike?: (item: MediaItem) => void;
  onComment?: (item: MediaItem) => void;
  onSave?: (item: MediaItem) => void;
  onShare?: (item: MediaItem) => void;
  onDownload?: (item: MediaItem) => void;
  layout?: "card" | "list";
  size?: "small" | "medium" | "large";
}

// Interaction buttons interface
export interface InteractionButtonsProps {
  item: MediaItem;
  contentId: string;
  onLike: () => void;
  onComment: () => void;
  onSave: () => void;
  onShare: () => void;
  onDownload: () => void;
  userLikeState?: boolean;
  userSaveState?: boolean;
  likeCount?: number;
  saveCount?: number;
  commentCount?: number;
  viewCount?: number;
  isDownloaded?: boolean;
  layout?: "horizontal" | "vertical";
}

// Comment interfaces - re-exported from comment.types for convenience
export type {
  Comment, CommentData, CommentIconProps
} from "./comment.types";

// API response interfaces
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

export interface MediaApiResponse {
  success: boolean;
  media?: MediaItem[];
  total?: number;
  page?: number;
  limit?: number;
  pagination?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
  error?: string;
}

// Content stats interface
export interface ContentStats {
  _id: string;
  contentType: string;
  likes: number;
  saves: number;
  shares: number;
  views: number;
  comments: number;
  userInteractions: {
    liked: boolean;
    saved: boolean;
    shared: boolean;
    viewed: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

// Socket manager interface
export interface SocketManagerInterface {
  connect(): Promise<void>;
  disconnect(): void;
  isConnected(): boolean;
  sendLike(contentId: string, contentType: string): void;
  sendComment(contentId: string, comment: string): void;
  sendShare(contentId: string, shareMethod: string): void;
}

// Download item interface
export interface DownloadableItem {
  id: string;
  title: string;
  fileUrl: string;
  contentType: "video" | "audio" | "ebook";
  thumbnailUrl?: string;
  size?: number;
}

// User interface
export interface User {
  _id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatar?: string;
  createdAt: string;
  updatedAt: string;
}

// Navigation interface
export interface VideoNavigationOptions {
  video: MediaItem;
  index: number;
  allVideos: MediaItem[];
  contentStats: Record<string, any>;
  globalFavoriteCounts: Record<string, number>;
  getContentKey: (item: MediaItem) => string;
  getTimeAgo: (createdAt: string) => string;
  getDisplayName: (speaker?: string, uploadedBy?: string) => string;
}

// Error interface
export interface AppError {
  message: string;
  code?: string;
  details?: any;
  timestamp: string;
}

// Store interfaces
export interface MediaStoreState {
  allContent: MediaItem[];
  defaultContent: MediaItem[];
  allContentLoading: boolean;
  defaultContentLoading: boolean;
  allContentError: string | null;
  defaultContentError: string | null;
  allContentTotal: number;
  defaultContentPagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
  fetchAllContent: (useAuth?: boolean) => Promise<void>;
  refreshAllContent: () => Promise<void>;
  fetchDefaultContent: (params?: ContentFilter) => Promise<void>;
  loadMoreDefaultContent: () => Promise<void>;
  refreshDefaultContent: () => Promise<void>;
}

export interface GlobalMediaStoreState {
  playingVideos: Record<string, boolean>;
  mutedVideos: Record<string, boolean>;
  progresses: Record<string, number>;
  showOverlay: Record<string, boolean>;
  currentlyPlayingMedia: string | null;
  currentlyPlayingType: "video" | "audio" | null;
  isAutoPlayEnabled: boolean;
  playMediaGlobally: (mediaId: string, type: "video" | "audio") => void;
  pauseAllMedia: () => void;
  toggleVideoMute: (videoId: string) => void;
  setVideoProgress: (videoId: string, progress: number) => void;
  setOverlayVisible: (videoId: string, visible: boolean) => void;
  enableAutoPlay: () => void;
  disableAutoPlay: () => void;
}

export interface InteractionStoreState {
  contentStats: Record<string, ContentStats>;
  loadingStats: Record<string, boolean>;
  loadingInteraction: Record<string, boolean>;
  comments: Record<string, Comment[]>;
  loadingComments: Record<string, boolean>;
  savedContent: MediaItem[];
  savedContentLoading: boolean;
  toggleLike: (
    contentId: string,
    contentType: string
  ) => Promise<{ liked: boolean; totalLikes: number }>;
  toggleSave: (
    contentId: string,
    contentType: string,
    options?: ToggleSaveOptions
  ) => Promise<{ saved: boolean; totalSaves: number }>;
  recordShare: (
    contentId: string,
    contentType: string,
    shareMethod?: string
  ) => Promise<void>;
  recordView: (
    contentId: string,
    contentType: string,
    duration?: number
  ) => Promise<void>;
  addComment: (
    contentId: string,
    comment: string,
    contentType?: string,
    parentCommentId?: string
  ) => Promise<void>;
  loadComments: (
    contentId: string,
    contentType?: string,
    page?: number
  ) => Promise<void>;
  toggleCommentLike: (commentId: string, contentId: string) => Promise<void>;
  loadContentStats: (contentId: string, contentType?: string) => Promise<void>;
  loadBatchContentStats: (
    contentIds: string[],
    contentType?: string
  ) => Promise<void>;
  loadUserSavedContent: (contentType?: string, page?: number) => Promise<void>;
  getContentStat: (
    contentId: string,
    statType: keyof ContentStats["userInteractions"]
  ) => boolean;
  getContentCount: (
    contentId: string,
    countType: "likes" | "saves" | "shares" | "views" | "comments"
  ) => number;
  clearCache: () => void;
  refreshContentStats: (contentId: string) => Promise<void>;
}

export interface ToggleSaveOptions {
  initialSaves?: number;
  initialLikes?: number;
  initialViews?: number;
  initialComments?: number;
  initialShares?: number;
  initialLiked?: boolean;
  initialShared?: boolean;
  initialViewed?: boolean;
  initialSaved?: boolean;
}

// Hook interfaces
export interface UseMediaOptions {
  immediate?: boolean;
  contentType?: ContentType | "ALL";
  page?: number;
  limit?: number;
  /** When true, fetches from authenticated endpoint so user's uploads appear in feed */
  useAuth?: boolean;
}

export interface UseMediaReturn {
  loadMoreAllContent?: () => Promise<void>; // For infinite scroll
  hasMorePages?: boolean; // Whether there are more pages to load
  /** True while a next page is in flight (footer spinner). */
  isFetchingNextPage?: boolean;
  allContent: MediaItem[];
  defaultContent: MediaItem[];
  loading: boolean;
  /** True while page-1 default feed is still fetching with no cached rows */
  defaultContentLoading: boolean;
  error: string | null;
  hasContent: boolean;
  total: number;
  refreshAllContent: () => Promise<void>;
  refreshDefaultContent: () => Promise<void>;
  loadMoreContent: () => Promise<void>;
  getFilteredContent: (filter: ContentFilter) => MediaItem[];
  /** True when at least one page came from GET /feed/for-you */
  serverRanked?: boolean;
  /** Whether a next page of `defaultContent` is currently being fetched */
  isLoadingMore?: boolean;
  /** Whether another page of `defaultContent` is available to load */
  hasMoreDefaultPages?: boolean;
}
