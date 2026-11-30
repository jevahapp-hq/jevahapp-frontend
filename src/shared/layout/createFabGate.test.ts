import assert from "node:assert/strict";
import { test } from "node:test";
import { isEbookReaderPath, isMainNavPath } from "./createFabGate";

test("the create button stays on the main nav pages, reels, and e-books", () => {
  assert.equal(isMainNavPath("/categories/HomeScreen"), true);
  assert.equal(isMainNavPath("/screens/CommunityScreen"), true);
  assert.equal(isMainNavPath("/screens/library/LibraryScreen"), true);
  assert.equal(isMainNavPath("/screens/BibleScreen"), true);
  assert.equal(isMainNavPath("/reels/Reelsviewscroll"), true);
});

test("the create button stays off pages that are not a main nav page", () => {
  assert.equal(isMainNavPath("/reader/PdfViewer"), false);
  assert.equal(isMainNavPath("/categories/upload"), false);
  assert.equal(isMainNavPath("/screens/Forum/ForumScreen"), false);
  assert.equal(isMainNavPath("/screens/AccountScreen"), false);
  assert.equal(isMainNavPath("/categories/ViewContent/ViewEbook"), false);
});

test("reader routes are ebook pages", () => {
  assert.equal(isEbookReaderPath("/reader/PdfViewer"), true);
  assert.equal(isEbookReaderPath("/reader/EbookReadAloud"), true);
  assert.equal(isEbookReaderPath("/categories/ViewContent/ViewEbook"), true);
  assert.equal(isEbookReaderPath("/categories/HomeScreen"), false);
});
