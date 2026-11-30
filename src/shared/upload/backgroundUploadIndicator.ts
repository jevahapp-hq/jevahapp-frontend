/**
 * Circular upload progress in the home header after the user leaves
 * the upload screen. Hidden once the post finishes.
 */
type Snapshot = { pending: boolean; progress: number; success: boolean };

const EMPTY: Snapshot = { pending: false, progress: 0, success: false };

let pending = 0;
let progress = 0;
let success = false;
let snapshot: Snapshot = EMPTY;
const listeners = new Set<() => void>();

function publish() {
  snapshot = {
    pending: pending > 0,
    progress: pending > 0 ? progress : 0,
    success,
  };
  listeners.forEach((listener) => listener());
}

export function beginBackgroundUpload(): void {
  pending += 1;
  if (pending === 1) progress = 0;
  publish();
}

export function setBackgroundUploadProgress(value: number): void {
  if (pending <= 0) return;
  const next = Math.max(progress, Math.min(100, Math.round(value) || 0));
  if (next === progress) return;
  progress = next;
  publish();
}

export function endBackgroundUpload(ok = false): void {
  pending = Math.max(0, pending - 1);
  if (pending === 0) progress = 0;
  if (ok) success = true;
  publish();
}

export function dismissUploadSuccessNotice(): void {
  if (!success) return;
  success = false;
  publish();
}

export function getBackgroundUploadProgress(): number {
  return progress;
}

export function getBackgroundUploadSnapshot(): Snapshot {
  return snapshot;
}

export function subscribeBackgroundUpload(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
