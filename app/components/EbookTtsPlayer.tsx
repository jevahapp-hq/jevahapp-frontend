import { Ionicons } from "@expo/vector-icons";
import Slider from "@react-native-community/slider";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View, type ScrollViewInstance } from "react-native";
import {
  EbookTtsVoicePreset,
  generateEbookTts,
  getEbookTts,
} from "../services/ebookTtsApi";
import { useGlobalAudioPlayerStore } from "@/store/useGlobalAudioPlayerStore";
import {
  useAudioDurationForTrack,
  useAudioPositionForTrack,
} from "@/store/audioPlayer/audioProgressStore";
import { playOrToggleTrack } from "../../src/shared/audio/playOrToggleTrack";

type Props = {
  ebookId: string;
  title?: string;
  autoGenerate?: boolean; // when audio missing
};

type TtsSegment = {
  id: string;
  kind?: "sentence" | "paragraph" | string;
  startMs: number;
  endMs?: number;
  text: string;
};

// PHASE 2: ebook to audio conversion is disabled
const EBOOK_TTS_GENERATION_ENABLED: boolean = false;

export default function EbookTtsPlayer({
  ebookId,
  title = "Listen",
  autoGenerate = true,
}: Props) {
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [voicePreset, setVoicePreset] = useState<EbookTtsVoicePreset>("female");
  const [speed, setSpeed] = useState(1.0);

  const ttsId = `ebook-tts-${ebookId}`;
  const currentTrackId = useGlobalAudioPlayerStore((s) => s.currentTrack?.id);
  const sessionPlaying = useGlobalAudioPlayerStore((s) => s.isPlaying);
  const isCurrent = currentTrackId === ttsId;
  const isPlaying = isCurrent && sessionPlaying;
  const durationMs = useAudioDurationForTrack(ttsId);
  const positionMs = useAudioPositionForTrack(ttsId);

  // Text sync highlighting (segments.v1)
  const [segments, setSegments] = useState<TtsSegment[]>([]);
  const [showTextPanel, setShowTextPanel] = useState(false);
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const segmentYRef = useRef<Record<string, number>>({});

  const progressPct = useMemo(() => {
    if (!durationMs) return 0;
    return Math.min(100, Math.max(0, (positionMs / durationMs) * 100));
  }, [positionMs, durationMs]);

  const loadOrGenerate = async () => {
    if (!ebookId) return;
    setError(null);
    setIsLoading(true);
    try {
      const existing = await getEbookTts(ebookId, { includeTimings: true });
      const existingUrl = existing?.data?.audioUrl;
      const existingSegments = (existing as any)?.data?.timings?.segments as
        | TtsSegment[]
        | undefined;
      if (Array.isArray(existingSegments) && existingSegments.length > 0) {
        setSegments(existingSegments);
      } else {
        setSegments([]);
      }
      if (existingUrl) {
        setAudioUrl(existingUrl);
        return;
      }
      // PHASE 2: Commented out - ebook to audio conversion functionality
      // If not generated yet (common response: success=false + canGenerate=true),
      // auto-generate immediately when enabled.
      // if (autoGenerate && existing?.data?.canGenerate !== false) {
      if (EBOOK_TTS_GENERATION_ENABLED) {
        setIsGenerating(true);
        const created = await generateEbookTts(ebookId, {
          voice: voicePreset,
          speed,
        });
        const createdUrl = created?.data?.audioUrl;
        const createdSegments = (created as any)?.data?.timings?.segments as
          | TtsSegment[]
          | undefined;
        if (Array.isArray(createdSegments) && createdSegments.length > 0) {
          setSegments(createdSegments);
        }
        if (createdUrl) {
          setAudioUrl(createdUrl);
          return;
        }
        // If backend runs async, it may return 202 w/o audioUrl; user can tap refresh.
        setError(
          created?.message ||
            "Audio is being prepared. Please wait a moment and tap refresh."
        );
      } else {
        // PHASE 2: Updated message - ebook to audio conversion is disabled
        setError(existing?.message || "Audio conversion for ebooks is not available yet. This feature is coming in Phase 2.");
      }
    } catch (e: any) {
      setError(e?.message || "Failed to load audio.");
    } finally {
      setIsLoading(false);
      setIsGenerating(false);
    }
  };

  // initial load
  useEffect(() => {
    loadOrGenerate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ebookId]);

  useEffect(() => {
    return () => {
      const store = useGlobalAudioPlayerStore.getState();
      if (store.currentTrack?.id === ttsId) {
        void store.clear();
      }
    };
  }, [ttsId]);

  const togglePlay = async () => {
    try {
      setError(null);
      if (!audioUrl) throw new Error("No audio URL");
      await playOrToggleTrack({
        id: ttsId,
        title,
        artist: "Ebook",
        audioUrl,
        thumbnailUrl: "",
        duration: 0,
        source: "ebook",
      });
      if (speed !== 1) {
        await useGlobalAudioPlayerStore.getState().setRate(speed);
      }
    } catch (e: any) {
      setError(e?.message || "Playback error");
    }
  };

  const stop = async () => {
    const store = useGlobalAudioPlayerStore.getState();
    if (store.currentTrack?.id !== ttsId) return;
    await store.stop();
  };

  const seekToPct = async (pct: number) => {
    const store = useGlobalAudioPlayerStore.getState();
    if (store.currentTrack?.id !== ttsId || !durationMs) return;
    await store.seekToProgress(Math.max(0, Math.min(1, pct / 100)));
  };

  const seekToMs = async (ms: number) => {
    try {
      const store = useGlobalAudioPlayerStore.getState();
      if (store.currentTrack?.id !== ttsId) {
        await togglePlay();
      }
      await useGlobalAudioPlayerStore.getState().seek(Math.max(0, ms));
      const next = useGlobalAudioPlayerStore.getState();
      if (!next.isPlaying) await next.play();
    } catch (e: any) {
      setError(e?.message || "Seek failed");
    }
  };

  const applySpeed = async (next: number) => {
    setSpeed(next);
    const store = useGlobalAudioPlayerStore.getState();
    if (store.currentTrack?.id === ttsId) {
      await store.setRate(next);
    }
  };

  const regenerate = async () => {
    setAudioUrl(null);
    const store = useGlobalAudioPlayerStore.getState();
    if (store.currentTrack?.id === ttsId) {
      await store.clear();
    }
    await loadOrGenerate();
  };

  const canPlay = !!audioUrl && !isLoading && !isGenerating;

  const currentSegmentId = useMemo(() => {
    if (!segments.length) return null;
    const seg = segments.find(
      (s) => positionMs >= s.startMs && positionMs < (s.endMs ?? Number.MAX_SAFE_INTEGER)
    );
    return seg?.id || null;
  }, [segments, positionMs]);

  const currentSegmentText = useMemo(() => {
    if (!currentSegmentId) return null;
    const seg = segments.find((s) => s.id === currentSegmentId);
    return seg?.text || null;
  }, [currentSegmentId, segments]);

  // Auto-scroll the text panel as audio progresses
  useEffect(() => {
    if (!showTextPanel) return;
    if (!segments.length) return;
    if (!currentSegmentId) return;
    const y = segmentYRef.current[currentSegmentId];
    if (typeof y === "number") {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 40), animated: true });
    }
  }, [currentSegmentId, showTextPanel, segments]);

  return (
    <View
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: "#FFFFFF",
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.1,
        shadowRadius: 8,
        elevation: 8,
        padding: 14,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            backgroundColor: "rgba(223, 147, 14, 0.15)",
            alignItems: "center",
            justifyContent: "center",
            marginRight: 12,
          }}
        >
          <Ionicons name="headset-outline" size={20} color="#DF930E" />
        </View>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontFamily: "PlusJakartaSans-SemiBold",
              fontSize: 14,
              color: "#1D2939",
            }}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text
            style={{
              marginTop: 2,
              fontFamily: "PlusJakartaSans-Regular",
              fontSize: 12,
              color: "#667085",
            }}
            numberOfLines={2}
          >
            {isGenerating
              ? "Generating narration…"
              : isLoading
              ? "Loading audio…"
              : audioUrl
              ? currentSegmentText
                ? `Now reading: ${currentSegmentText}`
                : "Ready to play"
              : "Tap generate to create audio"}
          </Text>
        </View>

        <TouchableOpacity
          onPress={loadOrGenerate}
          disabled={isLoading || isGenerating}
          style={{ padding: 8, marginRight: 4, opacity: isLoading ? 0.5 : 1 }}
        >
          <Ionicons name="refresh" size={20} color="#667085" />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setShowTextPanel((v) => !v)}
          style={{ padding: 8, marginRight: 2, opacity: segments.length ? 1 : 0.5 }}
          disabled={!segments.length}
        >
          <Ionicons name="document-text-outline" size={20} color="#667085" />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={togglePlay}
          disabled={!canPlay}
          style={{ padding: 6, opacity: canPlay ? 1 : 0.4 }}
        >
          {isLoading || isGenerating ? (
            <ActivityIndicator size="small" color="#DF930E" />
          ) : (
            <Ionicons
              name={isPlaying ? "pause-circle" : "play-circle"}
              size={36}
              color="#DF930E"
            />
          )}
        </TouchableOpacity>
      </View>

      {/* Progress */}
      <View style={{ marginTop: 10 }}>
        <Slider
          value={progressPct}
          onSlidingComplete={seekToPct}
          minimumValue={0}
          maximumValue={100}
          step={1}
          minimumTrackTintColor="#DF930E"
          maximumTrackTintColor="#E5E7EB"
          thumbTintColor="#DF930E"
          disabled={!canPlay || !durationMs}
        />
      </View>

      {/* Text Sync Panel (segments) */}
      {showTextPanel && (
        <View
          style={{
            marginTop: 8,
            borderWidth: 1,
            borderColor: "rgba(229, 231, 235, 1)",
            borderRadius: 14,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              paddingHorizontal: 12,
              paddingVertical: 10,
              backgroundColor: "rgba(223, 147, 14, 0.06)",
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={{ fontFamily: "PlusJakartaSans-Medium", color: "#8C5A00", fontSize: 12 }}>
              Synced text (tap a line to jump)
            </Text>
            <Text style={{ fontFamily: "PlusJakartaSans-Regular", color: "#8C5A00", fontSize: 12 }}>
              {segments.length} segments
            </Text>
          </View>
          <ScrollView
            ref={(r) => {
              scrollRef.current = r;
            }}
            style={{ maxHeight: 220 }}
            contentContainerStyle={{ padding: 12 }}
            showsVerticalScrollIndicator={false}
          >
            {segments.map((seg) => {
              const active = seg.id === currentSegmentId;
              return (
                <TouchableOpacity
                  key={seg.id}
                  onPress={() => seekToMs(seg.startMs)}
                  activeOpacity={0.8}
                  style={{
                    paddingVertical: 10,
                    paddingHorizontal: 10,
                    borderRadius: 12,
                    marginBottom: 8,
                    backgroundColor: active ? "rgba(223, 147, 14, 0.15)" : "rgba(17, 24, 39, 0.03)",
                    borderWidth: 1,
                    borderColor: active ? "rgba(223, 147, 14, 0.3)" : "rgba(229, 231, 235, 1)",
                  }}
                  onLayout={(e) => {
                    segmentYRef.current[seg.id] = e.nativeEvent.layout.y;
                  }}
                >
                  <Text
                    style={{
                      fontFamily: active ? "PlusJakartaSans-Medium" : "PlusJakartaSans-Regular",
                      color: active ? "#4B2C00" : "#344054",
                      fontSize: 13,
                      lineHeight: 18,
                    }}
                  >
                    {seg.text}
                  </Text>
                </TouchableOpacity>
              );
            })}

            {!segments.length && (
              <Text style={{ fontFamily: "PlusJakartaSans-Regular", color: "#667085", fontSize: 12 }}>
                No timings returned by backend yet. Audio playback will still work, but highlighting requires backend
                `timings.segments`.
              </Text>
            )}
          </ScrollView>
        </View>
      )}

      {/* Controls row */}
      <View
        style={{
          marginTop: 6,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <TouchableOpacity
          onPress={stop}
          disabled={!canPlay}
          style={{ paddingVertical: 6, paddingHorizontal: 10, opacity: canPlay ? 1 : 0.4 }}
        >
          <Text style={{ fontFamily: "PlusJakartaSans-Medium", color: "#667085" }}>
            Stop
          </Text>
        </TouchableOpacity>

        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ fontFamily: "PlusJakartaSans-Regular", color: "#667085", marginRight: 8 }}>
            Speed
          </Text>
          {[0.8, 1.0, 1.2].map((v) => (
            <TouchableOpacity
              key={v}
              onPress={() => applySpeed(v)}
              style={{
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 999,
                marginLeft: 6,
                backgroundColor:
                  Math.abs(speed - v) < 0.01
                    ? "rgba(223, 147, 14, 0.15)"
                    : "rgba(17, 24, 39, 0.04)",
              }}
            >
              <Text
                style={{
                  fontFamily: "PlusJakartaSans-Medium",
                  color: Math.abs(speed - v) < 0.01 ? "#DF930E" : "#667085",
                }}
              >
                {v}x
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <TouchableOpacity
            onPress={() =>
              setVoicePreset((p) => (p === "female" ? "male" : "female"))
            }
            style={{
              paddingVertical: 6,
              paddingHorizontal: 10,
              borderRadius: 999,
              backgroundColor: "rgba(17, 24, 39, 0.04)",
              marginRight: 6,
            }}
          >
            <Text style={{ fontFamily: "PlusJakartaSans-Medium", color: "#667085" }}>
              Voice: {voicePreset}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={regenerate}
            disabled={isLoading || isGenerating}
            style={{
              paddingVertical: 6,
              paddingHorizontal: 10,
              borderRadius: 999,
              backgroundColor: "rgba(223, 147, 14, 0.12)",
              opacity: isLoading || isGenerating ? 0.5 : 1,
            }}
          >
            <Text style={{ fontFamily: "PlusJakartaSans-Medium", color: "#DF930E" }}>
              Generate
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {error && (
        <View
          style={{
            marginTop: 10,
            padding: 10,
            borderRadius: 12,
            backgroundColor: "rgba(255, 193, 7, 0.12)",
            borderWidth: 1,
            borderColor: "rgba(223, 147, 14, 0.25)",
          }}
        >
          <Text style={{ fontFamily: "PlusJakartaSans-Regular", color: "#8C5A00", fontSize: 12 }}>
            {error}
          </Text>
        </View>
      )}
    </View>
  );
}


