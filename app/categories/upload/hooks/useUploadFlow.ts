/**
 * Upload flow orchestrator — auth, payload, socket progress, API, success/error
 */

import { useEffect, useRef } from "react";
import { Alert } from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { buildErrorResult } from "../components/UploadResultModal";
import { getUploadTimeoutMs, uploadMedia } from "../api/uploadMedia";
import { checkAuthenticationStatus } from "../utils";
import {
  alertUploadGuidelineIssues,
  collectDeviceGuidelineErrors,
} from "../utils/uploadGuidelineAlert";
import type { UploadFlowDeps } from "./uploadFlow/types";
import { ensureUploadAuthenticated, normalizeUploadUser } from "./uploadFlow/uploadAuthGate";
import {
  handleUploadHttpError,
  handleUploadParseFailure,
  mapUploadNetworkError,
} from "./uploadFlow/uploadErrorHandlers";
import {
  buildUploadPayload,
  createUploadId,
  validateUploadFileSize,
} from "./uploadFlow/uploadPayload";
import { extractUploadedMedia } from "./uploadFlow/extractUploadedMedia";
import type { UploadedMediaPayload } from "./uploadFlow/extractUploadedMedia";
import { reconcileUploadOutcome } from "./uploadFlow/reconcileUploadOutcome";
import {
  persistUploadedMedia,
  scheduleUploadSuccessNavigation,
} from "./uploadFlow/uploadSuccess";
import { useSimulatedUploadProgress } from "./uploadFlow/useSimulatedUploadProgress";
import { useUploadSocketProgress } from "./uploadFlow/useUploadSocketProgress";
import {
  beginBackgroundUpload,
  endBackgroundUpload,
  getBackgroundUploadProgress,
  setBackgroundUploadProgress,
} from "../../../../src/shared/upload/backgroundUploadIndicator";

export function useUploadFlow(deps: UploadFlowDeps) {
  const {
    file,
    thumbnail,
    title,
    description,
    selectedCategory,
    selectedType,
    isSermonContent,
    setLoading,
    setUploadState,
    setModerationError,
    setUploadResult,
    setEligibilityStatus,
    validateMediaEligibilityLocal,
    resetForm,
    onSoftNotice,
  } = deps;

  const router = useRouter();
  const queryClient = useQueryClient();
  const successNavigateTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const successNavigateRef = useRef<(() => void) | null>(null);
  const mountedRef = useRef(true);
  const backgroundedRef = useRef(false);
  const inFlightRef = useRef(false);

  const setUploadStateLive = (
    value: Parameters<UploadFlowDeps["setUploadState"]>[0]
  ) => {
    if (backgroundedRef.current) {
      const prev = {
        status: "uploading" as const,
        progress: getBackgroundUploadProgress(),
        message: "",
      };
      const next = typeof value === "function" ? value(prev) : value;
      if (typeof next?.progress === "number") {
        setBackgroundUploadProgress(next.progress);
      }
      return;
    }
    if (!mountedRef.current) return;
    setUploadState(value);
  };

  const reportResult = (
    result: Parameters<UploadFlowDeps["setUploadResult"]>[0]
  ) => {
    if (backgroundedRef.current) {
      if (result && result.kind !== "success") {
        Alert.alert(result.title || "Couldn't post", result.message);
      }
      return;
    }
    if (!mountedRef.current) return;
    setUploadResult(result);
  };

  const { startSimulated, stopSimulated } =
    useSimulatedUploadProgress(setUploadStateLive);
  const abortRef = useRef<AbortController | null>(null);
  const failureSurfacedRef = useRef(false);
  const surfaceFailureRef = useRef<(message: string) => void>(() => {});

  const { connectSocket, cleanupSocket, isUsingRealTimeProgressRef } =
    useUploadSocketProgress(setUploadStateLive, stopSimulated, (message) => {
      surfaceFailureRef.current(message);
    });

  surfaceFailureRef.current = (message: string) => {
    if (failureSurfacedRef.current) return;
    failureSurfacedRef.current = true;
    abortRef.current?.abort();
    stopSimulated();
    cleanupSocket();
    if (mountedRef.current && !backgroundedRef.current) {
      setLoading(false);
      setUploadState({ status: "idle", progress: 0, message: "" });
    }
    reportResult(buildErrorResult(message || "Please try again."));
    inFlightRef.current = false;
  };

  useEffect(() => {
    mountedRef.current = true;
    void checkAuthenticationStatus();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (backgroundedRef.current) return;
      stopSimulated();
      cleanupSocket();
      if (successNavigateTimeoutRef.current) {
        clearTimeout(successNavigateTimeoutRef.current);
        successNavigateTimeoutRef.current = null;
      }
    };
  }, [cleanupSocket, stopSimulated]);

  const leaveToHome = () => {
    if (backgroundedRef.current) return;
    backgroundedRef.current = true;
    if (mountedRef.current) {
      setLoading(false);
      setUploadState({ status: "idle", progress: 0, message: "" });
      setUploadResult(null);
    }
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace({
        pathname: "/categories/HomeScreen",
        params: { default: "Home" },
      });
    }
  };

  const proceedWithUpload = async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    let uploadId = "";
    let navSpinner = false;
    let posted = false;
    const completeAsPosted = async (uploaded: UploadedMediaPayload | null) => {
      const onHome = backgroundedRef.current;
      if (!uploaded?._id) {
        cleanupSocket();
        void queryClient.invalidateQueries({ queryKey: ["all-content"] });
        void queryClient.invalidateQueries({
          queryKey: ["all-content-infinite"],
        });
        void queryClient.invalidateQueries({ queryKey: ["default-content"] });
        if (onHome) {
          posted = true;
          resetForm();
          inFlightRef.current = false;
          return;
        }
        if (mountedRef.current) {
          setLoading(false);
          setUploadState({
            status: "success",
            progress: 100,
            message: "Successfully posted",
          });
        }
        reportResult({
          kind: "success",
          title: "Successfully posted",
          message: "Your post is currently under review.",
          primaryLabel: "View All",
          secondaryLabel: "Stay here",
        });
        const navigateToFeed = () => {
          if (successNavigateTimeoutRef.current) {
            clearTimeout(successNavigateTimeoutRef.current);
            successNavigateTimeoutRef.current = null;
          }
          setUploadResult(null);
          resetForm();
          router.push({
            pathname: "/categories/HomeScreen",
            params: { default: "Home", defaultCategory: "ALL" },
          });
        };
        successNavigateRef.current = navigateToFeed;
        if (successNavigateTimeoutRef.current) {
          clearTimeout(successNavigateTimeoutRef.current);
        }
        successNavigateTimeoutRef.current = setTimeout(navigateToFeed, 2800);
        inFlightRef.current = false;
        return;
      }

      if (!onHome && mountedRef.current) {
        setUploadState({
          status: "success",
          progress: 100,
          message: "Successfully posted",
        });
      }
      cleanupSocket();
      const feedItem = await persistUploadedMedia({
        uploaded,
        file: file!,
        isSermonContent,
        selectedType,
      });
      scheduleUploadSuccessNavigation({
        router,
        queryClient,
        selectedType,
        feedItem,
        file: file!,
        isSermonContent,
        resetForm,
        setLoading,
        setUploadState,
        setUploadResult: reportResult,
        successNavigateTimeoutRef,
        alreadyOnHome: onHome,
        onReadyNavigate: (navigateToFeed) => {
          successNavigateRef.current = navigateToFeed;
        },
      });
      posted = true;
      inFlightRef.current = false;
    };

    try {
      failureSurfacedRef.current = false;
      setModerationError(null);
      setUploadResult(null);

      const auth = await ensureUploadAuthenticated(router);
      if (!auth.ok) {
        inFlightRef.current = false;
        setLoading(false);
        return;
      }

      if (!file) {
        inFlightRef.current = false;
        setLoading(false);
        return;
      }

      const sizeCheck = validateUploadFileSize(file, selectedType);
      if (!sizeCheck.ok) {
        inFlightRef.current = false;
        setLoading(false);
        return;
      }

      normalizeUploadUser(auth.user);

      try {
        require("@/store/useGlobalVideoStore")
          .useGlobalVideoStore.getState()
          .pauseAllVideosImperatively?.();
      } catch {
        // no-op
      }

      leaveToHome();
      beginBackgroundUpload();
      navSpinner = true;
      startSimulated();

      const formData = await buildUploadPayload({
        file,
        thumbnail,
        title,
        description,
        selectedType,
        selectedCategory,
      });

      const controller = new AbortController();
      abortRef.current = controller;
      const timeoutDuration = getUploadTimeoutMs(file.mimeType);
      const timeoutId = setTimeout(() => controller.abort(), timeoutDuration);

      uploadId = createUploadId();
      await connectSocket(uploadId);

      const res = await uploadMedia({
        formData,
        token: auth.token,
        uploadId,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      stopSimulated();

      if (failureSurfacedRef.current) {
        inFlightRef.current = false;
        return;
      }

      if (!isUsingRealTimeProgressRef.current) {
        setUploadStateLive((prev) => ({
          ...prev,
          progress: 90,
          message: "Finalizing upload...",
        }));
      }

      let rawText: string | null = null;
      let result: unknown = null;
      try {
        rawText = await res.text();
        const trimmed = rawText.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          result = JSON.parse(trimmed);
        }
      } catch {
        result = null;
      }

      if (!res.ok) {
        if (failureSurfacedRef.current) {
          inFlightRef.current = false;
          return;
        }
        failureSurfacedRef.current = true;
        cleanupSocket();
        await handleUploadHttpError({
          res,
          result,
          rawText,
          uploadId,
          setModerationError,
          setUploadResult: reportResult,
          setUploadState: setUploadStateLive,
          onLateSuccess: async (mediaId) => {
            await completeAsPosted(
              mediaId
                ? {
                    _id: mediaId,
                    title: title || "Untitled",
                    description,
                    fileUrl: "",
                    contentType: selectedType || "videos",
                    moderationStatus: "under_review",
                  }
                : null
            );
          },
        });
        inFlightRef.current = false;
        return;
      }

      const uploaded = extractUploadedMedia(result);
      if (uploaded) {
        await completeAsPosted(uploaded);
        return;
      }

      const outcome = uploadId
        ? await reconcileUploadOutcome(uploadId)
        : { status: "unknown" as const };
      if (outcome.status === "failed") {
        cleanupSocket();
        handleUploadParseFailure(reportResult);
        inFlightRef.current = false;
        return;
      }
      await completeAsPosted(
        outcome.status === "completed" && outcome.mediaId
          ? {
              _id: outcome.mediaId,
              title: title || "Untitled",
              description,
              fileUrl: "",
              contentType: selectedType || "videos",
              moderationStatus: "under_review",
            }
          : null
      );
    } catch (error) {
      if (failureSurfacedRef.current) {
        inFlightRef.current = false;
        return;
      }
      stopSimulated();
      const ambiguous =
        (error as { name?: string; message?: string })?.name === "AbortError" ||
        /timeout|network request failed|failed to fetch|network/i.test(
          (error as { message?: string })?.message || ""
        );
      if (uploadId && ambiguous) {
        const outcome = await reconcileUploadOutcome(uploadId);
        if (outcome.status !== "failed") {
          await completeAsPosted(
            outcome.status === "completed" && outcome.mediaId
              ? {
                  _id: outcome.mediaId,
                  title: title || "Untitled",
                  description,
                  fileUrl: "",
                  contentType: selectedType || "videos",
                  moderationStatus: "under_review",
                }
              : null
          );
          return;
        }
      }
      cleanupSocket();
      setUploadStateLive({ status: "error", progress: 0, message: "" });
      reportResult(buildErrorResult(mapUploadNetworkError(error)));
      inFlightRef.current = false;
    } finally {
      if (navSpinner) endBackgroundUpload(posted);
    }
  };

  const handleUpload = async () => {
    const validation = validateMediaEligibilityLocal();
    setEligibilityStatus(validation);

    const guidelineErrors = collectDeviceGuidelineErrors(file, selectedType);
    if (guidelineErrors.length) {
      alertUploadGuidelineIssues(guidelineErrors);
      return;
    }

    if (!validation.isValid) {
      Alert.alert(
        "Can't post yet",
        validation.errors[0] || "Complete the remaining steps below.",
        [{ text: "OK" }]
      );
      onSoftNotice?.(
        validation.errors[0] || "Complete the remaining steps below."
      );
      return;
    }

    if (!file || !title || !selectedCategory || !selectedType) {
      onSoftNotice?.(
        "Add your media, title, category, and content type to post."
      );
      return;
    }

    const auth = await ensureUploadAuthenticated(router);
    if (!auth.ok) return;

    if (selectedType === "music" && !thumbnail) {
      Alert.alert(
        "Cover recommended",
        "A cover photo helps your track stand out. Continue without one?",
        [
          { text: "Add cover", style: "cancel" },
          { text: "Continue", onPress: () => proceedWithUpload() },
        ]
      );
      return;
    }

    await proceedWithUpload();
  };

  const confirmSuccessNavigate = () => {
    successNavigateRef.current?.();
    successNavigateRef.current = null;
  };

  const cancelSuccessNavigate = () => {
    if (successNavigateTimeoutRef.current) {
      clearTimeout(successNavigateTimeoutRef.current);
      successNavigateTimeoutRef.current = null;
    }
    successNavigateRef.current = null;
    setUploadResult(null);
    resetForm();
    setUploadState({ status: "idle", progress: 0, message: "" });
  };

  return {
    handleUpload,
    confirmSuccessNavigate,
    cancelSuccessNavigate,
  };
}
