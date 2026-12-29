import AsyncStorage from "@react-native-async-storage/async-storage";
import io, { Socket } from "socket.io-client";
import TokenUtils from "../utils/tokenUtils";
import NotificationService from "./NotificationService";

interface AuthenticatedUser {
  userId: string;
  email: string;
  firstName?: string;
  lastName?: string;
}

interface SocketManagerConfig {
  serverUrl: string;
  authToken: string;
}

class SocketManager {
  private static activeInstances = new Set<SocketManager>();
  private socket: Socket | null = null;
  private authToken: string;
  private serverUrl: string;
  private reconnectAttempts = 0;
  private maxReconnectAttempts = 5;

  constructor(config: SocketManagerConfig) {
    this.serverUrl = config.serverUrl;
    this.authToken = config.authToken;
    SocketManager.activeInstances.add(this);

    // Validate configuration
    if (!this.serverUrl || !this.authToken) {
      console.warn("⚠️ SocketManager: Invalid configuration", {
        hasServerUrl: !!this.serverUrl,
        hasAuthToken: !!this.authToken,
        serverUrl: this.serverUrl,
        tokenLength: this.authToken?.length || 0,
      });
    }
  }

  static disconnectAll(): void {
    for (const instance of Array.from(SocketManager.activeInstances)) {
      try {
        instance.disconnect();
      } catch {}
    }
    SocketManager.activeInstances.clear();
  }

  async connect(): Promise<void> {
    try {
      // Validate token before attempting connection
      if (!this.authToken || this.authToken.trim() === "") {
        console.warn(
          "⚠️ SocketManager: No valid auth token, skipping connection"
        );
        return;
      }

      // Validate token format (should be a JWT)
      if (!TokenUtils.isValidJWTFormat(this.authToken)) {
        console.warn(
          "⚠️ SocketManager: Invalid token format, skipping connection",
          { tokenPreview: TokenUtils.getTokenPreview(this.authToken) }
        );
        return;
      }

      console.log("🔌 SocketManager: Attempting to connect...", {
        serverUrl: this.serverUrl,
        hasToken: !!this.authToken,
        tokenLength: this.authToken?.length || 0,
        tokenPreview: TokenUtils.getTokenPreview(this.authToken),
      });

      // Test backend connectivity with an authenticated endpoint (soft-fail)
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        const response = await fetch(`${this.serverUrl}/api/auth/me`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${this.authToken}`,
            "Content-Type": "application/json",
          },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (!response.ok) {
          console.warn(
            "⚠️ Auth check failed, continuing without real-time features"
          );
          return; // Continue app without socket
        }
      } catch (healthError) {
        console.warn(
          "⚠️ Backend not reachable (socket), continuing without real-time features"
        );
        return; // Continue app without socket
      }

      this.socket = io(this.serverUrl, {
        auth: {
          token: this.authToken,
        },
        transports: ["websocket", "polling"], // Try WebSocket first, fallback to polling
        timeout: 20000,
        forceNew: true, // Force new connection
        autoConnect: false, // Don't auto-connect, we'll do it manually
        reconnection: true, // Enable automatic reconnection
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000,
        reconnectionAttempts: 5,
        upgrade: true, // Allow upgrade from polling to websocket
      });

      this.setupEventHandlers();

      // Connect manually after setting up handlers
      this.socket.connect();

      console.log("✅ SocketManager: Connection initiated");
    } catch (error) {
      console.error("❌ SocketManager: Failed to initiate connection:", error);
      // Don't throw error, just log it and continue without socket
      console.log("⚠️ Continuing without real-time features...");
    }
  }

  private setupEventHandlers(): void {
    if (!this.socket) return;

    // Connection events
    this.socket.on("connect", () => {
      console.log("✅ Socket connected");
      this.reconnectAttempts = 0;
    });

    this.socket.on("disconnect", (reason) => {
      // Don't log transport errors as disconnects (they're expected during connection attempts)
      if (reason === "transport error" || reason === "transport close") {
        console.log("🔄 Transport disconnected, Socket.IO will retry...");
        return; // Socket.IO will handle reconnection automatically
      }
      console.log("❌ Socket disconnected:", reason);
      this.handleReconnect();
    });

    this.socket.on("connect_error", (error: any) => {
      // Check if it's a transport error (WebSocket failure - Socket.IO will auto-fallback to polling)
      const isTransportError =
        error?.message?.includes("websocket error") ||
        error?.message?.includes("transport error") ||
        error?.type === "TransportError" ||
        (error as any)?.type === "TransportError";

      if (isTransportError) {
        // Transport errors are expected - Socket.IO will automatically fallback to polling
        // Don't log as error, just as debug info
        console.log(
          "🔄 WebSocket transport failed, Socket.IO will fallback to polling..."
        );
        return; // Let Socket.IO handle the fallback automatically
      }

      // Check if it's an authentication error
      const isAuthError =
        error.message?.includes("Authentication failed") ||
        error.message?.includes("Unauthorized") ||
        error.message?.includes("Invalid token") ||
        error.message?.includes("Token expired") ||
        error.message?.includes("Forbidden") ||
        error.message?.includes("401") ||
        error.message?.includes("403") ||
        error?.code === "UNAUTHORIZED" ||
        error?.code === "FORBIDDEN";

      if (isAuthError) {
        console.log("🔐 Authentication required - please log in to connect");
        console.log("💡 App will continue without real-time features");
        this.reconnectAttempts = this.maxReconnectAttempts;
        this.socket?.disconnect();
        this.socket = null;
        return;
      }

      // Log other connection errors (non-authentication, non-transport)
      console.warn("⚠️ Socket connection error:", error?.message || "Unknown error");

      // Don't reconnect on network errors that are likely permanent
      if (
        error?.message?.includes("Network Error") ||
        error?.message?.includes("timeout") ||
        error?.message?.includes("ECONNREFUSED") ||
        (error as any)?.code === "NETWORK_ERROR"
      ) {
        console.log(
          "🌐 Network error detected, stopping reconnection attempts"
        );
        console.log("⚠️ App will continue without real-time features");
        this.reconnectAttempts = this.maxReconnectAttempts;
        this.socket?.disconnect();
        this.socket = null;
        return;
      }

      // For other errors, attempt reconnection
      this.handleReconnect();
    });

    // Real-time content events
    this.socket.on("content-reaction", (data) => {
      console.log("Real-time like received:", data);
      this.handleContentReaction(data);
    });

    // Contract like corroboration events
    this.socket.on("like-updated", (data: any) => {
      void this.handleLikeUpdate(data);
    });

    this.socket.on("content-like-update", (data: any) => {
      void this.handleLikeUpdate(data);
    });

    this.socket.on("content-comment", (data) => {
      console.log("Real-time comment received:", data);
      this.handleContentComment(data);
    });

    this.socket.on("count-update", (data) => {
      console.log("Real-time count update:", data);
      this.handleCountUpdate(data);
    });

    this.socket.on("viewer-count-update", (data) => {
      console.log("Real-time viewer count:", data);
      this.handleViewerCountUpdate(data);
    });

    // New like update events from unified content interactions service
    // - Global broadcast: "content-like-update"
    // - Room-scoped: "like-updated" to room content:<normalizedContentType>:<contentId>
    //
    // Both carry an authoritative likeCount for the content item.

    // New production-grade view updates
    this.socket.on("view-updated", (data: any) => {
      try {
        console.log("Real-time view updated:", data);
        const { useInteractionStore } = require("../store/useInteractionStore");
        const store = useInteractionStore.getState();
        if (data?.contentId && typeof data?.viewCount === "number") {
          store.mutateStats(data.contentId, (_s: any) => ({
            views: Number(data.viewCount) || 0,
          }));
        }
      } catch (e) {
        console.error("Error applying view-updated socket event:", e);
      }
    });

    // Notifications
    this.socket.on("new-like-notification", (data: any) => {
      console.log("New like notification:", data);
      this.handleLikeNotification(data);
    });

    this.socket.on("new-comment-notification", (data: any) => {
      console.log("New comment notification:", data);
      this.handleCommentNotification(data);
    });

    // Error handling - suppress expected errors that are handled by HTTP fallback
    this.socket.on("error", (error: any) => {
      const errorMessage = error?.message || String(error);
      
      // Suppress expected errors that are already handled gracefully:
      // - 404 errors (content not found) are handled by HTTP API fallback
      // - These don't need to be logged as errors since the app handles them
      if (
        errorMessage.includes("Failed to add reaction") ||
        errorMessage.includes("Failed tto add reaction") || // backend typo variant
        errorMessage.includes("404") ||
        errorMessage.includes("Content not found")
      ) {
        // Only log as warning in development, suppress in production
        if (__DEV__) {
          console.warn("⚠️ Socket reaction error (handled by fallback):", errorMessage);
        }
        return;
      }
      
      // Log unexpected errors
      console.error("Socket error:", errorMessage);
    });
    
    // Handle reaction-specific errors (if backend sends them)
    this.socket.on("reaction-error", (error: any) => {
      const errorMessage = error?.message || String(error);
      
      // Suppress expected errors - HTTP API will handle persistence
      if (
        errorMessage.includes("Failed to add reaction") ||
        errorMessage.includes("Failed tto add reaction") ||
        errorMessage.includes("404") ||
        errorMessage.includes("Content not found") ||
        errorMessage.includes("not found")
      ) {
        if (__DEV__) {
          console.warn("⚠️ Socket reaction error (handled by HTTP fallback):", errorMessage);
        }
        return;
      }
      
      // Log unexpected reaction errors
      console.error("Reaction error:", errorMessage);
    });
  }

  private handleReconnect(): void {
    if (this.reconnectAttempts < this.maxReconnectAttempts) {
      this.reconnectAttempts++;
      const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);

      setTimeout(() => {
        console.log(
          `🔄 Attempting to reconnect (${this.reconnectAttempts}/${this.maxReconnectAttempts})`
        );
        this.connect();
      }, delay);
    }
  }

  // Content room management
  joinContentRoom(contentId: string, contentType: string): void {
    if (this.socket) {
      this.socket.emit("join-content", { contentId, contentType });
      console.log(`📺 Joined content room: ${contentType}:${contentId}`);
    }
  }

  leaveContentRoom(contentId: string, contentType: string): void {
    if (this.socket) {
      this.socket.emit("leave-content", { contentId, contentType });
      console.log(`📺 Left content room: ${contentType}:${contentId}`);
    }
  }

  // Sockets are for live corroboration only — likes are written via HTTP PUT/DELETE.
  sendLike(_contentId: string, _contentType: string): void {
    if (__DEV__) {
      console.warn(
        "⚠️ SocketManager.sendLike ignored: likes must be written via HTTP PUT/DELETE"
      );
    }
  }

  sendComment(
    contentId: string,
    contentType: string,
    comment: string,
    parentCommentId?: string
  ): void {
    if (this.socket) {
      this.socket.emit("content-comment", {
        contentId,
        contentType,
        content: comment,
        parentCommentId,
      });
      console.log(`💬 Sent comment: ${contentType}:${contentId}`);
    }
  }

  // Event handlers (to be implemented by components)
  private static async getCurrentUserId(): Promise<string | null> {
    try {
      const raw = await AsyncStorage.getItem("user");
      if (!raw) return null;
      const user = JSON.parse(raw);
      const id = user?._id || user?.id || user?.userId;
      return id ? String(id) : null;
    } catch {
      return null;
    }
  }

  private static async applyLikeToStore(data: any): Promise<void> {
    try {
      if (!data?.contentId) return;
      const { useInteractionStore } = require("../store/useInteractionStore");
      const store = useInteractionStore.getState();
      const currentUserId = await SocketManager.getCurrentUserId();
      store.applySocketLikeUpdate(data, currentUserId);
    } catch (error) {
      console.error("Error applying like-update socket event:", error);
    }
  }

  public async handleLikeUpdate(data: any): Promise<void> {
    await SocketManager.applyLikeToStore(data);

    // Notify component-level override (e.g. cards with local state)
    if (this.handleContentReaction !== SocketManager.prototype.handleContentReaction) {
      try {
        this.handleContentReaction(data);
      } catch {}
    }
  }

  public handleContentReaction(data: any): void {
    // Update interaction store with real-time data (corroboration only, never a write path)
    try {
      if (!data?.contentId) return;

      const hasCount =
        typeof data.likeCount === "number" ||
        typeof data.totalLikes === "number";

      if (hasCount) {
        void SocketManager.applyLikeToStore({
          contentId: data.contentId,
          likeCount: data.likeCount ?? data.totalLikes,
          liked: data.liked,
          userLiked: data.userLiked,
          userId: data.userId,
        });
      } else if (data.actionType === "like") {
        const { useInteractionStore } = require("../store/useInteractionStore");
        useInteractionStore.getState().refreshContentStats(data.contentId);
      }
    } catch (error) {
      console.error("Error updating store from socket:", error);
    }
  }

  public handleContentComment(data: any): void {
    // Update interaction store with real-time comment data
    try {
      const { useInteractionStore } = require("../store/useInteractionStore");
      const store = useInteractionStore.getState();

      if (data.contentId) {
        // Refresh comments and stats for this content
        store.loadComments(data.contentId);
        store.refreshContentStats(data.contentId);
      }
    } catch (error) {
      console.error("Error updating store from socket comment:", error);
    }
  }

  public handleCountUpdate(data: any): void {
    // Update interaction store with real-time count updates
    try {
      const { useInteractionStore } = require("../store/useInteractionStore");
      const store = useInteractionStore.getState();

      if (data.contentId) {
        // Refresh all stats for this content
        store.refreshContentStats(data.contentId);
      }
    } catch (error) {
      console.error("Error updating store from socket count update:", error);
    }
  }

  public handleViewerCountUpdate(data: any): void {
    // Override in component
  }

  public handleLikeNotification(data: any): void {
    console.log("Handling like notification:", data);

    // Create notification using NotificationService
    const notificationService = NotificationService.getInstance();
    const notification = notificationService.createNotificationFromSocketData(
      data,
      "like"
    );
    notificationService.addNotification(notification);

    // Call custom handler if set
    (this as any).customHandlers?.onLikeNotification?.(data);
  }

  public handleCommentNotification(data: any): void {
    console.log("Handling comment notification:", data);

    // Create notification using NotificationService
    const notificationService = NotificationService.getInstance();
    const notification = notificationService.createNotificationFromSocketData(
      data,
      "comment"
    );
    notificationService.addNotification(notification);

    // Call custom handler if set
    (this as any).customHandlers?.onCommentNotification?.(data);
  }

  // Public methods for components to override
  setEventHandlers(handlers: {
    onContentReaction?: (data: any) => void;
    onContentComment?: (data: any) => void;
    onCountUpdate?: (data: any) => void;
    onViewerCountUpdate?: (data: any) => void;
    onLikeNotification?: (data: any) => void;
    onCommentNotification?: (data: any) => void;
  }): void {
    if (handlers.onContentReaction) {
      this.handleContentReaction = handlers.onContentReaction;
    }
    if (handlers.onContentComment) {
      this.handleContentComment = handlers.onContentComment;
    }
    if (handlers.onCountUpdate) {
      this.handleCountUpdate = handlers.onCountUpdate;
    }
    if (handlers.onViewerCountUpdate) {
      this.handleViewerCountUpdate = handlers.onViewerCountUpdate;
    }
    if (handlers.onLikeNotification) {
      this.handleLikeNotification = handlers.onLikeNotification;
    }
    if (handlers.onCommentNotification) {
      this.handleCommentNotification = handlers.onCommentNotification;
    }
  }

  disconnect(): void {
    SocketManager.activeInstances.delete(this);
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
      console.log("🔌 Disconnected from real-time server");
    }
  }

  isConnected(): boolean {
    return this.socket?.connected || false;
  }

  // Method to refresh authentication token
  async refreshAuthToken(newToken: string): Promise<void> {
    if (!newToken || newToken.trim() === "") {
      console.warn("⚠️ SocketManager: Invalid new token provided");
      return;
    }

    // Validate token format
    if (!TokenUtils.isValidJWTFormat(newToken)) {
      console.warn("⚠️ SocketManager: Invalid token format");
      return;
    }

    this.authToken = newToken;

    // If socket exists, disconnect and reconnect with new token
    if (this.socket) {
      console.log("🔄 SocketManager: Refreshing connection with new token");
      this.socket.disconnect();
      this.socket = null;
      this.reconnectAttempts = 0;
      await this.connect();
    }
  }

  // Method to validate current token
  async validateToken(): Promise<boolean> {
    try {
      if (!this.authToken || this.authToken.trim() === "") {
        return false;
      }

      // Test token with a simple API call
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(`${this.serverUrl}/api/auth/validate`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.authToken}`,
          "Content-Type": "application/json",
        },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      return response.ok;
    } catch (error) {
      console.error("❌ Token validation failed:", error);
      return false;
    }
  }
}

export default SocketManager;
