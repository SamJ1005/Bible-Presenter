/**
 * Parses FreeShow song exports (.show, .json) and plain-text lyric files (.txt)
 * into normalized Scripture Screen song objects:
 *   { id, name, category, slides: [{ id, group, text }], source }
 */

function extractSlideText(slideObj) {
  if (!slideObj || !Array.isArray(slideObj.items)) return "";
  const blocks = [];
  for (const item of slideObj.items) {
    if (!item || (item.type && item.type !== "text")) continue;
    if (!Array.isArray(item.lines)) continue;
    for (const line of item.lines) {
      if (!line || !Array.isArray(line.text)) continue;
      const lineStr = line.text
        .map((chunk) => (chunk && typeof chunk.value === "string" ? chunk.value : ""))
        .join("");
      blocks.push(lineStr);
    }
  }
  return blocks.join("\n").trim();
}

function parseSingleShowObject(showObj, fallbackName = "Imported Song", fallbackId = null) {
  if (!showObj || typeof showObj !== "object") return null;
  const slidesMap = showObj.slides && typeof showObj.slides === "object" ? showObj.slides : {};
  const layoutsMap = showObj.layouts && typeof showObj.layouts === "object" ? showObj.layouts : {};

  // Follow active layout slide order if available
  let orderedSlideIds = [];
  const activeLayoutId = showObj.settings?.activeLayout;
  const layout =
    (activeLayoutId && layoutsMap[activeLayoutId]) ||
    Object.values(layoutsMap)[0] ||
    null;

  if (layout && Array.isArray(layout.slides) && layout.slides.length > 0) {
    for (const ref of layout.slides) {
      if (ref && ref.id && slidesMap[ref.id] && !ref.disabled) {
        orderedSlideIds.push(ref.id);
      }
      // Expand FreeShow child slides if present inside layout ref or parent slide
      const parent = ref?.id ? slidesMap[ref.id] : null;
      if (parent && Array.isArray(parent.children)) {
        for (const childId of parent.children) {
          if (slidesMap[childId] && !ref.children?.[childId]?.disabled) {
            orderedSlideIds.push(childId);
          }
        }
      }
    }
  }

  // Fallback to raw slides object keys
  if (orderedSlideIds.length === 0) {
    orderedSlideIds = Object.keys(slidesMap);
  }

  const parsedSlides = [];
  orderedSlideIds.forEach((sId, idx) => {
    const sObj = slidesMap[sId];
    const text = extractSlideText(sObj);
    if (!text) return;
    parsedSlides.push({
      id: `${sId}_${idx}`,
      group: sObj.group ? String(sObj.group).trim() : "",
      text,
    });
  });

  if (parsedSlides.length === 0) return null;

  return {
    id: String(fallbackId || `fs_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`),
    name: String(showObj.name || fallbackName).trim() || fallbackName,
    category: showObj.category || "songs",
    slides: parsedSlides,
    source: "freeshow",
  };
}

function parsePlainTextSong(rawText, fileName = "Imported Song") {
  const cleanName = fileName.replace(/\.(txt|text)$/i, "").trim() || "Imported Song";
  const normalized = String(rawText || "").replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;

  const slides = parseLyricsToSlides(normalized, "");
  if (slides.length === 0) return null;
  return {
    id: `txt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: cleanName,
    category: "songs",
    slides,
    source: "text",
  };
}

/**
 * Checks whether a single line looks like a manual slide tag header:
 *   e.g. "[Verse 1]", "[My Custom Tag]", "Chorus:", "Verse 1", "Stanza 2"
 */
function parseSlideTagHeader(line) {
  const trimmed = String(line || "").trim();
  if (!trimmed) return null;
  if (/^\[.+\]$/.test(trimmed)) {
    return trimmed.slice(1, -1).trim();
  }
  if (/^(verse|chorus|stanza|bridge|pre-chorus|prechorus|outro|intro|tag|slide|hook|refrain|ending)(\s+\d+|\s+[a-z0-9]+)?\s*:?$/i.test(trimmed)) {
    return trimmed.replace(/:$/, "").trim();
  }
  return null;
}

/**
 * Parses FreeShow-style raw lyrics text (blank lines split slides, manual [Tag] headers preserved verbatim).
 * A manual tag like [Chorus] carries forward to all following blank-line paragraphs until another [Tag] appears.
 */
export function parseLyricsToSlides(rawLyrics, defaultTag = "") {
  const normalized = String(rawLyrics || "").replace(/\r\n|\r/g, "\n");
  if (!normalized.trim()) return [];
  const sections = normalized.split(/\n[ \t\u00a0]*\n+/).map((s) => s.trim()).filter(Boolean);
  let activeTag = defaultTag || "";
  return sections.map((block, idx) => {
    const lines = block.split("\n");
    const headerTag = parseSlideTagHeader(lines[0]);
    let group = activeTag;
    let isInheritedTag = Boolean(activeTag);
    let text = block;
    if (headerTag !== null && lines.length > 1) {
      activeTag = headerTag;
      group = headerTag;
      isInheritedTag = false;
      text = lines.slice(1).join("\n").trim();
    } else if (headerTag !== null && lines.length === 1 && /^\[.+\]$/.test(lines[0].trim())) {
      // Allow an empty slide created solely with a manual [Tag] while typing
      activeTag = headerTag;
      group = headerTag;
      isInheritedTag = false;
      text = "";
    }
    return {
      id: `sl_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      group,
      isInheritedTag,
      text,
    };
  });
}

/**
 * Serializes slides back into FreeShow editable text format.
 * Only writes [Tag] header when the tag changes from the previous slide so grouped
 * paragraphs under [Chorus] round-trip cleanly without repeating [Chorus] every paragraph.
 */
export function slidesToLyricsText(slides = []) {
  let prevLabel = null;
  return (slides || [])
    .map((sl) => {
      const label = String(sl.group || "").trim();
      const body = String(sl.text || "");
      const emitHeader = Boolean(label) && label !== prevLabel;
      prevLabel = label;
      return emitHeader ? `[${label}]\n${body}` : body;
    })
    .join("\n\n");
}

/**
 * Parses a FreeShow .show, .json, .freeshow, or .txt/.text file content and returns an array of songs.
 */
export function parseFreeShowFileContent(content, fileName = "song.show") {
  const trimmed = String(content || "").trim();
  if (!trimmed) return [];

  const isJsonExt = /\.(show|json|freeshow)$/i.test(fileName);
  const fallbackName = fileName.replace(/\.(show|json|freeshow|txt|text)$/i, "").trim() || "Imported Song";

  if (isJsonExt || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const data = JSON.parse(trimmed);

      // Format A: FreeShow .show tuple -> [showId, showObject]
      if (Array.isArray(data)) {
        if (data.length >= 2 && typeof data[0] === "string" && data[1] && typeof data[1] === "object" && data[1].slides) {
          const single = parseSingleShowObject(data[1], fallbackName, data[0]);
          return single ? [single] : [];
        }
        // Array of show objects or tuples
        const found = [];
        for (const entry of data) {
          if (Array.isArray(entry) && entry[1]?.slides) {
            const s = parseSingleShowObject(entry[1], fallbackName, entry[0]);
            if (s) found.push(s);
          } else if (entry && entry.slides) {
            const s = parseSingleShowObject(entry, fallbackName, entry.id);
            if (s) found.push(s);
          }
        }
        return found;
      }

      // Format B: Single show object -> { name, slides, layouts }
      if (data && data.slides && typeof data.slides === "object") {
        const single = parseSingleShowObject(data, fallbackName, data.id);
        return single ? [single] : [];
      }

      // Format C: FreeShow backup/collection map -> { [id]: { name, slides, layouts } }
      if (data && typeof data === "object") {
        const container = data.shows && typeof data.shows === "object" ? data.shows : data;
        const found = [];
        for (const [key, val] of Object.entries(container)) {
          if (val && typeof val === "object" && val.slides && typeof val.slides === "object") {
            const s = parseSingleShowObject(val, val.name || fallbackName, key);
            if (s) found.push(s);
          }
        }
        if (found.length > 0) return found;
      }
    } catch {
      // Fall through to plain text if JSON parse fails
    }
  }

  const txtSong = parsePlainTextSong(trimmed, fileName);
  return txtSong ? [txtSong] : [];
}
