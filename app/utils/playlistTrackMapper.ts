import type { PlaylistTrack } from "./playlistAPI";
import type { PlaylistSong } from "@/store/usePlaylistStore";

/**
 * Normalize a backend playlist track into a PlaylistSong.
 * List endpoints often omit or partially populate `content`; fall back to
 * ids / urls on the track itself so songs remain visible after add/reload.
 */
export function mapPlaylistTrackToSong(
  track: PlaylistTrack | Record<string, any> | null | undefined
): PlaylistSong | null {
  if (!track || typeof track !== "object") return null;
  const row: Record<string, any> = track;

  const content =
    row.content && typeof row.content === "object" ? row.content : null;

  const id = String(
    content?._id ||
      content?.id ||
      row.copyrightFreeSongId ||
      row.mediaId ||
      row._id ||
      ""
  ).trim();

  if (!id) return null;

  const audioUrl =
    content?.fileUrl ||
    content?.audioUrl ||
    row.fileUrl ||
    row.audioUrl ||
    "";

  return {
    id,
    title: content?.title || row.title || "Untitled",
    artist: content?.artistName || content?.artist || row.artistName || "Unknown",
    audioUrl,
    thumbnailUrl:
      content?.thumbnailUrl ||
      content?.imageUrl ||
      row.thumbnailUrl ||
      undefined,
    duration: Number(content?.duration ?? row.duration ?? 0) || 0,
    category: content?.contentType || row.contentType || row.category,
    description: content?.description || content?.title || row.title,
    addedAt: row.addedAt || new Date().toISOString(),
    trackType: row.trackType,
    mediaId: row.mediaId,
    copyrightFreeSongId: row.copyrightFreeSongId,
  };
}

export function mapPlaylistTracksToSongs(
  tracks: Array<PlaylistTrack | Record<string, any> | null | undefined> | null | undefined
): PlaylistSong[] {
  if (!Array.isArray(tracks)) return [];
  const songs: PlaylistSong[] = [];
  for (const track of tracks) {
    const song = mapPlaylistTrackToSong(track);
    if (song) songs.push(song);
  }
  return songs;
}
