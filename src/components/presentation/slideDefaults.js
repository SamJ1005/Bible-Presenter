/**
 * Shared slide defaults, font presets, font choices, and backward-compatible style normalization.
 *
 * Single-verse presets match electron/presentation.html EXACTLY so existing single-verse
 * slides fit identically in preview and live presentation.
 */

export const FONT_PRESETS = {
  small: { tamil: 8.2, eng: 6.5, min: 0 },
  medium: { tamil: 6.2, eng: 5.2, min: 3.5 },
  large: { tamil: 4.7, eng: 3.9, min: 2.8 },
  huge: { tamil: 9.8, eng: 7.8, min: 3.0 },
  multi2: { tamil: 5.5, eng: 4.5, min: 3.0 },
  multi3: { tamil: 5.0, eng: 4.0, min: 2.8 },
  multi: { tamil: 4.2, eng: 3.5, min: 2.0 },
};

export const FONT_FAMILY_OPTIONS = [
  { label: "Tamil Bible (Default)", value: '"TamilBibleFont", Arial, sans-serif' },
  { label: "Noto Sans Tamil Regular", value: '"NotoSansTamilRegular", Arial, sans-serif' },
  { label: "Noto Sans Tamil Bold", value: '"NotoSansTamilBold", Arial, sans-serif' },
  { label: "Noto Sans Tamil Black", value: '"NotoSansTamilBlack", Arial, sans-serif' },
  { label: "Arial", value: "Arial, sans-serif" },
  { label: "Segoe UI", value: '"Segoe UI", Arial, sans-serif' },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Times New Roman", value: '"Times New Roman", serif' },
  { label: "Verdana", value: "Verdana, sans-serif" },
  { label: "Trebuchet MS", value: '"Trebuchet MS", sans-serif' },
  { label: "Tahoma", value: "Tahoma, sans-serif" },
];

export const DEFAULT_SLIDE_STYLE = {
  fontFamily: null, // null -> default TamilBibleFont for Tamil/Ref, Arial for English
  englishFontFamily: null,
  fitMode: "auto", // "auto" (shrink-to-fit) | "fixed" (manual font size, warns on overflow)
  tamilFontSize: null, // logical px (relative to logical canvas) when fitMode === "fixed"
  englishFontSize: null,
  refFontSize: null,
  bold: null, // null -> use default weight (900 Tamil / 600 English / bold ref)
  italic: false,
  underline: false,
  textAlign: "center", // "left" | "center" | "right"
  lineHeight: null, // null -> default (1.28 single tamil, 1.35 multi/english)
  letterSpacing: 0, // logical px
  textColor: null, // null -> inherit global presentationTextColor
  padding: {
    top: null, // % of logical canvas height (null -> default)
    right: null, // % of logical canvas width
    bottom: null, // % of logical canvas height
    left: null, // % of logical canvas width
  },
  textBox: {
    x: null, // % of logical canvas width (null -> default flow layout)
    y: null, // % of logical canvas height
    width: null, // % of logical canvas width
    height: null, // % of logical canvas height
    hAlign: "center", // "left" | "center" | "right"
    vAlign: "center", // "top" | "center" | "bottom"
  },
  referenceBox: {
    x: null,
    y: null,
    width: null,
    height: null,
    hAlign: "center",
    vAlign: "top",
  },
};

/**
 * Safely merges a slide's optional slideStyle with sensible defaults.
 * Guarantees older saved slides without slideStyle render identically with zero mutation.
 */
export function normalizeSlideStyle(slideStyle) {
  const s = slideStyle && typeof slideStyle === "object" ? slideStyle : {};
  const pad = s.padding && typeof s.padding === "object" ? s.padding : {};
  const tb = s.textBox && typeof s.textBox === "object" ? s.textBox : {};
  const rb = s.referenceBox && typeof s.referenceBox === "object" ? s.referenceBox : {};

  return {
    fontFamily: s.fontFamily ?? null,
    englishFontFamily: s.englishFontFamily ?? null,
    fitMode: s.fitMode === "fixed" ? "fixed" : "auto",
    tamilFontSize: Number.isFinite(Number(s.tamilFontSize)) && Number(s.tamilFontSize) > 0 ? Number(s.tamilFontSize) : null,
    englishFontSize: Number.isFinite(Number(s.englishFontSize)) && Number(s.englishFontSize) > 0 ? Number(s.englishFontSize) : null,
    refFontSize: Number.isFinite(Number(s.refFontSize)) && Number(s.refFontSize) > 0 ? Number(s.refFontSize) : null,
    bold: typeof s.bold === "boolean" ? s.bold : null,
    italic: Boolean(s.italic),
    underline: Boolean(s.underline),
    textAlign: ["left", "center", "right", "justify"].includes(s.textAlign) ? s.textAlign : "center",
    lineHeight: Number.isFinite(Number(s.lineHeight)) && Number(s.lineHeight) > 0 ? Number(s.lineHeight) : null,
    letterSpacing: Number.isFinite(Number(s.letterSpacing)) ? Number(s.letterSpacing) : 0,
    textColor: s.textColor || null,
    padding: {
      top: pad.top !== null && pad.top !== undefined && Number.isFinite(Number(pad.top)) ? Number(pad.top) : null,
      right: pad.right !== null && pad.right !== undefined && Number.isFinite(Number(pad.right)) ? Number(pad.right) : null,
      bottom: pad.bottom !== null && pad.bottom !== undefined && Number.isFinite(Number(pad.bottom)) ? Number(pad.bottom) : null,
      left: pad.left !== null && pad.left !== undefined && Number.isFinite(Number(pad.left)) ? Number(pad.left) : null,
    },
    textBox: {
      x: tb.x !== null && tb.x !== undefined && Number.isFinite(Number(tb.x)) ? Number(tb.x) : null,
      y: tb.y !== null && tb.y !== undefined && Number.isFinite(Number(tb.y)) ? Number(tb.y) : null,
      width: tb.width !== null && tb.width !== undefined && Number.isFinite(Number(tb.width)) ? Number(tb.width) : null,
      height: tb.height !== null && tb.height !== undefined && Number.isFinite(Number(tb.height)) ? Number(tb.height) : null,
      hAlign: ["left", "center", "right", "justify"].includes(tb.hAlign) ? tb.hAlign : "center",
      vAlign: ["top", "center", "bottom"].includes(tb.vAlign) ? tb.vAlign : "center",
    },
    referenceBox: {
      x: rb.x !== null && rb.x !== undefined && Number.isFinite(Number(rb.x)) ? Number(rb.x) : null,
      y: rb.y !== null && rb.y !== undefined && Number.isFinite(Number(rb.y)) ? Number(rb.y) : null,
      width: rb.width !== null && rb.width !== undefined && Number.isFinite(Number(rb.width)) ? Number(rb.width) : null,
      height: rb.height !== null && rb.height !== undefined && Number.isFinite(Number(rb.height)) ? Number(rb.height) : null,
      hAlign: ["left", "center", "right"].includes(rb.hAlign) ? rb.hAlign : "center",
      vAlign: ["top", "center", "bottom"].includes(rb.vAlign) ? rb.vAlign : "top",
    },
  };
}

export function hasCustomBox(box) {
  return (
    box &&
    (box.x !== null ||
      box.y !== null ||
      box.width !== null ||
      box.height !== null)
  );
}

/**
 * Resolves hex color + alpha into an rgba(...) string for reference underline.
 */
export function resolveRefUnderlineColor(color = "#b4b4b4", opacity = 0.92) {
  const hex = String(color || "#b4b4b4").replace("#", "").trim();
  const alpha = Number.isFinite(Number(opacity)) ? Math.max(0, Math.min(1, Number(opacity))) : 0.92;
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color || "#b4b4b4ec";
}

/**
 * Resolves safe CSS url(...) for slide/lower-third backgrounds across dev, packaged,
 * and iframe/data contexts.
 */
export function getSafeBgUrl(imgPath) {
  if (!imgPath || typeof imgPath !== "string") return "none";
  const clean = imgPath.replace(/\\/g, "/");
  if (/^(https?:|data:|blob:|local-file:|local-media:)/i.test(clean)) {
    return `url("${clean}")`;
  }

  let normalized = clean.replace(/^\//, "");
  if (normalized.startsWith("public/")) {
    normalized = normalized.slice("public/".length);
  } else if (normalized.startsWith("dist/")) {
    normalized = normalized.slice("dist/".length);
  }

  if (normalized.startsWith("templates/") || normalized.startsWith("wallpapers/")) {
    // Relative path works cleanly under both Vite dev server (http://127.0.0.1:5173/)
    // and packaged Electron dist/*.html (file:///.../dist/)
    return `url("./${normalized}")`;
  }

  if (/^[a-zA-Z]:\//.test(clean)) {
    return `url("local-file:///${clean}")`;
  }
  if (!clean.startsWith("file:///")) {
    return `url("file:///${clean}")`;
  }
  return `url("${clean}")`;
}

/**
 * Normalizes media file paths for images & videos in Prelist.
 */
export function normalizeMediaUrl(u) {
  if (!u || typeof u !== "string") return "";
  if (/^[a-zA-Z]:[\\/]/.test(u)) return "local-file:///" + u.replace(/\\/g, "/");
  if (/^file:\/\/\//i.test(u)) return u.replace(/^file:\/\/\//i, "local-file:///");
  if (/^file:\/\//i.test(u)) return u.replace(/^file:\/\//i, "local-file:///");
  return u;
}

/**
 * Returns settings with song-specific fullscreen background overrides applied.
 * If songBgType is missing or "same", falls back to the verse (Bible + Prelist) background.
 */
export function resolveSongBgSettings(settings = {}) {
  const s = settings && typeof settings === "object" ? settings : {};
  const mode = s.songBgType || "same";
  if (mode === "same") return s;
  return {
    ...s,
    presentationBgType: mode,
    presentationBgImage: mode === "image" ? (s.songBgImage || "") : "",
    presentationBgImageName: mode === "image" ? (s.songBgImageName || "") : "",
    presentationBgColor: s.songBgColor || "#1a1a2e",
    presentationBgFit: s.songBgFit || s.presentationBgFit || "fill",
    presentationBgOpacity:
      s.songBgOpacity !== undefined ? s.songBgOpacity : (s.presentationBgOpacity !== undefined ? s.presentationBgOpacity : 1),
  };
}
