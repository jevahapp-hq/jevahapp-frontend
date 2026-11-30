import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState } from "react";
import {
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNotification } from "../../context/NotificationContext";
import {
    bibleApiService,
    BibleBook,
    BibleChapter,
    BibleVerse,
} from "../../services/bibleApiService";
import { setLastRead } from "../../services/bibleCache";
import {
  getCachedCatalog,
  getInstalledPacks,
  getSelectedTranslationId,
  resolveTranslationId,
  setSelectedTranslationId,
  type BibleTranslation,
  type BibleTranslationCatalog,
} from "../../services/bibleTranslations";
import BibleBookSelector from "./BibleBookSelector";
import BibleFloatingNav, { BibleFloatingNavRef } from "./BibleFloatingNav";
import BibleReader from "./BibleReader";
import BibleSearch from "./BibleSearch";
import BibleTranslationPicker from "./BibleTranslationPicker";
import BibleVerseSelector from "./BibleVerseSelector";
import BibleFontSheet from "./BibleFontSheet";
import BibleVoiceSheet, { type BibleVoiceChoice } from "./BibleVoiceSheet";
import { useBibleReadingStyle } from "../../utils/bibleReadingStyle";
import { setBibleReadingNavHidden } from "../../../src/shared/layout/bibleReadingNav";

// "books" shows the book list with chapters expanding inline (accordion) -
// there is no separate chapter screen. Tapping a chapter goes to "verses"
// (a list of verses to pick from), then "reader" shows the actual text.
type ViewMode = "books" | "verses" | "reader" | "search";

interface BibleReaderScreenProps {
  onBack?: () => void;
}

export default function BibleReaderScreen({ onBack }: BibleReaderScreenProps) {
  const [viewMode, setViewMode] = useState<ViewMode>("books");

  useEffect(() => {
    setBibleReadingNavHidden(viewMode === "reader");
    return () => setBibleReadingNavHidden(false);
  }, [viewMode]);
  const [selectedBook, setSelectedBook] = useState<BibleBook | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<BibleChapter | null>(
    null
  );
  const [selectedVerseNumber, setSelectedVerseNumber] = useState<
    number | null
  >(null);
  const [preloadedVerses, setPreloadedVerses] = useState<BibleVerse[]>([]);
  const [chapters, setChapters] = useState<BibleChapter[]>([]);
  const [catalog, setCatalog] = useState<BibleTranslationCatalog | null>(
    getCachedCatalog
  );
  const [translationId, setTranslationId] = useState(
    getSelectedTranslationId
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [fontOpen, setFontOpen] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceMenu, setVoiceMenu] = useState<{
    voices: BibleVoiceChoice[];
    selectedId: string;
    onSelect: (id: string) => void;
  } | null>(null);
  const [chromeVisible, setChromeVisible] = useState(true);
  const reading = useBibleReadingStyle();
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [installedIds, setInstalledIds] = useState<string[]>(() =>
    getInstalledPacks().map((p) => p.translationId)
  );
  const [packRevision, setPackRevision] = useState(0);
  const { showNotification } = useNotification();
  const floatingNavRef = useRef<BibleFloatingNavRef>(null);
  const handleVoiceMenu = useCallback(
    (
      menu: {
        voices: BibleVoiceChoice[];
        selectedId: string;
        onSelect: (id: string) => void;
      } | null
    ) => {
      setVoiceMenu(menu);
    },
    []
  );
  const translationKey = `${translationId}:${packRevision}`;

  const persistPlace = (
    bookName: string,
    chapterNumber: number,
    extra?: Partial<BibleBook>
  ) => {
    setLastRead({
      bookName,
      chapterNumber,
      testament: extra?.testament,
      chapterCount: extra?.chapterCount,
      translationId,
    });
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const nextCatalog = await bibleApiService.getTranslations();
      if (cancelled) return;
      setCatalog(nextCatalog);
      setTranslationId(resolveTranslationId(nextCatalog));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load the full chapter list for the current book so the floating
  // prev/next/jump nav (shown while reading) knows the chapter bounds.
  useEffect(() => {
    if (selectedBook) {
      loadChapters();
    }
  }, [selectedBook, translationId, packRevision]);

  const loadChapters = async () => {
    if (!selectedBook) return;

    try {
      const bookChapters = await bibleApiService.getBookChapters(
        selectedBook.name
      );
      setChapters(bookChapters);
    } catch (error) {
      console.error("Failed to load chapters:", error);
      // Generate fallback chapters
      const fallbackChapters: BibleChapter[] = Array.from(
        { length: selectedBook.chapterCount },
        (_, i) => ({
          _id: `${selectedBook.name}-${i + 1}`,
          bookName: selectedBook.name,
          chapterNumber: i + 1,
          verseCount: 0,
        })
      );
      setChapters(fallbackChapters);
    }
  };

  const handleBookSelect = (book: BibleBook) => {
    setSelectedBook(book);
    setSelectedChapter(null);
  };

  // Tapping a chapter number inside the book accordion goes straight to
  // the verse picker for that chapter.
  const handleBookChapterSelect = (book: BibleBook, chapter: BibleChapter) => {
    setSelectedBook(book);
    setSelectedChapter(chapter);
    setSelectedVerseNumber(null);
    setPreloadedVerses([]);
    setViewMode("verses");
  };

  const handleVerseNumberSelect = (verseNumber: number, verses: BibleVerse[]) => {
    setSelectedVerseNumber(verseNumber);
    // Reuse the verses we already fetched for the picker so the reader
    // doesn't have to make a second, redundant network request.
    setPreloadedVerses(verses);
    setViewMode("reader");
    if (selectedBook && selectedChapter) {
      persistPlace(selectedBook.name, selectedChapter.chapterNumber, selectedBook);
    }
  };

  // Used when jumping between chapters while already reading (floating nav
  // picker) - goes straight to the reader rather than the verse picker,
  // matching prev/next chapter navigation behavior.
  const handleChapterJump = (chapter: BibleChapter) => {
    setSelectedChapter(chapter);
    setSelectedVerseNumber(null);
    setPreloadedVerses([]);
    setViewMode("reader");
    if (selectedBook) {
      persistPlace(selectedBook.name, chapter.chapterNumber, selectedBook);
    }
  };

  const handleVerseSelect = (verse: BibleVerse) => {
    // Navigate directly to the verse in the reader (from search results)
    const book = {
      _id: verse._id,
      name: verse.bookName,
      testament: "old" as const,
      chapterCount: 0,
      verseCount: 0,
    };
    const chapter = {
      _id: verse._id,
      bookName: verse.bookName,
      chapterNumber: verse.chapterNumber,
      verseCount: 0,
    };

    setSelectedBook(book);
    setSelectedChapter(chapter);
    setSelectedVerseNumber(verse.verseNumber);
    setPreloadedVerses([]);
    setViewMode("reader");
    persistPlace(verse.bookName, verse.chapterNumber);
  };

  const handleNavigateChapter = async (direction: "prev" | "next") => {
    if (!selectedBook || !selectedChapter) {
      console.log("❌ Cannot navigate: missing book or chapter");
      return;
    }

    const newChapterNumber =
      direction === "prev"
        ? selectedChapter.chapterNumber - 1
        : selectedChapter.chapterNumber + 1;

    console.log(
      `📖 Attempting to navigate ${direction} from chapter ${selectedChapter.chapterNumber} to ${newChapterNumber}`
    );
    console.log(
      `📚 Book: ${selectedBook.name}, Total chapters: ${selectedBook.chapterCount}`
    );

    // Validate chapter number (upper bound only if we know it)
    if (newChapterNumber < 1) {
      console.log("❌ Cannot navigate: chapter number below 1");
      return;
    }
    const effectiveChapterCount = selectedBook.chapterCount || chapters.length || 0;
    if (effectiveChapterCount > 0 && newChapterNumber > effectiveChapterCount) {
      console.log(
        `❌ Cannot navigate: chapter ${newChapterNumber} exceeds book's ${effectiveChapterCount} chapters`
      );
      return;
    }

    // Try to get actual verse count from API
    let verseCount = 0;
    try {
      const chapterInfo = await bibleApiService.getChapter(
        selectedBook.name,
        newChapterNumber
      );
      verseCount =
        (chapterInfo as any).actualVerseCount ||
        (chapterInfo as any).verseCount ||
        0;
      console.log(`✅ Loaded chapter info: ${verseCount} verses`);
    } catch (error) {
      console.error("⚠️ Error loading chapter info:", error);
      // Continue anyway
    }

    const newChapter: BibleChapter = {
      _id: `${selectedBook.name}-${newChapterNumber}`,
      bookName: selectedBook.name,
      chapterNumber: newChapterNumber,
      verseCount: verseCount,
    };

    console.log(
      `✅ Navigating to ${selectedBook.name} ${newChapterNumber} (${verseCount} verses)`
    );
    setSelectedVerseNumber(null);
    setPreloadedVerses([]);
    setSelectedChapter(newChapter);
    persistPlace(selectedBook.name, newChapterNumber, selectedBook);
  };

  const handleTranslationSelect = (id: string) => {
    setSelectedTranslationId(id);
    setTranslationId(id);
    setPickerOpen(false);
    setPreloadedVerses([]);
    if (selectedBook && selectedChapter) {
      setLastRead({
        bookName: selectedBook.name,
        chapterNumber: selectedChapter.chapterNumber,
        testament: selectedBook.testament,
        chapterCount: selectedBook.chapterCount,
        translationId: id,
      });
    }
  };

  const handlePackDownload = async (translation: BibleTranslation) => {
    if (downloadingId) return;
    setDownloadingId(translation.id);
    try {
      const result = await bibleApiService.downloadTranslationPack(translation);
      if (result.ok) {
        setInstalledIds(getInstalledPacks().map((p) => p.translationId));
        setPackRevision((n) => n + 1);
        setPreloadedVerses([]);
        showNotification({
          type: "success",
          title: translation.abbreviation,
          message: "Available offline",
        });
        return;
      }
      if (result.reason === "hash") {
        showNotification({
          type: "error",
          title: translation.abbreviation,
          message: "Download again",
        });
        return;
      }
      if (result.reason === "licensed") {
        showNotification({
          type: "info",
          title: translation.abbreviation,
          message: "This translation stays online",
        });
        return;
      }
      if (result.reason === "too-large") {
        showNotification({
          type: "info",
          title: translation.abbreviation,
          message: "Pack too large for this device",
        });
        return;
      }
      showNotification({
        type: "info",
        title: translation.abbreviation,
        message: "Pack unavailable — reading online",
      });
    } finally {
      setDownloadingId(null);
    }
  };

  const canNavigatePrev = selectedChapter ? selectedChapter.chapterNumber > 1 : false;
  const canNavigateNext = selectedBook && selectedChapter
    ? selectedChapter.chapterNumber < (selectedBook.chapterCount || chapters.length || Number.MAX_SAFE_INTEGER)
    : false;

  const goBack = () => {
    if (viewMode === "reader") {
      setChromeVisible(true);
      setViewMode("verses");
    } else if (viewMode === "verses") {
      setViewMode("books");
    } else if (viewMode === "search") {
      setViewMode("books");
    } else if (onBack) {
      onBack();
    }
  };

  const chromeToggleAt = useRef(0);
  const toggleReadingChrome = () => {
    const now = Date.now();
    if (now - chromeToggleAt.current < 380) return;
    chromeToggleAt.current = now;
    setChromeVisible((visible) => {
      const next = !visible;
      floatingNavRef.current?.setHidden(!next);
      if (!next) {
        setFontOpen(false);
        setVoiceOpen(false);
      }
      return next;
    });
  };

  const renderHeader = () => (
    <View style={styles.header}>
      <TouchableOpacity style={styles.backButton} onPress={goBack}>
        <Ionicons name="arrow-back" size={24} color="#256E63" />
      </TouchableOpacity>

      <View style={styles.headerTitleContainer}>
        <Text style={styles.headerTitle}>
          {viewMode === "books" && "Select Book"}
          {viewMode === "verses" &&
            `${selectedBook?.name} ${selectedChapter?.chapterNumber}`}
          {viewMode === "reader" &&
            `${selectedBook?.name} ${selectedChapter?.chapterNumber}`}
          {viewMode === "search" && "Search Bible"}
        </Text>
        {viewMode === "reader" && selectedChapter && (
          <Text style={styles.headerSubtitle}>
            Chapter {selectedChapter.chapterNumber}
          </Text>
        )}
      </View>

      <View style={styles.headerActions}>
        {viewMode === "reader" && voiceMenu ? (
          <TouchableOpacity
            style={styles.textStyleButton}
            onPress={() => {
              setFontOpen(false);
              setVoiceOpen(true);
            }}
            accessibilityLabel="Choose narrator"
          >
            <Ionicons name="mic-outline" size={18} color="#1F2937" />
          </TouchableOpacity>
        ) : null}
        {viewMode === "reader" ? (
          <TouchableOpacity
            style={styles.textStyleButton}
            onPress={() => {
              setVoiceOpen(false);
              setFontOpen(true);
            }}
            accessibilityLabel="Text style"
          >
            <Text style={[styles.textStyleLabel, { fontFamily: reading.fontFamily }]}>
              Aa
            </Text>
          </TouchableOpacity>
        ) : null}
        {catalog?.translations?.length ? (
          <TouchableOpacity
            style={styles.translationChip}
            onPress={() => setPickerOpen(true)}
            accessibilityLabel="Choose Bible translation"
          >
            <Text style={styles.translationChipText}>
              {catalog.translations.find((t) => t.id === translationId)
                ?.abbreviation || translationId.toUpperCase()}
            </Text>
            <Ionicons name="chevron-down" size={14} color="#256E63" />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity
          style={styles.searchButton}
          onPress={() => setViewMode("search")}
        >
          <Ionicons name="search-outline" size={24} color="#256E63" />
        </TouchableOpacity>
      </View>
    </View>
  );

  const renderContent = () => {
    switch (viewMode) {
      case "books":
        return (
          <BibleBookSelector
            key={translationKey}
            onBookSelect={handleBookSelect}
            onChapterSelect={handleBookChapterSelect}
            selectedBook={selectedBook}
          />
        );

      case "verses":
        return selectedBook && selectedChapter ? (
          <BibleVerseSelector
            key={translationKey}
            bookName={selectedBook.name}
            chapterNumber={selectedChapter.chapterNumber}
            onVerseSelect={handleVerseNumberSelect}
            selectedVerseNumber={selectedVerseNumber}
          />
        ) : null;

      case "reader":
        return selectedBook && selectedChapter ? (
          <>
            <BibleReader
              key={translationKey}
              bookName={selectedBook.name}
              chapterNumber={selectedChapter.chapterNumber}
              initialVerses={preloadedVerses}
              initialVerseNumber={selectedVerseNumber}
              translationId={translationId}
              onNavigateChapter={handleNavigateChapter}
              canNavigatePrev={canNavigatePrev}
              canNavigateNext={canNavigateNext}
              chromeVisible={chromeVisible}
              onVoiceMenu={handleVoiceMenu}
              onScreenTap={toggleReadingChrome}
              onChromeChange={(hidden) => {
                setChromeVisible(!hidden);
                floatingNavRef.current?.setHidden(hidden);
                if (hidden) {
                  setFontOpen(false);
                  setVoiceOpen(false);
                }
              }}
            />
            {chromeVisible ? (
            <BibleFloatingNav
              ref={floatingNavRef}
              book={selectedBook}
              currentChapter={selectedChapter.chapterNumber}
              chapters={chapters}
              onChapterSelect={handleChapterJump}
              onNavigatePrev={() => handleNavigateChapter("prev")}
              onNavigateNext={() => handleNavigateChapter("next")}
              canNavigatePrev={canNavigatePrev}
              canNavigateNext={canNavigateNext}
            />
            ) : null}
          </>
        ) : null;

      case "search":
        return (
          <BibleSearch
            key={translationId}
            onVerseSelect={handleVerseSelect}
          />
        );

      default:
        return null;
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={{ flex: 1 }} edges={["top"]}>
        {renderHeader()}
        <View style={styles.content}>{renderContent()}</View>
      </SafeAreaView>
      {catalog?.translations?.length ? (
        <BibleTranslationPicker
          visible={pickerOpen}
          selectedId={translationId}
          translations={catalog.translations}
          installedIds={installedIds}
          downloadingId={downloadingId}
          onSelect={handleTranslationSelect}
          onDownload={handlePackDownload}
          onClose={() => setPickerOpen(false)}
        />
      ) : null}
      <BibleFontSheet visible={fontOpen} onClose={() => setFontOpen(false)} />
      <BibleVoiceSheet
        visible={voiceOpen && !!voiceMenu}
        voices={voiceMenu?.voices ?? []}
        selectedId={voiceMenu?.selectedId ?? ""}
        onSelect={(id) => voiceMenu?.onSelect(id)}
        onClose={() => setVoiceOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#FCFCFD",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
    marginTop: 12, // More space from top
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 1,
    },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 2,
  },
  backButton: {
    padding: 8,
    marginRight: 8,
  },
  headerTitleContainer: {
    flex: 1,
    alignItems: "center",
  },
  headerTitle: {
    fontSize: 18,
    fontFamily: "Rubik_600SemiBold",
    color: "#1F2937",
  },
  headerSubtitle: {
    fontSize: 12,
    fontFamily: "Rubik_400Regular",
    color: "#6B7280",
    marginTop: 2,
  },
  searchButton: {
    padding: 8,
    marginLeft: 4,
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
  },
  textStyleButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 4,
    backgroundColor: "#F3F4F6",
  },
  textStyleLabel: {
    fontSize: 16,
    color: "#1F2937",
  },
  translationChip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F0FDF4",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginRight: 2,
    gap: 2,
  },
  translationChipText: {
    fontSize: 12,
    fontFamily: "PlusJakartaSans_600SemiBold",
    color: "#256E63",
  },
  content: {
    flex: 1,
  },
});
