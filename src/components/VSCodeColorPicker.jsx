import React, { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

function normalizeHex(val) {
  if (!val || typeof val !== "string") return null;
  let s = val.trim();
  if (!s.startsWith("#")) s = "#" + s;
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return (
      "#" +
      s[1] + s[1] +
      s[2] + s[2] +
      s[3] + s[3]
    ).toLowerCase();
  }
  if (/^#[0-9a-fA-F]{6}$/.test(s)) {
    return s.toLowerCase();
  }
  return null;
}

function hexToHsv(hex) {
  const clean = normalizeHex(hex) || "#000000";
  const r = parseInt(clean.slice(1, 3), 16) / 255;
  const g = parseInt(clean.slice(3, 5), 16) / 255;
  const b = parseInt(clean.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  if (d !== 0) {
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return { h: h * 360, s: s * 100, v: v * 100 };
}

function hsvToHex(h, s, v) {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp(s, 0, 100) / 100;
  const vv = clamp(v, 0, 100) / 100;

  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;

  let r = 0, g = 0, b = 0;
  if (hh < 60) { r = c; g = x; b = 0; }
  else if (hh < 120) { r = x; g = c; b = 0; }
  else if (hh < 180) { r = 0; g = c; b = x; }
  else if (hh < 240) { r = 0; g = x; b = c; }
  else if (hh < 300) { r = x; g = 0; b = c; }
  else { r = c; g = 0; b = x; }

  const toHex = (n) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const PRESET_SWATCHES = [
  "#000000", "#1a1a2e", "#0f172a", "#1e293b", "#14532d", "#450a0a",
  "#ffffff", "#ffdd57", "#00ff99", "#38bdf8", "#f472b6", "#f97316",
];

export default function VSCodeColorPicker({ value = "#1a1a2e", onChange, theme = "dark" }) {
  const safeHex = normalizeHex(value) || "#1a1a2e";
  const [open, setOpen] = useState(false);
  const [hsv, setHsv] = useState(() => hexToHsv(safeHex));
  const [hexInput, setHexInput] = useState(safeHex);

  const containerRef = useRef(null);
  const popoverRef = useRef(null);
  const satBoxRef = useRef(null);
  const hueBarRef = useRef(null);
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0 });

  const updatePopoverPos = useCallback(() => {
    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const popW = 256;
    const popH = 265;
    let left = rect.left;
    let top = rect.bottom + 6;
    if (left + popW > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - popW - 12);
    }
    if (top + popH > window.innerHeight - 12) {
      top = Math.max(12, rect.top - popH - 6);
    }
    setPopoverPos({ top, left });
  }, []);

  useEffect(() => {
    const norm = normalizeHex(value);
    if (norm) {
      setHexInput(norm);
      setHsv(hexToHsv(norm));
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    updatePopoverPos();
    const handleOutside = (e) => {
      const inTrigger = containerRef.current && containerRef.current.contains(e.target);
      const inPopover = popoverRef.current && popoverRef.current.contains(e.target);
      if (!inTrigger && !inPopover) {
        setOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("resize", updatePopoverPos);
    window.addEventListener("scroll", updatePopoverPos, true);
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      window.removeEventListener("resize", updatePopoverPos);
      window.removeEventListener("scroll", updatePopoverPos, true);
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open, updatePopoverPos]);

  const commitHsv = useCallback((nextHsv) => {
    setHsv(nextHsv);
    const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
    setHexInput(nextHex);
    onChange?.(nextHex);
  }, [onChange]);

  const handleSatPointer = (e) => {
    if (!satBoxRef.current) return;
    const rect = satBoxRef.current.getBoundingClientRect();
    const update = (clientX, clientY) => {
      const s = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
      const v = clamp((1 - (clientY - rect.top) / rect.height) * 100, 0, 100);
      commitHsv({ ...hsv, s, v });
    };
    update(e.clientX, e.clientY);

    const onMove = (ev) => update(ev.clientX, ev.clientY);
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleHuePointer = (e) => {
    if (!hueBarRef.current) return;
    const rect = hueBarRef.current.getBoundingClientRect();
    const update = (clientY) => {
      const h = clamp(((clientY - rect.top) / rect.height) * 360, 0, 360);
      commitHsv({ ...hsv, h });
    };
    update(e.clientY);

    const onMove = (ev) => update(ev.clientY);
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  const handleHexInputChange = (e) => {
    const raw = e.target.value;
    setHexInput(raw);
    const norm = normalizeHex(raw);
    if (norm) {
      setHsv(hexToHsv(norm));
      onChange?.(norm);
    }
  };

  const isDark = theme === "dark";
  const hueBg = `hsl(${hsv.h}, 100%, 50%)`;

  return (
    <div ref={containerRef} style={{ position: "relative", display: "inline-flex", alignItems: "center", gap: "8px" }}>
      {/* Swatch + Hex Input Trigger Bar (VS Code style) */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Open color picker"
        style={{
          width: "28px",
          height: "28px",
          padding: "2px",
          borderRadius: "4px",
          border: `1px solid ${isDark ? "#555" : "#bbb"}`,
          background: isDark ? "#252526" : "#f3f3f3",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <span
          style={{
            width: "100%",
            height: "100%",
            borderRadius: "2px",
            background: safeHex,
            display: "block",
            border: "1px solid rgba(128,128,128,0.3)",
          }}
        />
      </button>

      <input
        type="text"
        value={hexInput}
        onChange={handleHexInputChange}
        onBlur={() => setHexInput(safeHex)}
        maxLength={7}
        aria-label="Color hex code"
        placeholder="#000000"
        style={{
          width: "82px",
          height: "28px",
          padding: "0 8px",
          borderRadius: "4px",
          border: `1px solid ${isDark ? "#444" : "#ccc"}`,
          background: isDark ? "#1e1e1e" : "#ffffff",
          color: isDark ? "#d4d4d4" : "#222",
          fontFamily: "Consolas, 'Courier New', monospace",
          fontSize: "12px",
          boxSizing: "border-box",
        }}
      />

      {/* VS Code Floating Popover Picker */}
      {open && createPortal(
        <div
          ref={popoverRef}
          style={{
            position: "fixed",
            top: `${popoverPos.top}px`,
            left: `${popoverPos.left}px`,
            zIndex: 99999,
            width: "236px",
            padding: "10px",
            borderRadius: "6px",
            background: isDark ? "#252526" : "#ffffff",
            border: `1px solid ${isDark ? "#454545" : "#ccc"}`,
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
            userSelect: "none",
          }}
        >
          {/* Header with active color bar */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginBottom: "8px",
              gap: "8px",
            }}
          >
            <div
              style={{
                flex: 1,
                height: "24px",
                borderRadius: "3px",
                background: safeHex,
                border: `1px solid ${isDark ? "#555" : "#ccc"}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontFamily: "Consolas, 'Courier New', monospace",
                fontSize: "11px",
                fontWeight: 700,
                color: hsv.v > 60 && hsv.s < 50 ? "#000" : "#fff",
                textShadow: "0 1px 2px rgba(0,0,0,0.5)",
              }}
            >
              {safeHex}
            </div>
          </div>

          {/* Saturation/Value Square + Hue Bar */}
          <div style={{ display: "flex", gap: "8px", height: "140px", marginBottom: "8px" }}>
            <div
              ref={satBoxRef}
              onMouseDown={handleSatPointer}
              style={{
                flex: 1,
                position: "relative",
                borderRadius: "3px",
                background: hueBg,
                cursor: "crosshair",
                overflow: "hidden",
                border: `1px solid ${isDark ? "#3c3c3c" : "#ddd"}`,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "linear-gradient(to right, #fff, rgba(255,255,255,0))",
                }}
              />
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  background: "linear-gradient(to top, #000, rgba(0,0,0,0))",
                }}
              />
              {/* Crosshair indicator */}
              <div
                style={{
                  position: "absolute",
                  left: `${hsv.s}%`,
                  top: `${100 - hsv.v}%`,
                  width: "10px",
                  height: "10px",
                  borderRadius: "50%",
                  border: "2px solid #fff",
                  boxShadow: "0 0 2px rgba(0,0,0,0.9)",
                  transform: "translate(-50%, -50%)",
                  pointerEvents: "none",
                }}
              />
            </div>

            {/* Vertical Hue Rainbow Bar */}
            <div
              ref={hueBarRef}
              onMouseDown={handleHuePointer}
              style={{
                width: "18px",
                position: "relative",
                borderRadius: "3px",
                cursor: "ns-resize",
                background:
                  "linear-gradient(to bottom, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)",
                border: `1px solid ${isDark ? "#3c3c3c" : "#ddd"}`,
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: `${(hsv.h / 360) * 100}%`,
                  left: "-2px",
                  right: "-2px",
                  height: "4px",
                  borderRadius: "2px",
                  background: "#fff",
                  border: "1px solid #000",
                  transform: "translateY(-50%)",
                  pointerEvents: "none",
                }}
              />
            </div>
          </div>

          {/* Hex Input Row */}
          <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "8px" }}>
            <span style={{ fontSize: "11px", opacity: 0.75, fontFamily: "Consolas, monospace" }}>HEX</span>
            <input
              type="text"
              value={hexInput}
              onChange={handleHexInputChange}
              onBlur={() => setHexInput(safeHex)}
              maxLength={7}
              style={{
                flex: 1,
                height: "24px",
                padding: "0 6px",
                borderRadius: "3px",
                border: `1px solid ${isDark ? "#3c3c3c" : "#ccc"}`,
                background: isDark ? "#1e1e1e" : "#f8f8f8",
                color: isDark ? "#d4d4d4" : "#222",
                fontFamily: "Consolas, 'Courier New', monospace",
                fontSize: "12px",
              }}
            />
          </div>

          {/* Quick Swatches */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(6, 1fr)", gap: "5px" }}>
            {PRESET_SWATCHES.map((sw) => (
              <button
                key={sw}
                type="button"
                onClick={() => {
                  setHexInput(sw);
                  setHsv(hexToHsv(sw));
                  onChange?.(sw);
                }}
                title={sw}
                style={{
                  height: "18px",
                  borderRadius: "3px",
                  background: sw,
                  border: safeHex === sw
                    ? `2px solid ${isDark ? "#00ff99" : "#003399"}`
                    : `1px solid ${isDark ? "#444" : "#ccc"}`,
                  cursor: "pointer",
                  padding: 0,
                }}
              />
            ))}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
