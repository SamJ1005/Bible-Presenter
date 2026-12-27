import React, { useState, useEffect, forwardRef } from "react";
import { resolvePresentationDimensions } from "../../utils/presentationDimensions";
import SlideViewport from "./SlideViewport";
import SlideCanvas from "./SlideCanvas";
import BackgroundRenderer from "./BackgroundRenderer";
import TextRenderer from "./TextRenderer";
import LowerThirdRenderer from "./LowerThirdRenderer";
import MediaRenderer from "./MediaRenderer";

/**
 * Single authoritative slide renderer shared across:
 *   - Dashboard Prelist preview cards
 *   - Prelist interactive card editor
 *   - Bible live presentation window (presentation-bible.html)
 *   - Prelist live presentation window (presentation-prelist.html)
 *   - Lower-third transparent overlay window
 */
const SlideRenderer = forwardRef(
  (
    {
      data = {},
      mode = "present", // "present" | "preview" | "edit"
      dimensions = null, // optional override { width, height }
      isSecondaryDisplay = false,
      style = {},
      className = "",
      // Editor callbacks (only active when mode === "edit")
      selectedBlock = null,
      onSelectBlock,
      onBlockBoxChange,
      onBlockDragEnd,
      onOverflowChange,
      onFittedSizesChange,
      tamilContentRef = null,
      englishContentRef = null,
      onTamilInput,
      onEnglishInput,
      onEditorFocus,
      onEditorKeyDown,
      accentColor = "#00ff99",
      onScaleChange,
    },
    mediaRef
  ) => {
    const [fontsReadyVersion, setFontsReadyVersion] = useState(0);

    // Ensure web fonts (especially TamilBibleFont) are actively loaded before finalizing
    // layout & fit measurements — prevents first-verse small sizing after window open/close.
    useEffect(() => {
      let active = true;
      const bump = () => {
        if (active) setFontsReadyVersion((v) => v + 1);
      };
      if (document.fonts) {
        if (typeof document.fonts.load === "function") {
          document.fonts.load('normal 100px "TamilBibleFont"').then(bump).catch(() => {});
        }
        document.fonts.ready.then(bump);
        document.fonts.addEventListener?.("loadingdone", bump);
        return () => {
          active = false;
          document.fonts.removeEventListener?.("loadingdone", bump);
        };
      }
      return () => {
        active = false;
      };
    }, [data?.tamilText, data?.index, data?.slideStyle?.fontFamily]);

    const settings = data?.settings || data || {};
    const resolvedDims = dimensions && dimensions.width && dimensions.height
      ? dimensions
      : resolvePresentationDimensions(data || settings);
    const canvasWidth = resolvedDims.width;
    const canvasHeight = resolvedDims.height;

    const layout = data?.presentationLayout || settings?.presentationLayout || "fullscreen";
    const isLowerThird = layout === "lowerThird";
    const isBlank = !data || data.isBlank === true;
    const isFile = !isBlank && data.type === "file";

    const textColor =
      data?.presentationTextColor || settings?.presentationTextColor || "#ffffff";
    const watermarkText = isBlank ? "" : (data?.customWatermark ?? settings?.customWatermark ?? "");
    const watermarkOpacity =
      data?.watermarkOpacity !== undefined
        ? data.watermarkOpacity
        : settings?.watermarkOpacity !== undefined
          ? settings.watermarkOpacity
          : 1;

    // Logical canvas watermark size & offsets (1.5vw, bottom 15/1080, right 25/1920)
    const watermarkFontPx = (1.5 * canvasWidth) / 100;
    const watermarkBottomPx = (15 / 1080) * canvasHeight;
    const watermarkRightPx = (25 / 1920) * canvasWidth;

    const contentFadeStyle = {
      width: "100%",
      height: "100%",
      position: "relative",
      zIndex: 2,
    };

    return (
      <SlideViewport
        canvasWidth={canvasWidth}
        canvasHeight={canvasHeight}
        transparent={isLowerThird}
        backgroundColor="#000000"
        isPresentMode={mode === "present"}
        style={style}
        className={className}
        onScaleChange={onScaleChange}
      >
        {({ scale }) => (
          <SlideCanvas
            width={canvasWidth}
            height={canvasHeight}
            transparent={isLowerThird}
          >
            {/* Background layer (always shown except behind fullscreen file media) */}
            {!isFile && <BackgroundRenderer data={data || {}} layout={layout} />}

            {/* Content layer */}
            {!isBlank && (
              isFile ? (
                <MediaRenderer
                  ref={mediaRef}
                  data={data}
                  isSecondaryDisplay={isSecondaryDisplay}
                />
              ) : isLowerThird ? (
                <div style={contentFadeStyle}>
                  <LowerThirdRenderer
                    data={data}
                    canvasWidth={canvasWidth}
                    canvasHeight={canvasHeight}
                    fontsReadyVersion={fontsReadyVersion}
                  />
                </div>
              ) : (
                <div style={contentFadeStyle}>
                  <TextRenderer
                    data={data}
                    canvasWidth={canvasWidth}
                    canvasHeight={canvasHeight}
                    mode={mode}
                    scale={scale}
                    fontsReadyVersion={fontsReadyVersion}
                    selectedBlock={selectedBlock}
                    onSelectBlock={onSelectBlock}
                    onBlockBoxChange={onBlockBoxChange}
                    onBlockDragEnd={onBlockDragEnd}
                    onOverflowChange={onOverflowChange}
                    onFittedSizesChange={onFittedSizesChange}
                    tamilContentRef={tamilContentRef}
                    englishContentRef={englishContentRef}
                    onTamilInput={onTamilInput}
                    onEnglishInput={onEnglishInput}
                    onEditorFocus={onEditorFocus}
                    onEditorKeyDown={onEditorKeyDown}
                    accentColor={accentColor}
                  />
                </div>
              )
            )}

            {/* Watermark (fullscreen only, never on lower-third) */}
            {!isLowerThird && !isBlank && !isFile && watermarkText && (
              <div
                style={{
                  position: "absolute",
                  bottom: `${watermarkBottomPx}px`,
                  right: `${watermarkRightPx}px`,
                  fontSize: `${watermarkFontPx}px`,
                  color: textColor,
                  opacity: watermarkOpacity,
                  zIndex: 5,
                  pointerEvents: "none",
                  userSelect: "none",
                }}
              >
                {watermarkText}
              </div>
            )}
          </SlideCanvas>
        )}
      </SlideViewport>
    );
  }
);

SlideRenderer.displayName = "SlideRenderer";

export default SlideRenderer;
