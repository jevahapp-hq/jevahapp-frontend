/**
 * The Create (+) button belongs on the four main nav pages
 * (Home, Community, Library, and Bible — including the E-books chip)
 * and on Reels. Readers and any other route hide it.
 */

const MAIN_NAV_PATHS = [
  "/categories/homescreen",
  "/screens/communityscreen",
  "/screens/library/libraryscreen",
  "/screens/biblescreen",
  "/reels/reelsviewscroll",
];

function normalizePath(path: string): string {
  return (path || "").toLowerCase().split("?")[0].replace(/\/+$/, "");
}

export function isMainNavPath(path: string): boolean {
  const value = normalizePath(path);
  return MAIN_NAV_PATHS.some((main) => value === main);
}

export function isEbookReaderPath(path: string): boolean {
  const value = normalizePath(path);
  return (
    value.includes("/reader/pdfviewer") ||
    value.includes("/reader/ebookreadaloud") ||
    value.includes("viewebook")
  );
}
