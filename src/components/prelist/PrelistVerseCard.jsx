import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import toast from "react-hot-toast";
import PrelistEditToolbar from "./PrelistEditToolbar";
import SlideEditorToolbar from "./SlideEditorToolbar";
import SlideRenderer from "../presentation/SlideRenderer";
import { normalizeSlideStyle } from "../presentation/slideDefaults";
import { buildPresentationPayload } from "../../hooks/usePresentation";
import { resolvePresentationDimensions } from "../../utils/presentationDimensions";
import { getTamilBookName } from "../../utils/bibleBooks";

const ISSUE_DOT_COLORS = {
  reported: "#ffc107",
  resolved: "#66bb6a",
};

const MAX_HISTORY = 40;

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
  const [localFontOffset, setLocalFontOffset] = useState(item.fontSizeOffset || 0);
  const tamilEditorRef = useRef(null);
  const englishEditorRef = useRef(null);
  const activeBackEditorRef = useRef(null);

  // 3D Flip Card State & Editor Draft State
  const [isFlipped, setIsFlipped] = useState(false);
  const [editTextTamil, setEditTextTamil] = useState(displayTamil || "");
  const [editTextEnglish, setEditTextEnglish] = useState(displayEnglish || "");
  const editTamilHtmlRef = useRef(displayTamil || "");
  const editEnglishHtmlRef = useRef(displayEnglish || "");

  const [draftSlideStyle, setDraftSlideStyle] = useState(() => normalizeSlideStyle(item.slideStyle));
  const draftSlideStyleRef = useRef(draftSlideStyle);
  useEffect(() => {
    draftSlideStyleRef.current = draftSlideStyle;
  }, [draftSlideStyle]);
  const [selectedBlock, setSelectedBlock] = useState("verse");
  const [overflowState, setOverflowState] = useState({ verse: false, ref: false });
  const [fittedSizes, setFittedSizes] = useState(null);

  // Undo / Redo history for editor sessions
  const historyRef = useRef([]);
  const futureRef = useRef([]);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  const syncHistoryMeta = useCallback(() => {
    setHistoryMeta({
      canUndo: historyRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    });
  }, []);

  const pushHistorySnapshot = useCallback(
    (styleSnap, tamilSnap, engSnap, offsetSnap) => {
      historyRef.current = [
        ...historyRef.current.slice(-(MAX_HISTORY - 1)),
        {
          slideStyle: JSON.parse(JSON.stringify(styleSnap)),
          tamilHtml: tamilSnap,
          englishHtml: engSnap,
          fontSizeOffset: offsetSnap,
        },
      ];
      futureRef.current = [];
      syncHistoryMeta();
    },
    [syncHistoryMeta]
  );

  // Verse count calculation
  const verseCount = useMemo(() => {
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
  }, [item.versesPayload, item.verse, displayTamil]);

  const initialLangMode = item.languageMode || (verseCount >= 3 ? "tamil" : "both");
  const [cardLangMode, setCardLangMode] = useState(initialLangMode);

  useEffect(() => {
    setLocalFontOffset(item.fontSizeOffset || 0);
  }, [item.fontSizeOffset]);

  useEffect(() => {
    setDraftSlideStyle(normalizeSlideStyle(item.slideStyle));
  }, [item.slideStyle]);

  useEffect(() => {
    if (item.languageMode) {
      setCardLangMode(item.languageMode);
    }
  }, [item.languageMode]);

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

  // Reference string
  const isCustomSlide = item.type === "custom";
  const bookName = item.book || (isCustomSlide ? "Custom Slide" : "");
  const tamilBook = isCustomSlide ? "" : getTamilBookName(bookName);
  const indexStr = isCustomSlide
    ? item.title || item.name || "Custom Slide"
    : item.chapter || item.verse
      ? `${tamilBook} (${bookName}) ${item.chapter}:${item.verse}`
      : bookName || "Slide";

  const isSingle = verseCount === 1 && !indexStr.includes(",") && !indexStr.includes("-");

  // Per-card language configuration
  const showTamilOnCard = cardLangMode === "both" || cardLangMode === "tamil";
  const showEnglishOnCard = cardLangMode === "both" || cardLangMode === "english";
  const tamilEnabled = settings?.isTamilEnabled !== false && showTamilOnCard;
  const englishEnabled = settings?.isEnglishEnabled !== false && showEnglishOnCard;

  // Authoritative logical presentation dimensions (never hardcoded 16:9!)
  const dimensions = useMemo(() => resolvePresentationDimensions(settings), [settings]);
  const aspectRatioPadding = `${(dimensions.height / dimensions.width) * 100}%`;

  const activeLayoutOverrides = pendingLayoutOverrides || item.layoutOverrides || {};

  // Build normalized payload using the SINGLE shared payload builder
  const frontPayload = useMemo(
    () =>
      buildPresentationPayload({
        viewMode: "prelist",
        type: isCustomSlide ? "custom" : "bible",
        customHtml: item.customHtml || "",
        customFontSize: item.customFontSize || "7vw",
        tamilText: showTamilOnCard ? displayTamil || "" : "",
        englishText: showEnglishOnCard ? displayEnglish || "" : "",
        index: indexStr,
        fontSizeOffset: localFontOffset,
        layoutOverrides: activeLayoutOverrides,
        slideStyle: item.slideStyle || null,
        settings: {
          ...settings,
          presentationLayout: "fullscreen",
          isTamilEnabled: tamilEnabled,
          isEnglishEnabled: englishEnabled,
        },
      }),
    [
      isCustomSlide,
      item.customHtml,
      item.customFontSize,
      item.slideStyle,
      showTamilOnCard,
      showEnglishOnCard,
      displayTamil,
      displayEnglish,
      indexStr,
      localFontOffset,
      activeLayoutOverrides,
      settings,
      tamilEnabled,
      englishEnabled,
    ]
  );

  const backEditorPayload = useMemo(
    () =>
      buildPresentationPayload({
        viewMode: "prelist",
        type: isCustomSlide ? "custom" : "bible",
        customHtml: item.customHtml || "",
        customFontSize: item.customFontSize || "7vw",
        tamilText: showTamilOnCard ? editTextTamil || "" : "",
        englishText: showEnglishOnCard ? editTextEnglish || "" : "",
        index: indexStr,
        fontSizeOffset: localFontOffset,
        layoutOverrides: activeLayoutOverrides,
        slideStyle: draftSlideStyle,
        settings: {
          ...settings,
          presentationLayout: "fullscreen",
          isTamilEnabled: tamilEnabled,
          isEnglishEnabled: englishEnabled,
        },
      }),
    [
      isCustomSlide,
      item.customHtml,
      item.customFontSize,
      showTamilOnCard,
      showEnglishOnCard,
      editTextTamil,
      editTextEnglish,
      indexStr,
      localFontOffset,
      activeLayoutOverrides,
      draftSlideStyle,
      settings,
      tamilEnabled,
      englishEnabled,
    ]
  );

  // Push live updates immediately to presentation window when this card is active
  const pushLiveIfActive = useCallback(
    (overrides = {}) => {
      if (isActive && onLivePreviewUpdate) {
        onLivePreviewUpdate(
          item,
          overrides.fontSizeOffset !== undefined ? overrides.fontSizeOffset : localFontOffset,
          {
            tamilHtml: overrides.tamilHtml !== undefined ? overrides.tamilHtml : editTamilHtmlRef.current,
            englishHtml: overrides.englishHtml !== undefined ? overrides.englishHtml : editEnglishHtmlRef.current,
            slideStyle: overrides.slideStyle !== undefined ? overrides.slideStyle : draftSlideStyle,
            layoutOverrides: overrides.layoutOverrides !== undefined ? overrides.layoutOverrides : activeLayoutOverrides,
            languageMode: overrides.languageMode,
            showTamil: overrides.showTamil,
            showEnglish: overrides.showEnglish,
          }
        );
      }
    },
    [isActive, onLivePreviewUpdate, item, localFontOffset, draftSlideStyle, activeLayoutOverrides]
  );

  const handleStyleChange = useCallback(
    (patch, recordHistory = true) => {
      const prev = draftSlideStyleRef.current;
      if (recordHistory) {
        pushHistorySnapshot(prev, editTamilHtmlRef.current, editEnglishHtmlRef.current, localFontOffset);
      }
      const next = normalizeSlideStyle({ ...prev, ...patch });
      draftSlideStyleRef.current = next;
      setDraftSlideStyle(next);
      pushLiveIfActive({ slideStyle: next });
    },
    [pushHistorySnapshot, localFontOffset, pushLiveIfActive]
  );

  const handleBoxPatch = useCallback(
    (blockId, patch, recordHistory = true) => {
      const boxKey = blockId === "reference" ? "referenceBox" : "textBox";
      const prev = draftSlideStyleRef.current;
      if (recordHistory) {
        pushHistorySnapshot(prev, editTamilHtmlRef.current, editEnglishHtmlRef.current, localFontOffset);
      }
      const next = normalizeSlideStyle({
        ...prev,
        [boxKey]: {
          ...prev[boxKey],
          ...patch,
        },
      });
      draftSlideStyleRef.current = next;
      setDraftSlideStyle(next);
      pushLiveIfActive({ slideStyle: next });
    },
    [pushHistorySnapshot, localFontOffset, pushLiveIfActive]
  );

  const handlePaddingChange = useCallback(
    (edge, value) => {
      const prev = draftSlideStyleRef.current;
      pushHistorySnapshot(prev, editTamilHtmlRef.current, editEnglishHtmlRef.current, localFontOffset);
      const next = normalizeSlideStyle({
        ...prev,
        padding: {
          ...prev.padding,
          [edge]: value,
        },
      });
      draftSlideStyleRef.current = next;
      setDraftSlideStyle(next);
      pushLiveIfActive({ slideStyle: next });
    },
    [pushHistorySnapshot, localFontOffset, pushLiveIfActive]
  );

  const handleBlockDragLive = useCallback(
    (blockId, nextRect) => {
      handleBoxPatch(blockId, nextRect, false);
    },
    [handleBoxPatch]
  );

  const dragStartStyleRef = useRef(null);
  const handleSelectBlock = useCallback(
    (blockId) => {
      setSelectedBlock(blockId);
      if (blockId) {
        dragStartStyleRef.current = JSON.parse(JSON.stringify(draftSlideStyle));
      }
    },
    [draftSlideStyle]
  );

  const handleBlockDragEnd = useCallback(() => {
    if (dragStartStyleRef.current) {
      pushHistorySnapshot(
        dragStartStyleRef.current,
        editTamilHtmlRef.current,
        editEnglishHtmlRef.current,
        localFontOffset
      );
      dragStartStyleRef.current = JSON.parse(JSON.stringify(draftSlideStyle));
    }
  }, [pushHistorySnapshot, localFontOffset, draftSlideStyle]);

  const handleUndo = useCallback(() => {
    if (historyRef.current.length === 0) return;
    const prev = historyRef.current.pop();
    futureRef.current.push({
      slideStyle: JSON.parse(JSON.stringify(draftSlideStyle)),
      tamilHtml: editTamilHtmlRef.current,
      englishHtml: editEnglishHtmlRef.current,
      fontSizeOffset: localFontOffset,
    });
    setDraftSlideStyle(prev.slideStyle);
    setEditTextTamil(prev.tamilHtml);
    setEditTextEnglish(prev.englishHtml);
    editTamilHtmlRef.current = prev.tamilHtml;
    editEnglishHtmlRef.current = prev.englishHtml;
    if (tamilEditorRef.current) tamilEditorRef.current.innerHTML = prev.tamilHtml;
    if (englishEditorRef.current) englishEditorRef.current.innerHTML = prev.englishHtml;
    setLocalFontOffset(prev.fontSizeOffset);
    syncHistoryMeta();
    pushLiveIfActive({
      slideStyle: prev.slideStyle,
      tamilHtml: prev.tamilHtml,
      englishHtml: prev.englishHtml,
      fontSizeOffset: prev.fontSizeOffset,
    });
  }, [draftSlideStyle, localFontOffset, syncHistoryMeta, pushLiveIfActive]);

  const handleRedo = useCallback(() => {
    if (futureRef.current.length === 0) return;
    const next = futureRef.current.pop();
    historyRef.current.push({
      slideStyle: JSON.parse(JSON.stringify(draftSlideStyle)),
      tamilHtml: editTamilHtmlRef.current,
      englishHtml: editEnglishHtmlRef.current,
      fontSizeOffset: localFontOffset,
    });
    setDraftSlideStyle(next.slideStyle);
    setEditTextTamil(next.tamilHtml);
    setEditTextEnglish(next.englishHtml);
    editTamilHtmlRef.current = next.tamilHtml;
    editEnglishHtmlRef.current = next.englishHtml;
    if (tamilEditorRef.current) tamilEditorRef.current.innerHTML = next.tamilHtml;
    if (englishEditorRef.current) englishEditorRef.current.innerHTML = next.englishHtml;
    setLocalFontOffset(next.fontSizeOffset);
    syncHistoryMeta();
    pushLiveIfActive({
      slideStyle: next.slideStyle,
      tamilHtml: next.tamilHtml,
      englishHtml: next.englishHtml,
      fontSizeOffset: next.fontSizeOffset,
    });
  }, [draftSlideStyle, localFontOffset, syncHistoryMeta, pushLiveIfActive]);

  const handleFontSizeStep = useCallback(
    (delta) => {
      if (draftSlideStyle.fitMode === "fixed") {
        const stepPx = Math.round(dimensions.width * 0.005);
        if (selectedBlock === "reference") {
          const cur = draftSlideStyle.refFontSize || fittedSizes?.refFontPx || 80;
          handleStyleChange({ refFontSize: Math.max(16, Math.min(300, cur + delta * stepPx)) });
        } else {
          const curT = draftSlideStyle.tamilFontSize || fittedSizes?.tamilFontPx || 90;
          const curE = draftSlideStyle.englishFontSize || fittedSizes?.engFontPx || 72;
          handleStyleChange({
            tamilFontSize: Math.max(16, Math.min(360, curT + delta * stepPx)),
            englishFontSize: Math.max(14, Math.min(320, curE + delta * Math.round(stepPx * 0.8))),
          });
        }
      } else {
        pushHistorySnapshot(draftSlideStyle, editTamilHtmlRef.current, editEnglishHtmlRef.current, localFontOffset);
        const nextOffset = Math.max(-15, Math.min(15, localFontOffset + delta));
        setLocalFontOffset(nextOffset);
        pushLiveIfActive({ fontSizeOffset: nextOffset });
      }
    },
    [draftSlideStyle, dimensions.width, selectedBlock, fittedSizes, handleStyleChange, pushHistorySnapshot, localFontOffset, pushLiveIfActive]
  );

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
    const updates = {
      languageMode: mode,
      showEnglish: mode === "both" || mode === "english",
      showTamil: mode === "both" || mode === "tamil",
    };
    if (updateQueueItem) {
      updateQueueItem(item.id, updates);
    }
    pushLiveIfActive(updates);
  };

  const handleResetLayout = () => {
    pushHistorySnapshot(draftSlideStyle, editTamilHtmlRef.current, editEnglishHtmlRef.current, localFontOffset);
    const resetStyle = normalizeSlideStyle(null);
    setDraftSlideStyle(resetStyle);
    setLocalFontOffset(0);
    pushLiveIfActive({ slideStyle: resetStyle, fontSizeOffset: 0 });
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
        slideStyle: draftSlideStyle,
        languageMode: cardLangMode,
        showEnglish: cardLangMode === "both" || cardLangMode === "english",
        showTamil: cardLangMode === "both" || cardLangMode === "tamil",
      });
    }
    pushLiveIfActive({
      tamilHtml: finalTamilHtml,
      englishHtml: finalEnglishHtml,
      fontSizeOffset: localFontOffset,
      slideStyle: draftSlideStyle,
    });
    historyRef.current = [];
    futureRef.current = [];
    syncHistoryMeta();
    toast.success("Card settings saved!");
    setIsFlipped(false);
  };

  const handleResetCardText = () => {
    const defaultMode = verseCount >= 3 ? "tamil" : "both";
    const defaultStyle = normalizeSlideStyle(null);
    setCardLangMode(defaultMode);
    setDraftSlideStyle(defaultStyle);
    setLocalFontOffset(0);
    if (updateQueueItem) {
      updateQueueItem(item.id, {
        tamilHtml: null,
        englishHtml: null,
        slideStyle: null,
        layoutOverrides: null,
        languageMode: defaultMode,
        showEnglish: defaultMode !== "tamil",
        showTamil: true,
        fontSizeOffset: 0,
      });
    }
    historyRef.current = [];
    futureRef.current = [];
    syncHistoryMeta();
    toast.success("Reset to default scripture!");
    setIsFlipped(false);
  };

  const formatCardText = (command) => {
    const selection = window.getSelection();
    const editor = activeBackEditorRef.current;
    // If text is actively selected inside an editor, apply inline rich-text formatting
    if (editor && selection && selection.rangeCount > 0 && !selection.isCollapsed && editor.contains(selection.anchorNode)) {
      pushHistorySnapshot(draftSlideStyle, editTamilHtmlRef.current, editEnglishHtmlRef.current, localFontOffset);
      editor.focus();
      document.execCommand(command, false, null);
      if (editor === tamilEditorRef.current) {
        editTamilHtmlRef.current = editor.innerHTML;
      } else if (editor === englishEditorRef.current) {
        editEnglishHtmlRef.current = editor.innerHTML;
      }
      pushLiveIfActive({
        tamilHtml: editTamilHtmlRef.current,
        englishHtml: editEnglishHtmlRef.current,
      });
      return;
    }

    // Otherwise toggle block-level style property
    if (command === "bold") {
      handleStyleChange({ bold: draftSlideStyle.bold === true ? false : true });
    } else if (command === "italic") {
      handleStyleChange({ italic: !draftSlideStyle.italic });
    } else if (command === "underline") {
      handleStyleChange({ underline: !draftSlideStyle.underline });
    }
  };

  const handleBackEditorKeyDown = (e, target) => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === "b") {
        e.preventDefault();
        formatCardText("bold");
      } else if (key === "i") {
        e.preventDefault();
        formatCardText("italic");
      } else if (key === "u") {
        e.preventDefault();
        formatCardText("underline");
      } else if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === "y" || (key === "z" && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    }
    if (target === "tamil" && tamilEditorRef.current) {
      activeBackEditorRef.current = tamilEditorRef.current;
    } else if (target === "english" && englishEditorRef.current) {
      activeBackEditorRef.current = englishEditorRef.current;
    }
  };

  const handleLayoutOverrideChange = (key, value) => {
    const nextOverrides = {
      ...activeLayoutOverrides,
      [key]: value,
    };
    if (setPendingLayoutOverrides) {
      setPendingLayoutOverrides(nextOverrides);
    }
    pushLiveIfActive({ layoutOverrides: nextOverrides });
  };

  const accent = theme === "dark" ? "#00ff99" : "#003399";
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
        perspective: "1400px",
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
          transition: "transform 0.55s cubic-bezier(0.4, 0, 0.2, 1)",
          transform: isFlipped ? "rotateY(180deg)" : "rotateY(0deg)",
          borderRadius: "10px",
          border: isEditing
            ? "2px solid #007bff"
            : isActive
              ? `2px solid ${accent}`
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
            FRONT FACE: Toolbar + Shared SlideRenderer Preview
           ═══════════════════════════════════════════════════════════════════ */}
        <div
          style={{
            backfaceVisibility: "hidden",
            WebkitBackfaceVisibility: "hidden",
            width: "100%",
          }}
        >
          {/* Toolbar */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "6px",
              padding: "8px 12px",
              borderBottom: `1px solid ${theme === "dark" ? "#2a2a2a" : "#eee"}`,
              background: theme === "dark" ? "#141414" : "#f4f4f4",
              borderRadius: "10px 10px 0 0",
              minWidth: 0,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flexWrap: "wrap" }}>
              <div
                style={{
                  fontSize: "13px",
                  fontWeight: 700,
                  color: accent,
                  opacity: 0.9,
                }}
              >
                {isCustomSlide ? item.title || "Custom Slide" : `${item.book} ${item.chapter}:${item.verse}`}
              </div>

              {cardLangMode !== "both" && (
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    padding: "2px 6px",
                    borderRadius: "4px",
                    background: theme === "dark" ? "#222" : "#e0e0e0",
                    color: accent,
                    border: `1px solid ${theme === "dark" ? "#333" : "#ccc"}`,
                  }}
                >
                  {cardLangMode === "tamil" ? "Tamil Only" : "English Only"}
                </span>
              )}

              <span
                style={{
                  fontSize: "10px",
                  opacity: 0.55,
                  fontWeight: 500,
                }}
              >
                {dimensions.width}×{dimensions.height}
              </span>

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
                      opacity: 0.65,
                    }}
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
                      opacity: 0.65,
                    }}
                  >
                    ⚠ EN
                  </button>
                </>
              )}

              <button type="button" onClick={(e) => handleFontSizeClick(-1, e)} style={btnStyle({ fontSize: "11px" })}>
                a-
              </button>
              <button type="button" onClick={(e) => handleFontReset(e)} style={btnStyle({ fontSize: "12px" })}>
                ↺
              </button>
              <button type="button" onClick={(e) => handleFontSizeClick(1, e)} style={btnStyle({ fontSize: "13px" })}>
                A+
              </button>

              <div style={{ width: "1px", height: "16px", background: "#444", margin: "0 4px" }} />

              {!isEditing && (
                <button
                  type="button"
                  title="Flip card for slide editor & formatting controls"
                  onClick={(e) => {
                    e.stopPropagation();
                    historyRef.current = [];
                    futureRef.current = [];
                    syncHistoryMeta();
                    setDraftSlideStyle(normalizeSlideStyle(item.slideStyle));
                    setIsFlipped(true);
                  }}
                  style={btnStyle({
                    fontSize: "11px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "3px 7px",
                    background: theme === "dark" ? "rgba(0, 255, 153, 0.1)" : "rgba(0, 51, 153, 0.08)",
                    border: `1px solid ${accent}`,
                    color: accent,
                  })}
                >
                  <span>🔄</span>
                  <span>Edit / Settings</span>
                </button>
              )}

              {!isEditing ? (
                <button
                  type="button"
                  title="Edit text directly on slide"
                  onClick={(e) => {
                    e.stopPropagation();
                    startEditingText(item);
                  }}
                  style={{ cursor: "pointer", background: "transparent", border: "none", padding: "4px" }}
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

          {/* Shared Slide Preview (authoritative logical canvas ratio, constrained to fit screen without scrolling) */}
          <div
            style={{
              width: "100%",
              background: "#000000",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              borderRadius: isEditing ? "0" : "0 0 8px 8px",
              overflow: "hidden",
              boxShadow:
                isActive && !isEditing
                  ? "0 0 0 3px #00ff99, 0 4px 15px rgba(0, 255, 153, 0.3)"
                  : theme === "dark"
                    ? "0 4px 12px rgba(0,0,0,0.5)"
                    : "0 4px 12px rgba(0,0,0,0.1)",
              transition: "box-shadow 0.2s ease-in-out",
            }}
          >
            <div
              style={{
                width: "100%",
                height: "clamp(220px, calc(100vh - 260px), 540px)",
                position: "relative",
                overflow: "hidden",
              }}
            >
              {!isEditing && (
                <div
                  tabIndex={0}
                  role="button"
                  aria-label={`Present ${indexStr}`}
                  style={{
                    position: "absolute",
                    inset: 0,
                    zIndex: 5,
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

              <SlideRenderer
                data={frontPayload}
                mode={isEditing ? "edit" : "preview"}
                dimensions={dimensions}
                tamilContentRef={isEditing ? tamilContentRef : null}
                englishContentRef={isEditing ? englishContentRef : null}
                accentColor={accent}
                onTamilInput={(html) => {
                  if (isActive) pushLiveIfActive({ tamilHtml: html });
                }}
                onEnglishInput={(html) => {
                  if (isActive) pushLiveIfActive({ englishHtml: html });
                }}
              />
            </div>
          </div>

          {/* Inline Slide Properties Panel (front quick-edit mode) */}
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
                <label style={{ fontWeight: "bold" }}>Ref Top Padding (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={activeLayoutOverrides.indexPaddingTop !== undefined ? activeLayoutOverrides.indexPaddingTop : 3.5}
                  onChange={(e) => handleLayoutOverrideChange("indexPaddingTop", Number(e.target.value))}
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
                <label style={{ fontWeight: "bold" }}>Verse Top Padding (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={activeLayoutOverrides.versePaddingTop !== undefined ? activeLayoutOverrides.versePaddingTop : 1}
                  onChange={(e) => handleLayoutOverrideChange("versePaddingTop", Number(e.target.value))}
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
                    activeLayoutOverrides.tamilLineHeight !== undefined
                      ? activeLayoutOverrides.tamilLineHeight
                      : isSingle
                        ? 1.28
                        : 1.35
                  }
                  onChange={(e) => handleLayoutOverrideChange("tamilLineHeight", Number(e.target.value))}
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
                  value={activeLayoutOverrides.englishLineHeight !== undefined ? activeLayoutOverrides.englishLineHeight : 1.35}
                  onChange={(e) => handleLayoutOverrideChange("englishLineHeight", Number(e.target.value))}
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
            BACK FACE: PowerPoint-like Prelist Slide Editor (Shared SlideRenderer)
           ═══════════════════════════════════════════════════════════════════ */}
        <div
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && !e.altKey) {
              const key = e.key.toLowerCase();
              if (key === "z" && !e.shiftKey) {
                e.preventDefault();
                handleUndo();
              } else if (key === "y" || (key === "z" && e.shiftKey)) {
                e.preventDefault();
                handleRedo();
              }
            }
          }}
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
              zIndex: 5,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{ fontSize: "14px" }}>⚙️</span>
              <span style={{ fontWeight: 700, fontSize: "13px", color: accent }}>
                Slide Editor — {isCustomSlide ? item.title || "Custom Slide" : `${item.book} ${item.chapter}:${item.verse}`}
              </span>
              {isActive && (
                <span
                  style={{
                    fontSize: "10px",
                    fontWeight: 700,
                    padding: "2px 6px",
                    borderRadius: "4px",
                    background: "rgba(0, 255, 153, 0.16)",
                    color: "#00ff99",
                    border: "1px solid rgba(0, 255, 153, 0.4)",
                  }}
                >
                  ● LIVE SYNC
                </span>
              )}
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
                border: `1px solid ${accent}`,
                color: accent,
              })}
            >
              <span>↩</span>
              <span>Flip Back</span>
            </button>
          </div>

          {/* Back Content Body */}
          <div
            style={{
              padding: "12px 14px",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              fontSize: "13px",
              color: theme === "dark" ? "#e0e0e0" : "#333",
              overflowY: "auto",
              flex: 1,
            }}
          >
            {/* Formatting & Layout Toolbar */}
            <SlideEditorToolbar
              theme={theme}
              slideStyle={draftSlideStyle}
              selectedBlock={selectedBlock}
              onSelectBlock={handleSelectBlock}
              onStyleChange={handleStyleChange}
              onBoxPatch={handleBoxPatch}
              onPaddingChange={handlePaddingChange}
              onApplyInlineFormat={formatCardText}
              onResetLayout={handleResetLayout}
              onUndo={handleUndo}
              onRedo={handleRedo}
              canUndo={historyMeta.canUndo}
              canRedo={historyMeta.canRedo}
              fittedSizes={fittedSizes}
              overflowState={overflowState}
              onFontSizeStep={handleFontSizeStep}
            />

            {/* Interactive Shared Slide Editor Canvas */}
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <div style={{ fontSize: "11px", opacity: 0.68 }}>
                Click a block to select · Drag to move · Use handles to resize · Double-click text to edit · Logical canvas: {dimensions.width}×{dimensions.height}
              </div>
              <div
                style={{
                  width: "100%",
                  height: "clamp(180px, calc(100vh - 380px), 420px)",
                  position: "relative",
                  overflow: "hidden",
                  borderRadius: "8px",
                  border: `1px solid ${theme === "dark" ? "#333" : "#ccc"}`,
                  boxShadow: "0 2px 10px rgba(0,0,0,0.25)",
                  background: "#000000",
                }}
              >
                <div style={{ position: "absolute", inset: 0 }}>
                  <SlideRenderer
                    data={backEditorPayload}
                    mode="edit"
                    dimensions={dimensions}
                    selectedBlock={selectedBlock}
                    onSelectBlock={handleSelectBlock}
                    onBlockBoxChange={handleBlockDragLive}
                    onBlockDragEnd={handleBlockDragEnd}
                    onOverflowChange={(_, detail) => setOverflowState(detail)}
                    onFittedSizesChange={setFittedSizes}
                    tamilContentRef={tamilEditorRef}
                    englishContentRef={englishEditorRef}
                    onEditorFocus={(lang) => {
                      activeBackEditorRef.current =
                        lang === "english" ? englishEditorRef.current : tamilEditorRef.current;
                    }}
                    onTamilInput={(html) => {
                      editTamilHtmlRef.current = html;
                      pushLiveIfActive({ tamilHtml: html });
                    }}
                    onEnglishInput={(html) => {
                      editEnglishHtmlRef.current = html;
                      pushLiveIfActive({ englishHtml: html });
                    }}
                    onEditorKeyDown={handleBackEditorKeyDown}
                    accentColor={accent}
                  />
                </div>
              </div>
            </div>

            {/* Language Selection */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "8px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span style={{ fontWeight: 700, fontSize: "12px" }}>Language:</span>
                {[
                  { id: "both", label: "Both (Tamil + NKJV)" },
                  { id: "tamil", label: "Tamil Only" },
                  { id: "english", label: "English Only" },
                ].map((opt) => {
                  const isSelected = cardLangMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleLanguageChange(opt.id)}
                      style={{
                        cursor: "pointer",
                        padding: "5px 10px",
                        borderRadius: "6px",
                        fontSize: "11px",
                        fontWeight: isSelected ? 700 : 500,
                        border: isSelected ? `1.5px solid ${accent}` : `1px solid ${theme === "dark" ? "#333" : "#ccc"}`,
                        background: isSelected ? accent : theme === "dark" ? "#222" : "#fafafa",
                        color: isSelected ? (theme === "dark" ? "#000" : "#fff") : theme === "dark" ? "#ddd" : "#444",
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Action Buttons */}
              <div style={{ display: "flex", gap: "8px" }}>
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
                    background: accent,
                    color: theme === "dark" ? "#000" : "#fff",
                    fontWeight: 700,
                    fontSize: "12px",
                    border: "none",
                  }}
                >
                  Save &amp; Apply
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PrelistVerseCard;
