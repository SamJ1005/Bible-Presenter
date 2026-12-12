import React, { useState, useEffect, useRef, useLayoutEffect, useMemo } from "react";
import toast from "react-hot-toast";
import PrelistEditToolbar from "./PrelistEditToolbar";
import { getTamilBookName } from "../../utils/bibleBooks";


const ISSUE_DOT_COLORS = {
  reported:  '#ffc107',
  resolved:  '#66bb6a',
};

const PrelistVerseCard = ({
  item,
  theme,
  isEditing,
  isActive,
  displayEnglish,
  displayTamil,
  editingRefId,
  startEditingText,
  saveTextEdit,
  cancelTextEdit,
  applyStyle,
  tamilContentRef,
  englishContentRef,
  handleItemClick,
  handlePresent,
  itemRefs,
  onFontSizeChange,
  onLivePreviewUpdate,
  settings,
  pendingLayoutOverrides,
  setPendingLayoutOverrides,
  applyCustomFontSize,
  // Issue reporting
  verseIssues = {},
  onReportVerse,
  user,
  updateQueueItem,
  pasteContent,
  hasCopiedItem,
}) => {
  const [localFontOffset, setLocalFontOffset] = useState(
    item.fontSizeOffset || 0,
  );
  const containerRef = useRef(null);
  const backPreviewRef = useRef(null);
  const verseAreaRef = useRef(null);
  const [scale, setScale] = useState(0.3);
  const [backScale, setBackScale] = useState(0.3);
  // Standard 16:9 Widescreen Presentation Proportions (1920x1080)
  const VIRTUAL_W = 1920;
  const VIRTUAL_H = 1080;
  const aspectRatioPadding = "56.25%";
  const vwUnit = VIRTUAL_W / 100;
  const vhUnit = VIRTUAL_H / 100;
  const [fittedFontSizes, setFittedFontSizes] = useState(null);


  const boxRef = useRef(null);
  const tamilTextRef = useRef(null);
  const engTextRef = useRef(null);
  const indexTextRef = useRef(null);
  const tamilEditorRef = useRef(null);
  const englishEditorRef = useRef(null);

  // 3D Flip Card State & Back-Face Settings
  const [isFlipped, setIsFlipped] = useState(false);
  const [editTextTamil, setEditTextTamil] = useState(displayTamil || "");
  const [editTextEnglish, setEditTextEnglish] = useState(displayEnglish || "");
  const editTamilHtmlRef = useRef(displayTamil || "");
  const editEnglishHtmlRef = useRef(displayEnglish || "");
  const activeBackEditorRef = useRef(null);

  // Verse count calculation
  const getVerseCount = () => {
    if (item.versesPayload && item.versesPayload.length > 0) return item.versesPayload.length;
    if (displayTamil) {
      const brLines = displayTamil.split(/<br\s*\/?>/i).filter((l) => l.trim()).length;
      if (brLines > 1) return brLines;
    }
    const rangeMatch = String(item.verse || "").match(/^(\d+)-(\d+)$/);
    if (rangeMatch) return parseInt(rangeMatch[2], 10) - parseInt(rangeMatch[1], 10) + 1;
    const commaCount = String(item.verse || "").split(",").length;
    if (commaCount > 1) return commaCount;
    return 1;
  };
  const verseCount = getVerseCount();

  const initialLangMode = item.languageMode || (verseCount >= 3 ? "tamil" : "both");
  const [cardLangMode, setCardLangMode] = useState(initialLangMode);

  useEffect(() => {
    setLocalFontOffset(item.fontSizeOffset || 0);
  }, [item.fontSizeOffset]);

  useEffect(() => {
    setEditTextTamil(displayTamil || "");
    editTamilHtmlRef.current = displayTamil || "";
    if (tamilEditorRef.current && isFlipped) {
      tamilEditorRef.current.innerHTML = displayTamil || "";
    }
  }, [displayTamil, isFlipped]);

  useEffect(() => {
    setEditTextEnglish(displayEnglish || "");
    editEnglishHtmlRef.current = displayEnglish || "";
    if (englishEditorRef.current && isFlipped) {
      englishEditorRef.current.innerHTML = displayEnglish || "";
    }
  }, [displayEnglish, isFlipped]);

  useEffect(() => {
    if (item.languageMode) {
      setCardLangMode(item.languageMode);
    }
  }, [item.languageMode]);

  // Track actual container width for 1920x1080 virtual scaling (front & back independently)
  useEffect(() => {
    const cleanups = [];
    if (containerRef.current) {
      const el = containerRef.current;
      const measure = () => {
        const w = el.offsetWidth;
        if (w > 0) setScale(w / VIRTUAL_W);
      };
      measure();
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      cleanups.push(() => ro.disconnect());
    }
    if (backPreviewRef.current) {
      const el = backPreviewRef.current;
      const measureBack = () => {
        const w = el.offsetWidth;
        if (w > 0) setBackScale(w / VIRTUAL_W);
      };
      measureBack();
      const roBack = new ResizeObserver(measureBack);
      roBack.observe(el);
      cleanups.push(() => roBack.disconnect());
    }
    return () => cleanups.forEach((fn) => fn());
  }, [VIRTUAL_W]);

  // ─── Reference string
  const isCustomSlide = item.type === "custom";
  const bookName = item.book || (isCustomSlide ? "Custom Slide" : "");
  const tamilBook = isCustomSlide ? "" : getTamilBookName(bookName);
  const indexStr = isCustomSlide
    ? (item.title || item.name || "Custom Slide")
    : (item.chapter || item.verse ? `${tamilBook} (${bookName}) ${item.chapter}:${item.verse}` : (bookName || "Slide"));

  const isSingle = verseCount === 1 && !indexStr.includes(",") && !indexStr.includes("-");

  // ─── Per-card language configuration
  const currentLangMode = cardLangMode;
  const showTamilOnCard = currentLangMode === "both" || currentLangMode === "tamil";
  const showEnglishOnCard = currentLangMode === "both" || currentLangMode === "english";

  const tamilEnabled = settings?.isTamilEnabled !== false && showTamilOnCard;
  const englishEnabled = settings?.isEnglishEnabled !== false && showEnglishOnCard;

  // ─── Verse type
  const cleanText = (html) => (html || "").replace(/<[^>]*>/g, "");
  const getVerseType = (tamil, english) => {
    const len = (tamil?.length || 0) * 1.2 + (english?.length || 0);
    if (len < 80) return "small";
    if (len > 250) return "large";
    return "medium";
  };

  const type = getVerseType(cleanText(displayTamil), cleanText(displayEnglish));

  // ─── FONT_PRESETS — matches presentation.html and presentation_prelist.html exactly
  const FONT_PRESETS = {
    small: { tamil: 8.2, eng: 6.5, min: 0 },
    medium: { tamil: 6.2, eng: 5.2, min: 3.5 },
    large: { tamil: 4.7, eng: 3.9, min: 2.8 },
    huge: { tamil: 9.8, eng: 7.8, min: 3.0 },
    multi2: { tamil: 5.5, eng: 4.5, min: 3.0 },
    multi3: { tamil: 5.0, eng: 4.0, min: 2.8 },
    multi: { tamil: 4.5, eng: 3.6, min: 2.2 },
  };

  let effectiveType = type;
  if (isSingle && (type === "small" || type === "medium")) {
    effectiveType = "huge";
  } else if (!isSingle) {
    if (verseCount === 2) {
      effectiveType = "multi2";
    } else if (verseCount === 3) {
      effectiveType = "multi3";
    } else {
      effectiveType = "multi";
    }
  }
  const preset = FONT_PRESETS[effectiveType] || FONT_PRESETS.medium;

  const { baseTamilVW, baseEngVW } = useMemo(() => {
    let tVW = preset.tamil;
    let eVW = preset.eng;

    // Scale up Tamil when English is hidden/disabled
    if (!englishEnabled && tamilEnabled) {
      if (isSingle) {
        tVW = 9.8;
      } else if (verseCount === 2) {
        tVW = 6.2;
      } else if (verseCount === 3) {
        tVW = 5.6;
      } else {
        tVW = 5.0;
      }
    }

    // Scale up English when Tamil is hidden/disabled (English Only!)
    if (!tamilEnabled && englishEnabled) {
      if (isSingle) {
        eVW = 8.5;
      } else if (verseCount === 2) {
        eVW = 5.6;
      } else if (verseCount === 3) {
        eVW = 5.0;
      } else {
        eVW = 4.4;
      }
    }

    if (tVW < 1.5) tVW = 1.5;
    if (eVW < 1.2) eVW = 1.2;

    return {
      baseTamilVW: tVW,
      baseEngVW: eVW,
    };
  }, [preset, englishEnabled, tamilEnabled, isSingle, verseCount]);

  useLayoutEffect(() => {
    if (!boxRef.current || !verseAreaRef.current) return;

    let effTamilVW = baseTamilVW;
    let effEngVW = baseEngVW;

    const tNode = tamilTextRef.current;
    const eNode = engTextRef.current;

    // Apply initial sizes
    if (tNode && tamilEnabled) {
      tNode.style.fontSize = `${effTamilVW * vwUnit}px`;
    }
    if (eNode && englishEnabled) {
      eNode.style.fontSize = `${effEngVW * vwUnit}px`;
    }

    const box = boxRef.current;
    const verseArea = verseAreaRef.current;
    const maxBoxHeight = verseArea.clientHeight > 0 ? verseArea.clientHeight * 0.94 : (VIRTUAL_H * 0.72);
    const maxBoxWidth = box.clientWidth > 0 ? box.clientWidth : (VIRTUAL_W * 0.96);

    const isOverflowing = () => {
      const scrollH = box.scrollHeight;
      return scrollH > maxBoxHeight + 4;
    };

    if (isOverflowing()) {
      // 1. Proportional step to fit container height
      const currentH = box.scrollHeight;
      if (currentH > maxBoxHeight && maxBoxHeight > 0) {
        const shrinkFactor = Math.max(0.5, Math.min(0.98, maxBoxHeight / currentH));
        effTamilVW *= shrinkFactor;
        effEngVW *= shrinkFactor;
        if (tNode && tamilEnabled) tNode.style.fontSize = `${effTamilVW * vwUnit}px`;
        if (eNode && englishEnabled) eNode.style.fontSize = `${effEngVW * vwUnit}px`;
      }

      // 2. Fine-tune decrement until it fully fits
      let safety = 0;
      const minTamil = preset.min || 2.0;
      while (isOverflowing() && effTamilVW > minTamil && safety < 40) {
        effTamilVW -= 0.05;
        effEngVW -= 0.04;
        if (tNode && tamilEnabled) tNode.style.fontSize = `${effTamilVW * vwUnit}px`;
        if (eNode && englishEnabled) eNode.style.fontSize = `${Math.max(0, effEngVW) * vwUnit}px`;
        safety++;
      }
    }

    // Apply font offsets AFTER auto-shrink has found the container bounds (matches presentation.html line 306)
    const manualTamilOffset = (localFontOffset || 0) * 0.15 + ((settings?.tamilFontOffset || 0) * 0.15);
    const manualEngOffset = (localFontOffset || 0) * 0.12 + ((settings?.englishFontOffset || 0) * 0.12);

    effTamilVW += manualTamilOffset;
    effEngVW += manualEngOffset;

    if (tNode && tamilEnabled) {
      tNode.style.fontSize = `${Math.max(1.2, effTamilVW) * vwUnit}px`;
    }
    if (eNode && englishEnabled) {
      eNode.style.fontSize = `${Math.max(1.0, effEngVW) * vwUnit}px`;
    }

    setFittedFontSizes({ tamil: effTamilVW, eng: effEngVW });
  }, [
    displayTamil,
    displayEnglish,
    baseTamilVW,
    baseEngVW,
    vwUnit,
    isEditing,
    tamilEnabled,
    englishEnabled,
    localFontOffset,
    settings?.tamilFontOffset,
    settings?.englishFontOffset,
    preset.min,
  ]);

  // Reference sizing logic matching presentation.html (4.2 - 5.5vw base, up to 6.8vw)
  const calculateReferenceVW = (str, vCount) => {
    const txt = (str || "").toLowerCase();
    const isMulti = vCount > 1 || txt.includes("-") || txt.includes(",");
    const isSmall =
      txt.includes("revelation") ||
      txt.includes("வெளிப்படுத்தின") ||
      txt.includes("thessalonians") ||
      txt.includes("தெச");
    const isLong = txt.length > 20;

    let vw = (isSmall || (isMulti && isLong)) ? 4.6 : (isMulti ? 4.8 : 5.5);
    const indexOffset = (settings?.indexFontOffset || 0) * 0.15;
    const localOffset = (localFontOffset || 0) * 0.10;
    vw += indexOffset + localOffset;

    const estimatedWidth = (str || "").length * (vw * 0.52);
    if (estimatedWidth > 82) {
      vw = Math.max(2.5, vw * (82 / estimatedWidth));
    }
    return Math.max(2.2, Math.min(6.8, vw));
  };

  const refVW = calculateReferenceVW(indexStr, verseCount);

  useLayoutEffect(() => {
    if (indexTextRef.current) {
      indexTextRef.current.style.fontSize = `${refVW * vwUnit}px`;
    }
  }, [indexStr, refVW, vwUnit]);

  const handleFontSizeClick = (delta, e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const next = Math.max(-15, Math.min(15, localFontOffset + delta));
    setLocalFontOffset(next);
    if (onFontSizeChange) onFontSizeChange(item.id, next);
  };

  const handleFontReset = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setLocalFontOffset(0);
    if (onFontSizeChange) onFontSizeChange(item.id, 0);
  };

  const handlePresentClick = (e) => {
    if (isEditing || editingRefId || isFlipped) return;
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (hasCopiedItem) {
      pasteContent?.(item.id);
      return;
    }
    handleItemClick(item.id);
    handlePresent(item);
  };

  const handleLanguageChange = (mode) => {
    setCardLangMode(mode);
    if (updateQueueItem) {
      updateQueueItem(item.id, {
        languageMode: mode,
        showEnglish: mode === "both" || mode === "english",
        showTamil: mode === "both" || mode === "tamil",
      });
    }
  };

  const handleSaveCardSettings = () => {
    const finalTamilHtml = tamilEditorRef.current ? tamilEditorRef.current.innerHTML : editTamilHtmlRef.current;
    const finalEnglishHtml = englishEditorRef.current ? englishEditorRef.current.innerHTML : editEnglishHtmlRef.current;
    setEditTextTamil(finalTamilHtml);
    setEditTextEnglish(finalEnglishHtml);
    if (updateQueueItem) {
      updateQueueItem(item.id, {
        tamilHtml: finalTamilHtml,
        englishHtml: finalEnglishHtml,
        tamilText: finalTamilHtml.replace(/<[^>]*>/g, ""),
        fontSizeOffset: localFontOffset,
        languageMode: cardLangMode,
        showEnglish: cardLangMode === "both" || cardLangMode === "english",
        showTamil: cardLangMode === "both" || cardLangMode === "tamil",
      });
    }
    toast.success("Card settings saved!");
    setIsFlipped(false);
  };

  const handleResetCardText = () => {
    const defaultMode = verseCount >= 3 ? "tamil" : "both";
    setCardLangMode(defaultMode);
    if (updateQueueItem) {
      updateQueueItem(item.id, {
        tamilHtml: null,
        englishHtml: null,
        languageMode: defaultMode,
        showEnglish: defaultMode !== "tamil",
        showTamil: true,
        fontSizeOffset: 0,
      });
    }
    setLocalFontOffset(0);
    toast.success("Reset to default scripture!");
    setIsFlipped(false);
  };

  const syncEditorHtml = (editor) => {
    if (!editor) return;
    if (editor === tamilEditorRef.current) {
      editTamilHtmlRef.current = editor.innerHTML;
    } else if (editor === englishEditorRef.current) {
      editEnglishHtmlRef.current = editor.innerHTML;
    }
  };

  const formatCardText = (editorRef, command) => {
    const editor = editorRef?.current || activeBackEditorRef.current || tamilEditorRef.current || englishEditorRef.current;
    if (!editor) return;
    editor.focus();
    document.execCommand(command, false, null);
    syncEditorHtml(editor);
  };

  const handleBackEditorKeyDown = (e, editorRef) => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === "b") {
        e.preventDefault();
        formatCardText(editorRef, "bold");
      } else if (key === "i") {
        e.preventDefault();
        formatCardText(editorRef, "italic");
      } else if (key === "u") {
        e.preventDefault();
        formatCardText(editorRef, "underline");
      }
    }
  };

  // Read Custom Slide Layout Overrides
  const layout = pendingLayoutOverrides || item.layoutOverrides || {};

  const handleLayoutChange = (key, value) => {
    if (setPendingLayoutOverrides) {
      setPendingLayoutOverrides((prev) => ({
        ...(prev || item.layoutOverrides || {}),
        [key]: value,
      }));
    }
  };

  const isSmallMedium = type === "small" || type === "medium";
  // Match the presentation window: this is a minimum, not a fixed height.
  // The reference text plus its padding can grow beyond it before verse layout starts.
  const refAreaMinHeight = (isSmallMedium && isSingle ? 6 : 5) * vhUnit;

  const primaryIsEnglish = settings?.primaryTranslation === "English";
  const tamilOrder = primaryIsEnglish ? 2 : 1;
  const englishOrder = primaryIsEnglish ? 1 : 2;

  // Layout calculations
  let verseAreaPaddingTop =
    isSmallMedium && isSingle ? 0.5 * vhUnit : 1 * vhUnit;
  let verseAreaPaddingSides = isSmallMedium && isSingle ? 3 * vwUnit : 1 * vwUnit;

  if (layout.versePaddingTop !== undefined) {
    verseAreaPaddingTop = layout.versePaddingTop * vhUnit;
  }
  // Keep scripture above the watermark exactly as a safe lower boundary.
  // This prevents long verses from running through the watermark in the card preview.
  const watermarkReserve = 2 * vhUnit;
  const verseAreaPadding = `${verseAreaPaddingTop}px ${verseAreaPaddingSides}px ${watermarkReserve}px`;
  const verseBoxJustify = isSingle ? "center" : "flex-start";

  const tamilLineHeight = layout.tamilLineHeight !== undefined ? layout.tamilLineHeight : (isSingle ? 1.28 : 1.35);
  const englishLineHeight = layout.englishLineHeight !== undefined ? layout.englishLineHeight : 1.35;

  const REF_PAD_TOP = (layout.indexPaddingTop !== undefined ? layout.indexPaddingTop : 3.5) * vhUnit;
  const REF_PAD_BOTTOM = 0.8 * vhUnit;

  // Appearance
  const defaultBg = theme === "dark" ? "#000000" : "#ffffff";
  const defaultText = theme === "dark" ? "#ffffff" : "#000000";

  const bgType = settings?.presentationBgType;
  const bgColor = settings?.presentationBgColor || "#000000";
  const bgImage = settings?.presentationBgImage || "";
  const textColor = settings?.presentationTextColor || defaultText;
  const watermarkOpacity = settings?.watermarkOpacity !== undefined ? settings.watermarkOpacity : 1;
  const refUnderlineRgba = (() => {
    const hex = (settings?.refUnderlineColor || "#b4b4b4").replace("#", "");
    const alpha = settings?.refUnderlineOpacity !== undefined ? Number(settings.refUnderlineOpacity) : 0.92;
    if (/^[0-9a-fA-F]{6}$/.test(hex)) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return settings?.refUnderlineColor || "#b4b4b4ec";
  })();

  const isImageBg = bgType === "image" && bgImage;

  let slideBg = defaultBg;
  if (isImageBg) {
    slideBg = `url("${bgImage.replace(/\\/g, "/")}") center/cover no-repeat`;
  } else if (bgType === "custom") {
    slideBg = bgColor;
  } else if (bgType === "white") {
    slideBg = "#ffffff";
  } else if (bgType === "black") {
    slideBg = "#000000";
  }

  const btnStyle = (extra = {}) => ({
    cursor: "pointer",
    background: "transparent",
    border: `1px solid ${theme === "dark" ? "#444" : "#bbb"}`,
    borderRadius: "4px",
    padding: "3px 6px",
    color: theme === "dark" ? "#00ff99" : "#505050",
    fontWeight: "bold",
    lineHeight: 1,
    ...extra,
  });

  return (
    <div
      ref={(el) => (itemRefs.current[item.id] = el)}
      style={{
        perspective: "1200px",
        marginBottom: "20px",
        width: "100%",
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          position: "relative",
          width: "100%",
          transformStyle: "preserve-3d",
          transition: "transform 0.6s cubic-bezier(0.4, 0, 0.2, 1)",
          transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
          borderRadius: "10px",
          border: isEditing
            ? "2px solid #007bff"
            : isActive
              ? `2px solid ${theme === "dark" ? "#00ff99" : "#003399"}`
              : `1px solid ${theme === "dark" ? "#2a2a2a" : "#e0e0e0"}`,
          boxShadow: isActive
            ? "0 0 12px rgba(0,255,153,0.15)"
            : "0 2px 6px rgba(0,0,0,0.07)",
          background: theme === "dark" ? "#1a1a1a" : "#f8f8f8",
        }}
        onClick={() => {
          if (!isEditing && !editingRefId && !isFlipped) {
            if (hasCopiedItem) {
              pasteContent?.(item.id);
            } else {
              handleItemClick(item.id);
              handlePresent?.(item);
            }
          }
        }}
      >
        {/* ═══════════════════════════════════════════════════════════════════
            FRONT FACE: Toolbar + Native Virtual Slide Preview
           ═══════════════════════════════════════════════════════════════════ */}
        <div
          style={{
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
            width: "100%",
          }}
        >
          {/* ── Toolbar ── */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "8px 12px",
              borderBottom: `1px solid ${theme === "dark" ? "#2a2a2a" : "#eee"}`,
              background: theme === "dark" ? "#141414" : "#f4f4f4",
              borderRadius: "10px 10px 0 0",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <div
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  color: theme === "dark" ? "#00ff99" : "#003399",
                  opacity: 0.9,
                }}
              >
                {isCustomSlide ? (item.title || "Custom Slide") : `${item.book} ${item.chapter}:${item.verse}`}
              </div>

              {/* Multi-verse language badge indicator */}
              {cardLangMode !== "both" && (
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    padding: "2px 6px",
                    borderRadius: "4px",
                    background: theme === "dark" ? "#222" : "#e0e0e0",
                    color: theme === "dark" ? "#00ff99" : "#003399",
                    border: `1px solid ${theme === "dark" ? "#333" : "#ccc"}`,
                  }}
                >
                  {cardLangMode === "tamil" ? "Tamil Only" : "English Only"}
                </span>
              )}

              {/* Issue indicator dot */}
              {(() => {
                const verseKey = String(item.verse);
                const issueData = verseIssues[verseKey];
                if (issueData && issueData.count > 0) {
                  const dotColor = ISSUE_DOT_COLORS[issueData.status] || "#ffc107";
                  return (
                    <span
                      title={`${issueData.count} issue(s) — ${issueData.status}`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: "18px",
                        height: "18px",
                        borderRadius: "50%",
                        background: dotColor,
                        color: "#000",
                        fontSize: "10px",
                        fontWeight: 700,
                      }}
                    >
                      {issueData.count}
                    </span>
                  );
                }
                return null;
              })()}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
              {/* Report buttons */}
              {onReportVerse && !isEditing && user && (
                <>
                  <button
                    type="button"
                    title="Report issue with Tamil verse"
                    onClick={(e) => {
                      e.stopPropagation();
                      onReportVerse(item.book, item.chapter, item.verse, "Tamil");
                    }}
                    style={{
                      cursor: "pointer",
                      background: "transparent",
                      border: `1px solid ${theme === "dark" ? "#444" : "#bbb"}`,
                      borderRadius: "4px",
                      padding: "3px 4px",
                      color: "#ffc107",
                      fontSize: "11px",
                      fontWeight: "bold",
                      lineHeight: 1,
                      transition: "opacity 0.15s",
                      opacity: 0.6,
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.opacity = "1"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.opacity = "0.6"; }}
                  >
                    ⚠ TA
                  </button>
                  <button
                    type="button"
                    title="Report issue with English verse"
                    onClick={(e) => {
                      e.stopPropagation();
                      onReportVerse(item.book, item.chapter, item.verse, "NKJV");
                    }}
                    style={{
                      cursor: "pointer",
                      background: "transparent",
                      border: `1px solid ${theme === "dark" ? "#444" : "#bbb"}`,
                      borderRadius: "4px",
                      padding: "3px 4px",
                      color: "#ffc107",
                      fontSize: "11px",
                      fontWeight: "bold",
                      lineHeight: 1,
                      transition: "opacity 0.15s",
                      opacity: 0.6,
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.opacity = "1"; }}
                    onMouseLeave={(e) => { e.currentTarget.style.opacity = "0.6"; }}
                  >
                    ⚠ EN
                  </button>
                </>
              )}

              {/* Font Sizing Buttons */}
              <button
                type="button"
                onClick={(e) => handleFontSizeClick(-1, e)}
                style={btnStyle({ fontSize: "11px" })}
              >
                a-
              </button>
              <button
                type="button"
                onClick={(e) => handleFontReset(e)}
                style={btnStyle({ fontSize: "12px" })}
              >
                ↺
              </button>
              <button
                type="button"
                onClick={(e) => handleFontSizeClick(1, e)}
                style={btnStyle({ fontSize: "13px" })}
              >
                A+
              </button>

              <div
                style={{
                  width: "1px",
                  height: "16px",
                  background: "#444",
                  margin: "0 4px",
                }}
              />

              {/* 3D Flip Card Button */}
              {!isEditing && (
                <button
                  type="button"
                  title="Flip card for language & custom settings"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsFlipped(true);
                  }}
                  style={btnStyle({
                    fontSize: "11px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "3px 7px",
                    background: theme === "dark" ? "rgba(0, 255, 153, 0.1)" : "rgba(0, 51, 153, 0.08)",
                    border: `1px solid ${theme === "dark" ? "#00ff99" : "#003399"}`,
                    color: theme === "dark" ? "#00ff99" : "#003399",
                  })}
                >
                  <span>🔄</span>
                  <span>Flip / Settings</span>
                </button>
              )}

              {/* In-place Text Edit Toggle */}
              {!isEditing ? (
                <button
                  type="button"
                  title="Edit text directly on slide"
                  onClick={(e) => {
                    e.stopPropagation();
                    startEditingText(item);
                  }}
                  style={{
                    cursor: "pointer",
                    background: "transparent",
                    border: "none",
                    padding: "4px",
                  }}
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke={theme === "dark" ? "#888" : "#555"}
                    strokeWidth="2"
                  >
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                </button>
              ) : (
                <PrelistEditToolbar
                  applyStyle={applyStyle}
                  applyCustomFontSize={applyCustomFontSize}
                  saveTextEdit={saveTextEdit}
                  cancelTextEdit={cancelTextEdit}
                  itemId={item.id}
                />
              )}
            </div>
          </div>

          {/* ── Slide Preview: 4:3 Aspect Ratio Container (matching projector presentation values) ── */}
          <div
            style={{
              width: "100%",
              paddingTop: aspectRatioPadding,
              position: "relative",
              overflow: "hidden",
              borderRadius: "0 0 8px 8px",
              boxShadow:
                isActive && !isEditing
                  ? "0 0 0 3px #00ff99, 0 4px 15px rgba(0, 255, 153, 0.3)"
                  : theme === "dark"
                    ? "0 4px 12px rgba(0,0,0,0.5)"
                    : "0 4px 12px rgba(0,0,0,0.1)",
              transition: "box-shadow 0.2s ease-in-out",
            }}
            ref={containerRef}
          >
            {/* Transparent click capture overlay (normal mode only) */}
            {!isEditing && (
              <div
                tabIndex={0}
                role="button"
                aria-label={`Present ${indexStr}`}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: "100%",
                  zIndex: 2,
                  cursor: editingRefId ? "default" : "pointer",
                }}
                onClick={!editingRefId ? handlePresentClick : undefined}
                onKeyDown={(e) => {
                  if (!editingRefId && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    handlePresentClick(e);
                  }
                }}
              />
            )}

            {/* 1920×1080 Native Virtual Slide Container (Instant rendering, no iframe lag!) */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: `${VIRTUAL_W}px`,
                height: `${VIRTUAL_H}px`,
                transform: `scale(${scale})`,
                transformOrigin: "top left",
                background: slideBg,
                display: "flex",
                flexDirection: "column",
                userSelect: isEditing ? "text" : "none",
              }}
            >
              {/* ── Reference Area ── */}
              <div
                style={{
                  minHeight: `${refAreaMinHeight}px`,
                  flexShrink: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingTop: `${REF_PAD_TOP}px`,
                  paddingBottom: `${REF_PAD_BOTTOM}px`,
                }}
              >
                <div
                  ref={indexTextRef}
                  style={{
                    fontWeight: "bold",
                    fontFamily: '"TamilBibleFont", Arial, sans-serif',
                    color: textColor,
                    textDecoration: "underline",
                    textDecorationColor: refUnderlineRgba,
                    textUnderlineOffset: "5px",
                    textDecorationSkipInk: "none",
                    fontSize: `${refVW * vwUnit}px`,
                    textAlign: "center",
                    whiteSpace: "nowrap",
                    maxWidth: "96%",
                    overflow: "visible",
                    lineHeight: 1.25,
                    padding: "4px 8px",
                  }}
                >
                  {indexStr}
                </div>
              </div>

              {/* ── Verse Area (Flex Parent) ── */}
              <div
                ref={verseAreaRef}
                style={{
                  flex: 1,
                  minHeight: 0,
                  height: "100%",
                  maxHeight: "100%",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: verseAreaPadding,
                  boxSizing: "border-box",
                  overflow: "hidden",
                }}
              >
                {/* ── Verse Box (Constrained Container) ── */}
                <div
                  ref={boxRef}
                  style={{
                    width: "100%",
                    maxHeight: "94%",
                    overflow: "hidden",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: verseBoxJustify,
                    gap: "0",
                    textAlign: "center",
                  }}
                >
                  {showTamilOnCard && displayTamil && (
                    <div
                      className="verse-rich-text"
                      ref={(node) => {
                        tamilTextRef.current = node;
                        if (isEditing) tamilContentRef.current = node;
                      }}
                      contentEditable={isEditing}
                      suppressContentEditableWarning={true}
                      dangerouslySetInnerHTML={{ __html: displayTamil }}
                      style={{
                        display: tamilEnabled ? "block" : "none",
                        order: tamilOrder,
                        fontFamily: '"TamilBibleFont", Arial, sans-serif',
                        fontWeight: 900,
                        lineHeight: tamilLineHeight,
                        color: textColor,
                        fontSize: `${(fittedFontSizes?.tamil || baseTamilVW) * vwUnit}px`,
                        whiteSpace: "pre-wrap",
                        width: "100%",
                        outline: isEditing ? "2px dashed #007bff" : "none",
                        outlineOffset: "4px",
                        border: "none",
                        padding: "0 0 0.35em 0",
                        textDecorationSkipInk: "none",
                        WebkitTextDecorationSkipInk: "none",
                        wordBreak: "keep-all",
                        overflowWrap: "anywhere",
                      }}
                    />
                  )}
                  {englishEnabled && displayEnglish && (
                    <div
                      className="verse-rich-text"
                      ref={(node) => {
                        engTextRef.current = node;
                        if (isEditing) englishContentRef.current = node;
                      }}
                      contentEditable={isEditing}
                      suppressContentEditableWarning={true}
                      dangerouslySetInnerHTML={{ __html: displayEnglish }}
                      style={{
                        display: englishEnabled ? "block" : "none",
                        order: englishOrder,
                        fontWeight: 600,
                        lineHeight: englishLineHeight,
                        color: textColor,
                        fontSize: `${(fittedFontSizes?.eng || baseEngVW) * vwUnit}px`,
                        whiteSpace: "pre-wrap",
                        width: "100%",
                        opacity: 0.95,
                        outline: isEditing ? "2px dashed #007bff" : "none",
                        outlineOffset: "4px",
                        border: "none",
                        padding: "0 0 0.35em 0",
                        textDecorationSkipInk: "none",
                        WebkitTextDecorationSkipInk: "none",
                        wordBreak: "keep-all",
                        overflowWrap: "anywhere",
                      }}
                    />
                  )}
                </div>
              </div>

              {/* Watermark */}
              {settings?.customWatermark && (
                <div
                  style={{
                    position: "absolute",
                    bottom: "15px",
                    right: "25px",
                    fontSize: `${1.5 * vwUnit}px`,
                    color: textColor,
                    opacity: watermarkOpacity,
                    zIndex: 100,
                  }}
                >
                  {settings.customWatermark}
                </div>
              )}
            </div>
          </div>

          {/* ── Slide Properties Panel (In-place Edit Mode Only) ── */}
          {isEditing && (
            <div
              style={{
                padding: "12px 15px",
                background: theme === "dark" ? "#0f0e0eff" : "#fff",
                borderTop: theme === "dark" ? "1px solid #333" : "1px solid #e0e0e0",
                borderRadius: "0 0 8px 8px",
                display: "flex",
                flexWrap: "wrap",
                gap: "15px",
                fontSize: "13px",
                color: theme === "dark" ? "#ccc" : "#444",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontWeight: "bold" }}>Ref Top Padding (vh)</label>
                <input
                  type="number"
                  step="0.5"
                  value={layout.indexPaddingTop !== undefined ? layout.indexPaddingTop : 4}
                  onChange={(e) => handleLayoutChange("indexPaddingTop", Number(e.target.value))}
                  style={{
                    padding: "4px",
                    borderRadius: "4px",
                    border: "1px solid #555",
                    background: theme === "dark" ? "#222" : "#fff",
                    color: theme === "dark" ? "#fff" : "#000",
                    width: "80px",
                  }}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontWeight: "bold" }}>Verse Top Padding (vh)</label>
                <input
                  type="number"
                  step="0.5"
                  value={
                    layout.versePaddingTop !== undefined
                      ? layout.versePaddingTop
                      : isSmallMedium && isSingle
                        ? 0.5
                        : 1
                  }
                  onChange={(e) => handleLayoutChange("versePaddingTop", Number(e.target.value))}
                  style={{
                    padding: "4px",
                    borderRadius: "4px",
                    border: "1px solid #555",
                    background: theme === "dark" ? "#222" : "#fff",
                    color: theme === "dark" ? "#fff" : "#000",
                    width: "80px",
                  }}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontWeight: "bold" }}>Tamil Line Height</label>
                <input
                  type="number"
                  step="0.05"
                  value={
                    layout.tamilLineHeight !== undefined
                      ? layout.tamilLineHeight
                      : isSingle
                        ? 1.28
                        : 1.35
                  }
                  onChange={(e) => handleLayoutChange("tamilLineHeight", Number(e.target.value))}
                  style={{
                    padding: "4px",
                    borderRadius: "4px",
                    border: "1px solid #555",
                    background: theme === "dark" ? "#222" : "#fff",
                    color: theme === "dark" ? "#fff" : "#000",
                    width: "80px",
                  }}
                />
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <label style={{ fontWeight: "bold" }}>English Line Height</label>
                <input
                  type="number"
                  step="0.05"
                  value={
                    layout.englishLineHeight !== undefined
                      ? layout.englishLineHeight
                      : 1.35
                  }
                  onChange={(e) => handleLayoutChange("englishLineHeight", Number(e.target.value))}
                  style={{
                    padding: "4px",
                    borderRadius: "4px",
                    border: "1px solid #555",
                    background: theme === "dark" ? "#222" : "#fff",
                    color: theme === "dark" ? "#fff" : "#000",
                    width: "80px",
                  }}
                />
              </div>
            </div>
          )}
        </div>

        {/* ═══════════════════════════════════════════════════════════════════
            BACK FACE: Per-Card Settings (Language, Font Size, Editable Text)
           ═══════════════════════════════════════════════════════════════════ */}
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            boxSizing: "border-box",
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
            transform: "rotateY(180deg)",
            background: theme === "dark" ? "#161616" : "#ffffff",
            borderRadius: "10px",
            display: "flex",
            flexDirection: "column",
            overflowY: "auto",
            zIndex: isFlipped ? 10 : -1,
            pointerEvents: isFlipped ? "auto" : "none",
            boxShadow: theme === "dark" ? "inset 0 0 15px rgba(0,0,0,0.6)" : "inset 0 0 10px rgba(0,0,0,0.05)",
          }}
        >
          {/* Back Header */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "10px 14px",
              borderBottom: `1px solid ${theme === "dark" ? "#2a2a2a" : "#eee"}`,
              background: theme === "dark" ? "#121212" : "#f5f5f5",
              position: "sticky",
              top: 0,
              zIndex: 3,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
              <span style={{ fontSize: "14px" }}>⚙️</span>
              <span
                style={{
                  fontWeight: 700,
                  fontSize: "13px",
                  color: theme === "dark" ? "#00ff99" : "#003399",
                }}
              >
                Card Customization — {item.book} {item.chapter}:{item.verse}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsFlipped(false)}
              style={btnStyle({
                display: "flex",
                alignItems: "center",
                gap: "4px",
                fontSize: "12px",
                padding: "4px 10px",
                background: theme === "dark" ? "rgba(0, 255, 153, 0.15)" : "#e6f0ff",
                border: `1px solid ${theme === "dark" ? "#00ff99" : "#003399"}`,
                color: theme === "dark" ? "#00ff99" : "#003399",
              })}
            >
              <span>↩</span>
              <span>Flip Back</span>
            </button>
          </div>

          {/* Back Content Body */}
          <div
            style={{
              padding: "14px 16px",
              display: "flex",
              flexDirection: "column",
              gap: "14px",
              fontSize: "13px",
              color: theme === "dark" ? "#e0e0e0" : "#333",
              overflowY: "auto",
              flex: 1,
            }}
          >
            {/* Live Editable Slide Preview on Flip Card */}
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "8px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontWeight: 700, fontSize: "12px", color: theme === "dark" ? "#00ff99" : "#003399" }}>
                    Edit Directly in Slide:
                  </span>
                  <span style={{ fontSize: "11px", opacity: 0.7 }}>
                    Click text to edit • Select text &amp; press Ctrl+B / Ctrl+I / Ctrl+U
                  </span>
                </div>
                <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => formatCardText(activeBackEditorRef, "bold")}
                    title="Bold (Ctrl+B)"
                    style={btnStyle({ fontWeight: 800, padding: "4px 9px" })}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => formatCardText(activeBackEditorRef, "italic")}
                    title="Italic (Ctrl+I)"
                    style={btnStyle({ fontStyle: "italic", padding: "4px 9px" })}
                  >
                    I
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => formatCardText(activeBackEditorRef, "underline")}
                    title="Underline (Ctrl+U)"
                    style={btnStyle({ textDecoration: "underline", padding: "4px 9px" })}
                  >
                    U
                  </button>
                </div>
              </div>
              <div
                ref={backPreviewRef}
                style={{
                  width: "100%",
                  paddingTop: aspectRatioPadding,
                  position: "relative",
                  overflow: "hidden",
                  borderRadius: "8px",
                  border: '1px solid ' + (theme === "dark" ? "#333" : "#ccc"),
                  boxShadow: "0 2px 10px rgba(0,0,0,0.25)",
                  background: slideBg,
                }}
              >
                <div
                  style={{
                    position: "absolute",
                    top: 0,
                    left: 0,
                    width: `${VIRTUAL_W}px`,
                    height: `${VIRTUAL_H}px`,
                    transform: `scale(${backScale})`,
                    transformOrigin: "top left",
                    background: slideBg,
                    display: "flex",
                    flexDirection: "column",
                    userSelect: "none",
                  }}
                >
                  {/* Reference */}
                  <div
                    style={{
                      minHeight: `${refAreaMinHeight}px`,
                      flexShrink: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingTop: `${REF_PAD_TOP}px`,
                      paddingBottom: `${REF_PAD_BOTTOM}px`,
                    }}
                  >
                    <div
                      style={{
                        fontWeight: "bold",
                        fontFamily: '"TamilBibleFont", Arial, sans-serif',
                        color: textColor,
                        textDecoration: "underline",
                        textDecorationColor: refUnderlineRgba,
                        textUnderlineOffset: "6px",
                        textDecorationSkipInk: "none",
                        fontSize: `${refVW * vwUnit}px`,
                        textAlign: "center",
                        whiteSpace: "nowrap",
                        maxWidth: "96%",
                        lineHeight: 1.25,
                        padding: "4px 8px",
                      }}
                    >
                      {indexStr}
                    </div>
                  </div>

                  {/* Verse Area */}
                  <div
                    style={{
                      flex: 1,
                      minHeight: 0,
                      boxSizing: "border-box",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      padding: verseAreaPadding,
                      overflow: "hidden",
                    }}
                  >
                    <div
                      style={{
                        width: "100%",
                        maxHeight: "94%",
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: verseBoxJustify,
                        gap: `${1.2 * vhUnit}px`,
                        textAlign: "center",
                        overflow: "hidden",
                      }}
                    >
                      {showTamilOnCard && editTextTamil !== null && (
                        <div
                          className="verse-rich-text"
                          ref={tamilEditorRef}
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => { activeBackEditorRef.current = tamilEditorRef.current; }}
                          onInput={(e) => syncEditorHtml(e.currentTarget)}
                          onKeyDown={(e) => handleBackEditorKeyDown(e, tamilEditorRef)}
                          dangerouslySetInnerHTML={{ __html: editTextTamil }}
                          style={{
                            fontFamily: '"TamilBibleFont", Arial, sans-serif',
                            fontWeight: 900,
                            color: textColor,
                            lineHeight: tamilLineHeight,
                            wordBreak: "keep-all",
                            overflowWrap: "anywhere",
                            fontSize: `${(fittedFontSizes?.tamil || baseTamilVW) * vwUnit}px`,
                            maxWidth: "100%",
                            width: "100%",
                            boxSizing: "border-box",
                            order: tamilOrder,
                            cursor: "text",
                            userSelect: "text",
                            outline: "1px dashed rgba(0, 255, 153, 0.35)",
                            outlineOffset: "2px",
                            borderRadius: "4px",
                            padding: "4px 8px",
                          }}
                        />
                      )}
                      {showEnglishOnCard && editTextEnglish !== null && (
                        <div
                          className="verse-rich-text"
                          ref={englishEditorRef}
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => { activeBackEditorRef.current = englishEditorRef.current; }}
                          onInput={(e) => syncEditorHtml(e.currentTarget)}
                          onKeyDown={(e) => handleBackEditorKeyDown(e, englishEditorRef)}
                          dangerouslySetInnerHTML={{ __html: editTextEnglish }}
                          style={{
                            fontFamily: "Arial, sans-serif",
                            fontWeight: 600,
                            color: textColor,
                            lineHeight: englishLineHeight,
                            wordBreak: "keep-all",
                            overflowWrap: "anywhere",
                            fontSize: `${(fittedFontSizes?.eng || baseEngVW) * vwUnit}px`,
                            maxWidth: "100%",
                            width: "100%",
                            boxSizing: "border-box",
                            order: englishOrder,
                            cursor: "text",
                            userSelect: "text",
                            outline: "1px dashed rgba(0, 255, 153, 0.35)",
                            outlineOffset: "2px",
                            borderRadius: "4px",
                            padding: "4px 8px",
                          }}
                        />
                      )}
                    </div>
                  </div>

                  {/* Watermark */}
                  {settings?.customWatermark && (
                    <div
                      style={{
                        position: "absolute",
                        bottom: `${1.5 * vhUnit}px`,
                        right: `${2.5 * vwUnit}px`,
                        fontSize: `${1.5 * vwUnit}px`,
                        opacity: watermarkOpacity,
                        color: textColor,
                      }}
                    >
                      {settings.customWatermark}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Section 1: Language Selection */}
            <div>
              <div
                style={{
                  fontWeight: 700,
                  marginBottom: "6px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <span>Display Language / Translation:</span>
                {verseCount > 1 && (
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 600,
                      color: theme === "dark" ? "#888" : "#666",
                    }}
                  >
                    ({verseCount} verses)
                  </span>
                )}
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {[
                  { id: "both", label: "Both (Tamil + NKJV)" },
                  { id: "tamil", label: "Tamil Only" },
                  { id: "english", label: "English Only (NKJV)" },
                ].map((opt) => {
                  const isSelected = cardLangMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleLanguageChange(opt.id)}
                      style={{
                        cursor: "pointer",
                        padding: "6px 12px",
                        borderRadius: "6px",
                        fontSize: "12px",
                        fontWeight: isSelected ? 700 : 500,
                        border: isSelected
                          ? `2px solid ${theme === "dark" ? "#00ff99" : "#003399"}`
                          : `1px solid ${theme === "dark" ? "#333" : "#ccc"}`,
                        background: isSelected
                          ? theme === "dark"
                            ? "#00ff99"
                            : "#003399"
                          : theme === "dark"
                            ? "#222"
                            : "#fafafa",
                        color: isSelected
                          ? theme === "dark"
                            ? "#000"
                            : "#fff"
                          : theme === "dark"
                            ? "#ddd"
                            : "#444",
                        transition: "all 0.15s ease",
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              {verseCount > 1 && (
                <div
                  style={{
                    marginTop: "6px",
                    fontSize: "11px",
                    color: theme === "dark" ? "#9ed8bb" : "#2e7d32",
                    background: theme === "dark" ? "rgba(0, 255, 153, 0.08)" : "rgba(46, 125, 50, 0.08)",
                    padding: "6px 10px",
                    borderRadius: "4px",
                    borderLeft: "3px solid #66bb6a",
                  }}
                >
                  💡 <strong>Tip:</strong> English verse for multi-verse is optional. Selecting <strong>Tamil Only</strong> allows multiple verses to fill the slide with a larger, highly readable font.
                </div>
              )}
            </div>

            {/* Section 4: Action Footer */}
            <div
              style={{
                display: "flex",
                gap: "10px",
                justifyContent: "flex-end",
                marginTop: "4px",
                paddingTop: "10px",
                borderTop: `1px solid ${theme === "dark" ? "#2a2a2a" : "#eee"}`,
              }}
            >
              <button
                type="button"
                onClick={handleResetCardText}
                style={btnStyle({
                  padding: "6px 12px",
                  color: "#ff5252",
                  borderColor: "#ff5252",
                  fontSize: "12px",
                })}
              >
                Reset to Default
              </button>
              <button
                type="button"
                onClick={handleSaveCardSettings}
                style={{
                  cursor: "pointer",
                  padding: "6px 16px",
                  borderRadius: "4px",
                  background: theme === "dark" ? "#00ff99" : "#003399",
                  color: theme === "dark" ? "#000" : "#fff",
                  fontWeight: 700,
                  fontSize: "12px",
                  border: "none",
                }}
              >
                Save & Apply
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PrelistVerseCard;
