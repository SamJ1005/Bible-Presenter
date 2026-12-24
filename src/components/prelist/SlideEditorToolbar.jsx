import React from "react";
import { FONT_FAMILY_OPTIONS } from "../presentation/slideDefaults";

/**
 * Clean, grouped PowerPoint-like formatting & layout toolbar for the Prelist card editor.
 * Keeps typography, alignment, spacing, positioning, block dimensions, and undo/redo
 * accessible right inside the card editor without nested settings screens.
 */
const SlideEditorToolbar = ({
  theme,
  slideStyle,
  selectedBlock,
  onSelectBlock,
  onStyleChange,
  onBoxPatch,
  onPaddingChange,
  onApplyInlineFormat,
  onResetLayout,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  fittedSizes,
  overflowState,
  onFontSizeStep,
}) => {
  const isDark = theme === "dark";
  const accent = isDark ? "#00ff99" : "#003399";
  const border = isDark ? "#333" : "#ccc";
  const surface = isDark ? "#1e1e1e" : "#f4f5f7";
  const ctrlBg = isDark ? "#141414" : "#ffffff";
  const textCol = isDark ? "#e6e6e6" : "#222";

  const activeBoxKey = selectedBlock === "reference" ? "referenceBox" : "textBox";
  const activeBox = slideStyle[activeBoxKey] || {};

  const btn = (active = false, extra = {}) => ({
    cursor: "pointer",
    padding: "4px 8px",
    borderRadius: "4px",
    border: `1px solid ${active ? accent : border}`,
    background: active ? (isDark ? "rgba(0,255,153,0.16)" : "rgba(0,51,153,0.12)") : ctrlBg,
    color: active ? accent : textCol,
    fontSize: "12px",
    fontWeight: active ? 700 : 500,
    lineHeight: 1.2,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    ...extra,
  });

  const numInputStyle = {
    width: "52px",
    padding: "3px 5px",
    borderRadius: "4px",
    border: `1px solid ${border}`,
    background: ctrlBg,
    color: textCol,
    fontSize: "11px",
  };

  const labelStyle = {
    fontSize: "10px",
    fontWeight: 600,
    opacity: 0.72,
    textTransform: "uppercase",
    letterSpacing: "0.3px",
  };

  const groupStyle = {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    flexWrap: "wrap",
  };

  const divider = (
    <div style={{ width: "1px", height: "20px", background: border, margin: "0 2px", flexShrink: 0 }} />
  );

  const hasOverflow = Boolean(overflowState?.verse || overflowState?.ref);
  const currentFontDisplay =
    selectedBlock === "reference"
      ? (slideStyle.fitMode === "fixed" && slideStyle.refFontSize
          ? slideStyle.refFontSize
          : fittedSizes?.refFontPx || "")
      : (slideStyle.fitMode === "fixed" && slideStyle.tamilFontSize
          ? slideStyle.tamilFontSize
          : fittedSizes?.tamilFontPx || "");

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        padding: "8px 10px",
        borderRadius: "8px",
        background: surface,
        border: `1px solid ${border}`,
        color: textCol,
        fontSize: "12px",
      }}
    >
      {/* Row 1: Typography Controls */}
      <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
        {/* Undo / Redo */}
        <div style={groupStyle}>
          <button
            type="button"
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
            onClick={onUndo}
            style={btn(false, { opacity: canUndo ? 1 : 0.4, cursor: canUndo ? "pointer" : "not-allowed" })}
          >
            ↩
          </button>
          <button
            type="button"
            title="Redo (Ctrl+Y)"
            disabled={!canRedo}
            onClick={onRedo}
            style={btn(false, { opacity: canRedo ? 1 : 0.4, cursor: canRedo ? "pointer" : "not-allowed" })}
          >
            ↪
          </button>
        </div>

        {divider}

        {/* Font family */}
        <select
          title="Font family"
          value={slideStyle.fontFamily || FONT_FAMILY_OPTIONS[0].value}
          onChange={(e) =>
            onStyleChange({
              fontFamily: e.target.value,
              englishFontFamily: e.target.value,
            })
          }
          style={{
            padding: "4px 6px",
            borderRadius: "4px",
            border: `1px solid ${border}`,
            background: ctrlBg,
            color: textCol,
            fontSize: "11px",
            maxWidth: "155px",
            cursor: "pointer",
          }}
        >
          {FONT_FAMILY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {/* Font size +/- and Auto/Fixed toggle */}
        <div style={groupStyle}>
          <button
            type="button"
            title="Decrease font size"
            onClick={() => onFontSizeStep(-1)}
            style={btn(false, { padding: "4px 7px", fontWeight: 700 })}
          >
            A−
          </button>
          <span
            title={slideStyle.fitMode === "fixed" ? "Fixed font size (px)" : "Auto-fitted size (px)"}
            style={{
              minWidth: "40px",
              textAlign: "center",
              fontSize: "11px",
              fontWeight: 700,
              color: hasOverflow ? "#ff5252" : accent,
            }}
          >
            {currentFontDisplay ? `${currentFontDisplay}px` : "Auto"}
          </span>
          <button
            type="button"
            title="Increase font size"
            onClick={() => onFontSizeStep(1)}
            style={btn(false, { padding: "4px 7px", fontWeight: 700 })}
          >
            A+
          </button>
          <button
            type="button"
            title="Toggle Auto shrink-to-fit vs Fixed manual font size"
            onClick={() => {
              const nextMode = slideStyle.fitMode === "fixed" ? "auto" : "fixed";
              if (nextMode === "fixed") {
                onStyleChange({
                  fitMode: "fixed",
                  tamilFontSize: fittedSizes?.tamilFontPx || slideStyle.tamilFontSize || 90,
                  englishFontSize: fittedSizes?.engFontPx || slideStyle.englishFontSize || 72,
                  refFontSize: fittedSizes?.refFontPx || slideStyle.refFontSize || 80,
                });
              } else {
                onStyleChange({ fitMode: "auto" });
              }
            }}
            style={btn(slideStyle.fitMode === "fixed", { fontSize: "10px", padding: "4px 6px" })}
          >
            {slideStyle.fitMode === "fixed" ? "Fixed" : "Auto"}
          </button>
        </div>

        {divider}

        {/* Bold / Italic / Underline (applies to selection if text selected, else block) */}
        <div style={groupStyle}>
          <button
            type="button"
            title="Bold (Ctrl+B)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onApplyInlineFormat("bold")}
            style={btn(slideStyle.bold === true, { fontWeight: 900, minWidth: "26px" })}
          >
            B
          </button>
          <button
            type="button"
            title="Italic (Ctrl+I)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onApplyInlineFormat("italic")}
            style={btn(slideStyle.italic, { fontStyle: "italic", minWidth: "26px" })}
          >
            I
          </button>
          <button
            type="button"
            title="Underline (Ctrl+U)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onApplyInlineFormat("underline")}
            style={btn(slideStyle.underline, { textDecoration: "underline", minWidth: "26px" })}
          >
            U
          </button>
        </div>

        {divider}

        {/* Text Alignment */}
        <div style={groupStyle}>
          {[
            { id: "left", label: "⯇", title: "Align Left" },
            { id: "center", label: "≡", title: "Align Center" },
            { id: "right", label: "⯈", title: "Align Right" },
          ].map((al) => (
            <button
              key={al.id}
              type="button"
              title={al.title}
              onClick={() => {
                if (selectedBlock === "reference") {
                  onBoxPatch("reference", { hAlign: al.id });
                } else {
                  onStyleChange({ textAlign: al.id });
                  onBoxPatch("verse", { hAlign: al.id });
                }
              }}
              style={btn(
                selectedBlock === "reference"
                  ? (slideStyle.referenceBox?.hAlign || slideStyle.textAlign) === al.id
                  : slideStyle.textAlign === al.id,
                { minWidth: "26px" }
              )}
            >
              {al.label}
            </button>
          ))}
        </div>

        {divider}

        {/* Text Color */}
        <label style={{ display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer" }} title="Text color">
          <span style={labelStyle}>Color</span>
          <input
            type="color"
            value={
              slideStyle.textColor && /^#[0-9a-fA-F]{6}$/.test(slideStyle.textColor)
                ? slideStyle.textColor
                : "#ffffff"
            }
            onChange={(e) => onStyleChange({ textColor: e.target.value })}
            style={{ width: "24px", height: "22px", padding: 0, border: `1px solid ${border}`, borderRadius: "4px", cursor: "pointer", background: "transparent" }}
          />
          {slideStyle.textColor && (
            <button
              type="button"
              title="Reset to global text color"
              onClick={() => onStyleChange({ textColor: null })}
              style={btn(false, { padding: "2px 5px", fontSize: "10px" })}
            >
              ×
            </button>
          )}
        </label>

        {hasOverflow && (
          <span
            style={{
              marginLeft: "auto",
              padding: "3px 8px",
              borderRadius: "4px",
              background: "rgba(211, 47, 47, 0.2)",
              border: "1px solid #ff5252",
              color: "#ff6b6b",
              fontSize: "11px",
              fontWeight: 700,
            }}
          >
            ⚠ Text overflows bounds — switch to Auto or resize box
          </span>
        )}
      </div>

      {/* Row 2: Spacing, Active Block Position & Dimensions */}
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        {/* Target Block Selector */}
        <div style={groupStyle}>
          <span style={labelStyle}>Target:</span>
          <button
            type="button"
            onClick={() => onSelectBlock("verse")}
            style={btn(selectedBlock !== "reference", { fontSize: "11px", padding: "3px 7px" })}
          >
            Verse
          </button>
          <button
            type="button"
            onClick={() => onSelectBlock("reference")}
            style={btn(selectedBlock === "reference", { fontSize: "11px", padding: "3px 7px" })}
          >
            Reference
          </button>
        </div>

        {divider}

        {/* Vertical Position */}
        <div style={groupStyle}>
          <span style={labelStyle}>V-Pos:</span>
          {[
            { id: "top", label: "Top" },
            { id: "center", label: "Mid" },
            { id: "bottom", label: "Bot" },
          ].map((pos) => (
            <button
              key={pos.id}
              type="button"
              onClick={() => onBoxPatch(selectedBlock === "reference" ? "reference" : "verse", { vAlign: pos.id })}
              style={btn((activeBox.vAlign || (selectedBlock === "reference" ? "top" : "center")) === pos.id, { fontSize: "10px", padding: "3px 6px" })}
            >
              {pos.label}
            </button>
          ))}
        </div>

        {/* Line spacing & letter spacing */}
        <div style={groupStyle}>
          <span style={labelStyle}>Line</span>
          <input
            type="number"
            min="0.8"
            max="3.0"
            step="0.05"
            placeholder="auto"
            value={slideStyle.lineHeight ?? ""}
            onChange={(e) => onStyleChange({ lineHeight: e.target.value === "" ? null : Number(e.target.value) })}
            style={numInputStyle}
            title="Line height"
          />
          <span style={{ ...labelStyle, marginLeft: "4px" }}>Track</span>
          <input
            type="number"
            min="-4"
            max="20"
            step="0.5"
            value={slideStyle.letterSpacing ?? 0}
            onChange={(e) => onStyleChange({ letterSpacing: Number(e.target.value) || 0 })}
            style={numInputStyle}
            title="Letter spacing (logical px)"
          />
        </div>

        {/* Padding */}
        <div style={groupStyle}>
          <span style={labelStyle}>Pad %</span>
          <input
            type="number"
            min="0"
            max="40"
            step="0.5"
            placeholder="T"
            title="Top padding (%)"
            value={slideStyle.padding?.top ?? ""}
            onChange={(e) => onPaddingChange("top", e.target.value === "" ? null : Number(e.target.value))}
            style={{ ...numInputStyle, width: "42px" }}
          />
          <input
            type="number"
            min="0"
            max="40"
            step="0.5"
            placeholder="H"
            title="Horizontal side padding (%)"
            value={slideStyle.padding?.left ?? ""}
            onChange={(e) => {
              const v = e.target.value === "" ? null : Number(e.target.value);
              onPaddingChange("left", v);
              onPaddingChange("right", v);
            }}
            style={{ ...numInputStyle, width: "42px" }}
          />
        </div>

        {/* Active Block W / H / X / Y (% of logical canvas) */}
        <div style={groupStyle}>
          <span style={labelStyle}>W%</span>
          <input
            type="number"
            min="10"
            max="100"
            step="1"
            placeholder="auto"
            value={activeBox.width ?? ""}
            onChange={(e) =>
              onBoxPatch(selectedBlock === "reference" ? "reference" : "verse", {
                width: e.target.value === "" ? null : Math.max(10, Math.min(100, Number(e.target.value))),
              })
            }
            style={{ ...numInputStyle, width: "46px" }}
            title="Block width (% of logical canvas)"
          />
          <span style={labelStyle}>H%</span>
          <input
            type="number"
            min="6"
            max="100"
            step="1"
            placeholder="auto"
            value={activeBox.height ?? ""}
            onChange={(e) =>
              onBoxPatch(selectedBlock === "reference" ? "reference" : "verse", {
                height: e.target.value === "" ? null : Math.max(6, Math.min(100, Number(e.target.value))),
              })
            }
            style={{ ...numInputStyle, width: "46px" }}
            title="Block height (% of logical canvas)"
          />
        </div>

        <button
          type="button"
          onClick={onResetLayout}
          title="Reset text box, reference box, and typography overrides to default"
          style={btn(false, { marginLeft: "auto", fontSize: "11px", color: "#ff7875", borderColor: "rgba(255,120,117,0.5)" })}
        >
          Reset Layout
        </button>
      </div>
    </div>
  );
};

export default SlideEditorToolbar;
