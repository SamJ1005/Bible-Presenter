import React, { useRef, useLayoutEffect, useState, useCallback } from "react";
import {
  normalizeSlideStyle,
  hasCustomBox,
  resolveRefUnderlineColor,
} from "./slideDefaults";
import {
  wrapWordsHtml,
  stripHtml,
  getVerseType,
  isSingleVerseRef,
  getVerseCountFromIndex,
  fitReferenceElement,
  fitVerseElements,
} from "./textFitting";
import EditableTextBlock from "./EditableTextBlock";

const JUSTIFY_MAP = {
  left: "flex-start",
  center: "center",
  right: "flex-end",
  justify: "center",
};

const V_ALIGN_MAP = {
  top: "flex-start",
  center: "center",
  bottom: "flex-end",
};

/**
 * Shared fullscreen scripture / custom-slide text renderer.
 * Used identically in dashboard preview cards, card editor, and both Electron presentation windows.
 */
const TextRenderer = ({
  data = {},
  canvasWidth,
  canvasHeight,
  mode = "present", // "present" | "preview" | "edit"
  scale = 1,
  fontsReadyVersion = 0,
  selectedBlock = null,
  onSelectBlock,
  onBlockBoxChange,
  onBlockDragEnd,
  onOverflowChange,
  onFittedSizesChange,
  // Optional inline editing refs/handlers (used when mode === "edit")
  tamilContentRef = null,
  englishContentRef = null,
  onTamilInput,
  onEnglishInput,
  onEditorFocus,
  onEditorKeyDown,
  accentColor = "#00ff99",
}) => {
  const refAreaRef = useRef(null);
  const refElRef = useRef(null);
  const verseAreaRef = useRef(null);
  const verseBoxRef = useRef(null);
  const internalTamilRef = useRef(null);
  const internalEngRef = useRef(null);

  const [overflowState, setOverflowState] = useState({ verse: false, ref: false });
  const [layoutVersion, setLayoutVersion] = useState(0);
  const isEditMode = mode === "edit";

  const settings = data.settings || data;
  const slideStyle = normalizeSlideStyle(data.slideStyle);
  const overrides = data.layoutOverrides || {};
  const vwUnit = canvasWidth / 100;
  const vhUnit = canvasHeight / 100;

  const isCustomSlide = data.type === "custom";

  // Re-run text fitting whenever the slide transitions from hidden (display: none) to visible
  // (e.g. switching from Bible tab -> persistently-mounted Playlist tab) or changes container size.
  React.useEffect(() => {
    const el = verseAreaRef.current;
    if (!el) return;
    let lastW = 0;
    let lastH = 0;
    let wasIntersecting = false;
    const bumpIfReady = (w, h, force = false) => {
      const rw = Math.round(w);
      const rh = Math.round(h);
      if (rw > 20 && rh > 20 && (force || rw !== lastW || rh !== lastH)) {
        lastW = rw;
        lastH = rh;
        setLayoutVersion((v) => v + 1);
      }
    };

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver((entries) => {
            const rect = entries[0]?.contentRect;
            if (rect) bumpIfReady(rect.width, rect.height);
          })
        : null;
    ro?.observe(el);

    // IntersectionObserver fires reliably when ANY ancestor toggles display: none -> block/flex!
    const io =
      typeof IntersectionObserver !== "undefined"
        ? new IntersectionObserver((entries) => {
            const isVis = entries.some((e) => e.isIntersecting);
            if (isVis && !wasIntersecting) {
              wasIntersecting = true;
              bumpIfReady(el.clientWidth, el.clientHeight, true);
            } else if (!isVis) {
              wasIntersecting = false;
            }
          })
        : null;
    io?.observe(el);

    // Immediate post-mount check in case element became visible between render and effect
    const rafId = requestAnimationFrame(() => {
      bumpIfReady(el.clientWidth, el.clientHeight);
    });

    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
      io?.disconnect();
    };
  }, [isCustomSlide, data.tamilText, data.englishText, data.index]);
  const indexStr = data.index || "";
  const isSingle = isSingleVerseRef(indexStr);
  const verseCount = getVerseCountFromIndex(indexStr, data.tamilText);
  const tamilEnabled = data.tamilEnabled !== false;
  const englishEnabled =
    data.englishEnabled !== false &&
    (data.viewMode === "prelist" ? true : verseCount <= 2) &&
    !(data.viewMode === "bible" && verseCount > 2);

  // Respect settings text color unless overridden per slide
  const textColor =
    slideStyle.textColor ||
    data.presentationTextColor ||
    settings.presentationTextColor ||
    "#ffffff";

  const refUnderlineColor = resolveRefUnderlineColor(
    data.refUnderlineColor ?? settings.refUnderlineColor ?? "#b4b4b4",
    data.refUnderlineOpacity ?? settings.refUnderlineOpacity ?? 0.92
  );

  const verseType = getVerseType(
    tamilEnabled && data.tamilText ? stripHtml(data.tamilText) : "",
    englishEnabled && data.englishText ? stripHtml(data.englishText) : ""
  );

  const primaryIsEnglish = (data.primaryTranslation ?? settings.primaryTranslation) === "English";
  const tamilOrder = primaryIsEnglish ? 2 : 1;
  const englishOrder = primaryIsEnglish ? 1 : 2;

  // Default padding matches electron/presentation.html exactly
  const isSmallMedium = verseType === "small" || verseType === "medium";
  const defaultVersePadTop = isSingle && isSmallMedium ? 1 : 1;
  const defaultVersePadSides = isSingle && isSmallMedium ? 3 : 1;
  const defaultRefPadTop = 3.5;
  const defaultRefPadBottom = 0.8;

  const refPadTop =
    overrides.indexPaddingTop !== undefined
      ? Number(overrides.indexPaddingTop)
      : defaultRefPadTop;

  const padTop =
    slideStyle.padding.top !== null
      ? slideStyle.padding.top
      : overrides.versePaddingTop !== undefined
        ? Number(overrides.versePaddingTop)
        : defaultVersePadTop;
  const padRight = slideStyle.padding.right !== null ? slideStyle.padding.right : defaultVersePadSides;
  const padBottom = slideStyle.padding.bottom !== null ? slideStyle.padding.bottom : 0;
  const padLeft = slideStyle.padding.left !== null ? slideStyle.padding.left : defaultVersePadSides;

  const tamilLineHeight =
    slideStyle.lineHeight !== null
      ? slideStyle.lineHeight
      : overrides.tamilLineHeight !== undefined
        ? Number(overrides.tamilLineHeight)
        : !isSingle
          ? 1.35
          : 1.28;

  const englishLineHeight =
    slideStyle.lineHeight !== null
      ? slideStyle.lineHeight
      : overrides.englishLineHeight !== undefined
        ? Number(overrides.englishLineHeight)
        : 1.35;

  const tamilFontFamily = slideStyle.fontFamily || '"TamilBibleFont", Arial, sans-serif';
  const englishFontFamily = slideStyle.englishFontFamily || slideStyle.fontFamily || "Arial, sans-serif";
  const refFontFamily = slideStyle.fontFamily || '"TamilBibleFont", Arial, sans-serif';

  const tamilFontWeight = slideStyle.bold === null ? 900 : slideStyle.bold ? 900 : 400;
  const englishFontWeight = slideStyle.bold === null ? 600 : slideStyle.bold ? 900 : 400;
  const fontStyle = slideStyle.italic ? "italic" : "normal";
  const textDecoration = slideStyle.underline ? "underline" : "none";
  const letterSpacingPx = slideStyle.letterSpacing ? `${slideStyle.letterSpacing}px` : undefined;

  const setTamilNode = useCallback(
    (node) => {
      internalTamilRef.current = node;
      if (tamilContentRef) tamilContentRef.current = node;
    },
    [tamilContentRef]
  );

  const setEnglishNode = useCallback(
    (node) => {
      internalEngRef.current = node;
      if (englishContentRef) englishContentRef.current = node;
    },
    [englishContentRef]
  );

  // Measure default rectangles for edit-mode dragging when box coords are null
  const refHasCustom = hasCustomBox(slideStyle.referenceBox);
  const verseHasCustom = hasCustomBox(slideStyle.textBox);

  const effectiveRefBox = {
    x: slideStyle.referenceBox.x ?? 4,
    y: slideStyle.referenceBox.y ?? Math.max(0.5, refPadTop - 0.5),
    width: slideStyle.referenceBox.width ?? 92,
    height: slideStyle.referenceBox.height ?? 11,
  };

  const effectiveVerseBox = {
    x: slideStyle.textBox.x ?? padLeft,
    y: slideStyle.textBox.y ?? (indexStr ? 14 : 6),
    width: slideStyle.textBox.width ?? Math.max(20, 100 - padLeft - padRight),
    height: slideStyle.textBox.height ?? Math.max(20, (indexStr ? 84 : 90) - padBottom),
  };

  // Run deterministic fit calculation inside logical canvas dimensions
  useLayoutEffect(() => {
    if (isCustomSlide) return;

    const refRes = indexStr
      ? fitReferenceElement(refElRef.current, refAreaRef.current, data, canvasWidth, slideStyle)
      : { refFontPx: 0, overflow: false };

    const verseRes = fitVerseElements({
      tamilEl: internalTamilRef.current,
      engEl: internalEngRef.current,
      boxEl: verseBoxRef.current,
      tamilEnabled,
      englishEnabled,
      data,
      canvasWidth,
      slideStyle,
    });

    const nextOverflow = { verse: verseRes.overflow, ref: refRes.overflow };
    setOverflowState((prev) =>
      prev.verse === nextOverflow.verse && prev.ref === nextOverflow.ref ? prev : nextOverflow
    );
    onOverflowChange?.(nextOverflow.verse || nextOverflow.ref, nextOverflow);
    onFittedSizesChange?.({
      tamilFontPx: Math.round(verseRes.tamilFontPx),
      engFontPx: Math.round(verseRes.engFontPx),
      refFontPx: Math.round(refRes.refFontPx),
    });
  }, [
    isCustomSlide,
    data.tamilText,
    data.englishText,
    data.index,
    data.fontSizeOffset,
    data.tamilFontOffset,
    data.englishFontOffset,
    data.indexFontOffset,
    tamilEnabled,
    englishEnabled,
    canvasWidth,
    canvasHeight,
    fontsReadyVersion,
    layoutVersion,
    slideStyle.fitMode,
    slideStyle.tamilFontSize,
    slideStyle.englishFontSize,
    slideStyle.refFontSize,
    slideStyle.fontFamily,
    slideStyle.englishFontFamily,
    slideStyle.bold,
    slideStyle.italic,
    slideStyle.lineHeight,
    slideStyle.letterSpacing,
    slideStyle.textAlign,
    slideStyle.padding.top,
    slideStyle.padding.right,
    slideStyle.padding.bottom,
    slideStyle.padding.left,
    slideStyle.textBox.x,
    slideStyle.textBox.y,
    slideStyle.textBox.width,
    slideStyle.textBox.height,
    slideStyle.referenceBox.x,
    slideStyle.referenceBox.y,
    slideStyle.referenceBox.width,
    slideStyle.referenceBox.height,
    overrides.indexPaddingTop,
    overrides.versePaddingTop,
    overrides.tamilLineHeight,
    overrides.englishLineHeight,
    isEditMode,
  ]);

  // Custom HTML slide rendering (songs & custom playlist slides)
  if (isCustomSlide) {
    const customSize = data.customFontSize || "7vw";
    const matchVw = String(customSize).match(/^([\d.]+)vw$/i);
    const resolvedFontSize = matchVw ? `${parseFloat(matchVw[1]) * vwUnit}px` : customSize;

    // Resolve distinct font files for Tamil bold/regular because TamilBibleFont only loads SemiBold.
    const rawFam = tamilFontFamily || '"TamilBibleFont", Arial, sans-serif';
    const isTamilDefaultFam = /TamilBibleFont|NotoSansTamil/i.test(rawFam);
    let customFontFamily = rawFam;
    let customFontWeight = slideStyle.bold === false ? 400 : 700;
    if (isTamilDefaultFam) {
      if (slideStyle.bold === false) {
        customFontFamily = '"NotoSansTamilRegular", "TamilBibleFont", Arial, sans-serif';
        customFontWeight = 400;
      } else if (slideStyle.bold === true) {
        customFontFamily = '"NotoSansTamilBlack", "NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif';
        customFontWeight = 700;
      }
    }

    const customLineHeight = slideStyle.lineHeight || 1.3;
    const customAlign = slideStyle.textAlign || "center";

    return (
      <div
        style={{
          position: "relative",
          zIndex: 2,
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: V_ALIGN_MAP[slideStyle.textBox.vAlign] || "center",
          justifyContent: JUSTIFY_MAP[customAlign] || "center",
          padding: `${Math.max(3, padTop) * vhUnit}px ${Math.max(4, padRight) * vwUnit}px ${Math.max(3, padBottom) * vhUnit}px ${Math.max(4, padLeft) * vwUnit}px`,
          boxSizing: "border-box",
          color: textColor,
          fontFamily: customFontFamily,
          fontSize: resolvedFontSize,
          textAlign: customAlign,
          lineHeight: customLineHeight,
          fontWeight: customFontWeight,
          fontStyle,
          textDecoration,
          textDecorationSkipInk: "none",
          WebkitTextDecorationSkipInk: "none",
          letterSpacing: letterSpacingPx,
          // Subtle synthetic bold reinforcement for system/fallback fonts when bold is explicitly on
          textShadow: slideStyle.bold === true && !isTamilDefaultFam ? "0 0 0.6px currentColor" : undefined,
        }}
      >
        <div
          className="verse-rich-text"
          style={{
            width: "100%",
            textAlign: customAlign,
            textAlignLast: customAlign === "justify" ? "center" : undefined,
            wordBreak: "keep-all",
            overflowWrap: "anywhere",
          }}
          dangerouslySetInnerHTML={{ __html: data.customHtml || "" }}
        />
      </div>
    );
  }

  const hasAnyCustomLayout = refHasCustom || verseHasCustom;

  const refBlockInner = (
    <div
      ref={refElRef}
      style={{
        fontWeight: slideStyle.bold === false ? 400 : "bold",
        fontFamily: refFontFamily,
        fontStyle,
        textDecoration: "underline",
        textDecorationColor: refUnderlineColor,
        textUnderlineOffset: `${Math.max(4, Math.round(0.46 * vhUnit))}px`,
        textDecorationSkipInk: "none",
        color: textColor,
        textAlign: slideStyle.referenceBox.hAlign || slideStyle.textAlign,
        whiteSpace: "nowrap",
        letterSpacing: letterSpacingPx,
        lineHeight: 1.2,
      }}
    >
      {indexStr}
    </div>
  );

  const verseBlockInner = (
    <div
      ref={verseBoxRef}
      style={{
        width: "100%",
        maxHeight: verseHasCustom ? "100%" : "94%",
        height: verseHasCustom ? "100%" : undefined,
        display: "flex",
        flexDirection: "column",
        alignItems: JUSTIFY_MAP[slideStyle.textAlign] || "center",
        justifyContent: verseHasCustom
          ? V_ALIGN_MAP[slideStyle.textBox.vAlign] || "center"
          : isSingle && isSmallMedium
            ? "center"
            : "flex-start",
        gap: "0",
        textAlign: slideStyle.textAlign,
        overflow: "hidden",
        boxSizing: "border-box",
      }}
    >
      {tamilEnabled && (isEditMode || data.tamilText) && (
        <div
          ref={setTamilNode}
          className="bp-slide-tamil verse-rich-text"
          contentEditable={isEditMode}
          suppressContentEditableWarning
          onFocus={() => onEditorFocus?.("tamil")}
          onInput={(e) => onTamilInput?.(e.currentTarget.innerHTML)}
          onKeyDown={(e) => onEditorKeyDown?.(e, "tamil")}
          style={{
            display: "block",
            order: tamilOrder,
            width: "100%",
            maxWidth: "100%",
            fontFamily: tamilFontFamily,
            fontWeight: tamilFontWeight,
            fontStyle,
            textDecoration,
            textDecorationSkipInk: "none",
            WebkitTextDecorationSkipInk: "none",
            letterSpacing: letterSpacingPx,
            lineHeight: tamilLineHeight,
            color: textColor,
            textAlign: slideStyle.textAlign,
            wordBreak: "keep-all",
            overflowWrap: "anywhere",
            whiteSpace: isEditMode ? "pre-wrap" : undefined,
            cursor: isEditMode ? "text" : "default",
            userSelect: isEditMode ? "text" : "none",
            outline: "none",
          }}
          dangerouslySetInnerHTML={{
            __html: isEditMode ? data.tamilText || "" : wrapWordsHtml(data.tamilText || ""),
          }}
        />
      )}
      {englishEnabled && (isEditMode || data.englishText) && (
        <div
          ref={setEnglishNode}
          className="bp-slide-english verse-rich-text"
          contentEditable={isEditMode}
          suppressContentEditableWarning
          onFocus={() => onEditorFocus?.("english")}
          onInput={(e) => onEnglishInput?.(e.currentTarget.innerHTML)}
          onKeyDown={(e) => onEditorKeyDown?.(e, "english")}
          style={{
            display: "block",
            order: englishOrder,
            width: "100%",
            maxWidth: "100%",
            fontFamily: englishFontFamily,
            fontWeight: englishFontWeight,
            fontStyle,
            textDecoration,
            textDecorationSkipInk: "none",
            WebkitTextDecorationSkipInk: "none",
            letterSpacing: letterSpacingPx,
            lineHeight: englishLineHeight,
            color: textColor,
            textAlign: slideStyle.textAlign,
            wordBreak: "keep-all",
            overflowWrap: "anywhere",
            whiteSpace: isEditMode ? "pre-wrap" : undefined,
            cursor: isEditMode ? "text" : "default",
            userSelect: isEditMode ? "text" : "none",
            outline: "none",
          }}
          dangerouslySetInnerHTML={{
            __html: isEditMode ? data.englishText || "" : wrapWordsHtml(data.englishText || ""),
          }}
        />
      )}
    </div>
  );

  // When using custom dragged/resized coordinates OR in edit mode with absolute placement
  if (hasAnyCustomLayout || isEditMode) {
    return (
      <div
        onPointerDown={() => isEditMode && onSelectBlock?.(null)}
        style={{
          position: "relative",
          zIndex: 2,
          width: "100%",
          height: "100%",
          boxSizing: "border-box",
        }}
      >
        {indexStr && (
          <EditableTextBlock
            id="reference"
            label="Reference"
            box={effectiveRefBox}
            isEditable={isEditMode}
            isSelected={selectedBlock === "reference"}
            scale={scale}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            accentColor={accentColor}
            hasOverflow={overflowState.ref}
            onSelect={onSelectBlock}
            onBoxChange={onBlockBoxChange}
            onDragEnd={onBlockDragEnd}
            style={{
              position: "absolute",
              left: `${effectiveRefBox.x}%`,
              top: `${effectiveRefBox.y}%`,
              width: `${effectiveRefBox.width}%`,
              height: `${effectiveRefBox.height}%`,
              display: "flex",
              alignItems: V_ALIGN_MAP[slideStyle.referenceBox.vAlign] || "center",
              justifyContent: JUSTIFY_MAP[slideStyle.referenceBox.hAlign || slideStyle.textAlign] || "center",
              boxSizing: "border-box",
            }}
          >
            <div
              ref={refAreaRef}
              style={{
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: V_ALIGN_MAP[slideStyle.referenceBox.vAlign] || "center",
                justifyContent: JUSTIFY_MAP[slideStyle.referenceBox.hAlign || slideStyle.textAlign] || "center",
              }}
            >
              {refBlockInner}
            </div>
          </EditableTextBlock>
        )}

        <EditableTextBlock
          id="verse"
          label="Scripture Text"
          box={effectiveVerseBox}
          isEditable={isEditMode}
          isSelected={selectedBlock === "verse"}
          scale={scale}
          canvasWidth={canvasWidth}
          canvasHeight={canvasHeight}
          accentColor={accentColor}
          hasOverflow={overflowState.verse}
          onSelect={onSelectBlock}
          onBoxChange={onBlockBoxChange}
          onDragEnd={onBlockDragEnd}
          style={{
            position: "absolute",
            left: `${effectiveVerseBox.x}%`,
            top: `${effectiveVerseBox.y}%`,
            width: `${effectiveVerseBox.width}%`,
            height: `${effectiveVerseBox.height}%`,
            display: "flex",
            alignItems: V_ALIGN_MAP[slideStyle.textBox.vAlign] || "center",
            justifyContent: JUSTIFY_MAP[slideStyle.textBox.hAlign || slideStyle.textAlign] || "center",
            boxSizing: "border-box",
          }}
        >
          <div
            ref={verseAreaRef}
            style={{
              width: "100%",
              height: "100%",
              display: "flex",
              alignItems: V_ALIGN_MAP[slideStyle.textBox.vAlign] || "center",
              justifyContent: JUSTIFY_MAP[slideStyle.textBox.hAlign || slideStyle.textAlign] || "center",
              boxSizing: "border-box",
              overflow: "hidden",
            }}
          >
            {verseBlockInner}
          </div>
        </EditableTextBlock>
      </div>
    );
  }

  // Default flow layout — matches electron/presentation.html EXACTLY (single-verse perfection!)
  return (
    <div
      style={{
        position: "relative",
        zIndex: 2,
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        boxSizing: "border-box",
      }}
    >
      {indexStr && (
        <div
          ref={refAreaRef}
          style={{
            height: "auto",
            minHeight: `${(isSingle && isSmallMedium ? 6 : 5) * vhUnit}px`,
            flexShrink: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: JUSTIFY_MAP[slideStyle.referenceBox.hAlign || slideStyle.textAlign] || "center",
            paddingTop: `${(overrides.indexPaddingTop !== undefined ? Number(overrides.indexPaddingTop) : 2.2) * vhUnit}px`,
            paddingBottom: `${defaultRefPadBottom * vhUnit}px`,
            boxSizing: "border-box",
          }}
        >
          {refBlockInner}
        </div>
      )}

      <div
        ref={verseAreaRef}
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          alignItems: V_ALIGN_MAP[slideStyle.textBox.vAlign] || "center",
          justifyContent: isSingle && isSmallMedium ? "center" : "flex-start",
          padding: `${padTop * vhUnit}px ${padRight * vwUnit}px ${padBottom * vhUnit}px ${padLeft * vwUnit}px`,
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        {verseBlockInner}
      </div>
    </div>
  );
};

export default TextRenderer;
