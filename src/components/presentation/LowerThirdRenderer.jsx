import React, { useRef, useLayoutEffect } from "react";
import {
  wrapWordsHtml,
  isSingleVerseRef,
  fitLowerThirdTextElement,
  fitLowerThirdReferenceElement,
  formatLowerThirdReference,
} from "./textFitting";

/**
 * Shared React port of electron/lower_third.js.
 * Uses authoritative logical canvas units (canvasWidth / canvasHeight) so preview
 * and transparent overlay output match identically.
 */
const LowerThirdRenderer = ({ data = {}, canvasWidth, canvasHeight, fontsReadyVersion = 0 }) => {
  const boxRef = useRef(null);
  const tamilRef = useRef(null);
  const engRef = useRef(null);
  const refEl = useRef(null);

  const settings = data.settings || data;
  const indexStr = data.index || "";
  const isSingle = isSingleVerseRef(indexStr);
  const lang = data.lowerThirdLanguage || settings.lowerThirdLanguage || "tamil";
  const textColor =
    data.lowerThirdTextColor ||
    settings.lowerThirdTextColor ||
    data.presentationTextColor ||
    settings.presentationTextColor ||
    "#ffffff";

  const vwUnit = canvasWidth / 100;
  const vhUnit = canvasHeight / 100;
  const overrides = data.layoutOverrides || {};
  const versePadTop = overrides.versePaddingTop !== undefined ? Number(overrides.versePaddingTop) : 1;

  const formattedRef = formatLowerThirdReference(indexStr, lang);

  useLayoutEffect(() => {
    if (!isSingle || !boxRef.current) return;
    const targetEl = lang === "english" ? engRef.current : tamilRef.current;
    if (targetEl) {
      fitLowerThirdTextElement(targetEl, boxRef.current, data, canvasWidth);
    }
    if (refEl.current) {
      fitLowerThirdReferenceElement(refEl.current, data, canvasWidth);
    }
  }, [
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

  // Lower-third intentionally hides on multi-verse slides (matching lower_third.js)
  if (!isSingle) return null;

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
        paddingBottom: `${3 * vhUnit}px`,
        boxSizing: "border-box",
      }}
    >
      <div
        style={{
          flex: "none",
          width: "100%",
          boxSizing: "border-box",
          padding: `${versePadTop * vhUnit}px ${1 * vwUnit}px 0 ${20 * vwUnit}px`,
        }}
      >
        <div
          ref={boxRef}
          style={{
            display: "block",
            width: "100%",
            minHeight: `${15.5 * vhUnit}px`,
            maxHeight: `${15.5 * vhUnit}px`,
            textAlign: "left",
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
              height: `${11 * vhUnit}px`,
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
