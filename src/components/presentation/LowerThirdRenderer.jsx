import React, { useRef, useLayoutEffect } from "react";
import {
  wrapWordsHtml,
  isSingleVerseRef,
  fitLowerThirdTextElement,
  fitLowerThirdReferenceElement,
  formatLowerThirdReference,
} from "./textFitting";
import { getSafeBgUrl } from "./slideDefaults";

/**
 * Shared Lower-Third renderer supporting 3 broadcast templates:
 *   1. "full"  — Full wallpaper lower-third (with user-customizable text area position)
 *   2. "song"  — 2-line streaming song bar with bottom padding & translucent BG
 *   3. "verse" — Padded broadcast verse card with top-centered reference tab
 */
const LowerThirdRenderer = ({ data = {}, canvasWidth, canvasHeight, fontsReadyVersion = 0 }) => {
  const boxRef = useRef(null);
  const tamilRef = useRef(null);
  const engRef = useRef(null);
  const refEl = useRef(null);

  const settings = data.settings || data;
  const isSongCustom = data.type === "custom";
  const template =
    data.lowerThirdTemplate ||
    (isSongCustom ? "song" : settings.lowerThirdTemplate) ||
    "full";

  const indexStr = data.index || "";
  const isSingle = isSongCustom ? true : isSingleVerseRef(indexStr);
  const lang = data.lowerThirdLanguage || settings.lowerThirdLanguage || "tamil";
  const textColor =
    data.slideStyle?.textColor ||
    data.lowerThirdTextColor ||
    settings.lowerThirdTextColor ||
    data.presentationTextColor ||
    settings.presentationTextColor ||
    "#ffffff";

  const vwUnit = canvasWidth / 100;
  const vhUnit = canvasHeight / 100;
  const overrides = data.layoutOverrides || {};
  const formattedRef = isSongCustom ? "" : formatLowerThirdReference(indexStr, lang);

  // Custom text-area position for Template 1 ("full")
  const pos = settings.lowerThirdTextPos || data.lowerThirdTextPos || {};
  const posLeft = Number.isFinite(Number(pos.left)) ? Number(pos.left) : 20;
  const posRight = Number.isFinite(Number(pos.right)) ? Number(pos.right) : 1.5;
  const posBottom = Number.isFinite(Number(pos.bottom)) ? Number(pos.bottom) : 3;
  const posHeight = Number.isFinite(Number(pos.height)) ? Number(pos.height) : 15.5;
  const posAlign = ["left", "center", "right"].includes(pos.align) ? pos.align : "left";

  // Song LT styling (Template 2) — outer frame is ALWAYS transparent; bar defaults to transparent overlay
  const songLtOpacity =
    settings.songLtBgOpacity !== undefined ? Number(settings.songLtBgOpacity) : 0.72;
  const songLtColor = settings.songLtBgColor || "#000000";
  const songLtBgType = settings.songLtBgType || "transparent";
  const songLtBgImage = settings.songLtBgImage || "";
  const songLtBottomPad = Number.isFinite(Number(settings.songLtBottomPad))
    ? Number(settings.songLtBottomPad)
    : 8;
  const songLtHeight = Number.isFinite(Number(settings.songLtHeight))
    ? Number(settings.songLtHeight)
    : 11;

  // Verse LT card styling (Template 3)
  const verseLtBgColor = settings.verseLtBgColor || "#ffffff";
  const verseLtBorderColor = settings.verseLtBorderColor || "#7a1c1c";
  const verseLtTextColor = settings.verseLtTextColor || "#111111";
  const verseLtOpacity =
    settings.verseLtBgOpacity !== undefined ? Number(settings.verseLtBgOpacity) : 0.96;
  const verseLtSidePad = Number.isFinite(Number(settings.verseLtSidePad))
    ? Number(settings.verseLtSidePad)
    : 11;
  const verseLtBottomPad = Number.isFinite(Number(settings.verseLtBottomPad))
    ? Number(settings.verseLtBottomPad)
    : 6;

  useLayoutEffect(() => {
    if (template === "song" || isSongCustom) return;
    if (!isSingle || !boxRef.current) return;
    const targetEl = lang === "english" ? engRef.current : tamilRef.current;
    if (targetEl) {
      fitLowerThirdTextElement(targetEl, boxRef.current, data, canvasWidth);
    }
    if (refEl.current) {
      fitLowerThirdReferenceElement(refEl.current, data, canvasWidth);
    }
  }, [
    template,
    isSongCustom,
    isSingle,
    lang,
    data,
    data.tamilText,
    data.englishText,
    data.index,
    data.tamilFontOffset,
    data.englishFontOffset,
    data.indexFontOffset,
    data.fontSizeOffset,
    canvasWidth,
    canvasHeight,
    fontsReadyVersion,
  ]);

  if (!isSingle) return null;

  // ── TEMPLATE 2: SONG LOWER-THIRD (2-line frosted streaming bar with bottom padding) ──
  if (template === "song" || isSongCustom) {
    const rawHtml = data.customHtml || (lang === "english" ? data.englishText : data.tamilText) || "";
    const customSize = data.customFontSize || "2.1vw";
    const m = String(customSize).match(/^([\d.]+)vw$/i);
    const fontPx = m ? parseFloat(m[1]) * vwUnit : 2.1 * vwUnit;

    const hexToRgba = (hex, a) => {
      const clean = String(hex || "#000000").replace("#", "");
      if (/^[0-9a-fA-F]{6}$/.test(clean)) {
        const r = parseInt(clean.slice(0, 2), 16);
        const g = parseInt(clean.slice(2, 4), 16);
        const b = parseInt(clean.slice(4, 6), 16);
        return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;
      }
      return `rgba(0, 0, 0, ${Math.max(0, Math.min(1, a))})`;
    };

    const ltVAlign = data.slideStyle?.textBox?.vAlign || "center";
    const ltAlignItems =
      ltVAlign === "top" ? "flex-start" : ltVAlign === "bottom" ? "flex-end" : "center";
    const ltTextAlign = data.slideStyle?.textAlign || "center";
    const ltTextColor =
      data.slideStyle?.textColor || settings.songLtTextColor || "#ffffff";
    const isTransparentBar = songLtBgType === "transparent";
    const barStyle = {
      position: "relative",
      width: "100%",
      height: `${songLtHeight * vhUnit}px`,
      padding: `${0.6 * vhUnit}px ${5 * vwUnit}px`,
      boxSizing: "border-box",
      display: "flex",
      alignItems: ltAlignItems,
      justifyContent: "center",
      textAlign: ltTextAlign,
      backgroundColor: isTransparentBar
        ? "transparent"
        : songLtBgType === "image" && songLtBgImage
          ? "transparent"
          : hexToRgba(songLtColor, songLtOpacity),
      backgroundImage:
        songLtBgType === "image" && songLtBgImage ? getSafeBgUrl(songLtBgImage) : "none",
      backgroundSize: "100% 100%",
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
      backdropFilter: isTransparentBar ? "none" : "blur(6px)",
      overflow: "hidden",
    };

    return (
      <div
        style={{
          position: "relative",
          zIndex: 2,
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          paddingBottom: `${songLtBottomPad * vhUnit}px`,
          boxSizing: "border-box",
        }}
      >
        <div style={barStyle}>
          <div
            className="verse-rich-text"
            style={{
              width: "100%",
              maxWidth: "92%",
              color: ltTextColor,
              textAlign: ltTextAlign,
              textAlignLast: ltTextAlign === "justify" ? "center" : "auto",
              fontFamily:
                data.slideStyle?.fontFamily ||
                '"NotoSansTamilBlack", "NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif',
              fontWeight: data.slideStyle?.bold === false ? 400 : 800,
              fontStyle: data.slideStyle?.italic ? "italic" : "normal",
              textDecoration: data.slideStyle?.underline ? "underline" : "none",
              fontSize: `${fontPx}px`,
              lineHeight: 1.28,
              textShadow: `0 ${0.25 * vhUnit}px ${0.9 * vhUnit}px rgba(0, 0, 0, 0.85)`,
              wordBreak: "keep-all",
              overflowWrap: "anywhere",
            }}
            dangerouslySetInnerHTML={{ __html: rawHtml }}
          />
        </div>
      </div>
    );
  }

  // ── TEMPLATE 3: VERSE LOWER-THIRD (Decorative beveled broadcast card with top-center chamfered tab) ──
  if (template === "verse") {
    const cleanHex = String(verseLtBgColor || "#ffffff").replace("#", "");
    let cardBg = `rgba(255,255,255,${verseLtOpacity})`;
    if (/^[0-9a-fA-F]{6}$/.test(cleanHex)) {
      const r = parseInt(cleanHex.slice(0, 2), 16);
      const g = parseInt(cleanHex.slice(2, 4), 16);
      const b = parseInt(cleanHex.slice(4, 6), 16);
      cardBg = `rgba(${r},${g},${b},${Math.max(0, Math.min(1, verseLtOpacity))})`;
    }
    const borderPx = Math.max(3, Math.round(0.32 * vhUnit));
    const tabPadX = 3.4 * vwUnit;
    const tabPadY = 0.65 * vhUnit;

    // Chamfered / beveled broadcast ribbon clip paths
    const cardClip =
      "polygon(2.2% 0%, 97.8% 0%, 100% 18%, 100% 82%, 97.8% 100%, 2.2% 100%, 0% 82%, 0% 18%)";
    const tabClip =
      "polygon(6% 0%, 94% 0%, 100% 50%, 94% 100%, 6% 100%, 0% 50%)";

    return (
      <div
        style={{
          position: "relative",
          zIndex: 2,
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "flex-end",
          alignItems: "center",
          padding: `0 ${verseLtSidePad * vwUnit}px ${verseLtBottomPad * vhUnit}px ${verseLtSidePad * vwUnit}px`,
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            position: "relative",
            width: "100%",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
          }}
        >
          {/* Decorative chamfered reference ribbon perched across top-center border */}
          {formattedRef && (
            <div
              style={{
                position: "relative",
                zIndex: 4,
                marginBottom: `${-2.05 * vhUnit}px`,
                padding: `${borderPx}px`,
                background: verseLtBorderColor,
                clipPath: tabClip,
              }}
            >
              <div
                style={{
                  padding: `${tabPadY}px ${tabPadX}px`,
                  background: cardBg,
                  clipPath: tabClip,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: `${0.8 * vwUnit}px`,
                }}
              >
                <span style={{ width: `${0.45 * vwUnit}px`, height: `${0.45 * vwUnit}px`, background: verseLtBorderColor, transform: "rotate(45deg)", opacity: 0.85, flexShrink: 0 }} />
                <div
                  ref={refEl}
                  style={{
                    fontFamily: '"NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif',
                    fontWeight: 900,
                    fontSize: `${2.3 * vwUnit}px`,
                    lineHeight: 1.15,
                    color: verseLtTextColor,
                    whiteSpace: "nowrap",
                  }}
                >
                  {formattedRef}
                </div>
                <span style={{ width: `${0.45 * vwUnit}px`, height: `${0.45 * vwUnit}px`, background: verseLtBorderColor, transform: "rotate(45deg)", opacity: 0.85, flexShrink: 0 }} />
              </div>
            </div>
          )}

          {/* Outer beveled decorative border frame */}
          <div
            style={{
              position: "relative",
              zIndex: 2,
              width: "100%",
              padding: `${borderPx}px`,
              background: verseLtBorderColor,
              clipPath: cardClip,
              boxSizing: "border-box",
            }}
          >
            {/* Subtle side accent chevrons + inner chamfered card surface */}
            <div
              ref={boxRef}
              style={{
                position: "relative",
                width: "100%",
                minHeight: `${13.5 * vhUnit}px`,
                maxHeight: `${17.5 * vhUnit}px`,
                padding: `${2.9 * vhUnit}px ${4.2 * vwUnit}px ${1.8 * vhUnit}px ${4.2 * vwUnit}px`,
                boxSizing: "border-box",
                background: cardBg,
                clipPath: cardClip,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
                overflow: "hidden",
                color: verseLtTextColor,
              }}
            >
              {/* Delicate left & right decorative inner accents */}
              <div
                style={{
                  position: "absolute",
                  left: `${1.3 * vwUnit}px`,
                  top: "24%",
                  bottom: "24%",
                  width: `${Math.max(2, Math.round(0.18 * vwUnit))}px`,
                  background: verseLtBorderColor,
                  opacity: 0.38,
                  borderRadius: "2px",
                  pointerEvents: "none",
                }}
              />
              <div
                style={{
                  position: "absolute",
                  right: `${1.3 * vwUnit}px`,
                  top: "24%",
                  bottom: "24%",
                  width: `${Math.max(2, Math.round(0.18 * vwUnit))}px`,
                  background: verseLtBorderColor,
                  opacity: 0.38,
                  borderRadius: "2px",
                  pointerEvents: "none",
                }}
              />
              {/* Fine bottom accent line */}
              <div
                style={{
                  position: "absolute",
                  left: "12%",
                  right: "12%",
                  bottom: `${0.55 * vhUnit}px`,
                  height: `${Math.max(1.5, Math.round(0.12 * vhUnit))}px`,
                  background: `linear-gradient(90deg, transparent 0%, ${verseLtBorderColor} 50%, transparent 100%)`,
                  opacity: 0.45,
                  pointerEvents: "none",
                }}
              />

              <div
                ref={tamilRef}
                className="bp-slide-tamil verse-rich-text"
                style={{
                  display: lang === "english" ? "none" : "block",
                  width: "100%",
                  fontFamily: '"NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif',
                  fontWeight: 800,
                  lineHeight: 1.32,
                  textAlign: "center",
                  wordBreak: "keep-all",
                  overflowWrap: "anywhere",
                  color: verseLtTextColor,
                }}
                dangerouslySetInnerHTML={{ __html: wrapWordsHtml(data.tamilText || "") }}
              />
              <div
                ref={engRef}
                className="bp-slide-english verse-rich-text"
                style={{
                  display: lang === "english" ? "block" : "none",
                  width: "100%",
                  fontFamily: "Arial, sans-serif",
                  fontWeight: 700,
                  lineHeight: 1.35,
                  textAlign: "center",
                  wordBreak: "keep-all",
                  overflowWrap: "anywhere",
                  color: verseLtTextColor,
                }}
                dangerouslySetInnerHTML={{ __html: wrapWordsHtml(data.englishText || "") }}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ── TEMPLATE 1: FULL LOWER-THIRD (Wallpaper mode + customizable text area position) ──
  const versePadTop = overrides.versePaddingTop !== undefined ? Number(overrides.versePaddingTop) : 1;

  return (
    <div
      style={{
        position: "relative",
        zIndex: 2,
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "flex-end",
        paddingBottom: `${posBottom * vhUnit}px`,
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          flex: "none",
          width: "100%",
          boxSizing: "border-box",
          padding: `${versePadTop * vhUnit}px ${posRight * vwUnit}px 0 ${posLeft * vwUnit}px`,
        }}
      >
        <div
          ref={boxRef}
          style={{
            display: "block",
            width: "100%",
            minHeight: `${posHeight * vhUnit}px`,
            maxHeight: `${posHeight * vhUnit}px`,
            textAlign: posAlign,
            overflow: "hidden",
            color: textColor,
          }}
        >
          {/* Float spacer positions reference in bottom-right corner */}
          <div
            style={{
              display: "block",
              float: "right",
              width: "0px",
              height: `${Math.max(4, posHeight - 4.5) * vhUnit}px`,
            }}
          />
          <div
            style={{
              position: "relative",
              float: "right",
              clear: "right",
              marginRight: `${0.8 * vwUnit}px`,
              padding: `${0.3 * vhUnit}px ${0.6 * vwUnit}px`,
              display: "block",
            }}
          >
            <div
              ref={refEl}
              style={{
                fontFamily: '"TamilBibleFont", Arial, sans-serif',
                fontWeight: 900,
                textDecoration: "none",
                color: textColor,
                whiteSpace: "nowrap",
              }}
            >
              {formattedRef}
            </div>
          </div>

          <div
            ref={tamilRef}
            className="bp-slide-tamil verse-rich-text"
            style={{
              display: lang === "english" ? "none" : "block",
              fontFamily: '"TamilBibleFont", Arial, sans-serif',
              fontWeight: 900,
              lineHeight: 1.28,
              wordBreak: "keep-all",
              overflowWrap: "anywhere",
              color: textColor,
            }}
            dangerouslySetInnerHTML={{ __html: wrapWordsHtml(data.tamilText || "") }}
          />
          <div
            ref={engRef}
            className="bp-slide-english verse-rich-text"
            style={{
              display: lang === "english" ? "block" : "none",
              fontFamily: "Arial, sans-serif",
              fontWeight: 600,
              lineHeight: 1.35,
              wordBreak: "keep-all",
              overflowWrap: "anywhere",
              color: textColor,
            }}
            dangerouslySetInnerHTML={{ __html: wrapWordsHtml(data.englishText || "") }}
          />
        </div>
      </div>
    </div>
  );
};

export default LowerThirdRenderer;
