export type BlockMark = {
  blockIndex: number;
  startMs: number;
};

/** Map spoken-word start times onto paragraph blocks. */
export function blockMarks(
  blocks: string[],
  words: { startMs: number }[]
): BlockMark[] {
  const counts = blocks.map(
    (block) => block.split(/\s+/).filter(Boolean).length
  );
  const marks: BlockMark[] = [];
  let cursor = 0;
  for (let index = 0; index < counts.length; index += 1) {
    const word = words[cursor] || words[words.length - 1];
    marks.push({ blockIndex: index, startMs: word?.startMs ?? 0 });
    cursor += counts[index];
  }
  return marks;
}

export function blockIndexAtTime(
  marks: BlockMark[],
  positionMs: number
): number | null {
  if (marks.length === 0) return null;
  let index = marks[0].blockIndex;
  for (const mark of marks) {
    if (mark.startMs <= positionMs) index = mark.blockIndex;
    else break;
  }
  return index;
}

export function blockStartMs(marks: BlockMark[], blockIndex: number): number {
  return marks.find((mark) => mark.blockIndex === blockIndex)?.startMs ?? 0;
}

export type PageChunk = {
  blocks: string[];
  blockOffset: number;
};

/**
 * The opening piece stays short so the narrator can return audio quickly.
 * Later pieces are longer and are recorded while that opening is playing.
 */
export const PLAYBACK_CHUNK_CHARS = 1000;
export const FIRST_PLAYBACK_CHUNK_CHARS = 240;

export function pageChunks(
  blocks: string[],
  maxChars = PLAYBACK_CHUNK_CHARS,
  firstMaxChars = FIRST_PLAYBACK_CHUNK_CHARS
): PageChunk[] {
  const chunks: PageChunk[] = [];
  let current: string[] = [];
  let length = 0;
  let start = 0;
  blocks.forEach((block, index) => {
    const size = block.length + 1;
    const limit = chunks.length === 0 ? Math.min(firstMaxChars, maxChars) : maxChars;
    if (length + size > limit && current.length > 0) {
      chunks.push({ blocks: current, blockOffset: start });
      start = index;
      current = [];
      length = 0;
    }
    current.push(block);
    length += size;
  });
  if (current.length > 0) chunks.push({ blocks: current, blockOffset: start });
  return chunks;
}
