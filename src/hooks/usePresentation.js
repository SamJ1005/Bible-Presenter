// usePresentation.js
import { useRef } from "react";
import { getTamilBookName } from "../utils/bibleBooks";
import { resolvePresentationDimensions } from "../utils/presentationDimensions";

/**
 * Single authoritative payload builder shared across:
 *   - Bible tab live output
 *   - Prelist live output (single-verse, multi-verse, custom, image, video)
 *   - Prelist dashboard card preview & editor
 *   - Live preview-to-output synchronization
 */
export function buildPresentationPayload(params = {}, helpers = {}) {
  const { getTamilVerse, getEnglishVerse } = helpers;
  const {
    selectedBook,
    selectedChapter,
    selectedVerse,
    settings = {},
    tamilDataOverride = null,
    englishText = null,
    tamilText = null,
    viewMode = "bible",
    type = "bible",
    fileData = null,
    fontSizeOffset = 0,
    index = null,
    currentTime = 0,
    layoutOverrides = null,
    slideStyle = null,
  } = params;

  const presentationDimensions = resolvePresentationDimensions(settings);

  // If viewMode is prelist or type is file, and only lower third is enabled in settings,
  // forcefully enable showFullscreenWindow so playlist items display on screen!
  const forceFullscreen =
    (viewMode === "prelist" || type === "file") &&
    settings.showLowerThirdWindow === true &&
    settings.showFullscreenWindow === false;
  const resolvedShowFullscreen = forceFullscreen ? true : settings.showFullscreenWindow !== false;

  // Strip large unused galleries from IPC & SSE payloads for ultra-low-latency slide switching
  const { bgImageGallery, lowerThirdBgGallery, ...leanSettings } = settings || {};

  const commonSettings = {
    presentationDimensions,
    presentationLayout: params.presentationLayout ?? "fullscreen",
    presentationBgType: settings.presentationBgType ?? "color",
    presentationBgImage: settings.presentationBgImage ?? "",
    presentationBgFit: settings.presentationBgFit ?? "fill",
    presentationBgOpacity:
      settings.presentationBgOpacity !== undefined ? settings.presentationBgOpacity : 1,
    lowerThirdBgImage: settings.lowerThirdBgImage ?? "",
    lowerThirdBgType:
      settings.lowerThirdBgType ?? (settings.lowerThirdBgImage ? "image" : "transparent"),
    lowerThirdBgColor: settings.lowerThirdBgColor ?? "#000000",
    lowerThirdBgOpacity: settings.lowerThirdBgOpacity ?? 0.75,
    lowerThirdTemplate: params.lowerThirdTemplate ?? settings.lowerThirdTemplate ?? "full",
    lowerThirdTextPos: settings.lowerThirdTextPos ?? null,
    songLtBgType: settings.songLtBgType ?? "transparent",
    songLtBgColor: settings.songLtBgColor ?? "#000000",
    songLtBgImage: settings.songLtBgImage ?? "",
    songLtBgOpacity: settings.songLtBgOpacity ?? 0.72,
    songLtBottomPad: settings.songLtBottomPad ?? 8,
    songLtHeight: settings.songLtHeight ?? 11,
    verseLtBgColor: settings.verseLtBgColor ?? "#ffffff",
    verseLtBorderColor: settings.verseLtBorderColor ?? "#7a1c1c",
    verseLtTextColor: settings.verseLtTextColor ?? "#111111",
    verseLtBgOpacity: settings.verseLtBgOpacity ?? 0.96,
    verseLtSidePad: settings.verseLtSidePad ?? 11,
    verseLtBottomPad: settings.verseLtBottomPad ?? 6,
    presentationBgColor: settings.presentationBgColor ?? settings.presentationSolidColor ?? "black",
    presentationTextColor: settings.presentationTextColor ?? "white",
    lowerThirdTextColor: settings.lowerThirdTextColor ?? "white",
    showFullscreenWindow: resolvedShowFullscreen,
    showLowerThirdWindow: settings.showLowerThirdWindow === true,
    enableTransition: settings.enableTransition ?? false,
    transitionType: params.transitionType ?? settings.transitionType ?? null,
    transitionDuration:
      params.transitionDuration !== undefined
        ? Number(params.transitionDuration)
        : settings.transitionDuration !== undefined
          ? Number(settings.transitionDuration)
          : null,
    customWatermark: settings.customWatermark ?? "",
    watermarkOpacity: settings.watermarkOpacity ?? 1,
    refUnderlineColor: settings.refUnderlineColor ?? "#b4b4b4",
    refUnderlineOpacity: settings.refUnderlineOpacity ?? 0.92,
  };

  if (type === "custom") {
    return {
      viewMode: viewMode || "prelist",
      type: "custom",
      isSongSlide: params.isSongSlide === true,
      isSongLowerThird: params.isSongLowerThird === true,
      dualSongLtPayload: params.dualSongLtPayload || undefined,
      customHtml: params.customHtml || "",
      customFontSize: params.customFontSize || "7vw",
      layoutOverrides: layoutOverrides || null,
      slideStyle: slideStyle || null,
      settings: leanSettings,
      ...commonSettings,
    };
  }

  if (type === "file" && (fileData || params.url)) {
    const activeFileData = fileData || {
      url: params.url,
      fileType: params.fileType,
      name: params.name,
    };
    return {
      viewMode,
      type: "file",
      url: params.url || activeFileData.url,
      fileType: activeFileData.fileType,
      name: activeFileData.name,
      localPreview: activeFileData.localPreview || activeFileData.url || params.url,
      fileData: activeFileData,
      currentTime: params.currentTime !== undefined ? params.currentTime : currentTime,
      isPlaying: params.isPlaying,
      volume: params.volume !== undefined ? params.volume : 1,
      isMuted: params.isMuted !== undefined ? params.isMuted : false,
      isLooping: params.isLooping === true,
      settings: leanSettings,
      ...commonSettings,
    };
  }

  const finalTamil =
    tamilText ?? (getTamilVerse?.(selectedBook, selectedChapter, selectedVerse, tamilDataOverride) || "");
  const finalEnglish =
    englishText ?? (getEnglishVerse?.(selectedBook, selectedChapter, selectedVerse) || "");

  const finalIndex =
    index ||
    (() => {
      if (!selectedBook) return "";
      const tamilName = getTamilBookName(selectedBook);
      return `${tamilName} (${selectedBook}) ${selectedChapter}:${selectedVerse}`;
    })();

  return {
    viewMode,
    type: "bible",
    tamilText: finalTamil,
    englishText: finalEnglish,
    index: finalIndex,
    fontSizeOffset: fontSizeOffset || 0,
    tamilFontOffset: settings.tamilFontOffset ?? 0,
    englishFontOffset: settings.englishFontOffset ?? 0,
    indexFontOffset: settings.indexFontOffset ?? 0,
    tamilEnabled: settings.isTamilEnabled ?? true,
    englishEnabled: settings.isEnglishEnabled ?? true,
    primaryTranslation: settings.primaryTranslation ?? "Tamil",
    lowerThirdLanguage: settings.lowerThirdLanguage ?? "tamil",
    layoutOverrides: layoutOverrides || null,
    slideStyle: slideStyle || null,
    settings: leanSettings,
    ...commonSettings,
  };
}

export default function usePresentation({ getTamilVerse, getEnglishVerse, tamilBookDataRef }) {
  const lastPayloadParamsRef = useRef(null);

  function buildPayload(params = {}) {
    return buildPresentationPayload(params, { getTamilVerse, getEnglishVerse });
  }

  // Opens (if needed) and sends the payload
  async function sendToPresentation(params = {}) {
    const { selectedBook, selectedChapter, selectedVerse, type = "bible", index = null } = params;

    if (type === "bible" && !index) {
      if (!selectedBook || !selectedChapter || !selectedVerse) {
        console.warn("sendToPresentation called with incomplete state", params);
        return;
      }
    }

    const payload = buildPayload(params);
    if (!params.isSongLowerThird) {
      lastPayloadParamsRef.current = params;
    }

    try {
      window.dispatchEvent(
        new CustomEvent("ss-presentation-sent", {
          detail: { isSong: Boolean(params.isSongSlide), type, viewMode: params.viewMode || "bible" },
        })
      );
      window.electron?.sendPresentation?.(payload);
    } catch (e) {
      console.error("sendToPresentation error", e);
    }
  }

  // Called when settings change to update the live window without changing the active slide
  async function rePresentWithSettings(newSettings) {
    if (!lastPayloadParamsRef.current) return;
    const payload = buildPayload({ ...lastPayloadParamsRef.current, settings: newSettings });
    try {
      window.electron?.sendPresentation?.(payload);
    } catch (e) {
      console.error("rePresentWithSettings error", e);
    }
  }

  return { sendToPresentation, rePresentWithSettings, buildPayload };
}
