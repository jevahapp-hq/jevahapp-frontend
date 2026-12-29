import { useEffect } from "react";

let pendingIds = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function flushPending() {
  flushTimer = null;
  const ids = Array.from(pendingIds);
  pendingIds = new Set();
  if (ids.length === 0) return;

  try {
    const { useInteractionStore } = require("../../../app/store/useInteractionStore");
    useInteractionStore
      .getState()
      .loadBatchContentStats(ids, "media")
      .catch(() => {});
  } catch {}
}

export function useHydrateContentStats(contentId?: string, contentType: string = "media") {
  useEffect(() => {
    if (!contentId) return;

    try {
      const { useInteractionStore } = require("../../../app/store/useInteractionStore");
      const store = useInteractionStore.getState();
      const contentIdStr = String(contentId);

      // Stats already seeded/corroborated or an interaction is in flight
      if (store.contentStats[contentIdStr]) return;
      if (
        store.loadingInteraction[`${contentIdStr}_like`] === true ||
        store.loadingInteraction[`${contentIdStr}_save`] === true
      ) {
        return;
      }

      // Batch concurrent card hydration into one batch-metadata request
      pendingIds.add(contentIdStr);
      if (!flushTimer) {
        flushTimer = setTimeout(flushPending, 50);
      }
    } catch {}
    void contentType;
  }, [contentId, contentType]);
}
