/**
 * The Bible reading page hides the shell bottom nav and the create (+) button
 * while a chapter is open on the Bible tab. The book list and verse picker
 * keep both. Switching to another tab brings them back.
 */
const listeners = new Set<() => void>();
let chapterOpen = false;
let bibleTabActive = false;

function emit(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // no-op
    }
  });
}

function setFlag(current: boolean, next: boolean, write: (value: boolean) => void): void {
  if (current === next) return;
  write(next);
  emit();
}

export function setBibleReadingNavHidden(next: boolean): void {
  setFlag(chapterOpen, next, (value) => {
    chapterOpen = value;
  });
}

export function setBibleTabActive(next: boolean): void {
  setFlag(bibleTabActive, next, (value) => {
    bibleTabActive = value;
  });
}

export function isBibleReadingNavHidden(): boolean {
  return chapterOpen && bibleTabActive;
}

export function subscribeBibleReadingNav(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
