import * as FileSystem from "expo-file-system/legacy";
import { useEffect, useRef } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { getPdfJsExtractorHtml } from "./_pdfJsExtractorHtml";

export type PdfJsExtractorMessage =
  | { type: "ready" }
  | { type: "started"; totalPages: number }
  | { type: "page"; pageNumber: number; text: string; totalPages: number }
  | { type: "done"; totalPages: number }
  | { type: "error"; message: string };

type Props = {
  pdfFileUri: string | null;
  enabled: boolean;
  onMessage: (message: PdfJsExtractorMessage) => void;
};

/**
 * Multiple of 3 so each base64 piece decodes back to the original bytes.
 * Android drops injected scripts that are much larger than this.
 */
const BYTE_CHUNK = 60000;
const html = getPdfJsExtractorHtml();

async function injectPdfFile(web: WebView<{}>, uri: string): Promise<void> {
  const info = await FileSystem.getInfoAsync(uri);
  const size = info.exists && "size" in info ? Number(info.size) || 0 : 0;
  if (!size) throw new Error("PDF file was empty");
  web.injectJavaScript(`window.__pdfBytes=[]; true;`);
  let position = 0;
  while (position < size) {
    const remaining = size - position;
    let length = Math.min(BYTE_CHUNK, remaining);
    if (position + length < size) length -= length % 3;
    const part = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
      position,
      length,
    });
    web.injectJavaScript(`window.__appendB64(${JSON.stringify(part)}); true;`);
    position += length;
  }
  web.injectJavaScript(`window.__extractPdf && window.__extractPdf(); true;`);
}

/**
 * 1×1 off-screen WebView that runs PDF.js. Kept mounted while Listen is open
 * so chapter 1 can stream in before the rest of the book finishes.
 */
export default function PdfJsExtractorWebView({
  pdfFileUri,
  enabled,
  onMessage,
}: Props) {
  const webRef = useRef<WebView<{}>>(null);
  const readyRef = useRef(false);
  const pendingRef = useRef<string | null>(null);
  const injectedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pdfFileUri) {
      injectedForRef.current = null;
      pendingRef.current = null;
    }
  }, [pdfFileUri]);

  useEffect(() => {
    if (!enabled || !pdfFileUri) return;
    if (injectedForRef.current === pdfFileUri) return;
    const start = (uri: string) => {
      const web = webRef.current;
      if (!web) return;
      injectedForRef.current = uri;
      void injectPdfFile(web, uri).catch(() => {
        injectedForRef.current = null;
        onMessage({
          type: "error",
          message: "Could not read this ebook for audio.",
        });
      });
    };
    if (readyRef.current && webRef.current) {
      start(pdfFileUri);
      return;
    }
    pendingRef.current = pdfFileUri;
  }, [enabled, onMessage, pdfFileUri]);

  if (!enabled) return null;

  return (
    <View style={styles.host} pointerEvents="none" collapsable={false}>
      <WebView<{}>
        ref={webRef}
        source={{ html }}
        originWhitelist={["*"]}
        javaScriptEnabled
        domStorageEnabled
        mixedContentMode="always"
        style={styles.web}
        androidLayerType={Platform.OS === "android" ? "software" : undefined}
        setSupportMultipleWindows={false}
        cacheEnabled
        allowFileAccess
        onMessage={(event) => {
          try {
            const data = JSON.parse(
              event.nativeEvent.data || "{}"
            ) as PdfJsExtractorMessage;
            if (data.type === "ready") {
              readyRef.current = true;
              const pending = pendingRef.current;
              const web = webRef.current;
              if (pending && web && injectedForRef.current !== pending) {
                injectedForRef.current = pending;
                pendingRef.current = null;
                void injectPdfFile(web, pending).catch(() => {
                  injectedForRef.current = null;
                  onMessage({
                    type: "error",
                    message: "Could not read this ebook for audio.",
                  });
                });
              }
            }
            onMessage(data);
          } catch {
            // ignore malformed extractor messages
          }
        }}
        onError={() => {
          onMessage({
            type: "error",
            message: "Could not start the text extractor.",
          });
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: "absolute",
    // Android will not run JavaScript in a 0-opacity, 1px WebView.
    width: Platform.OS === "android" ? 48 : 1,
    height: Platform.OS === "android" ? 48 : 1,
    opacity: Platform.OS === "android" ? 0.02 : 0,
    left: Platform.OS === "android" ? 0 : -4,
    top: Platform.OS === "android" ? 0 : -4,
    overflow: "hidden",
    zIndex: -1,
  },
  web: {
    width: Platform.OS === "android" ? 48 : 1,
    height: Platform.OS === "android" ? 48 : 1,
    backgroundColor: "transparent",
  },
});
