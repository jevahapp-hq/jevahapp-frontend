import assert from "node:assert/strict";
import { test } from "node:test";
import {
  shouldHideMiniPlayerForTrack,
  supportsFullScreenPlayer,
} from "./audioSourcePolicy";

test("keeps the small popup while music is playing", () => {
  assert.equal(shouldHideMiniPlayerForTrack("copyright-free"), false);
  assert.equal(shouldHideMiniPlayerForTrack("feed"), false);
  assert.equal(shouldHideMiniPlayerForTrack("library"), false);
  assert.equal(supportsFullScreenPlayer("copyright-free"), true);
});

test("keeps the mini bar for hymn and ebook lanes", () => {
  assert.equal(shouldHideMiniPlayerForTrack("hymn"), false);
  assert.equal(shouldHideMiniPlayerForTrack("ebook"), false);
});
