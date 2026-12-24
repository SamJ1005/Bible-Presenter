import React, { useRef } from "react";

const HANDLE_CURSORS = {
  nw: "nwse-resize",
  n: "ns-resize",
  ne: "nesw-resize",
  e: "ew-resize",
  se: "nwse-resize",
  s: "ns-resize",
  sw: "nesw-resize",
  w: "ew-resize",
};

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

/**
 * Interactive drag-and-resize overlay wrapper for logical-canvas slide blocks.
 * Coordinates are stored as percentages of the logical presentation canvas
 * (0–100%), so positioning stays identical across 16:9, 4:3, 21:9, custom ratios,
 * small dashboard cards, and 4K projectors.
 *
 * CRITICAL: Selection borders and resize handles ONLY render when `isEditable` is true.
 * In live presentation mode (`isEditable = false`), zero editor chrome is emitted.
 */
const EditableTextBlock = ({
  id,
  label,
  box, // { x, y, width, height } in % of logical canvas (or resolved default rect)
  isEditable = false,
  isSelected = false,
  scale = 1,
  canvasWidth = 1920,
  canvasHeight = 1080,
  accentColor = "#00ff99",
  hasOverflow = false,
  onSelect,
  onBoxChange,
  onDragEnd,
  children,
  style = {},
}) => {
  const dragStateRef = useRef(null);

  if (!isEditable) {
    return (
      <div style={style}>
        {children}
      </div>
    );
  }

  // Size visual guides in logical canvas px inversely scaled so handles stay crisp & grabbable
  const uiScale = Math.max(0.5, 1 / Math.max(0.12, scale));
  const handleSize = Math.round(10 * uiScale);
  const borderWidth = Math.max(1.5, Math.round(2 * uiScale));
  const badgeFontSize = Math.max(12, Math.round(11 * uiScale));

  const startPointerInteraction = (e, mode, handle = null) => {
    // Allow text selection/caret inside active contentEditable when clicking text directly
    if (mode === "drag" && e.target?.closest?.('[contenteditable="true"]') && isSelected) {
      return;
    }
    e.stopPropagation();
    e.preventDefault();

    onSelect?.(id);

    const startX = e.clientX;
    const startY = e.clientY;
    const startBox = {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    };

    dragStateRef.current = { startX, startY, startBox, mode, handle, moved: false };
    let rafId = null;

    const handleMove = (moveEvent) => {
      const state = dragStateRef.current;
      if (!state) return;

      const dxCanvasPx = (moveEvent.clientX - state.startX) / Math.max(0.05, scale);
      const dyCanvasPx = (moveEvent.clientY - state.startY) / Math.max(0.05, scale);
      const dxPct = (dxCanvasPx / canvasWidth) * 100;
      const dyPct = (dyCanvasPx / canvasHeight) * 100;

      if (Math.abs(moveEvent.clientX - state.startX) > 2 || Math.abs(moveEvent.clientY - state.startY) > 2) {
        state.moved = true;
      }

      let next = { ...state.startBox };
      const minW = 10;
      const minH = 6;

      if (state.mode === "drag") {
        next.x = clamp(state.startBox.x + dxPct, 0, Math.max(0, 100 - state.startBox.width));
        next.y = clamp(state.startBox.y + dyPct, 0, Math.max(0, 100 - state.startBox.height));
        // Gentle center-snap helper (±0.8%)
        const centerX = next.x + next.width / 2;
        if (Math.abs(centerX - 50) < 0.8) {
          next.x = 50 - next.width / 2;
        }
      } else if (state.mode === "resize") {
        const h = state.handle;
        if (h.includes("e")) {
          next.width = clamp(state.startBox.width + dxPct, minW, 100 - state.startBox.x);
        }
        if (h.includes("s")) {
          next.height = clamp(state.startBox.height + dyPct, minH, 100 - state.startBox.y);
        }
        if (h.includes("w")) {
          const maxLeftDelta = state.startBox.width - minW;
          const clampedDelta = clamp(dxPct, -state.startBox.x, maxLeftDelta);
          next.x = state.startBox.x + clampedDelta;
          next.width = state.startBox.width - clampedDelta;
        }
        if (h.includes("n")) {
          const maxTopDelta = state.startBox.height - minH;
          const clampedDelta = clamp(dyPct, -state.startBox.y, maxTopDelta);
          next.y = state.startBox.y + clampedDelta;
          next.height = state.startBox.height - clampedDelta;
        }
      }

      // Round cleanly to 2 decimal places
      next = {
        x: Math.round(next.x * 100) / 100,
        y: Math.round(next.y * 100) / 100,
        width: Math.round(next.width * 100) / 100,
        height: Math.round(next.height * 100) / 100,
      };

      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        onBoxChange?.(id, next);
      });
    };

    const handleUp = () => {
      if (rafId) cancelAnimationFrame(rafId);
      const moved = dragStateRef.current?.moved;
      dragStateRef.current = null;
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      if (moved) {
        onDragEnd?.(id);
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  };

  const handlePositions = [
    { key: "nw", top: -handleSize / 2, left: -handleSize / 2 },
    { key: "n", top: -handleSize / 2, left: "50%", marginLeft: -handleSize / 2 },
    { key: "ne", top: -handleSize / 2, right: -handleSize / 2 },
    { key: "e", top: "50%", right: -handleSize / 2, marginTop: -handleSize / 2 },
    { key: "se", bottom: -handleSize / 2, right: -handleSize / 2 },
    { key: "s", bottom: -handleSize / 2, left: "50%", marginLeft: -handleSize / 2 },
    { key: "sw", bottom: -handleSize / 2, left: -handleSize / 2 },
    { key: "w", top: "50%", left: -handleSize / 2, marginTop: -handleSize / 2 },
  ];

  const borderColor = hasOverflow
    ? "#ff5252"
    : isSelected
      ? accentColor
      : "rgba(255, 255, 255, 0.35)";

  return (
    <div
      onPointerDown={(e) => startPointerInteraction(e, "drag")}
      style={{
        ...style,
        outline: `${borderWidth}px ${isSelected ? "solid" : "dashed"} ${borderColor}`,
        outlineOffset: "2px",
        cursor: isSelected ? "move" : "pointer",
        boxSizing: "border-box",
      }}
    >
      {/* Drag / label tab */}
      {(isSelected || hasOverflow) && (
        <div
          onPointerDown={(e) => startPointerInteraction(e, "drag")}
          style={{
            position: "absolute",
            top: `${-Math.round(badgeFontSize * 1.9)}px`,
            left: 0,
            zIndex: 60,
            display: "flex",
            alignItems: "center",
            gap: `${Math.round(6 * uiScale)}px`,
            padding: `${Math.round(2 * uiScale)}px ${Math.round(7 * uiScale)}px`,
            borderRadius: `${Math.round(4 * uiScale)}px`,
            background: hasOverflow ? "#d32f2f" : accentColor,
            color: hasOverflow ? "#ffffff" : "#000000",
            fontSize: `${badgeFontSize}px`,
            fontWeight: 700,
            lineHeight: 1.2,
            whiteSpace: "nowrap",
            cursor: "move",
            userSelect: "none",
            pointerEvents: "auto",
            boxShadow: "0 2px 6px rgba(0,0,0,0.4)",
          }}
        >
          <span>{label}</span>
          {hasOverflow && <span>⚠ Overflow</span>}
        </div>
      )}

      {children}

      {/* Resize handles (selected block only) */}
      {isSelected &&
        handlePositions.map(({ key, ...pos }) => (
          <div
            key={key}
            onPointerDown={(e) => startPointerInteraction(e, "resize", key)}
            style={{
              position: "absolute",
              width: `${handleSize}px`,
              height: `${handleSize}px`,
              background: "#ffffff",
              border: `${Math.max(1.5, Math.round(1.5 * uiScale))}px solid ${hasOverflow ? "#ff5252" : accentColor}`,
              borderRadius: "2px",
              cursor: HANDLE_CURSORS[key],
              zIndex: 65,
              boxSizing: "border-box",
              ...pos,
            }}
          />
        ))}
    </div>
  );
};

export default EditableTextBlock;
