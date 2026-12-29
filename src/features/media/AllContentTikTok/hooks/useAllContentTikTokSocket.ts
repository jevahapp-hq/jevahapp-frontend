/**
 * useAllContentTikTokSocket
 * Socket.IO initialization for real-time corroboration (likes/comments)
 */
import { useEffect, useRef } from "react";
import SocketManager from "../../../../../app/services/SocketManager";
import TokenUtils from "../../../../../app/utils/tokenUtils";

export function useAllContentTikTokSocket() {
  const managerRef = useRef<SocketManager | null>(null);

  useEffect(() => {
    const initializeSocket = async () => {
      try {
        const authToken = await TokenUtils.getAuthToken();
        if (!authToken || authToken.trim() === "" || !TokenUtils.isValidJWTFormat(authToken)) return;

        const manager = new SocketManager({
          serverUrl: "https://api.jevahapp.com",
          authToken,
        });
        managerRef.current = manager;

        await manager.connect();
      } catch {
        managerRef.current = null;
      }
    };

    initializeSocket();
    return () => {
      if (managerRef.current) {
        managerRef.current.disconnect();
        managerRef.current = null;
      }
    };
  }, []);
}
