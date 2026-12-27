import React, { useState, useEffect } from "react";
import {
  DIMENSION_LIMITS,
  PRESENTATION_DIMENSION_PRESETS,
  resolvePresentationDimensions,
  validateDimensions,
  formatAspectRatio,
  getShortAspectRatio,
} from "../../utils/presentationDimensions";

/**
 * Settings card for configuring the authoritative logical presentation canvas dimensions.
 * Supports 16:9, 4:3, 21:9 presets and validated custom pixel dimensions (<3K).
 */
const PresentationDimensionsCard = ({ settings, setSettings, theme }) => {
  const current = resolvePresentationDimensions(settings);
  const [customWidth, setCustomWidth] = useState(String(current.width));
  const [customHeight, setCustomHeight] = useState(String(current.height));
  const [validationError, setValidationError] = useState({ width: null, height: null });

  // Keep input fields synced when preset or settings change externally
  useEffect(() => {
    setCustomWidth(String(current.width));
    setCustomHeight(String(current.height));
    setValidationError({ width: null, height: null });
  }, [current.preset, current.width, current.height]);

  const applyDimensions = (preset, width, height) => {
    setSettings((prev) => ({
      ...prev,
      presentationDimensions: { preset, width, height },
      presentationAspectRatio: getShortAspectRatio(width, height),
    }));
  };

  const handlePresetClick = (presetObj) => {
    setValidationError({ width: null, height: null });
    if (presetObj.id === "custom") {
      // Switch to custom mode while preserving current valid dimensions
      applyDimensions("custom", current.width, current.height);
    } else {
      setCustomWidth(String(presetObj.width));
      setCustomHeight(String(presetObj.height));
      applyDimensions(presetObj.id, presetObj.width, presetObj.height);
    }
  };

  const handleCustomApply = (e) => {
    if (e) e.preventDefault();
    const check = validateDimensions(customWidth, customHeight);
    if (!check.valid) {
      setValidationError({
        width: check.errors.width || null,
        height: check.errors.height || null,
      });
      return;
    }
    setValidationError({ width: null, height: null });
    applyDimensions("custom", check.width, check.height);
  };

  const liveCheck = validateDimensions(customWidth, customHeight);
  const previewRatio =
    current.preset === "custom" && liveCheck.valid
      ? formatAspectRatio(liveCheck.width, liveCheck.height)
      : formatAspectRatio(current.width, current.height);

  const isDark = theme === "dark";
  const accent = isDark ? "#00ff99" : "#003399";
  const inputBg = isDark ? "#1a1a1a" : "#fff";
  const inputBorder = isDark ? "#444" : "#ccc";

  return (
    <div
      style={{
        marginBottom: "14px",
        padding: "14px 16px",
        borderRadius: "10px",
        background: "rgba(128, 128, 128, 0.06)",
        border: "1px solid rgba(128, 128, 128, 0.15)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "10px",
          borderBottom: "1px solid rgba(128, 128, 128, 0.12)",
          paddingBottom: "8px",
          gap: "8px",
        }}
      >
        <h3
          style={{
            margin: 0,
            fontSize: "14px",
            fontWeight: 700,
            letterSpacing: "0.3px",
            opacity: 0.85,
          }}
        >
          Presentation Dimensions
        </h3>
        <span
          style={{
            fontSize: "11px",
            fontWeight: 700,
            padding: "2px 8px",
            borderRadius: "10px",
            background: isDark ? "rgba(0, 255, 153, 0.14)" : "rgba(0, 51, 153, 0.1)",
            color: accent,
            whiteSpace: "nowrap",
          }}
        >
          {current.width} × {current.height} · {formatAspectRatio(current.width, current.height)}
        </span>
      </div>

      <div
        style={{
          fontSize: "12px",
          color: isDark ? "#a0a0a0" : "#555",
          marginBottom: "10px",
          lineHeight: 1.45,
        }}
      >
        Fixed logical canvas size shared by the preview and live presentation output (CONTAIN scaling, no cropping or stretching).
      </div>

      {/* Presets — compact single row for all 3 options */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px", marginBottom: current.preset === "custom" ? "12px" : "4px" }}>
        {PRESENTATION_DIMENSION_PRESETS.map((preset) => {
          const isSelected = current.preset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePresetClick(preset)}
              style={{
                cursor: "pointer",
                padding: "8px 10px",
                borderRadius: "6px",
                textAlign: "left",
                fontSize: "12px",
                fontWeight: isSelected ? 700 : 500,
                border: isSelected
                  ? `1.5px solid ${accent}`
                  : `1px solid ${inputBorder}`,
                background: isSelected
                  ? isDark
                    ? "rgba(0, 255, 153, 0.12)"
                    : "rgba(0, 51, 153, 0.08)"
                  : inputBg,
                color: isSelected ? accent : isDark ? "#ddd" : "#333",
                transition: "all 0.15s ease",
              }}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      {/* Custom dimensions inputs */}
      {current.preset === "custom" && (
        <form
          onSubmit={handleCustomApply}
          style={{
            marginTop: "10px",
            padding: "10px 12px",
            borderRadius: "8px",
            background: isDark ? "rgba(0,0,0,0.28)" : "rgba(0,0,0,0.03)",
            border: `1px solid ${isDark ? "#333" : "#ddd"}`,
          }}
        >
          <div style={{ display: "flex", gap: "10px", alignItems: "flex-start", flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: "105px" }}>
              <label style={{ display: "block", fontSize: "11px", fontWeight: 600, marginBottom: "4px", opacity: 0.85 }}>
                Width (px)
              </label>
              <input
                type="number"
                min={DIMENSION_LIMITS.minWidth}
                max={DIMENSION_LIMITS.maxWidth}
                step="1"
                value={customWidth}
                onChange={(e) => {
                  setCustomWidth(e.target.value);
                  const check = validateDimensions(e.target.value, customHeight);
                  setValidationError({
                    width: check.errors.width || null,
                    height: check.errors.height || null,
                  });
                }}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "6px 8px",
                  borderRadius: "5px",
                  border: `1px solid ${validationError.width ? "#e74c3c" : inputBorder}`,
                  background: inputBg,
                  color: isDark ? "#fff" : "#000",
                  fontSize: "13px",
                }}
              />
            </div>

            <div style={{ flex: 1, minWidth: "105px" }}>
              <label style={{ display: "block", fontSize: "11px", fontWeight: 600, marginBottom: "4px", opacity: 0.85 }}>
                Height (px)
              </label>
              <input
                type="number"
                min={DIMENSION_LIMITS.minHeight}
                max={DIMENSION_LIMITS.maxHeight}
                step="1"
                value={customHeight}
                onChange={(e) => {
                  setCustomHeight(e.target.value);
                  const check = validateDimensions(customWidth, e.target.value);
                  setValidationError({
                    width: check.errors.width || null,
                    height: check.errors.height || null,
                  });
                }}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "6px 8px",
                  borderRadius: "5px",
                  border: `1px solid ${validationError.height ? "#e74c3c" : inputBorder}`,
                  background: inputBg,
                  color: isDark ? "#fff" : "#000",
                  fontSize: "13px",
                }}
              />
            </div>

            <button
              type="submit"
              disabled={!liveCheck.valid}
              style={{
                marginTop: "19px",
                padding: "7px 14px",
                borderRadius: "5px",
                border: "none",
                background: liveCheck.valid ? accent : isDark ? "#333" : "#ccc",
                color: liveCheck.valid ? (isDark ? "#000" : "#fff") : isDark ? "#888" : "#666",
                fontWeight: 700,
                fontSize: "12px",
                cursor: liveCheck.valid ? "pointer" : "not-allowed",
              }}
            >
              Apply
            </button>
          </div>

          {(validationError.width || validationError.height) ? (
            <div style={{ marginTop: "6px", fontSize: "11px", color: "#e74c3c", lineHeight: 1.4 }}>
              {validationError.width || validationError.height}
            </div>
          ) : (
            <div style={{ marginTop: "6px", fontSize: "11px", color: isDark ? "#9e9e9e" : "#666", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "6px" }}>
              <span>Aspect Ratio: <strong>{previewRatio}</strong></span>
              <span>Range: {DIMENSION_LIMITS.minWidth}–{DIMENSION_LIMITS.maxWidth} × {DIMENSION_LIMITS.minHeight}–{DIMENSION_LIMITS.maxHeight} px</span>
            </div>
          )}
        </form>
      )}
    </div>
  );
};

export default PresentationDimensionsCard;
