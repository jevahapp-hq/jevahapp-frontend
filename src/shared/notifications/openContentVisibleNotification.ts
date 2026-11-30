import type { ImperativeRouter } from "expo-router";
import { getMediaById } from "../../core/api/media/feeds";
import { useReelsStore } from "@/store/useReelsStore";
import {
  contentVisibleLaunchItem,
  referencedNotificationMediaId,
} from "./contentVisibleNotification";

type RouterLike = Pick<ImperativeRouter, "push">;

function isEbook(item: { contentType?: string; mimeType?: string; fileUrl?: string; mediaUrl?: string }): boolean {
  const type = String(item.contentType || "").toLowerCase();
  const mime = String(item.mimeType || "").toLowerCase();
  const url = String(item.fileUrl || item.mediaUrl || "").toLowerCase();
  return (
    type.includes("book") ||
    type.includes("pdf") ||
    type === "ebook" ||
    mime.includes("pdf") ||
    url.includes(".pdf")
  );
}

function launchStub(notification: any, mediaId: string) {
  return (
    contentVisibleLaunchItem(notification) || {
      _id: mediaId,
      title: notification?.metadata?.contentTitle || "Untitled",
      speaker: "",
      timeAgo: "",
      views: 0,
      sheared: 0,
      saved: 0,
      favorite: 0,
      fileUrl: "",
      imageUrl: notification?.metadata?.thumbnailUrl || "",
      speakerAvatar: "",
      contentType: notification?.metadata?.contentType || "videos",
      createdAt: notification?.createdAt || new Date().toISOString(),
    }
  );
}

/**
 * Open the post a notification refers to. Marks are handled by the screen.
 */
export async function openNotificationReferencedMedia(
  notification: any,
  router: RouterLike
): Promise<boolean> {
  const mediaId = referencedNotificationMediaId(notification);
  if (!mediaId) return false;

  let item: any = { ...launchStub(notification, mediaId), _id: mediaId };
  const loaded = await getMediaById(mediaId).catch(() => null);
  const media = loaded?.success ? loaded.data : null;
  const record = media?.media || media?.item || media;
  if (record && typeof record === "object") {
    item = {
      ...item,
      ...record,
      _id: String(record._id || record.id || mediaId),
    };
  }

  const pdfUrl = String(item.pdfUrl || item.fileUrl || item.mediaUrl || "").trim();
  if (isEbook(item) && /^https?:\/\//.test(pdfUrl)) {
    router.push({
      pathname: "/reader/PdfViewer",
      params: {
        url: pdfUrl,
        ebookId: item._id,
        title: String(item.title || "Untitled"),
        desc: String(item.description || ""),
      },
    });
    return true;
  }

  useReelsStore.getState().setVideoList([item]);
  useReelsStore.getState().setCurrentIndex(0);
  router.push({
    pathname: "/reels/Reelsviewscroll",
    params: {
      title: String(item.title || "Untitled"),
      currentIndex: "0",
      source: "notification",
      category: String(item.contentType || "videos"),
      mediaId: item._id,
    },
  });
  return true;
}

/**
 * Open the approved post. Marks are handled by the notification screen.
 */
export async function openContentVisibleNotification(
  notification: any,
  router: RouterLike
): Promise<boolean> {
  return openNotificationReferencedMedia(notification, router);
}
