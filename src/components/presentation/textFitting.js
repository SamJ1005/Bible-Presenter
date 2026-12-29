/**
 * Deterministic text wrapping, font-preset selection, reference sizing,
 * auto-shrink fitting, per-word overflow protection, and overflow reporting.
 *
 * ALL measurements operate purely on the logical presentation canvas dimensions
 * (canvasWidth × canvasHeight) — never on physical viewport vw/vh — so preview
 * and live presentation output always produce identical wrapping and sizing.
 */

import { FONT_PRESETS } from "./slideDefaults.js";

/**
 * Converts HTML or plain text into word-wrapped HTML with `.word-shrink` spans
 * and glued punctuation, matching electron/presentation_prelist.html exactly.
 */
export function wrapWordsHtml(text) {
  if (!text) return "";
  const tokens = String(text).split(/(<[^>]+>)/g);

  return tokens
    .map((token) => {
      if (token.startsWith("<") && token.endsWith(">")) {
        return token;
      }
      const glued = token.replace(/\s+([.,:;!?])/g, "$1");
      return glued
        .split(/(\n)/)
        .map((segment) => {
          if (segment === "\n") return "<br>";
          return segment
            .split(/(\s+)/)
            .map((part) => {
              if (!part) return "";
              if (/^\s+$/.test(part)) return part;
              return `<span class="word-shrink">${escapeHtmlText(part)}</span>`;
            })
            .join("");
        })
        .join("");
    })
    .join("");
}

function escapeHtmlText(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Strips HTML tags for length calculations.
 */
export function stripHtml(html) {
  return String(html || "").replace(/<[^>]*>/g, "");
}

/**
 * Determines verse length category identically to presentation.html.
 */
export function getVerseType(tamilPlain, englishPlain) {
  const len = (tamilPlain?.length || 0) * 1.2 + (englishPlain?.length || 0);
  if (len < 80) return "small";
  if (len > 250) return "large";
  return "medium";
}

export function isSingleVerseRef(indexStr) {
  if (!indexStr) return true;
  const s = String(indexStr);
  return !s.includes(",") && !s.includes("-");
}

export function getVerseCountFromIndex(indexStr, tamilHtml = "") {
  if (!indexStr) return 1;
  const lines = String(tamilHtml || "")
    .split(/<br\s*\/?>/i)
    .filter((l) => l.trim()).length;
  if (lines > 1) return lines;

  const str = String(indexStr);
  const rangeMatch = str.match(/:(\d+)-(\d+)/);
  if (rangeMatch) return parseInt(rangeMatch[2], 10) - parseInt(rangeMatch[1], 10) + 1;
  const commaMatch = str.match(/(\d+):(\d+(?:\s*,\s*\d+)+)/);
  if (commaMatch) return commaMatch[2].split(",").length;
  return 1;
}

/**
 * Picks the exact preset matching electron/presentation.html for single verses,
 * and clean multi-verse presets for 2, 3, and 4+ verses.
 */
export function resolveFontPreset({ type, isSingle, verseCount, tamilEnabled, englishEnabled }) {
  let effectiveType = type;
  if (isSingle && (type === "small" || type === "medium" || !tamilEnabled || !englishEnabled)) {
    effectiveType = "huge";
  } else if (!isSingle) {
    if (verseCount === 2) effectiveType = "multi2";
    else if (verseCount === 3) effectiveType = "multi3";
    else effectiveType = "multi";
  }
  return FONT_PRESETS[effectiveType] || FONT_PRESETS.medium;
}

/**
 * Shrinks only individual words that still exceed containerWidth (matching presentation.html).
 * Uses unscaled offsetWidth (NOT getBoundingClientRect().width) so it works identically inside
 * CSS-scaled SlideViewport preview cards!
 */
export function fixWordOverflow(el, containerWidth) {
  if (!el || !containerWidth || containerWidth <= 10) return;
  const words = el.querySelectorAll(".word-shrink");
  words.forEach((span) => {
    span.style.fontSize = "";
    span.style.display = "inline";
    // Measure natural unscaled single-word width inside the logical canvas
    if (span.offsetWidth > containerWidth + 1) {
      span.style.display = "inline-block";
      let fs = parseFloat(window.getComputedStyle(span).fontSize);
      let safety = 0;
      while (span.scrollWidth > containerWidth + 1 && fs > 8 && safety < 200) {
        fs -= 0.5;
        span.style.fontSize = `${fs}px`;
        safety++;
      }
    }
  });
}

/**
 * Fits the reference element inside its container using logical canvas vw units
 * (canvasWidth / 100), matching presentation.html's exact scrollWidth loop.
 */
export function fitReferenceElement(el, refAreaEl, data, canvasWidth, slideStyle = {}) {
  if (!el) return { refFontPx: 0, overflow: false };
  const vwUnit = canvasWidth / 100;

  // Fixed manual reference size mode
  if (slideStyle?.fitMode === "fixed" && slideStyle?.refFontSize) {
    const px = Number(slideStyle.refFontSize);
    el.style.fontSize = `${px}px`;
    const maxW = (refAreaEl ? refAreaEl.clientWidth : canvasWidth) * 0.96;
    return { refFontPx: px, overflow: el.scrollWidth > maxW + 2 };
  }

  const text = (el.innerText || "").toLowerCase();
  const indexStr = data?.index || "";
  const verseCount = getVerseCountFromIndex(indexStr, data?.tamilText);
  const isMultiVerse = verseCount > 1 || text.includes("-") || text.includes(",");
  const isSmallRef =
    text.includes("revelation") ||
    text.includes("வெளிப்படுத்தின") ||
    text.includes("thessalonians") ||
    text.includes("தெச");
  const isLongText = text.length > 20;

  let vw = isSmallRef || (isMultiVerse && isLongText) ? 4.6 : isMultiVerse ? 4.8 : 5.5;
  el.style.fontSize = `${vw * vwUnit}px`;

  const containerWidth = refAreaEl && refAreaEl.clientWidth > 20 ? refAreaEl.clientWidth : canvasWidth;
  const targetWidth = containerWidth * 0.82;

  let safety = 0;
  if (el.scrollWidth > targetWidth) {
    while (el.scrollWidth > targetWidth && vw > 2.0 && safety < 100) {
      vw -= 0.1;
      el.style.fontSize = `${vw * vwUnit}px`;
      safety++;
    }
  } else if (el.scrollWidth < targetWidth) {
    while (el.scrollWidth < targetWidth && vw < 6.8 && safety < 100) {
      vw += 0.1;
      el.style.fontSize = `${vw * vwUnit}px`;
      safety++;
    }
    if (el.scrollWidth > targetWidth) {
      vw -= 0.1;
      el.style.fontSize = `${vw * vwUnit}px`;
    }
  }

  const indexOffset = (data?.indexFontOffset ? Number(data.indexFontOffset) : 0) * 0.15;
  const localRefOffset = (data?.fontSizeOffset ? Number(data.fontSizeOffset) : 0) * 0.10;
  vw = Math.max(1.2, vw + indexOffset + localRefOffset);
  const finalPx = vw * vwUnit;
  el.style.fontSize = `${finalPx}px`;

  const overflow = el.scrollWidth > containerWidth + 2;
  return { refFontPx: finalPx, overflow };
}

/**
 * Fits Tamil & English verse text inside `box` using logical canvas vw units
 * (canvasWidth / 100), preserving presentation.html's EXACT single-verse sizing.
 */
export function fitVerseElements({
  tamilEl,
  engEl,
  boxEl,
  tamilEnabled,
  englishEnabled,
  data,
  canvasWidth,
  slideStyle = {},
}) {
  if (!boxEl) {
    return { tamilFontPx: 0, engFontPx: 0, overflow: false };
  }

  const vwUnit = canvasWidth / 100;
  const indexStr = data?.index || "";
  const isSingle = isSingleVerseRef(indexStr);
  const verseCount = getVerseCountFromIndex(indexStr, data?.tamilText);
  const type = getVerseType(
    tamilEnabled && data?.tamilText ? stripHtml(data.tamilText) : "",
    englishEnabled && data?.englishText ? stripHtml(data.englishText) : ""
  );
  const preset = resolveFontPreset({
    type,
    isSingle,
    verseCount,
    tamilEnabled,
    englishEnabled,
  });

  // Fixed / manual font size mode — never silently shrinks; reports overflow warning
  if (slideStyle?.fitMode === "fixed") {
    const tPx = Number(slideStyle.tamilFontSize) || preset.tamil * vwUnit;
    const ePx = Number(slideStyle.englishFontSize) || preset.eng * vwUnit;
    if (tamilEl && tamilEnabled) tamilEl.style.fontSize = `${tPx}px`;
    if (engEl && englishEnabled) engEl.style.fontSize = `${ePx}px`;

    const overflow =
      boxEl.scrollHeight > boxEl.clientHeight + 2 ||
      (tamilEl && tamilEnabled && tamilEl.scrollWidth > boxEl.clientWidth + 2) ||
      (engEl && englishEnabled && engEl.scrollWidth > boxEl.clientWidth + 2);

    return { tamilFontPx: tPx, engFontPx: ePx, overflow };
  }

  // Default AUTO (shrink-to-fit) — exact match to electron/presentation.html
  let tamilVW = Math.max(1.5, preset.tamil);
  let engVW = Math.max(1.2, preset.eng);

  if (tamilEl && tamilEnabled) tamilEl.style.fontSize = `${tamilVW * vwUnit}px`;
  if (engEl && englishEnabled) engEl.style.fontSize = `${engVW * vwUnit}px`;

  const hardFloor = Math.min(preset.min, 1.8);
  if (boxEl.clientHeight > 40 && boxEl.clientWidth > 40) {
    let safety = 0;
    while (
      (boxEl.scrollHeight > boxEl.clientHeight + 2 ||
        boxEl.scrollWidth > boxEl.clientWidth + 2 ||
        (tamilEl && tamilEnabled && tamilEl.scrollWidth > boxEl.clientWidth + 2) ||
        (engEl && englishEnabled && engEl.scrollWidth > boxEl.clientWidth + 2)) &&
      (tamilEnabled ? tamilVW > hardFloor : engVW > hardFloor) &&
      safety < 160
    ) {
      tamilVW -= 0.1;
      engVW -= 0.08;
      if (tamilEl && tamilEnabled) tamilEl.style.fontSize = `${Math.max(0.5, tamilVW) * vwUnit}px`;
      if (engEl && englishEnabled) engEl.style.fontSize = `${Math.max(0.5, engVW) * vwUnit}px`;
      safety++;
    }
  }

  // Apply manual/settings offsets AFTER auto-shrink (matching presentation.html)
  const localOffset = Number(data?.fontSizeOffset || 0);
  const tamilOffset = (Number(data?.tamilFontOffset || 0) + localOffset) * 0.15;
  const engOffset = (Number(data?.englishFontOffset || 0) + localOffset) * 0.12;

  tamilVW = Math.max(0.8, tamilVW + tamilOffset);
  engVW = Math.max(0.8, engVW + engOffset);

  const tamilFontPx = tamilVW * vwUnit;
  const engFontPx = engVW * vwUnit;

  if (tamilEl && tamilEnabled) tamilEl.style.fontSize = `${tamilFontPx}px`;
  if (engEl && englishEnabled) engEl.style.fontSize = `${engFontPx}px`;

  // Per-word shrink protection for exceptionally long unbreakable words
  const boxWidth = boxEl.clientWidth;
  if (tamilEl && tamilEnabled) fixWordOverflow(tamilEl, boxWidth);
  if (engEl && englishEnabled) fixWordOverflow(engEl, boxWidth);

  const overflow =
    boxEl.scrollHeight > boxEl.clientHeight + 2 ||
    (tamilEl && tamilEnabled && tamilEl.scrollWidth > boxEl.clientWidth + 2) ||
    (engEl && englishEnabled && engEl.scrollWidth > boxEl.clientWidth + 2);

  return { tamilFontPx, engFontPx, overflow };
}

/**
 * Fits lower-third scripture text using logical canvas vw units (matching lower_third.js).
 */
export function fitLowerThirdTextElement(targetEl, boxEl, data, canvasWidth) {
  if (!targetEl || !boxEl) return { fontPx: 0, overflow: false };
  const vwUnit = canvasWidth / 100;
  const lang = data?.lowerThirdLanguage || "tamil";
  const rawText = stripHtml(targetEl.innerText || "");
  const len = rawText.length;

  let textVW = 2.5;
  if (len < 80) textVW = 2.2;
  else if (len < 160) textVW = 2.0;
  else if (len < 240) textVW = 1.6;
  else textVW = 1.4;

  const minVW = 1.2;
  targetEl.style.fontSize = `${textVW * vwUnit}px`;

  let safety = 0;
  while (
    (boxEl.scrollHeight > boxEl.clientHeight || targetEl.scrollWidth > boxEl.clientWidth) &&
    textVW > minVW &&
    safety < 120
  ) {
    textVW -= 0.1;
    targetEl.style.fontSize = `${textVW * vwUnit}px`;
    safety++;
  }

  const fontOffset =
    lang === "english"
      ? Number(data?.englishFontOffset || 0) * 0.12
      : Number(data?.tamilFontOffset || 0) * 0.15;
  const localOffset = Number(data?.fontSizeOffset || 0) * 0.15;
  textVW = Math.max(0.8, textVW + fontOffset + localOffset);
  const fontPx = textVW * vwUnit;
  targetEl.style.fontSize = `${fontPx}px`;

  return {
    fontPx,
    overflow: boxEl.scrollHeight > boxEl.clientHeight + 2 || targetEl.scrollWidth > boxEl.clientWidth + 2,
  };
}

/**
 * Formats and fits lower-third reference (matching lower_third.js).
 */
export function formatLowerThirdReference(rawIndex = "", lang = "tamil") {
  const match = String(rawIndex).match(/^(.*?)\s*\((.*?)\)\s*(.*)$/);
  if (!match) return String(rawIndex);
  if (lang === "english") {
    return `${match[2]} ${match[3]}`.trim();
  }
  return `${match[1]} ${match[3]}`.trim();
}

export function fitLowerThirdReferenceElement(refEl, data, canvasWidth) {
  if (!refEl) return { fontPx: 0, overflow: false };
  const vwUnit = canvasWidth / 100;
  const lang = data?.lowerThirdLanguage || "tamil";
  const formatted = formatLowerThirdReference(data?.index || refEl.innerText || "", lang);
  const text = formatted.toLowerCase();
  const isSmallRef =
    text.includes("revelation") ||
    text.includes("வெளிப்படுத்தின") ||
    text.includes("thessalonians") ||
    text.includes("தெச");
  const isMultiVerse = text.includes("-") || text.includes(",");
  const isLongText = text.length > 20;

  let vw = isSmallRef || (isMultiVerse && isLongText) ? 4.2 : 5.5;
  vw *= 0.28;
  vw += (data?.indexFontOffset ? Number(data.indexFontOffset) : 0) * 0.15;
  vw = Math.max(0.6, vw);
  refEl.style.fontSize = `${vw * vwUnit}px`;

  let safety = 0;
  while (refEl.scrollWidth > refEl.clientWidth && vw > 0.8 && safety < 60) {
    vw -= 0.05;
    refEl.style.fontSize = `${vw * vwUnit}px`;
    safety++;
  }

  return { fontPx: vw * vwUnit, overflow: refEl.scrollWidth > refEl.clientWidth + 2 };
}
