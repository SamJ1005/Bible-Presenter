import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useMemo,
  useCallback,
  forwardRef,
  useImperativeHandle,
} from "react";
import toast from "react-hot-toast";
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  writeBatch,
} from "firebase/firestore";
import { db } from "../firebase";
import { loadMemory, saveMemory } from "../hooks/useLocalMemory";
import {
  parseFreeShowFileContent,
  parseLyricsToSlides,
  slidesToLyricsText,
} from "../utils/freeshowParser";
import { resolvePresentationDimensions } from "../utils/presentationDimensions";
import { buildPresentationPayload } from "../hooks/usePresentation";
import { FONT_FAMILY_OPTIONS, resolveSongBgSettings } from "./presentation/slideDefaults";
import SlideRenderer from "./presentation/SlideRenderer";

const SUPPORTED_FILE_RE = /\.(show|json|freeshow|txt|text)$/i;
const FIRESTORE_BATCH_LIMIT = 50;
const RIGHT_PANEL_STORAGE_KEY = "songs_right_panel_width_v1";
const GRID_ZOOM_STORAGE_KEY = "songs_grid_zoom_v1";
const TRANSITION_STORAGE_KEY = "songs_transition_v1";

const SONG_TRANSITION_OPTIONS = [
  { value: "none", label: "None (Instant)" },
  { value: "fade", label: "Fade" },
  { value: "blur", label: "Blur" },
  { value: "slide", label: "Slide" },
  { value: "slide-left", label: "Slide Left" },
  { value: "slide-right", label: "Slide Right" },
  { value: "slide-up", label: "Slide Up" },
  { value: "spin", label: "Spin" },
  { value: "zoom", label: "Zoom" },
];

// Clean parallel-lines SVG symbols for text alignment
const AlignIcon = ({ type }) => {
  if (type === "left") {
    return (
      <svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <line x1="1" y1="2" x2="13" y2="2" />
        <line x1="1" y1="6" x2="9" y2="6" />
        <line x1="1" y1="10" x2="11.5" y2="10" />
      </svg>
    );
  }
  if (type === "center") {
    return (
      <svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <line x1="1" y1="2" x2="13" y2="2" />
        <line x1="3" y1="6" x2="11" y2="6" />
        <line x1="2" y1="10" x2="12" y2="10" />
      </svg>
    );
  }
  if (type === "right") {
    return (
      <svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <line x1="1" y1="2" x2="13" y2="2" />
        <line x1="5" y1="6" x2="13" y2="6" />
        <line x1="2.5" y1="10" x2="13" y2="10" />
      </svg>
    );
  }
  return (
    <svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <line x1="1" y1="2" x2="13" y2="2" />
      <line x1="1" y1="6" x2="13" y2="6" />
      <line x1="1" y1="10" x2="13" y2="10" />
    </svg>
  );
};

// Clean vertical alignment SVG symbols (Top / Middle / Bottom)
const VAlignIcon = ({ type }) => {
  if (type === "top") {
    return (
      <svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <line x1="1" y1="1.5" x2="13" y2="1.5" />
        <line x1="3" y1="5" x2="11" y2="5" />
        <line x1="5" y1="8.5" x2="9" y2="8.5" />
      </svg>
    );
  }
  if (type === "bottom") {
    return (
      <svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
        <line x1="5" y1="3.5" x2="9" y2="3.5" />
        <line x1="3" y1="7" x2="11" y2="7" />
        <line x1="1" y1="10.5" x2="13" y2="10.5" />
      </svg>
    );
  }
  return (
    <svg width="14" height="12" viewBox="0 0 14 12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
      <line x1="3" y1="3" x2="11" y2="3" />
      <line x1="1" y1="6" x2="13" y2="6" />
      <line x1="3" y1="9" x2="11" y2="9" />
    </svg>
  );
};

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br/>");
}

function getSongsStorageKey(user) {
  return user?.uid ? `user_${user.uid}_freeshow_songs_v1` : "user_guest_freeshow_songs_v1";
}

function isChorusTag(group) {
  return /\b(chorus|refrain|hook)\b/i.test(String(group || ""));
}

/**
 * Auto-fits song lyrics font size (in logical vw) based on actual line count
 * and longest line length so 4-line stanzas look consistent and 6–8+ line stanzas
 * fit completely inside the slide without clipping or scrolling.
 */
function computeAutoFontVw(text) {
  const lines = String(text || "").split("\n");
  const lineCount = Math.max(1, lines.length);
  const maxLineLen = lines.reduce((m, l) => Math.max(m, l.trim().length), 0);

  let vw = 5.2;
  if (lineCount <= 1) vw = 7.4;
  else if (lineCount === 2) vw = 6.8;
  else if (lineCount === 3) vw = 5.9;
  else if (lineCount === 4) vw = 5.1;
  else if (lineCount === 5) vw = 4.3;
  else if (lineCount === 6) vw = 3.7;
  else if (lineCount <= 8) vw = 3.1;
  else vw = 2.6;

  // Shrink slightly if a single line is very wide so words wrap cleanly within the slide
  if (maxLineLen > 48) vw *= 0.78;
  else if (maxLineLen > 38) vw *= 0.86;
  else if (maxLineLen > 30) vw *= 0.93;

  return Math.max(2.2, Math.min(7.8, Math.round(vw * 10) / 10));
}

function normalizeSongStyle(style) {
  const s = style && typeof style === "object" ? style : {};
  return {
    fontFamily: s.fontFamily || '"TamilBibleFont", Arial, sans-serif',
    fontSizeVw:
      Number.isFinite(Number(s.fontSizeVw)) && Number(s.fontSizeVw) > 0
        ? Number(s.fontSizeVw)
        : null,
    bold: typeof s.bold === "boolean" ? s.bold : true,
    italic: Boolean(s.italic),
    underline: Boolean(s.underline),
    textAlign: ["left", "center", "right", "justify"].includes(s.textAlign) ? s.textAlign : "center",
    vAlign: ["top", "center", "bottom"].includes(s.vAlign) ? s.vAlign : "center",
    lineHeight:
      Number.isFinite(Number(s.lineHeight)) && Number(s.lineHeight) > 0
        ? Number(s.lineHeight)
        : 1.3,
    textColor: s.textColor || null,
  };
}

/**
 * Resolves effective typography/formatting for a specific slide:
 *   slide.style overrides song.style per property
 */
function resolveSlideStyle(song, slide) {
  const base = normalizeSongStyle(song?.style);
  const ov = slide?.style && typeof slide.style === "object" ? slide.style : {};
  return {
    fontFamily: ov.fontFamily || base.fontFamily,
    fontSizeVw:
      slide && Number.isFinite(Number(slide.fontSizeVw)) && Number(slide.fontSizeVw) > 0
        ? Number(slide.fontSizeVw)
        : base.fontSizeVw,
    bold: typeof ov.bold === "boolean" ? ov.bold : base.bold,
    italic: typeof ov.italic === "boolean" ? ov.italic : base.italic,
    underline: typeof ov.underline === "boolean" ? ov.underline : base.underline,
    textAlign: ["left", "center", "right", "justify"].includes(ov.textAlign) ? ov.textAlign : base.textAlign,
    vAlign: ["top", "center", "bottom"].includes(ov.vAlign) ? ov.vAlign : base.vAlign,
    lineHeight:
      Number.isFinite(Number(ov.lineHeight)) && Number(ov.lineHeight) > 0
        ? Number(ov.lineHeight)
        : base.lineHeight,
    textColor: ov.textColor !== undefined ? ov.textColor : base.textColor,
  };
}

const DEFAULT_LT_FONT_VW = 2.1;

function resolveLtSlideStyle(song, ltSlide) {
  const base = {
    fontFamily: '"NotoSansTamilBlack", "NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif',
    bold: true,
    italic: false,
    underline: false,
    textAlign: "center",
    vAlign: "center",
    textColor: "#ffffff",
    ...(song?.ltStyle && typeof song.ltStyle === "object" ? song.ltStyle : {}),
  };
  const ov = ltSlide?.style && typeof ltSlide.style === "object" ? ltSlide.style : {};
  return {
    fontFamily: ov.fontFamily || base.fontFamily,
    bold: typeof ov.bold === "boolean" ? ov.bold : base.bold,
    italic: typeof ov.italic === "boolean" ? ov.italic : base.italic,
    underline: typeof ov.underline === "boolean" ? ov.underline : base.underline,
    textAlign: ["left", "center", "right", "justify"].includes(ov.textAlign) ? ov.textAlign : base.textAlign,
    vAlign: ["top", "center", "bottom"].includes(ov.vAlign) ? ov.vAlign : base.vAlign,
    textColor: ov.textColor || base.textColor || "#ffffff",
  };
}

function resolveLtSlideFontVw(song, ltSlide) {
  if (ltSlide && Number.isFinite(Number(ltSlide.fontSizeVw)) && Number(ltSlide.fontSizeVw) > 0) {
    return Number(ltSlide.fontSizeVw);
  }
  const baseSize = Number(song?.ltStyle?.fontSizeVw);
  if (Number.isFinite(baseSize) && baseSize > 0) return baseSize;
  return DEFAULT_LT_FONT_VW;
}

function resolveSlideFontVw(song, slide) {
  if (slide && Number.isFinite(Number(slide.fontSizeVw)) && Number(slide.fontSizeVw) > 0) {
    return Number(slide.fontSizeVw);
  }
  const songStyle = normalizeSongStyle(song?.style);
  if (songStyle.fontSizeVw) return songStyle.fontSizeVw;
  return computeAutoFontVw(slide?.text || "");
}

function safeSongDocId(rawId) {
  let clean = String(rawId || "")
    .trim()
    .replace(/[\/\\#%?\s]+/g, "_")
    .replace(/^__+|__+$/g, "")
    .slice(0, 480);
  if (!clean || clean === "." || clean === "..") {
    clean = `song_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }
  return clean;
}

function sanitizeForFirestore(value) {
  if (value === undefined || typeof value === "function" || typeof value === "symbol") return null;
  if (typeof value === "number" && !Number.isFinite(value)) return null;
  if (value === null || typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(sanitizeForFirestore);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined && typeof v !== "function" && typeof v !== "symbol") {
      out[k] = sanitizeForFirestore(v);
    }
  }
  return out;
}

function describeCloudError(err) {
  const code = String(err?.code || "").toLowerCase();
  const msg = String(err?.message || "");
  if (code.includes("permission-denied")) {
    return {
      state: "denied",
      short: "Permission denied — add /users/{userId}/songs/{songId} rule in Firestore.",
    };
  }
  if (code.includes("unauthenticated")) {
    return { state: "denied", short: "Sign-in expired — please sign out and sign in again." };
  }
  if (code.includes("resource-exhausted")) {
    return { state: "offline", short: "Song data too large for Firestore limit." };
  }
  if (code.includes("invalid-argument")) {
    return { state: "offline", short: `Invalid song data (${msg.slice(0, 90)}).` };
  }
  if (code.includes("unavailable") || /offline|network/i.test(msg)) {
    return { state: "offline", short: "Offline — saved locally. Tap Save when online." };
  }
  return {
    state: "offline",
    short: code ? `${code}: ${msg.slice(0, 90)}` : (msg.slice(0, 100) || "Could not sync to cloud."),
  };
}

function findLyricMatchLine(song, queryLower) {
  if (!queryLower || !Array.isArray(song?.slides)) return null;
  for (const sl of song.slides) {
    const lines = String(sl.text || "").split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed && trimmed.toLowerCase().includes(queryLower)) {
        return trimmed;
      }
    }
  }
  return null;
}

function HighlightedText({ text, query, accent, isDark }) {
  const src = String(text || "");
  const q = String(query || "").trim();
  if (!q) return src;
  const idx = src.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return src;
  return (
    <>
      {src.slice(0, idx)}
      <mark
        style={{
          background: isDark ? "rgba(0,255,153,0.22)" : "rgba(0,51,153,0.16)",
          color: accent,
          borderRadius: "2px",
          padding: "0 1px",
        }}
      >
        {src.slice(idx, idx + q.length)}
      </mark>
      {src.slice(idx + q.length)}
    </>
  );
}

const TAMIL_CHAR_RE = /[\u0B80-\u0BFF]/;

function buildDefaultLtSlides(song, tamilOnly = false) {
  const out = [];
  const srcSlides = Array.isArray(song?.slides) ? song.slides : [];
  let seq = 0;
  for (const sl of srcSlides) {
    let lines = String(sl.text || "")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    if (tamilOnly) {
      const tamilLines = lines.filter((l) => TAMIL_CHAR_RE.test(l));
      if (tamilLines.length > 0) lines = tamilLines;
      else continue;
    }
    for (let i = 0; i < lines.length; i += 2) {
      seq += 1;
      out.push({
        id: `lt_${sl.id}_${i}_${seq}`,
        group: sl.group || "",
        isInheritedTag: i > 0 || Boolean(sl.isInheritedTag),
        text: lines.slice(i, i + 2).join("\n"),
      });
    }
  }
  if (out.length === 0) {
    out.push({ id: `lt_${Date.now()}`, group: "", text: "" });
  }
  return out;
}

function getSongLtSlides(song) {
  if (!song) return [];
  if (Array.isArray(song.ltSlides) && song.ltSlides.length > 0) return song.ltSlides;
  return buildDefaultLtSlides(song, false);
}

const OFFLINE_SONGS_FALLBACK_KEY = "ss_songs_offline_cache_v1";

const Songs = forwardRef(({
  isActiveTab = true,
  theme,
  settings,
  user,
  sendToPresentation,
  openBlankPresentation,
  backdropLabel = "",
  onExitSongOverlay = null,
}, ref) => {
  const storageKey = getSongsStorageKey(user);
  const [songs, setSongs] = useState(() => {
    const primary = loadMemory(storageKey, []);
    if (Array.isArray(primary) && primary.length > 0) return primary;
    const fallback = loadMemory(OFFLINE_SONGS_FALLBACK_KEY, []);
    return Array.isArray(fallback) ? fallback : [];
  });
  const [selectedSongId, setSelectedSongId] = useState(null);
  const [selectedSlideId, setSelectedSlideId] = useState(null);
  const [selectedLtSlideId, setSelectedLtSlideId] = useState(null);
  const [selectedSlideIds, setSelectedSlideIds] = useState([]);
  const [liveSongId, setLiveSongId] = useState(null);
  const [liveSlideId, setLiveSlideId] = useState(null);
  const [liveLtSongId, setLiveLtSongId] = useState(null);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("name-asc"); // name-asc | name-desc | updated
  const [gridZoom, setGridZoom] = useState(() => {
    const saved = Number(loadMemory(GRID_ZOOM_STORAGE_KEY, 230));
    return Number.isFinite(saved) ? Math.max(140, Math.min(420, saved)) : 230;
  });
  const [centerView, setCenterView] = useState("presentation"); // "presentation" | "slides" | "text"
  const [outputMode, setOutputMode] = useState("fullscreen"); // "fullscreen" | "lt"
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [fontScope, setFontScope] = useState("slide"); // "slide" | "song"
  const [ltFontScope, setLtFontScope] = useState("slide"); // "slide" | "song"
  const [fullTextDraft, setFullTextDraft] = useState("");
  const [ltTextDraft, setLtTextDraft] = useState("");
  const [fontSizeDraft, setFontSizeDraft] = useState("");
  const [ltFontSizeDraft, setLtFontSizeDraft] = useState(String(DEFAULT_LT_FONT_VW));
  const [cloudState, setCloudState] = useState(user ? "syncing" : "local");
  const [cloudError, setCloudError] = useState("");
  const [hasUnsavedCloud, setHasUnsavedCloud] = useState(false);
  const [isSavingCloud, setIsSavingCloud] = useState(false);

  // Resizable right panel width
  const [rightPanelWidth, setRightPanelWidth] = useState(() => {
    const saved = Number(loadMemory(RIGHT_PANEL_STORAGE_KEY, 320));
    return Number.isFinite(saved) ? Math.max(230, Math.min(600, saved)) : 320;
  });
  const [isResizingRight, setIsResizingRight] = useState(false);

  // Song slide transition settings (persisted across restarts)
  const [songTransition, setSongTransition] = useState(() => {
    const saved = loadMemory(TRANSITION_STORAGE_KEY, null);
    const type =
      saved && SONG_TRANSITION_OPTIONS.some((o) => o.value === saved.type)
        ? saved.type
        : "fade";
    const duration =
      saved && Number.isFinite(Number(saved.duration))
        ? Math.max(0, Math.min(2500, Number(saved.duration)))
        : 300;
    return { type, duration };
  });
  const [transitionDurDraft, setTransitionDurDraft] = useState(() => String(songTransition.duration));

  // Song context / left-click options menu
  const [menuSongId, setMenuSongId] = useState(null);
  const [menuPos, setMenuPos] = useState({ x: 0, y: 0 });
  const [renameSongId, setRenameSongId] = useState(null);
  const [renameValue, setRenameValue] = useState("");

  // FreeShow-style New Song modal (File Name -> Lyrics copy-paste)
  const [showNewSongModal, setShowNewSongModal] = useState(false);
  const [newSongName, setNewSongName] = useState("");
  const [newSongLyrics, setNewSongLyrics] = useState("");

  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);
  const slideAreaRef = useRef(null);
  const songListRef = useRef(null);
  const editCanvasRef = useRef(null);
  const fsTextareaRef = useRef(null);
  const [editCanvasWidth, setEditCanvasWidth] = useState(760);
  const [liveLtSlideId, setLiveLtSlideId] = useState(null);
  const songsRef = useRef(songs);
  const cloudStateRef = useRef(cloudState);
  const pendingCloudMapRef = useRef(new Map());
  const pendingCloudTimerRef = useRef(null);
  const hasLoadedServerRef = useRef(false);
  const lastTextSourceRef = useRef("external");
  const lastLtTextSourceRef = useRef("external");
  const navigateLiveLtSlideRef = useRef(null);

  songsRef.current = songs;
  cloudStateRef.current = cloudState;

  const isDark = theme === "dark";
  const accent = isDark ? "#00ff99" : "#003399";
  const chorusColor = isDark ? "#f5b041" : "#b45309";
  const chorusBg = isDark ? "rgba(245,176,65,0.14)" : "rgba(180,83,9,0.10)";
  const border = isDark ? "#2d2d2d" : "#d8d8d8";
  const surface = isDark ? "#131313" : "#f5f6f8";
  const cardBg = isDark ? "#1a1a1a" : "#ffffff";
  const mutedText = isDark ? "#8e8e8e" : "#666666";

  const dimensions = useMemo(() => resolvePresentationDimensions(settings), [settings]);

  // Track exact interior pixel width of the big Slides canvas (clientWidth excludes border)
  // so the logical 1920×1080 editable overlay scales 1:1 identically to SlideRenderer.
  useEffect(() => {
    const el = editCanvasRef.current;
    if (!el || centerView !== "slides") return;
    const updateW = () => {
      const w = el.clientWidth;
      if (w > 40) setEditCanvasWidth(w);
    };
    updateW();
    const ro = new ResizeObserver(updateW);
    ro.observe(el);
    window.addEventListener("resize", updateW);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", updateW);
    };
  }, [centerView, outputMode, selectedSongId, selectedSlideId, selectedLtSlideId, rightPanelWidth, dimensions.width, dimensions.height]);

  // Reload local cache when user account changes (with durable offline disk backup fallback)
  useEffect(() => {
    let active = true;
    const local = loadMemory(getSongsStorageKey(user), []);
    if (Array.isArray(local) && local.length > 0) {
      setSongs(local);
    } else {
      const fallback = loadMemory(OFFLINE_SONGS_FALLBACK_KEY, []);
      if (Array.isArray(fallback) && fallback.length > 0) {
        setSongs(fallback);
      }
      if (window.api?.loadSongsLocal) {
        window.api.loadSongsLocal().then((diskSongs) => {
          if (active && Array.isArray(diskSongs) && diskSongs.length > 0) {
            setSongs((prev) => (prev.length > 0 ? prev : diskSongs));
          }
        }).catch(() => {});
      }
    }
    setSelectedSongId(null);
    setSelectedSlideId(null);
    setSelectedSlideIds([]);
    hasLoadedServerRef.current = false;
    return () => { active = false; };
  }, [user?.uid]);

  // Save locally (localStorage + shared offline key + Electron disk JSON) whenever songs change
  useEffect(() => {
    saveMemory(storageKey, songs);
    if (Array.isArray(songs) && songs.length > 0) {
      saveMemory(OFFLINE_SONGS_FALLBACK_KEY, songs);
      try {
        window.api?.saveSongsLocal?.(songs);
      } catch {}
    }
  }, [storageKey, songs]);

  // Notify App.jsx / OBS Dock whenever songs or live song/LT slide changes
  useEffect(() => {
    try {
      window.dispatchEvent(
        new CustomEvent("ss-songs-updated", {
          detail: { songs, liveSongId, liveSlideId, liveLtSongId, liveLtSlideId },
        })
      );
    } catch {}
  }, [songs, liveSongId, liveSlideId, liveLtSongId, liveLtSlideId]);

  // Keep live pin/highlight in sync when the OBS Dock presents a song slide
  useEffect(() => {
    const onDockSong = (ev) => {
      const { songId, slideId } = ev?.detail || {};
      if (songId && slideId) {
        setLiveSongId(songId);
        setLiveSlideId(slideId);
      }
    };
    window.addEventListener("ss-obs-song-presented", onDockSong);
    return () => window.removeEventListener("ss-obs-song-presented", onDockSong);
  }, []);

  // Persist right panel width & slide zoom across tab switches and restarts
  useEffect(() => {
    saveMemory(RIGHT_PANEL_STORAGE_KEY, rightPanelWidth);
  }, [rightPanelWidth]);

  useEffect(() => {
    saveMemory(GRID_ZOOM_STORAGE_KEY, gridZoom);
  }, [gridZoom]);

  // Clear live song pin when Bible or Playlist takes over presentation
  useEffect(() => {
    const onOtherSent = (ev) => {
      if (ev?.detail && !ev.detail.isSong) {
        setLiveSongId(null);
        setLiveSlideId(null);
      }
    };
    window.addEventListener("ss-presentation-sent", onOtherSent);
    return () => window.removeEventListener("ss-presentation-sent", onOtherSent);
  }, []);

  // Persist song transition preference
  useEffect(() => {
    saveMemory(TRANSITION_STORAGE_KEY, songTransition);
    setTransitionDurDraft(String(songTransition.duration));
  }, [songTransition]);

  // Drag resize handlers for right panel
  useEffect(() => {
    if (!isResizingRight) return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const onMove = (e) => {
      const next = Math.round(window.innerWidth - e.clientX);
      setRightPanelWidth(Math.max(230, Math.min(600, next)));
    };
    const onUp = () => setIsResizingRight(false);

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [isResizingRight]);

  // Close options menu on outside click
  useEffect(() => {
    if (!menuSongId) return;
    const close = () => setMenuSongId(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menuSongId]);

  // Commit a batch of songs to Firestore (chunked 50 docs/batch with clear error reporting)
  const commitSongsBatchToCloud = useCallback(
    async (songList) => {
      if (!user || settings?.cloudSyncEnabled === false) {
        return { ok: false, count: 0, error: "Cloud sync disabled or signed out." };
      }
      const valid = (songList || []).filter((s) => s && s.id && Array.isArray(s.slides));
      if (valid.length === 0) return { ok: true, count: 0 };

      setCloudState("syncing");
      let committed = 0;
      const nowIso = new Date().toISOString();
      try {
        for (let i = 0; i < valid.length; i += FIRESTORE_BATCH_LIMIT) {
          const chunk = valid.slice(i, i + FIRESTORE_BATCH_LIMIT);
          const batch = writeBatch(db);
          for (const song of chunk) {
            const docId = safeSongDocId(song.id);
            const payload = sanitizeForFirestore({
              ...song,
              id: docId,
              updatedAt: song.updatedAt || nowIso,
            });
            batch.set(doc(db, "users", user.uid, "songs", docId), payload, { merge: true });
          }
          await batch.commit();
          committed += chunk.length;
        }
        setCloudState("synced");
        setCloudError("");
        setHasUnsavedCloud(false);
        return { ok: true, count: committed };
      } catch (err) {
        console.error("[Songs Cloud Sync] batch error:", err?.code, err?.message, err);
        const info = describeCloudError(err);
        setCloudState(info.state);
        setCloudError(info.short);
        return { ok: false, count: committed, error: info.short, code: err?.code || "" };
      }
    },
    [user, settings?.cloudSyncEnabled]
  );

  const syncSongToCloud = useCallback(
    async (song) => {
      if (!user || settings?.cloudSyncEnabled === false || !song?.id) return false;
      try {
        setCloudState("syncing");
        const docId = safeSongDocId(song.id);
        await setDoc(
          doc(db, "users", user.uid, "songs", docId),
          sanitizeForFirestore({
            ...song,
            id: docId,
            updatedAt: song.updatedAt || new Date().toISOString(),
          }),
          { merge: true }
        );
        setCloudState("synced");
        setCloudError("");
        if (pendingCloudMapRef.current.size === 0) setHasUnsavedCloud(false);
        return true;
      } catch (err) {
        console.error("[Songs Cloud Sync] save error:", err?.code, err?.message, err);
        const info = describeCloudError(err);
        setCloudState(info.state);
        setCloudError(info.short);
        return false;
      }
    },
    [user, settings?.cloudSyncEnabled]
  );

  const handleSaveAllToCloud = useCallback(async () => {
    if (!user) {
      toast.error("Sign in to save your song list to the cloud.");
      return;
    }
    if (settings?.cloudSyncEnabled === false) {
      toast.error("Enable Cloud Sync in Settings to save to cloud.");
      return;
    }
    if (pendingCloudTimerRef.current) {
      clearTimeout(pendingCloudTimerRef.current);
      pendingCloudTimerRef.current = null;
    }
    pendingCloudMapRef.current.clear();

    const list = songsRef.current;
    if (list.length === 0) {
      toast("No songs to save.");
      return;
    }
    setIsSavingCloud(true);
    const res = await commitSongsBatchToCloud(list);
    setIsSavingCloud(false);
    if (res.ok) {
      toast.success(`Saved ${res.count} song${res.count === 1 ? "" : "s"} to cloud!`);
    } else {
      toast.error(res.error || "Could not save songs to cloud.", { duration: 6000 });
    }
  }, [user, settings?.cloudSyncEnabled, commitSongsBatchToCloud]);

  const deleteSongFromCloud = useCallback(
    async (songId) => {
      if (!user || settings?.cloudSyncEnabled === false || !songId) return;
      try {
        await deleteDoc(doc(db, "users", user.uid, "songs", safeSongDocId(songId)));
      } catch (err) {
        console.warn("[Songs Cloud Sync] delete error:", err?.code, err?.message);
      }
    },
    [user, settings?.cloudSyncEnabled]
  );

  // Flush queued edits strictly on unmount (skip if Firestore returned permission-denied)
  useEffect(() => {
    return () => {
      if (pendingCloudTimerRef.current) {
        clearTimeout(pendingCloudTimerRef.current);
        pendingCloudTimerRef.current = null;
      }
      if (pendingCloudMapRef.current.size > 0 && cloudStateRef.current !== "denied") {
        const queued = Array.from(pendingCloudMapRef.current.values());
        pendingCloudMapRef.current.clear();
        commitSongsBatchToCloud(queued);
      }
    };
  }, [commitSongsBatchToCloud]);

  // Real-time Firestore listener
  useEffect(() => {
    if (!user || settings?.cloudSyncEnabled === false) {
      setCloudState(user ? "paused" : "local");
      setCloudError("");
      return;
    }

    setCloudState("syncing");
    const songsCol = collection(db, "users", user.uid, "songs");
    const unsub = onSnapshot(
      songsCol,
      (snap) => {
        const remote = [];
        snap.forEach((docSnap) => {
          const data = docSnap.data();
          if (data && Array.isArray(data.slides)) {
            remote.push({ ...data, id: docSnap.id });
          }
        });

        const isFromServer = !snap.metadata.fromCache;
        setCloudError("");
        if (remote.length > 0) {
          hasLoadedServerRef.current = true;
          lastTextSourceRef.current = "external";
          // Last-write-wins merge by updatedAt so adjusted font sizes & styles persist across devices
          setSongs((localPrev) => {
            const localMap = new Map((localPrev || []).map((s) => [s.id, s]));
            return remote.map((r) => {
              const loc = localMap.get(r.id);
              if (loc && loc.updatedAt && r.updatedAt && loc.updatedAt > r.updatedAt) {
                return loc;
              }
              return r;
            });
          });
          setCloudState("synced");
        } else if (isFromServer) {
          if (hasLoadedServerRef.current) {
            setSongs([]);
            setCloudState("synced");
          } else {
            hasLoadedServerRef.current = true;
            if (songsRef.current.length > 0) {
              commitSongsBatchToCloud(songsRef.current);
            } else {
              setCloudState("synced");
            }
          }
        }
      },
      (err) => {
        console.error("[Songs Cloud Sync] listener error:", err?.code, err?.message, err);
        const info = describeCloudError(err);
        setCloudState(info.state);
        setCloudError(info.short);
      }
    );
    return () => unsub();
  }, [user?.uid, settings?.cloudSyncEnabled, commitSongsBatchToCloud]);

  // Search priority: filename/title matches FIRST, then inside-lyrics matches;
  // plus pin currently presented song at the top of the list.
  const searchQueryLower = search.trim().toLowerCase();
  const sortedFilteredSongs = useMemo(() => {
    const compare = (a, b) => {
      if (sortBy === "name-desc") return String(b.name || "").localeCompare(String(a.name || ""));
      if (sortBy === "updated") return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
      return String(a.name || "").localeCompare(String(b.name || ""));
    };

    let ordered = [];
    if (!searchQueryLower) {
      ordered = [...songs].sort(compare);
    } else {
      const titleMatches = [];
      const lyricMatches = [];
      for (const s of songs) {
        const nameHit = String(s.name || "").toLowerCase().includes(searchQueryLower);
        const fileHit = String(s.fileName || "").toLowerCase().includes(searchQueryLower);
        if (nameHit || fileHit) {
          titleMatches.push(s);
        } else if (
          Array.isArray(s.slides) &&
          s.slides.some((sl) => String(sl.text || "").toLowerCase().includes(searchQueryLower))
        ) {
          lyricMatches.push(s);
        }
      }
      titleMatches.sort(compare);
      lyricMatches.sort(compare);
      ordered = [...titleMatches, ...lyricMatches];
    }

    // Pin the currently live song at the top (so you can edit any other song while keeping it visible)
    if (liveSongId) {
      const liveIdx = ordered.findIndex((s) => s.id === liveSongId);
      if (liveIdx > 0) {
        const [pinned] = ordered.splice(liveIdx, 1);
        ordered.unshift(pinned);
      } else if (liveIdx === -1 && !searchQueryLower) {
        const foundLive = songs.find((s) => s.id === liveSongId);
        if (foundLive) ordered.unshift(foundLive);
      }
    }
    return ordered;
  }, [songs, searchQueryLower, sortBy, liveSongId]);

  const selectedSong = useMemo(
    () => songs.find((s) => s.id === selectedSongId) || sortedFilteredSongs[0] || null,
    [songs, sortedFilteredSongs, selectedSongId]
  );

  const selectedSlide = useMemo(() => {
    if (!selectedSong) return null;
    return (
      selectedSong.slides.find((sl) => sl.id === selectedSlideId) ||
      selectedSong.slides[0] ||
      null
    );
  }, [selectedSong, selectedSlideId]);

  const liveSong = useMemo(() => songs.find((s) => s.id === liveSongId) || null, [songs, liveSongId]);
  const liveSlide = useMemo(
    () => liveSong?.slides.find((sl) => sl.id === liveSlideId) || null,
    [liveSong, liveSlideId]
  );

  const effectiveSelectedSlideIds = useMemo(() => {
    if (!selectedSong) return [];
    const validSet = new Set(selectedSong.slides.map((sl) => sl.id));
    const filtered = selectedSlideIds.filter((id) => validSet.has(id));
    if (filtered.length > 0) return filtered;
    return selectedSlide ? [selectedSlide.id] : [];
  }, [selectedSong, selectedSlideIds, selectedSlide]);

  const isMultiSelected = effectiveSelectedSlideIds.length > 1;
  const allSlidesSelected = Boolean(
    selectedSong &&
      selectedSong.slides.length > 1 &&
      effectiveSelectedSlideIds.length === selectedSong.slides.length
  );

  // Two-way sync fullTextDraft without resetting cursor during Text Edit typing
  useEffect(() => {
    if (!selectedSong) {
      setFullTextDraft("");
      return;
    }
    if (lastTextSourceRef.current === "fulltext") {
      lastTextSourceRef.current = "external";
      return;
    }
    setFullTextDraft(slidesToLyricsText(selectedSong.slides));
    lastTextSourceRef.current = "external";
  }, [selectedSong?.id, selectedSong?.slides]);

  // Keep slide selection clean when switching songs
  useEffect(() => {
    if (!selectedSong) {
      setSelectedSlideIds([]);
      return;
    }
    const firstId = selectedSong.slides[0]?.id;
    setSelectedSlideIds((prev) => {
      const validSet = new Set(selectedSong.slides.map((sl) => sl.id));
      const kept = prev.filter((id) => validSet.has(id));
      return kept.length > 0 ? kept : firstId ? [firstId] : [];
    });
  }, [selectedSong?.id]);

  // Sync font size text draft cleanly (avoids flicker from native number input)
  const selectedLtSlides = useMemo(() => getSongLtSlides(selectedSong), [selectedSong]);
  const selectedLtSlide = useMemo(() => {
    if (!selectedSong || selectedLtSlides.length === 0) return null;
    return selectedLtSlides.find((s) => s.id === selectedLtSlideId) || selectedLtSlides[0];
  }, [selectedSong, selectedLtSlides, selectedLtSlideId]);

  const liveLtSong = useMemo(
    () => (liveLtSongId ? songs.find((s) => s.id === liveLtSongId) || null : null),
    [songs, liveLtSongId]
  );
  const liveLtSlide = useMemo(() => {
    if (!liveLtSong) return null;
    const list = getSongLtSlides(liveLtSong);
    return list.find((s) => s.id === liveLtSlideId) || list[0] || null;
  }, [liveLtSong, liveLtSlideId]);

  // Two-way sync ltTextDraft without resetting cursor during LT Text Edit typing
  useEffect(() => {
    if (!selectedSong) {
      setLtTextDraft("");
      return;
    }
    if (lastLtTextSourceRef.current === "lttext") {
      lastLtTextSourceRef.current = "external";
      return;
    }
    setLtTextDraft(slidesToLyricsText(getSongLtSlides(selectedSong)));
    lastLtTextSourceRef.current = "external";
  }, [selectedSong?.id, selectedSong?.ltSlides]);

  // Keep LT slide selection clean when switching songs
  useEffect(() => {
    if (!selectedSong) {
      setSelectedLtSlideId(null);
      return;
    }
    const list = getSongLtSlides(selectedSong);
    setSelectedLtSlideId((prev) => (prev && list.some((s) => s.id === prev) ? prev : list[0]?.id || null));
  }, [selectedSong?.id]);

  const effectiveFontVw =
    selectedSong && selectedSlide ? resolveSlideFontVw(selectedSong, selectedSlide) : 5.5;
  useEffect(() => {
    setFontSizeDraft(String(effectiveFontVw));
  }, [effectiveFontVw, selectedSlide?.id, selectedSong?.id]);

  const effectiveLtFontVw =
    selectedSong && selectedLtSlide ? resolveLtSlideFontVw(selectedSong, selectedLtSlide) : DEFAULT_LT_FONT_VW;
  useEffect(() => {
    setLtFontSizeDraft(String(effectiveLtFontVw));
  }, [effectiveLtFontVw, selectedLtSlide?.id, selectedSong?.id]);

  const activeLtStyle = useMemo(
    () => (selectedSong ? resolveLtSlideStyle(selectedSong, selectedLtSlide) : resolveLtSlideStyle(null, null)),
    [selectedSong, selectedLtSlide]
  );

  const songBgSettings = useMemo(() => resolveSongBgSettings(settings), [settings]);

  const buildLtSlidePayload = useCallback(
    (song, ltSlide) => {
      const style = resolveLtSlideStyle(song, ltSlide);
      const fontVw = resolveLtSlideFontVw(song, ltSlide);
      return buildPresentationPayload({
        viewMode: "prelist",
        type: "custom",
        presentationLayout: "lowerThird",
        lowerThirdTemplate: "song",
        customHtml: escapeHtml(ltSlide?.text || ""),
        customFontSize: `${fontVw}vw`,
        slideStyle: {
          fontFamily: style.fontFamily,
          bold: style.bold,
          italic: style.italic,
          underline: style.underline,
          textAlign: style.textAlign,
          textColor: style.textColor || "#ffffff",
          textBox: { vAlign: style.vAlign || "center" },
        },
        settings: {
          ...settings,
          presentationLayout: "lowerThird",
          lowerThirdTemplate: "song",
          showLowerThirdWindow: true,
        },
      });
    },
    [settings]
  );

  const buildSlidePayload = useCallback(
    (song, slide) => {
      const style = resolveSlideStyle(song, slide);
      const fontVw = resolveSlideFontVw(song, slide);
      return buildPresentationPayload({
        viewMode: "prelist",
        type: "custom",
        customHtml: escapeHtml(slide?.text || ""),
        customFontSize: `${fontVw}vw`,
        slideStyle: {
          fontFamily: style.fontFamily,
          englishFontFamily: style.fontFamily,
          bold: style.bold,
          italic: style.italic,
          underline: style.underline,
          textAlign: style.textAlign,
          lineHeight: style.lineHeight,
          textColor: style.textColor,
          textBox: { vAlign: style.vAlign || "center" },
        },
        settings: {
          ...songBgSettings,
          presentationLayout: "fullscreen",
        },
      });
    },
    [songBgSettings]
  );

  // Sends slide to live presentation window + LAN Live Output Host.
  // When opts.updateSelection === false, navigates the pinned live song invisibly
  // in the background WITHOUT switching away from the song/slide being edited!
  const pushSlideLive = useCallback(
    (song, slide, opts = {}) => {
      if (!song || !slide || !sendToPresentation) return;
      const style = resolveSlideStyle(song, slide);
      const fontVw = resolveSlideFontVw(song, slide);
      setLiveSongId(song.id);
      setLiveSlideId(slide.id);
      if (opts.updateSelection !== false) {
        setSelectedSongId(song.id);
        setSelectedSlideId(slide.id);
        if (!opts.keepSelection) {
          setSelectedSlideIds([slide.id]);
        }
      }

      // Transitions now come from the global app Settings (enableTransition / transitionType / transitionDuration)
      const globalTrType = settings?.transitionType || "fade";
      const globalTrDur = Number.isFinite(Number(settings?.transitionDuration))
        ? Number(settings.transitionDuration)
        : 300;
      const useGlobalTr =
        !opts.instant &&
        settings?.enableTransition !== false &&
        globalTrType !== "none" &&
        globalTrDur > 0;
      // Honor Settings → General & Display → Song Output Mode
      const songMode = settings?.songOutputMode || "separate";
      if (songMode === "lt" && !opts.forceFullscreen) {
        const ltList = getSongLtSlides(song);
        const slIdx = song.slides.findIndex((x) => x.id === slide.id);
        const matchedLt = ltList[slIdx] || ltList[0] || { id: `lt_${slide.id}`, text: String(slide.text || "").split("\n").slice(0, 2).join("\n") };
        pushSongLtSlideLive(song, matchedLt);
        return;
      }

      // Build matching 2-line LT payload when presenting to BOTH screens simultaneously
      let dualSongLtPayload = undefined;
      if (songMode === "both") {
        const ltList = getSongLtSlides(song);
        const slIdx = song.slides.findIndex((x) => x.id === slide.id);
        const matchedLt =
          ltList[slIdx] ||
          ltList[0] ||
          { id: `lt_${slide.id}`, text: String(slide.text || "").split("\n").slice(0, 2).join("\n") };
        const ltStyle = resolveLtSlideStyle(song, matchedLt);
        const ltFontVw = resolveLtSlideFontVw(song, matchedLt);
        setLiveLtSongId(song.id);
        setLiveLtSlideId(matchedLt.id);
        dualSongLtPayload = {
          isSongSlide: true,
          isSongLowerThird: true,
          viewMode: "prelist",
          type: "custom",
          presentationLayout: "lowerThird",
          lowerThirdTemplate: "song",
          customHtml: escapeHtml(matchedLt.text || ""),
          customFontSize: `${ltFontVw}vw`,
          slideStyle: {
            fontFamily: ltStyle.fontFamily,
            bold: ltStyle.bold,
            italic: ltStyle.italic,
            underline: ltStyle.underline,
            textAlign: ltStyle.textAlign,
            textColor: ltStyle.textColor || "#ffffff",
            textBox: { vAlign: ltStyle.vAlign || "center" },
          },
          settings: {
            ...settings,
            presentationLayout: "lowerThird",
            lowerThirdTemplate: "song",
            showLowerThirdWindow: true,
            enableTransition: useGlobalTr,
            transitionType: opts.instant ? "none" : globalTrType,
            transitionDuration: opts.instant ? 0 : globalTrDur,
          },
        };
      }

      sendToPresentation({
        isSongSlide: true,
        viewMode: "prelist",
        type: "custom",
        dualSongLtPayload,
        customHtml: escapeHtml(slide.text || ""),
        customFontSize: `${fontVw}vw`,
        transitionType: opts.instant ? "none" : globalTrType,
        transitionDuration: opts.instant ? 0 : globalTrDur,
        slideStyle: {
          fontFamily: style.fontFamily,
          englishFontFamily: style.fontFamily,
          bold: style.bold,
          italic: style.italic,
          underline: style.underline,
          textAlign: style.textAlign,
          lineHeight: style.lineHeight,
          textColor: style.textColor,
          textBox: { vAlign: style.vAlign || "center" },
        },
        settings: {
          ...songBgSettings,
          presentationLayout: "fullscreen",
          showFullscreenWindow: true,
          showLowerThirdWindow: false,
          enableTransition: useGlobalTr,
          transitionType: opts.instant ? "none" : globalTrType,
          transitionDuration: opts.instant ? 0 : globalTrDur,
        },
      });
    },
    [sendToPresentation, songBgSettings, settings]
  );

  // Present a 2-line Song Lower-Third slide strictly on the lower-third overlay window
  // without touching the fullscreen projector presentation.
  const pushSongLtSlideLive = useCallback(
    (song, ltSlide) => {
      if (!song || !ltSlide || !sendToPresentation) return;
      setLiveLtSongId(song.id);
      setLiveLtSlideId(ltSlide.id);
      setSelectedLtSlideId(ltSlide.id);
      const style = resolveLtSlideStyle(song, ltSlide);
      const fontVw = resolveLtSlideFontVw(song, ltSlide);
      sendToPresentation({
        isSongSlide: true,
        isSongLowerThird: true,
        viewMode: "prelist",
        type: "custom",
        presentationLayout: "lowerThird",
        lowerThirdTemplate: "song",
        customHtml: escapeHtml(ltSlide.text || ""),
        customFontSize: `${fontVw}vw`,
        slideStyle: {
          fontFamily: style.fontFamily,
          bold: style.bold,
          italic: style.italic,
          underline: style.underline,
          textAlign: style.textAlign,
          textColor: style.textColor || "#ffffff",
          textBox: { vAlign: style.vAlign || "center" },
        },
        settings: {
          ...settings,
          presentationLayout: "lowerThird",
          lowerThirdTemplate: "song",
          showLowerThirdWindow: true,
          enableTransition: settings?.enableTransition !== false,
          transitionType: settings?.transitionType || "fade",
          transitionDuration: Number(settings?.transitionDuration) || 300,
        },
      });
    },
    [sendToPresentation, settings]
  );

  // Only pushes to live presentation if the exact live slide inside the live song changed!
  // Editing any other slide or any other song NEVER interferes with the live presentation.
  const mutateSong = useCallback(
    (songId, updater, pushIfLive = false, textSource = "slide") => {
      lastTextSourceRef.current = textSource;
      let updatedSong = null;
      setSongs((prev) =>
        prev.map((s) => {
          if (s.id !== songId) return s;
          updatedSong = { ...updater(s), updatedAt: new Date().toISOString() };
          return updatedSong;
        })
      );

      if (updatedSong) {
        setHasUnsavedCloud(true);
        pendingCloudMapRef.current.set(updatedSong.id, updatedSong);
        if (pendingCloudTimerRef.current) clearTimeout(pendingCloudTimerRef.current);
        pendingCloudTimerRef.current = setTimeout(() => {
          const queued = Array.from(pendingCloudMapRef.current.values());
          pendingCloudMapRef.current.clear();
          if (queued.length > 0) commitSongsBatchToCloud(queued);
        }, 550);

        // Strictly only update presentation if THIS exact song is currently live
        if (pushIfLive && liveSongId === songId && liveSlideId) {
          const oldLiveSlide = songsRef.current
            .find((s) => s.id === songId)
            ?.slides.find((sl) => sl.id === liveSlideId);
          const newLiveSlide = updatedSong.slides.find((sl) => sl.id === liveSlideId);
          if (newLiveSlide) {
            const changed =
              !oldLiveSlide ||
              oldLiveSlide.text !== newLiveSlide.text ||
              oldLiveSlide.fontSizeVw !== newLiveSlide.fontSizeVw ||
              JSON.stringify(oldLiveSlide.style || null) !== JSON.stringify(newLiveSlide.style || null) ||
              JSON.stringify(songsRef.current.find((s) => s.id === songId)?.style || null) !==
                JSON.stringify(updatedSong.style || null);
            if (changed) {
              pushSlideLive(updatedSong, newLiveSlide, {
                instant: true,
                updateSelection: false,
                keepSelection: true,
              });
            }
          }
        }
      }
    },
    [commitSongsBatchToCloud, liveSongId, liveSlideId, pushSlideLive]
  );

  // Sync live slide when global OR song presentation settings change
  const settingsSyncKey = [
    settings?.presentationBgType,
    settings?.presentationBgImage,
    settings?.presentationBgColor,
    settings?.presentationBgFit,
    settings?.presentationBgOpacity,
    settings?.songBgType,
    settings?.songBgImage,
    settings?.songBgColor,
    settings?.songBgFit,
    settings?.songBgOpacity,
    settings?.presentationTextColor,
    settings?.presentationDimensions?.width,
    settings?.presentationDimensions?.height,
  ].join("|");
  useEffect(() => {
    if (liveSong && liveSlide) {
      pushSlideLive(liveSong, liveSlide, {
        instant: true,
        updateSelection: false,
        keepSelection: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsSyncKey]);

  // Live-update Song Lower-Third overlay when Song LT style settings change
  const songLtSyncKey = [
    settings?.songLtBgType,
    settings?.songLtBgColor,
    settings?.songLtBgImage,
    settings?.songLtBgOpacity,
    settings?.songLtBottomPad,
    settings?.songLtHeight,
  ].join("|");
  useEffect(() => {
    if (liveLtSong && liveLtSlide) {
      pushSongLtSlideLive(liveLtSong, liveLtSlide);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songLtSyncKey]);

  // Step the live presentation (used by both right-panel Prev/Next AND background arrow keys)
  const navigateLiveSlide = useCallback(
    (delta) => {
      if (liveSong && liveSong.slides.length > 0) {
        const idx = liveSong.slides.findIndex((sl) => sl.id === liveSlideId);
        const nextIdx =
          delta > 0
            ? idx < 0
              ? 0
              : Math.min(liveSong.slides.length - 1, idx + 1)
            : idx <= 0
              ? 0
              : idx - 1;
        if (liveSong.slides[nextIdx]) {
          // Keep current editing selection intact when presenting a different song!
          const editingDifferentSong = selectedSong?.id !== liveSong.id || centerView !== "presentation";
          pushSlideLive(liveSong, liveSong.slides[nextIdx], {
            updateSelection: !editingDifferentSong,
          });
        }
        return;
      }
      // Fallback if nothing live yet and user clicks Prev/Next in Presentation panel
      if (selectedSong && selectedSong.slides.length > 0) {
        const idx = selectedSong.slides.findIndex((sl) => sl.id === selectedSlideId);
        const nextIdx =
          delta > 0
            ? idx < 0
              ? 0
              : Math.min(selectedSong.slides.length - 1, idx + 1)
            : idx <= 0
              ? 0
              : idx - 1;
        if (selectedSong.slides[nextIdx]) {
          pushSlideLive(selectedSong, selectedSong.slides[nextIdx]);
        }
      }
    },
    [liveSong, liveSlideId, selectedSong, selectedSlideId, centerView, pushSlideLive]
  );

  // Expose goNext / goPrev / isPresenting to App.jsx so presentation window, Header arrows,
  // and Bible tab arrow keys keep advancing the live Song (Fullscreen or LT) seamlessly!
  useImperativeHandle(
    ref,
    () => ({
      goNext: () => {
        if ((outputMode === "lt" && liveLtSongId) || (!liveSongId && liveLtSongId)) {
          navigateLiveLtSlideRef.current?.(1);
        } else {
          navigateLiveSlide(1);
        }
      },
      goPrev: () => {
        if ((outputMode === "lt" && liveLtSongId) || (!liveSongId && liveLtSongId)) {
          navigateLiveLtSlideRef.current?.(-1);
        } else {
          navigateLiveSlide(-1);
        }
      },
      isPresenting: () => Boolean(liveSongId || liveLtSongId),
      clearLive: () => {
        setLiveSongId(null);
        setLiveSlideId(null);
        setLiveLtSongId(null);
        setLiveLtSlideId(null);
      },
    }),
    [navigateLiveSlide, liveSongId, liveLtSongId, outputMode]
  );

  // Keyboard shortcuts (scoped to active Songs tab; background arrow nav works via App.jsx)
  useEffect(() => {
    const onKey = (e) => {
      if (!isActiveTab) return;
      if (e.key === "Escape") {
        if (showNewSongModal) {
          e.preventDefault();
          setShowNewSongModal(false);
          return;
        }
        if (menuSongId) {
          e.preventDefault();
          setMenuSongId(null);
          return;
        }
        if (renameSongId) {
          e.preventDefault();
          setRenameSongId(null);
          setRenameValue("");
          return;
        }
        e.preventDefault();
        // If a Playlist poster is underneath the live Song, 1st Esc returns straight to the poster!
        if ((liveSongId || liveLtSongId) && onExitSongOverlay?.()) {
          return;
        }
        setLiveSongId(null);
        setLiveSlideId(null);
        setLiveLtSongId(null);
        setLiveLtSlideId(null);
        openBlankPresentation?.();
        return;
      }

      if (showNewSongModal) return;

      const activeEl = document.activeElement;
      const targetTag = activeEl?.tagName;
      const isEditingField =
        targetTag === "INPUT" ||
        targetTag === "TEXTAREA" ||
        targetTag === "SELECT" ||
        activeEl?.isContentEditable;
      if (isEditingField) return;

      // Ctrl+A selects all slides when focus is on/inside slide grid or slide editor list
      if (
        selectedSong &&
        (e.ctrlKey || e.metaKey) &&
        String(e.key).toLowerCase() === "a" &&
        (centerView === "presentation" || centerView === "slides") &&
        slideAreaRef.current?.contains(activeEl)
      ) {
        e.preventDefault();
        const allIds = selectedSong.slides.map((sl) => sl.id);
        setSelectedSlideIds(allIds);
        toast(`Selected all ${allIds.length} slides`, { id: "songs-select-all", duration: 1500 });
        return;
      }

      if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(e.key)) return;

      // Case 1A: Song Lower-Third is active mode & live (or only LT is live) -> arrow keys navigate LT bars!
      if ((outputMode === "lt" && liveLtSong) || (!liveSong && liveLtSong)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "ArrowDown" || e.key === "ArrowRight") {
          navigateLiveLtSlideRef.current?.(1);
        } else {
          navigateLiveLtSlideRef.current?.(-1);
        }
        return;
      }

      // Case 1B: A fullscreen song is currently LIVE -> arrow keys ALWAYS control the live song in the background!
      if (liveSong) {
        e.preventDefault();
        e.stopPropagation();
        if (e.key === "ArrowDown" || e.key === "ArrowRight") {
          navigateLiveSlide(1);
        } else {
          navigateLiveSlide(-1);
        }
        return;
      }

      // Case 2: Nothing is live -> ArrowUp / ArrowDown navigate between songs in the song list
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && sortedFilteredSongs.length > 0) {
        e.preventDefault();
        const curIdx = sortedFilteredSongs.findIndex((s) => s.id === selectedSong?.id);
        const nextIdx =
          e.key === "ArrowDown"
            ? curIdx < 0
              ? 0
              : Math.min(sortedFilteredSongs.length - 1, curIdx + 1)
            : curIdx <= 0
              ? 0
              : curIdx - 1;
        const target = sortedFilteredSongs[nextIdx];
        if (target) {
          lastTextSourceRef.current = "external";
          setSelectedSongId(target.id);
          const firstId = target.slides[0]?.id || null;
          setSelectedSlideId(firstId);
          setSelectedSlideIds(firstId ? [firstId] : []);
        }
        return;
      }

      // ArrowLeft / ArrowRight when nothing is live -> step selected slide (LT or Fullscreen) in editor
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && selectedSong) {
        if (outputMode === "lt" && selectedLtSlides.length > 0) {
          e.preventDefault();
          const idx = selectedLtSlides.findIndex((sl) => sl.id === selectedLtSlide?.id);
          const nextIdx =
            e.key === "ArrowRight"
              ? idx < 0
                ? 0
                : Math.min(selectedLtSlides.length - 1, idx + 1)
              : idx <= 0
                ? 0
                : idx - 1;
          const nextLt = selectedLtSlides[nextIdx];
          if (nextLt) setSelectedLtSlideId(nextLt.id);
          return;
        }
        if (selectedSong.slides.length > 0) {
          e.preventDefault();
          const idx = selectedSong.slides.findIndex((sl) => sl.id === selectedSlide?.id);
          const nextIdx =
            e.key === "ArrowRight"
              ? idx < 0
                ? 0
                : Math.min(selectedSong.slides.length - 1, idx + 1)
              : idx <= 0
                ? 0
                : idx - 1;
          const nextSl = selectedSong.slides[nextIdx];
          if (nextSl) {
            setSelectedSlideId(nextSl.id);
            setSelectedSlideIds([nextSl.id]);
          }
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    selectedSong,
    selectedSlide,
    selectedLtSlides,
    selectedLtSlide,
    outputMode,
    liveSong,
    liveLtSong,
    sortedFilteredSongs,
    navigateLiveSlide,
    showNewSongModal,
    menuSongId,
    renameSongId,
    openBlankPresentation,
    onExitSongOverlay,
    liveSongId,
    liveLtSongId,
    centerView,
    isActiveTab,
  ]);

  // Import files or folder (.show, .json, .freeshow, .txt, .text)
  const importFileList = async (files) => {
    const supported = Array.from(files || []).filter((f) => SUPPORTED_FILE_RE.test(f.name || ""));
    if (supported.length === 0) {
      toast.error("No .show, .json, .freeshow, or .txt files found.");
      return;
    }

    const now = new Date().toISOString();
    const imported = [];
    for (const file of supported) {
      try {
        const text = await file.text();
        const parsed = parseFreeShowFileContent(text, file.name);
        parsed.forEach((song) => {
          imported.push({
            ...song,
            fileName: file.name,
            relativePath: file.webkitRelativePath || file.name,
            style: normalizeSongStyle(song.style),
            updatedAt: now,
          });
        });
      } catch {
        // skip unreadable file
      }
    }

    if (imported.length === 0) {
      toast.error("No valid songs found in selected files/folder.");
      return;
    }

    lastTextSourceRef.current = "external";
    setSongs((prev) => {
      const merged = [...prev];
      for (const s of imported) {
        const existingIdx = merged.findIndex((x) => x.id === s.id);
        if (existingIdx !== -1) merged[existingIdx] = s;
        else merged.unshift(s);
      }
      return merged;
    });
    setSelectedSongId(imported[0].id);
    setSelectedSlideId(imported[0].slides[0]?.id || null);
    setSelectedSlideIds(imported[0].slides[0]?.id ? [imported[0].slides[0].id] : []);
    setHasUnsavedCloud(true);

    if (user && settings?.cloudSyncEnabled !== false) {
      const syncRes = await commitSongsBatchToCloud(imported);
      if (syncRes.ok) {
        toast.success(`Imported & synced ${syncRes.count} song${syncRes.count === 1 ? "" : "s"} to cloud!`);
      } else {
        toast.success(`Imported ${imported.length} song${imported.length === 1 ? "" : "s"} locally (tap Save when online).`);
      }
    } else {
      toast.success(`Imported ${imported.length} song${imported.length === 1 ? "" : "s"}!`);
    }
  };

  // FreeShow-style New Song creation (blank lines automatically split into new slides)
  const handleCreateSongConfirm = (e) => {
    if (e) e.preventDefault();
    const cleanName = newSongName.trim() || "Untitled Song";
    const parsedSlides = parseLyricsToSlides(newSongLyrics, "");
    const finalSlides =
      parsedSlides.length > 0
        ? parsedSlides
        : [{ id: `sl_${Date.now()}`, group: "", text: "Enter lyrics here..." }];

    const newId = `song_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newSong = {
      id: newId,
      name: cleanName,
      category: "songs",
      source: "manual",
      style: normalizeSongStyle(null),
      slides: finalSlides,
      updatedAt: new Date().toISOString(),
    };
    lastTextSourceRef.current = "external";
    setSongs((prev) => [newSong, ...prev]);
    setSelectedSongId(newId);
    setSelectedSlideId(finalSlides[0].id);
    setSelectedSlideIds([finalSlides[0].id]);
    setShowNewSongModal(false);
    setNewSongName("");
    setNewSongLyrics("");
    setHasUnsavedCloud(true);
    syncSongToCloud(newSong);
    toast.success(`Created "${cleanName}" (${finalSlides.length} slide${finalSlides.length === 1 ? "" : "s"})`);
  };

  // Song options popover menu
  const openSongMenu = (song, e) => {
    e.preventDefault();
    e.stopPropagation();
    const x = Math.min(window.innerWidth - 170, Math.max(8, e.clientX));
    const y = Math.min(window.innerHeight - 170, Math.max(8, e.clientY));
    setMenuPos({ x, y });
    setMenuSongId(song.id);
  };

  const handleRenameSubmit = (songId) => {
    const clean = renameValue.trim();
    if (clean) {
      mutateSong(songId, (s) => ({ ...s, name: clean }), false, "external");
    }
    setRenameSongId(null);
    setRenameValue("");
  };

  const handleDuplicateSong = (song) => {
    const copyId = `song_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const copy = {
      ...JSON.parse(JSON.stringify(song)),
      id: copyId,
      name: `${song.name} (Copy)`,
      updatedAt: new Date().toISOString(),
    };
    lastTextSourceRef.current = "external";
    setSongs((prev) => [copy, ...prev]);
    setSelectedSongId(copyId);
    setSelectedSlideId(copy.slides[0]?.id || null);
    setSelectedSlideIds(copy.slides[0]?.id ? [copy.slides[0].id] : []);
    setHasUnsavedCloud(true);
    syncSongToCloud(copy);
    toast.success(`Duplicated "${song.name}"`);
  };

  const handleDeleteSong = (songId) => {
    pendingCloudMapRef.current.delete(songId);
    setSongs((prev) => prev.filter((s) => s.id !== songId));
    deleteSongFromCloud(songId);
    if (selectedSongId === songId) {
      setSelectedSongId(null);
      setSelectedSlideId(null);
      setSelectedSlideIds([]);
    }
    if (liveSongId === songId) {
      setLiveSongId(null);
      setLiveSlideId(null);
    }
    toast.success("Song deleted");
  };

  const handleAddSlide = () => {
    if (!selectedSong) return;
    const newSlideId = `sl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    mutateSong(
      selectedSong.id,
      (s) => ({
        ...s,
        slides: [...s.slides, { id: newSlideId, group: "", text: "New slide lyrics..." }],
      }),
      false,
      "slide"
    );
    setSelectedSlideId(newSlideId);
    setSelectedSlideIds([newSlideId]);
  };

  const handleDuplicateSlide = (slide, idx, e) => {
    if (e) e.stopPropagation();
    if (!selectedSong) return;
    const copyId = `sl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    mutateSong(
      selectedSong.id,
      (s) => {
        const next = [...s.slides];
        next.splice(idx + 1, 0, { ...JSON.parse(JSON.stringify(slide)), id: copyId });
        return { ...s, slides: next };
      },
      false,
      "slide"
    );
  };

  const handleMoveSlide = (idx, dir, e) => {
    if (e) e.stopPropagation();
    if (!selectedSong) return;
    const target = idx + dir;
    if (target < 0 || target >= selectedSong.slides.length) return;
    mutateSong(
      selectedSong.id,
      (s) => {
        const next = [...s.slides];
        const [moved] = next.splice(idx, 1);
        next.splice(target, 0, moved);
        return { ...s, slides: next };
      },
      false,
      "slide"
    );
  };

  const handleDeleteSlide = (slideId, e) => {
    if (e) e.stopPropagation();
    if (!selectedSong || selectedSong.slides.length <= 1) {
      toast.error("A song must keep at least one slide.");
      return;
    }
    mutateSong(
      selectedSong.id,
      (s) => ({
        ...s,
        slides: s.slides.filter((sl) => sl.id !== slideId),
      }),
      false,
      "slide"
    );
    if (selectedSlideId === slideId) setSelectedSlideId(null);
    setSelectedSlideIds((prev) => prev.filter((id) => id !== slideId));
    if (liveSlideId === slideId) setLiveSlideId(null);
  };

  const activeSlideStyle =
    selectedSong && selectedSlide
      ? resolveSlideStyle(selectedSong, selectedSlide)
      : normalizeSongStyle(null);
  const hasPerSlideFont = Boolean(selectedSlide && selectedSlide.fontSizeVw);

  // Auto-size the big Fullscreen edit textarea to exact visual scrollHeight
  // so wrapped/extra lines (e.g. bottom English lyrics) are NEVER clipped!
  useLayoutEffect(() => {
    const el = fsTextareaRef.current;
    if (!el || centerView !== "slides" || outputMode !== "fullscreen") return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 4}px`;
  }, [
    centerView,
    outputMode,
    selectedSong?.id,
    selectedSlide?.id,
    selectedSlide?.text,
    effectiveFontVw,
    editCanvasWidth,
    activeSlideStyle?.fontFamily,
    activeSlideStyle?.bold,
    activeSlideStyle?.italic,
    activeSlideStyle?.lineHeight,
  ]);

  const applyStylePatch = (patch) => {
    if (!selectedSong) return;
    const targetIds = new Set(effectiveSelectedSlideIds);
    const applyToAll =
      fontScope === "song" ||
      (isMultiSelected && targetIds.size === selectedSong.slides.length);

    mutateSong(
      selectedSong.id,
      (s) => {
        const nextSongStyle = applyToAll
          ? normalizeSongStyle({ ...normalizeSongStyle(s.style), ...patch })
          : s.style;
        const nextSlides = s.slides.map((sl) => {
          if (!applyToAll && !targetIds.has(sl.id)) return sl;
          const prevOv = sl.style && typeof sl.style === "object" ? sl.style : {};
          return { ...sl, style: { ...prevOv, ...patch } };
        });
        return { ...s, style: normalizeSongStyle(nextSongStyle), slides: nextSlides };
      },
      true,
      "external"
    );
  };

  const toggleBoolStyle = (prop) => {
    if (!selectedSong) return;
    const targetSlides =
      fontScope === "song"
        ? selectedSong.slides
        : selectedSong.slides.filter((sl) => effectiveSelectedSlideIds.includes(sl.id));
    if (targetSlides.length === 0) return;
    const allEnabled = targetSlides.every((sl) => resolveSlideStyle(selectedSong, sl)[prop]);
    applyStylePatch({ [prop]: !allEnabled });
  };

  const setFontSizeValue = (vwVal) => {
    if (!selectedSong || !selectedSlide) return;
    const clean = vwVal === null ? null : Math.max(1.8, Math.min(12, Math.round(vwVal * 10) / 10));
    const targetIds = new Set(effectiveSelectedSlideIds);
    const applyToAll =
      fontScope === "song" ||
      (isMultiSelected && targetIds.size === selectedSong.slides.length);

    mutateSong(
      selectedSong.id,
      (s) => ({
        ...s,
        style: applyToAll
          ? normalizeSongStyle({ ...normalizeSongStyle(s.style), fontSizeVw: clean })
          : s.style,
        slides: s.slides.map((sl) => {
          if (applyToAll) {
            return clean === null ? { ...sl, fontSizeVw: null } : { ...sl, fontSizeVw: clean };
          }
          return targetIds.has(sl.id) ? { ...sl, fontSizeVw: clean } : sl;
        }),
      }),
      true,
      "external"
    );
  };

  const stepFontSize = (delta) => {
    const next = Math.max(1.8, Math.min(12, Math.round((effectiveFontVw + delta * 0.2) * 10) / 10));
    setFontSizeValue(next);
  };

  const commitFontSizeDraft = () => {
    const parsed = parseFloat(fontSizeDraft);
    if (Number.isFinite(parsed)) {
      setFontSizeValue(parsed);
    } else {
      setFontSizeDraft(String(effectiveFontVw));
    }
  };

  // Live full-page Text Edit handler — only updates live output if the live slide itself changed
  const handleFullTextChange = (nextRaw) => {
    setFullTextDraft(nextRaw);
    if (!selectedSong) return;
    const parsed = parseLyricsToSlides(nextRaw, "");
    if (parsed.length === 0) return;

    mutateSong(
      selectedSong.id,
      (s) => {
        const merged = parsed.map((sl, i) => {
          const old = s.slides[i];
          if (!old) return sl;
          return {
            ...sl,
            id: old.id,
            ...(old.fontSizeVw ? { fontSizeVw: old.fontSizeVw } : {}),
            ...(old.style ? { style: old.style } : {}),
          };
        });
        return { ...s, slides: merged };
      },
      true,
      "fulltext"
    );
  };

  // Live full-page LT Text Edit handler — synced strictly with song.ltSlides (never touches fullscreen slides!)
  const handleLtTextChange = (nextRaw) => {
    setLtTextDraft(nextRaw);
    if (!selectedSong) return;
    const parsed = parseLyricsToSlides(nextRaw, "");
    if (parsed.length === 0) return;
    lastLtTextSourceRef.current = "lttext";
    const curList = getSongLtSlides(selectedSong);
    const merged = parsed.map((sl, i) => {
      const old = curList[i];
      if (!old) return { ...sl, id: `lt_${Date.now()}_${i}` };
      return {
        ...sl,
        id: old.id,
        ...(old.fontSizeVw ? { fontSizeVw: old.fontSizeVw } : {}),
        ...(old.style ? { style: old.style } : {}),
      };
    });
    mutateSong(selectedSong.id, (s) => ({ ...s, ltSlides: merged }), false, "external");
    if (liveLtSongId === selectedSong.id && liveLtSlideId) {
      const updatedLt = merged.find((x) => x.id === liveLtSlideId);
      if (updatedLt) pushSongLtSlideLive(selectedSong, updatedLt);
    }
  };

  const updateLtSlides = (songId, nextLtList, maybeEditedLt = null) => {
    mutateSong(songId, (s) => ({ ...s, ltSlides: nextLtList }), false, "external");
    if (maybeEditedLt && liveLtSongId === songId && liveLtSlideId === maybeEditedLt.id) {
      const target = songsRef.current.find((s) => s.id === songId) || selectedSong;
      if (target) pushSongLtSlideLive({ ...target, ltSlides: nextLtList }, maybeEditedLt);
    }
  };

  const applyLtStylePatch = (patch) => {
    if (!selectedSong || !selectedLtSlide) return;
    if (ltFontScope === "song") {
      const nextLtStyle = { ...(selectedSong.ltStyle || {}), ...patch };
      const clearedSlides = getSongLtSlides(selectedSong).map((sl) => {
        if (!sl.style) return sl;
        const copy = { ...sl.style };
        Object.keys(patch).forEach((k) => delete copy[k]);
        return { ...sl, style: copy };
      });
      mutateSong(selectedSong.id, (s) => ({ ...s, ltStyle: nextLtStyle, ltSlides: clearedSlides }), false, "external");
      if (liveLtSongId === selectedSong.id && liveLtSlideId) {
        const targetLt = clearedSlides.find((x) => x.id === liveLtSlideId);
        if (targetLt) pushSongLtSlideLive({ ...selectedSong, ltStyle: nextLtStyle, ltSlides: clearedSlides }, targetLt);
      }
    } else {
      const updated = { ...selectedLtSlide, style: { ...(selectedLtSlide.style || {}), ...patch } };
      const nextList = selectedLtSlides.map((x) => (x.id === selectedLtSlide.id ? updated : x));
      updateLtSlides(selectedSong.id, nextList, updated);
    }
  };

  const toggleLtBoolStyle = (prop) => {
    applyLtStylePatch({ [prop]: !activeLtStyle[prop] });
  };

  const setLtFontSizeValue = (val) => {
    if (!selectedSong || !selectedLtSlide) return;
    const clean = val === null ? null : Math.max(1.5, Math.min(10, Math.round(val * 10) / 10));
    if (ltFontScope === "song") {
      const nextLtStyle = { ...(selectedSong.ltStyle || {}) };
      if (clean === null) delete nextLtStyle.fontSizeVw;
      else nextLtStyle.fontSizeVw = clean;
      const nextList = selectedLtSlides.map((sl) => {
        const copy = { ...sl };
        delete copy.fontSizeVw;
        return copy;
      });
      mutateSong(selectedSong.id, (s) => ({ ...s, ltStyle: nextLtStyle, ltSlides: nextList }), false, "external");
      if (liveLtSongId === selectedSong.id && liveLtSlideId) {
        const targetLt = nextList.find((x) => x.id === liveLtSlideId);
        if (targetLt) pushSongLtSlideLive({ ...selectedSong, ltStyle: nextLtStyle, ltSlides: nextList }, targetLt);
      }
    } else {
      const updated = { ...selectedLtSlide };
      if (clean === null) delete updated.fontSizeVw;
      else updated.fontSizeVw = clean;
      const nextList = selectedLtSlides.map((x) => (x.id === selectedLtSlide.id ? updated : x));
      updateLtSlides(selectedSong.id, nextList, updated);
    }
  };

  const stepLtFontSize = (delta) => {
    setLtFontSizeValue(effectiveLtFontVw + delta);
  };

  const commitLtFontSizeDraft = () => {
    const parsed = parseFloat(ltFontSizeDraft);
    if (Number.isFinite(parsed)) setLtFontSizeValue(parsed);
    else setLtFontSizeDraft(String(effectiveLtFontVw));
  };

  const navigateLiveLtSlide = useCallback(
    (delta) => {
      const targetSong = liveLtSong || selectedSong;
      if (!targetSong) return;
      const list = getSongLtSlides(targetSong);
      if (list.length === 0) return;
      const activeId = liveLtSong ? liveLtSlideId : selectedLtSlideId;
      const idx = list.findIndex((sl) => sl.id === activeId);
      const nextIdx =
        delta > 0
          ? idx < 0
            ? 0
            : Math.min(list.length - 1, idx + 1)
          : idx <= 0
            ? 0
            : idx - 1;
      if (list[nextIdx]) pushSongLtSlideLive(targetSong, list[nextIdx]);
    },
    [liveLtSong, liveLtSlideId, selectedSong, selectedLtSlideId, pushSongLtSlideLive]
  );
  navigateLiveLtSlideRef.current = navigateLiveLtSlide;

  // Right-panel Live Output preview ALWAYS shows the pinned live song/slide if one is live
  const livePreviewPayload = useMemo(() => {
    if (outputMode === "lt") {
      if (liveLtSong && liveLtSlide) return buildLtSlidePayload(liveLtSong, liveLtSlide);
      if (selectedSong && selectedLtSlide) return buildLtSlidePayload(selectedSong, selectedLtSlide);
      return buildPresentationPayload({
        viewMode: "prelist",
        type: "custom",
        presentationLayout: "lowerThird",
        lowerThirdTemplate: "song",
        customHtml: "",
        settings: { ...settings, presentationLayout: "lowerThird", lowerThirdTemplate: "song" },
      });
    }
    if (liveSong && liveSlide) return buildSlidePayload(liveSong, liveSlide);
    if (selectedSong && selectedSlide) return buildSlidePayload(selectedSong, selectedSlide);
    return buildPresentationPayload({
      viewMode: "prelist",
      type: "custom",
      customHtml: "",
      settings: { ...settings, presentationLayout: "fullscreen" },
    });
  }, [outputMode, liveLtSong, liveLtSlide, selectedLtSlide, buildLtSlidePayload, liveSong, liveSlide, selectedSong, selectedSlide, buildSlidePayload, settings]);

  // Center single-slide preview payload for "Slides" edit tab
  const selectedSlidePayload = useMemo(() => {
    if (selectedSong && selectedSlide) return buildSlidePayload(selectedSong, selectedSlide);
    return buildPresentationPayload({
      viewMode: "prelist",
      type: "custom",
      customHtml: "",
      settings: { ...settings, presentationLayout: "fullscreen" },
    });
  }, [selectedSong, selectedSlide, buildSlidePayload, settings]);

  const btnStyle = (active = false, extra = {}) => ({
    cursor: "pointer",
    padding: "5px 8px",
    borderRadius: "5px",
    border: `1px solid ${active ? accent : border}`,
    background: active ? (isDark ? "rgba(0,255,153,0.14)" : "rgba(0,51,153,0.1)") : cardBg,
    color: active ? accent : "inherit",
    fontSize: "11px",
    fontWeight: active ? 700 : 500,
    lineHeight: 1.2,
    ...extra,
  });

  const syncLabel = isSavingCloud
    ? "Saving…"
    : cloudState === "synced"
      ? hasUnsavedCloud
        ? "Unsaved"
        : "Synced"
      : cloudState === "syncing"
        ? "Syncing…"
        : cloudState === "denied"
          ? "No Rule"
          : cloudState === "paused"
            ? "Sync Off"
            : cloudState === "offline"
              ? "Offline"
              : "Local";

  const previewModalCount = parseLyricsToSlides(newSongLyrics, "").length;
  const menuSong = songs.find((s) => s.id === menuSongId) || null;
  const scopeLabel = isMultiSelected
    ? `${effectiveSelectedSlideIds.length} Selected`
    : fontScope === "song"
      ? "All Slides"
      : "This Slide";

    // Keep editing selection intact when switching between Presentation / Slides / Text Edit
  const showRightPanel = centerView !== "text" || Boolean(outputMode === "lt" ? liveLtSong : liveSong);
  const aspectRatioCss = `${dimensions.width} / ${dimensions.height}`;

  return (
    <div
      style={{
        display: "flex",
        height: "calc(100vh - 61px)",
        background: isDark ? "#0f0e0eff" : "#f5f6f8",
        color: isDark ? "#eaeaea" : "#222",
        overflow: "hidden",
      }}
    >
      {/* ── LEFT PANEL: Song Library + Pinned Live Song + Save to Cloud ── */}
      <div
        style={{
          width: "268px",
          flexShrink: 0,
          borderRight: `1px solid ${border}`,
          background: surface,
          display: "flex",
          flexDirection: "column",
          padding: "10px",
          gap: "8px",
          boxSizing: "border-box",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "5px" }}>
          <h3 style={{ margin: 0, fontSize: "15px", fontWeight: 700, color: accent }}>Songs</h3>
          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            <span
              title={cloudError || (cloudState === "synced" ? "All songs synced with cloud" : syncLabel)}
              style={{
                fontSize: "10px",
                fontWeight: 600,
                padding: "2px 6px",
                borderRadius: "10px",
                border: `1px solid ${cloudState === "denied" ? "#ff6b6b" : cloudState === "synced" && !hasUnsavedCloud ? accent : border}`,
                color: cloudState === "denied" ? "#ff6b6b" : cloudState === "synced" && !hasUnsavedCloud ? accent : mutedText,
              }}
            >
              {syncLabel}
            </span>
            <button
              type="button"
              disabled={isSavingCloud}
              title="Save song list to cloud"
              onClick={handleSaveAllToCloud}
              style={btnStyle(hasUnsavedCloud, {
                padding: "3px 8px",
                fontSize: "10px",
                fontWeight: 700,
                borderRadius: "10px",
                opacity: isSavingCloud ? 0.65 : 1,
              })}
            >
              {isSavingCloud ? "Saving…" : "Save"}
            </button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
          <button type="button" onClick={() => fileInputRef.current?.click()} style={btnStyle(true)}>
            + Import Files
          </button>
          <button type="button" onClick={() => folderInputRef.current?.click()} style={btnStyle()}>
            + Folder
          </button>
        </div>
        <button
          type="button"
          onClick={() => {
            setNewSongName("");
            setNewSongLyrics("");
            setShowNewSongModal(true);
          }}
          style={btnStyle(false, { width: "100%" })}
        >
          + New Song
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".show,.json,.freeshow,.txt,.text"
          multiple
          style={{ display: "none" }}
          onChange={(e) => {
            importFileList(e.target.files);
            e.target.value = "";
          }}
        />
        <input
          ref={folderInputRef}
          type="file"
          accept=".show,.json,.freeshow,.txt,.text"
          webkitdirectory=""
          directory=""
          multiple
          style={{ display: "none" }}
          onChange={(e) => {
            importFileList(e.target.files);
            e.target.value = "";
          }}
        />

        {/* Real-time Search (title/filename priority first, then lyrics) + Sort */}
        <div style={{ display: "flex", gap: "5px", alignItems: "center" }}>
          <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
            <input
              type="text"
              placeholder="Search titles & lyrics..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: search ? "6px 22px 6px 8px" : "6px 8px",
                borderRadius: "6px",
                border: `1px solid ${border}`,
                background: cardBg,
                color: "inherit",
                fontSize: "12px",
              }}
            />
            {search && (
              <button
                type="button"
                title="Clear search"
                onClick={() => setSearch("")}
                style={{
                  position: "absolute",
                  right: "4px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  background: "transparent",
                  border: "none",
                  color: mutedText,
                  cursor: "pointer",
                  fontSize: "14px",
                  lineHeight: 1,
                  padding: "0 3px",
                }}
              >
                ×
              </button>
            )}
          </div>
          <select
            title="Sort songs"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            style={{
              width: "76px",
              padding: "5px 4px",
              borderRadius: "6px",
              border: `1px solid ${border}`,
              background: cardBg,
              color: "inherit",
              fontSize: "11px",
              cursor: "pointer",
            }}
          >
            <option value="name-asc">A → Z</option>
            <option value="name-desc">Z → A</option>
            <option value="updated">Recent</option>
          </select>
        </div>

        {/* Song List */}
        <div
          ref={songListRef}
          tabIndex={0}
          style={{
            flex: 1,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: "3px",
            outline: "none",
          }}
        >
          {sortedFilteredSongs.length === 0 && (
            <div style={{ padding: "14px 6px", textAlign: "center", fontSize: "12px", color: mutedText, lineHeight: 1.5 }}>
              {searchQueryLower ? (
                <>No songs or lyrics match "<strong>{search}</strong>".</>
              ) : (
                <>
                  Import FreeShow <strong>.show</strong>, <strong>.json</strong>, <strong>.txt</strong> files or a folder, or click <strong>+ New Song</strong>.
                </>
              )}
            </div>
          )}

          {sortedFilteredSongs.map((song) => {
            const isSel = selectedSong?.id === song.id;
            const isPinnedLive = liveSongId === song.id;
            const isRenaming = renameSongId === song.id;
            const nameHit = searchQueryLower
              ? String(song.name || "").toLowerCase().includes(searchQueryLower)
              : false;
            const lyricMatch = searchQueryLower && !nameHit ? findLyricMatchLine(song, searchQueryLower) : null;

            return (
              <div
                key={song.id}
                className={`song-list-item${isPinnedLive ? " pinned" : ""}${isSel ? " selected" : ""}`}
                title={
                  isPinnedLive
                    ? "Pinned (currently presenting) · Arrow keys navigate this song in background"
                    : "Click to open · Click again (or right-click) for Rename / Duplicate / Delete"
                }
                onClick={(e) => {
                  if (isRenaming) return;
                  if (isSel) {
                    openSongMenu(song, e);
                  } else {
                    lastTextSourceRef.current = "external";
                    setSelectedSongId(song.id);
                    const firstId = song.slides[0]?.id || null;
                    setSelectedSlideId(firstId);
                    setSelectedSlideIds(firstId ? [firstId] : []);
                    setMenuSongId(null);
                  }
                }}
                onContextMenu={(e) => openSongMenu(song, e)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "6px",
                  padding: "7px 9px",
                  borderRadius: "6px",
                  cursor: "pointer",
                  background: isPinnedLive
                    ? isDark
                      ? "rgba(0,255,153,0.16)"
                      : "rgba(0,51,153,0.12)"
                    : isSel
                      ? isDark
                        ? "rgba(255,255,255,0.08)"
                        : "rgba(0,0,0,0.06)"
                      : "transparent",
                  border: `1px solid ${
                    isPinnedLive ? accent : isSel ? (isDark ? "#555" : "#999") : "transparent"
                  }`,
                }}
              >
                {isRenaming ? (
                  <input
                    autoFocus
                    value={renameValue}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onBlur={() => handleRenameSubmit(song.id)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === "Enter") handleRenameSubmit(song.id);
                      if (e.key === "Escape") {
                        setRenameSongId(null);
                        setRenameValue("");
                      }
                    }}
                    style={{
                      flex: 1,
                      padding: "2px 5px",
                      fontSize: "12px",
                      borderRadius: "4px",
                      border: `1px solid ${accent}`,
                      background: cardBg,
                      color: "inherit",
                    }}
                  />
                ) : (
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "5px",
                        fontSize: "13px",
                        fontWeight: isPinnedLive || isSel ? 700 : 500,
                        color: isPinnedLive ? accent : "inherit",
                      }}
                    >
                      {isPinnedLive && (
                        <span
                          title="Pinned presenting song"
                          style={{
                            width: "7px",
                            height: "7px",
                            borderRadius: "50%",
                            background: accent,
                            flexShrink: 0,
                          }}
                        />
                      )}
                      <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        <HighlightedText
                          text={song.name}
                          query={search}
                          accent={accent}
                          isDark={isDark}
                        />
                      </span>
                    </div>
                    {lyricMatch && (
                      <div
                        style={{
                          fontSize: "10px",
                          color: mutedText,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          marginTop: "1px",
                        }}
                      >
                        <HighlightedText
                          text={lyricMatch}
                          query={search}
                          accent={accent}
                          isDark={isDark}
                        />
                      </div>
                    )}
                    <div style={{ fontSize: "10px", color: mutedText, marginTop: "1px" }}>
                      {song.slides.length} slide{song.slides.length === 1 ? "" : "s"}
                      {isPinnedLive ? " · Pinned" : ""}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Song Options Popover Menu */}
      {menuSong && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            left: `${menuPos.x}px`,
            top: `${menuPos.y}px`,
            zIndex: 9999,
            minWidth: "155px",
            background: isDark ? "#1f1f1f" : "#ffffff",
            border: `1px solid ${border}`,
            borderRadius: "8px",
            boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
            padding: "4px",
            display: "flex",
            flexDirection: "column",
            gap: "2px",
          }}
        >
          {[
            {
              label: "Rename",
              action: () => {
                setRenameSongId(menuSong.id);
                setRenameValue(menuSong.name);
                setMenuSongId(null);
              },
            },
            {
              label: "Edit Slides",
              action: () => {
                setSelectedSongId(menuSong.id);
                setCenterView("slides");
                setMenuSongId(null);
              },
            },
            {
              label: "Text Edit",
              action: () => {
                setSelectedSongId(menuSong.id);
                setCenterView("text");
                setMenuSongId(null);
              },
            },
            {
              label: "Duplicate",
              action: () => {
                handleDuplicateSong(menuSong);
                setMenuSongId(null);
              },
            },
            {
              label: "Delete",
              danger: true,
              action: () => {
                handleDeleteSong(menuSong.id);
                setMenuSongId(null);
              },
            },
          ].map((opt) => (
            <button
              key={opt.label}
              type="button"
              onClick={opt.action}
              style={{
                cursor: "pointer",
                textAlign: "left",
                padding: "7px 10px",
                borderRadius: "5px",
                border: "none",
                background: "transparent",
                color: opt.danger ? "#ff6b6b" : "inherit",
                fontSize: "12px",
                fontWeight: 500,
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.background = isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.06)";
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.background = "transparent";
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* ── CENTER PANEL: Song Title + Large 3-Tab Switch (Presentation | Slides | Text Edit) ── */}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            padding: "8px 14px",
            borderBottom: `1px solid ${border}`,
            background: surface,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0, flex: 1 }}>
            <div
              style={{
                fontSize: "17px",
                fontWeight: 700,
                color: selectedSong ? accent : mutedText,
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {selectedSong ? selectedSong.name : "Select or import a song"}
            </div>
            {backdropLabel && (liveSong || liveLtSong) && (
              <button
                type="button"
                title="Dismiss song lyrics and return immediately to the Playlist poster underneath (Esc)"
                onClick={() => onExitSongOverlay?.()}
                style={{
                  cursor: "pointer",
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "3px 9px",
                  borderRadius: "10px",
                  border: `1px solid ${accent}`,
                  background: isDark ? "rgba(0,255,153,0.12)" : "rgba(0,51,153,0.08)",
                  color: accent,
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                ↩ Esc → {backdropLabel}
              </button>
            )}
            {liveSong && selectedSong && liveSong.id !== selectedSong.id && (
              <button
                type="button"
                title="Jump back to currently presenting song"
                onClick={() => {
                  setSelectedSongId(liveSong.id);
                  setSelectedSlideId(liveSlideId || liveSong.slides[0]?.id || null);
                  setCenterView("presentation");
                }}
                style={{
                  cursor: "pointer",
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "3px 9px",
                  borderRadius: "10px",
                  border: `1px solid ${accent}`,
                  background: isDark ? "rgba(0,255,153,0.12)" : "rgba(0,51,153,0.08)",
                  color: accent,
                  whiteSpace: "nowrap",
                }}
              >
                Presenting: {liveSong.name}
              </button>
            )}
            {selectedSong && isMultiSelected && (
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "2px 8px",
                  borderRadius: "10px",
                  border: `1px solid ${accent}`,
                  color: accent,
                  whiteSpace: "nowrap",
                }}
              >
                {allSlidesSelected
                  ? `All ${effectiveSelectedSlideIds.length} selected`
                  : `${effectiveSelectedSlideIds.length} selected`}
              </span>
            )}
          </div>

          {selectedSong && (
            <div
              style={{
                display: "flex",
                gap: "3px",
                padding: "3px",
                borderRadius: "8px",
                background: cardBg,
                border: `1px solid ${border}`,
                flexShrink: 0,
              }}
            >
              {[
                { id: "presentation", label: "Presentation" },
                { id: "slides", label: "Slides" },
                { id: "text", label: "Text Edit" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    if (tab.id === "text") {
                      setFullTextDraft(slidesToLyricsText(selectedSong.slides));
                      setLtTextDraft(slidesToLyricsText(getSongLtSlides(selectedSong)));
                    }
                    setCenterView(tab.id);
                  }}
                  style={btnStyle(centerView === tab.id, {
                    border: "none",
                    padding: "6px 14px",
                    fontSize: "13px",
                    fontWeight: centerView === tab.id ? 700 : 600,
                    borderRadius: "6px",
                  })}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Clean 2-Sub-Tab Switch: Fullscreen | Lower-Third (2-Line) */}
        {selectedSong && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              padding: "6px 14px",
              borderBottom: `1px solid ${border}`,
              background: isDark ? "#111315" : "#eef0f4",
              flexShrink: 0,
              flexWrap: "wrap",
            }}
          >
            <div style={{ display: "inline-flex", gap: "4px", padding: "2px", borderRadius: "7px", background: cardBg, border: `1px solid ${border}` }}>
              {[
                { id: "fullscreen", label: "Fullscreen (Projector)" },
                { id: "lt", label: "Lower-Third (2-Line)" },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    if (m.id === "lt" && centerView === "text") {
                      setLtTextDraft(slidesToLyricsText(getSongLtSlides(selectedSong)));
                    } else if (m.id === "fullscreen" && centerView === "text") {
                      setFullTextDraft(slidesToLyricsText(selectedSong.slides));
                    }
                    setOutputMode(m.id);
                  }}
                  style={btnStyle(outputMode === m.id, {
                    border: "none",
                    padding: "4px 11px",
                    fontSize: "11.5px",
                    fontWeight: outputMode === m.id ? 700 : 500,
                    borderRadius: "5px",
                  })}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {outputMode === "lt" && (
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  title="Extract only Tamil lines from Fullscreen into 2-line LT slides"
                  onClick={() => {
                    const regen = buildDefaultLtSlides(selectedSong, true);
                    updateLtSlides(selectedSong.id, regen);
                    setLtTextDraft(slidesToLyricsText(regen));
                    setSelectedLtSlideId(regen[0]?.id || null);
                    toast.success(`Extracted ${regen.length} Tamil 2-line LT slides`);
                  }}
                  style={btnStyle(false, { padding: "4px 9px", fontSize: "11px", fontWeight: 700 })}
                >
                  ↺ Tamil Only (2-Line)
                </button>
                <button
                  type="button"
                  title="Auto-split all Fullscreen lyrics into 2-line LT slides"
                  onClick={() => {
                    const regen = buildDefaultLtSlides(selectedSong, false);
                    updateLtSlides(selectedSong.id, regen);
                    setLtTextDraft(slidesToLyricsText(regen));
                    setSelectedLtSlideId(regen[0]?.id || null);
                    toast.success(`Split into ${regen.length} 2-line LT slides`);
                  }}
                  style={btnStyle(false, { padding: "4px 9px", fontSize: "11px", fontWeight: 700 })}
                >
                  ↺ Auto-Split All
                </button>
              </div>
            )}
          </div>
        )}

        {/* ── Center Content by Active Tab ── */}
        {!selectedSong ? (
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "10px",
              textAlign: "center",
              opacity: 0.75,
              padding: "20px",
            }}
          >
            <div style={{ fontSize: "40px" }}>🎵</div>
            <h2 style={{ margin: 0, color: accent }}>Songs Workspace</h2>
            <p style={{ margin: 0, maxWidth: "420px", fontSize: "13px", lineHeight: 1.5 }}>
              Import FreeShow files or a folder, or click <strong>+ New Song</strong> to paste lyrics separated by blank lines.
            </p>
          </div>
        ) : centerView === "presentation" && outputMode === "lt" ? (
          /* TAB 1B: PRESENTATION → LOWER-THIRD (2-Line Streaming Slide Grid) */
          <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ flex: 1, overflowY: "auto", padding: "14px" }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(auto-fill, minmax(${gridZoom}px, 1fr))`,
                  gap: "12px",
                }}
              >
                {selectedLtSlides.map((lt, idx) => {
                  const isLtLive = liveLtSongId === selectedSong.id && liveLtSlideId === lt.id;
                  const chorus = isChorusTag(lt.group);
                  const cardH = Math.round(gridZoom * (dimensions.height / dimensions.width));
                  const ltPayload = buildLtSlidePayload(selectedSong, lt);
                  return (
                    <div
                      key={lt.id}
                      className="song-slide-card"
                      tabIndex={0}
                      onClick={() => pushSongLtSlideLive(selectedSong, lt)}
                      style={{
                        cursor: "pointer",
                        borderRadius: "8px",
                        overflow: "hidden",
                        border: `2px solid ${isLtLive ? accent : chorus ? chorusColor : border}`,
                        background: cardBg,
                        boxShadow: isLtLive
                          ? `0 0 14px ${isDark ? "rgba(0,255,153,0.38)" : "rgba(0,51,153,0.32)"}`
                          : "0 2px 6px rgba(0,0,0,0.08)",
                      }}
                    >
                      <div
                        style={{
                          padding: "4px 8px",
                          fontSize: "11px",
                          fontWeight: 600,
                          background: isLtLive
                            ? isDark
                              ? "rgba(0,255,153,0.16)"
                              : "rgba(0,51,153,0.12)"
                            : chorus
                              ? chorusBg
                              : isDark
                                ? "#151515"
                                : "#f0f2f5",
                          color: isLtLive ? accent : chorus ? chorusColor : "inherit",
                          borderBottom: `1px solid ${border}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "6px",
                        }}
                      >
                        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          LT {idx + 1}
                          {lt.group && !(lt.isInheritedTag && chorus) ? `. ${lt.group}` : ""}
                        </span>
                        <button
                          type="button"
                          title="Remove LT slide"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (selectedLtSlides.length <= 1) return;
                            updateLtSlides(
                              selectedSong.id,
                              selectedLtSlides.filter((x) => x.id !== lt.id)
                            );
                          }}
                          style={{ cursor: "pointer", background: "transparent", border: "none", color: isDark ? "#aaa" : "#666", fontSize: "14px", lineHeight: 1, padding: "0 3px" }}
                        >
                          ×
                        </button>
                      </div>
                      <div
                        style={{
                          width: "100%",
                          height: `${Math.max(100, Math.min(280, cardH))}px`,
                          position: "relative",
                          backgroundImage: "linear-gradient(45deg, #2b2e34 25%, transparent 25%), linear-gradient(-45deg, #2b2e34 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2b2e34 75%), linear-gradient(-45deg, transparent 75%, #2b2e34 75%)",
                          backgroundSize: "14px 14px",
                          backgroundPosition: "0 0, 0 7px, 7px -7px, -7px 0px",
                          backgroundColor: "#1e2024",
                          pointerEvents: "none",
                        }}
                      >
                        <SlideRenderer data={ltPayload} mode="preview" dimensions={dimensions} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "6px 14px",
                borderTop: `1px solid ${border}`,
                background: surface,
                fontSize: "11px",
                color: mutedText,
              }}
            >
              <span>2-Line Lower-Third stream · Arrow keys navigate live LT bars · Leaves Fullscreen unchanged</span>
              <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                <span style={{ fontWeight: 600 }}>Zoom</span>
                <button type="button" onClick={() => setGridZoom((z) => Math.max(140, z - 25))} style={btnStyle(false, { padding: "2px 8px", fontSize: "13px", fontWeight: 700 })}>−</button>
                <span style={{ minWidth: "38px", textAlign: "center", fontWeight: 600, color: "inherit" }}>{Math.round((gridZoom / 230) * 100)}%</span>
                <button type="button" onClick={() => setGridZoom((z) => Math.min(420, z + 25))} style={btnStyle(false, { padding: "2px 8px", fontSize: "13px", fontWeight: 700 })}>+</button>
              </div>
            </div>
          </div>
        ) : centerView === "presentation" ? (
          /* TAB 1: PRESENTATION (Actual Live Output Grid — NO side edit controls) */
          <div style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div
              ref={slideAreaRef}
              tabIndex={0}
              style={{
                flex: 1,
                overflowY: "auto",
                padding: "14px",
                outline: "none",
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(auto-fill, minmax(${gridZoom}px, 1fr))`,
                  gap: "12px",
                }}
              >
                {selectedSong.slides.map((slide, idx) => {
                  const isLive = liveSongId === selectedSong.id && liveSlideId === slide.id;
                  const isSelected = effectiveSelectedSlideIds.includes(slide.id);
                  const chorus = isChorusTag(slide.group);
                  const payload = buildSlidePayload(selectedSong, slide);
                  const cardH = Math.round(gridZoom * (dimensions.height / dimensions.width));

                  return (
                    <div
                      key={slide.id}
                      className="song-slide-card"
                      tabIndex={0}
                      onClick={(e) => {
                        e.currentTarget.focus();
                        pushSlideLive(selectedSong, slide);
                      }}
                      style={{
                        cursor: "pointer",
                        borderRadius: "8px",
                        overflow: "hidden",
                        outline: "none",
                        border: `2px solid ${
                          isLive
                            ? accent
                            : isSelected && isMultiSelected
                              ? accent
                              : chorus
                                ? chorusColor
                                : isSelected
                                  ? isDark
                                    ? "#777"
                                    : "#666"
                                  : border
                        }`,
                        background: cardBg,
                        boxShadow: isLive
                          ? `0 0 14px ${isDark ? "rgba(0,255,153,0.38)" : "rgba(0,51,153,0.32)"}`
                          : "0 2px 6px rgba(0,0,0,0.08)",
                      }}
                    >
                      <div
                        style={{
                          padding: "4px 8px",
                          fontSize: "11px",
                          fontWeight: 600,
                          background: isLive
                            ? isDark
                              ? "rgba(0,255,153,0.16)"
                              : "rgba(0,51,153,0.12)"
                            : chorus
                              ? chorusBg
                              : isDark
                                ? "#151515"
                                : "#f0f2f5",
                          color: isLive ? accent : chorus ? chorusColor : "inherit",
                          borderBottom: `1px solid ${border}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "6px",
                        }}
                      >
                        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {idx + 1}
                          {slide.group && !(slide.isInheritedTag && chorus) ? `. ${slide.group}` : ""}
                        </span>
                        <div style={{ display: "flex", alignItems: "center", gap: "2px", flexShrink: 0 }}>
                          {isReorderMode && (
                            <>
                              <button type="button" title="Move Up" onClick={(e) => handleMoveSlide(idx, -1, e)} style={btnStyle(false, { padding: "1px 4px", fontSize: "10px" })}>↑</button>
                              <button type="button" title="Move Down" onClick={(e) => handleMoveSlide(idx, 1, e)} style={btnStyle(false, { padding: "1px 4px", fontSize: "10px" })}>↓</button>
                              <button type="button" title="Duplicate" onClick={(e) => handleDuplicateSlide(slide, idx, e)} style={btnStyle(false, { padding: "1px 4px", fontSize: "10px" })}>⧉</button>
                            </>
                          )}
                          <button
                            type="button"
                            title="Remove this slide"
                            onClick={(e) => handleDeleteSlide(slide.id, e)}
                            style={{
                              cursor: "pointer",
                              background: "transparent",
                              border: "none",
                              color: isDark ? "#aaa" : "#666",
                              fontSize: "14px",
                              lineHeight: 1,
                              padding: "0 3px",
                            }}
                          >
                            ×
                          </button>
                        </div>
                      </div>

                      <div
                        style={{
                          width: "100%",
                          height: `${Math.max(100, Math.min(280, cardH))}px`,
                          position: "relative",
                          background: "#000",
                        }}
                      >
                        <SlideRenderer data={payload} mode="preview" dimensions={dimensions} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Bottom bar with Zoom − / + buttons (no slider) */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                padding: "6px 14px",
                borderTop: `1px solid ${border}`,
                background: surface,
                fontSize: "11px",
                color: mutedText,
              }}
            >
              <span>
                {liveSong
                  ? `Arrow keys navigate "${liveSong.name}" in background · Esc blanks screen`
                  : "Arrow ↑/↓ browse songs · Click slide to present · Esc blanks screen"}
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                <span style={{ fontWeight: 600 }}>Zoom</span>
                <button
                  type="button"
                  title="Zoom out slides"
                  onClick={() => setGridZoom((z) => Math.max(140, z - 25))}
                  style={btnStyle(false, { padding: "2px 8px", fontSize: "13px", fontWeight: 700 })}
                >
                  −
                </button>
                <span style={{ minWidth: "38px", textAlign: "center", fontWeight: 600, color: "inherit" }}>
                  {Math.round((gridZoom / 230) * 100)}%
                </span>
                <button
                  type="button"
                  title="Zoom in slides"
                  onClick={() => setGridZoom((z) => Math.min(420, z + 25))}
                  style={btnStyle(false, { padding: "2px 8px", fontSize: "13px", fontWeight: 700 })}
                >
                  +
                </button>
              </div>
            </div>
          </div>
        ) : centerView === "slides" && outputMode === "lt" ? (
          /* TAB 2B: SLIDES → LOWER-THIRD (2-Line Slide Editor — independent vertical thumbnails + live bar canvas) */
          <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
            <div
              style={{
                width: "212px",
                flexShrink: 0,
                borderRight: `1px solid ${border}`,
                background: surface,
                display: "flex",
                flexDirection: "column",
                padding: "8px",
                gap: "6px",
                overflow: "hidden",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: mutedText, textTransform: "uppercase" }}>
                  LT Slides ({selectedLtSlides.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const newLt = { id: `lt_${Date.now()}`, group: "", text: "" };
                    updateLtSlides(selectedSong.id, [...selectedLtSlides, newLt]);
                    setSelectedLtSlideId(newLt.id);
                  }}
                  style={btnStyle(true, { padding: "3px 8px", fontSize: "10px" })}
                >
                  + Slide
                </button>
              </div>
              <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px", paddingRight: "2px" }}>
                {selectedLtSlides.map((lt, idx) => {
                  const isSel = selectedLtSlide?.id === lt.id;
                  const chorus = isChorusTag(lt.group);
                  const thumbPayload = buildLtSlidePayload(selectedSong, lt);
                  return (
                    <div
                      key={lt.id}
                      className="song-slide-card"
                      onClick={() => setSelectedLtSlideId(lt.id)}
                      style={{
                        cursor: "pointer",
                        borderRadius: "6px",
                        overflow: "hidden",
                        border: `2px solid ${isSel ? accent : chorus ? chorusColor : border}`,
                        background: cardBg,
                        flexShrink: 0,
                      }}
                    >
                      <div
                        style={{
                          padding: "3px 6px",
                          fontSize: "10px",
                          fontWeight: 700,
                          background: isSel ? (isDark ? "rgba(0,255,153,0.14)" : "rgba(0,51,153,0.10)") : chorus ? chorusBg : (isDark ? "#151515" : "#f0f2f5"),
                          color: chorus ? chorusColor : isSel ? accent : "inherit",
                          borderBottom: `1px solid ${border}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <span>LT {idx + 1}{lt.group && !(lt.isInheritedTag && chorus) ? `. ${lt.group}` : ""}</span>
                        <div style={{ display: "flex", alignItems: "center", gap: "1px" }}>
                          <button type="button" title="Move Up" onClick={(e) => {
                            e.stopPropagation();
                            if (idx <= 0) return;
                            const next = [...selectedLtSlides];
                            [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                            updateLtSlides(selectedSong.id, next);
                          }} style={{ cursor: "pointer", background: "transparent", border: "none", color: mutedText, fontSize: "10px", padding: "0 2px" }}>↑</button>
                          <button type="button" title="Move Down" onClick={(e) => {
                            e.stopPropagation();
                            if (idx >= selectedLtSlides.length - 1) return;
                            const next = [...selectedLtSlides];
                            [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                            updateLtSlides(selectedSong.id, next);
                          }} style={{ cursor: "pointer", background: "transparent", border: "none", color: mutedText, fontSize: "10px", padding: "0 2px" }}>↓</button>
                          <button type="button" title="Remove LT slide" onClick={(e) => {
                            e.stopPropagation();
                            if (selectedLtSlides.length <= 1) return;
                            updateLtSlides(selectedSong.id, selectedLtSlides.filter((x) => x.id !== lt.id));
                          }} style={{ cursor: "pointer", background: "transparent", border: "none", color: "#ff6b6b", fontSize: "13px", lineHeight: 1, padding: "0 2px" }}>×</button>
                        </div>
                      </div>
                      <div
                        style={{
                          width: "100%",
                          aspectRatio: aspectRatioCss,
                          position: "relative",
                          backgroundImage: "linear-gradient(45deg, #2b2e34 25%, transparent 25%), linear-gradient(-45deg, #2b2e34 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2b2e34 75%), linear-gradient(-45deg, transparent 75%, #2b2e34 75%)",
                          backgroundSize: "12px 12px",
                          backgroundPosition: "0 0, 0 6px, 6px -6px, -6px 0px",
                          backgroundColor: "#1e2024",
                          pointerEvents: "none",
                        }}
                      >
                        <SlideRenderer data={thumbPayload} mode="preview" dimensions={dimensions} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Big editable 2-line LT canvas */}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: "18px",
                gap: "10px",
                background: isDark ? "#0b0b0b" : "#e9ecf1",
                overflow: "hidden",
              }}
            >
              {selectedLtSlide && (() => {
                const ltIdx = selectedLtSlides.findIndex((s) => s.id === selectedLtSlide.id);
                const op = settings?.songLtBgOpacity !== undefined ? Number(settings.songLtBgOpacity) : 0.72;
                const hex = String(settings?.songLtBgColor || "#000000").replace("#", "");
                let barRgba = `rgba(0,0,0,${op})`;
                if (/^[0-9a-fA-F]{6}$/.test(hex)) {
                  barRgba = `rgba(${parseInt(hex.slice(0, 2), 16)},${parseInt(hex.slice(2, 4), 16)},${parseInt(hex.slice(4, 6), 16)},${op})`;
                }
                const ltBgType = settings?.songLtBgType || "transparent";
                const botPad = Number.isFinite(Number(settings?.songLtBottomPad)) ? Number(settings.songLtBottomPad) : 8;
                const barHeight = Number.isFinite(Number(settings?.songLtHeight)) ? Number(settings.songLtHeight) : 11;
                const ltFontVw = effectiveLtFontVw;
                const ltVAlignFlex =
                  activeLtStyle.vAlign === "top"
                    ? "flex-start"
                    : activeLtStyle.vAlign === "bottom"
                      ? "flex-end"
                      : "center";
                const rawLtFam = activeLtStyle.fontFamily || '"NotoSansTamilBlack", "NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif';
                const isLtTamilDefault = /TamilBibleFont|NotoSansTamil/i.test(rawLtFam);
                const resolvedLtFam = isLtTamilDefault
                  ? activeLtStyle.bold === false
                    ? '"NotoSansTamilRegular", "TamilBibleFont", Arial, sans-serif'
                    : '"NotoSansTamilBlack", "NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif'
                  : rawLtFam;
                const resolvedLtColor = activeLtStyle.textColor || "#ffffff";
                return (
                  <>
                    <div style={{ fontSize: "12px", fontWeight: 700, color: isChorusTag(selectedLtSlide.group) ? chorusColor : mutedText }}>
                      Edit 2-line LT directly · LT {ltIdx + 1} · {ltFontVw}vw · Transparent overlay
                    </div>
                    <div
                      ref={editCanvasRef}
                      style={{
                        width: "100%",
                        maxWidth: "780px",
                        maxHeight: "calc(100vh - 230px)",
                        aspectRatio: aspectRatioCss,
                        position: "relative",
                        borderRadius: "8px",
                        overflow: "hidden",
                        border: `2px solid ${isChorusTag(selectedLtSlide.group) ? chorusColor : border}`,
                        backgroundImage: "linear-gradient(45deg, #2b2e34 25%, transparent 25%), linear-gradient(-45deg, #2b2e34 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2b2e34 75%), linear-gradient(-45deg, transparent 75%, #2b2e34 75%)",
                        backgroundSize: "18px 18px",
                        backgroundPosition: "0 0, 0 9px, 9px -9px, -9px 0px",
                        backgroundColor: "#1e2024",
                        boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
                        boxSizing: "border-box",
                      }}
                    >
                      {(() => {
                        const logW = dimensions.width;
                        const logH = dimensions.height;
                        const vwU = logW / 100;
                        const vhU = logH / 100;
                        const s = editCanvasWidth / logW;
                        return (
                          <div
                            style={{
                              position: "absolute",
                              top: 0,
                              left: 0,
                              width: `${logW}px`,
                              height: `${logH}px`,
                              transform: `scale(${s})`,
                              transformOrigin: "top left",
                              display: "flex",
                              flexDirection: "column",
                              justifyContent: "flex-end",
                              paddingBottom: `${botPad * vhU}px`,
                              boxSizing: "border-box",
                            }}
                          >
                            <div
                              style={{
                                position: "relative",
                                width: "100%",
                                height: `${barHeight * vhU}px`,
                                padding: `${0.6 * vhU}px ${5 * vwU}px`,
                                display: "flex",
                                alignItems: ltVAlignFlex,
                                justifyContent: "center",
                                backgroundColor:
                                  ltBgType === "transparent"
                                    ? "transparent"
                                    : ltBgType === "image" && settings?.songLtBgImage
                                      ? "transparent"
                                      : barRgba,
                                backgroundImage: ltBgType === "image" && settings?.songLtBgImage ? `url("${settings.songLtBgImage}")` : "none",
                                backgroundSize: "100% 100%",
                                boxSizing: "border-box",
                                overflow: "hidden",
                              }}
                            >
                              <div
                                style={{
                                  position: "absolute",
                                  inset: `${0.5 * vhU}px ${4 * vwU}px`,
                                  border: "2px dashed rgba(255,255,255,0.3)",
                                  borderRadius: "8px",
                                  pointerEvents: "none",
                                }}
                              />
                              <textarea
                                rows={2}
                                value={selectedLtSlide.text || ""}
                                placeholder={"தமிழ் வரி 1\nதமிழ் வரி 2"}
                                onChange={(e) => {
                                  const updated = { ...selectedLtSlide, text: e.target.value };
                                  const next = selectedLtSlides.map((x) => (x.id === selectedLtSlide.id ? updated : x));
                                  updateLtSlides(selectedSong.id, next, updated);
                                }}
                                style={{
                                  width: "100%",
                                  maxWidth: "92%",
                                  boxSizing: "border-box",
                                  background: "transparent",
                                  border: "none",
                                  padding: 0,
                                  margin: 0,
                                  resize: "none",
                                  outline: "none",
                                  textAlign: activeLtStyle.textAlign || "center",
                                  color: resolvedLtColor,
                                  fontFamily: resolvedLtFam,
                                  fontWeight: activeLtStyle.bold === false ? 400 : 800,
                                  fontStyle: activeLtStyle.italic ? "italic" : "normal",
                                  textDecoration: activeLtStyle.underline ? "underline" : "none",
                                  lineHeight: 1.28,
                                  fontSize: `${ltFontVw * vwU}px`,
                                  wordBreak: "keep-all",
                                  overflowWrap: "anywhere",
                                  textShadow: `0 ${0.25 * vhU}px ${0.9 * vhU}px rgba(0, 0, 0, 0.85)`,
                                  overflow: "hidden",
                                }}
                              />
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        ) : centerView === "slides" ? (
          /* TAB 2: SLIDES (Individual Slide Editor — vertical names column + single full slide; NO live trigger!) */
          <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
            {/* Vertical Slide Thumbnail Previews Column (NO list-only view, NO live trigger!) */}
            <div
              ref={slideAreaRef}
              tabIndex={0}
              style={{
                width: "212px",
                flexShrink: 0,
                borderRight: `1px solid ${border}`,
                background: surface,
                display: "flex",
                flexDirection: "column",
                padding: "8px",
                gap: "6px",
                overflow: "hidden",
                outline: "none",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: mutedText, textTransform: "uppercase" }}>
                  Slides ({selectedSong.slides.length})
                </span>
                <button
                  type="button"
                  onClick={handleAddSlide}
                  style={btnStyle(true, { padding: "3px 8px", fontSize: "10px" })}
                >
                  + Slide
                </button>
              </div>

              <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: "8px", paddingRight: "2px" }}>
                {selectedSong.slides.map((slide, idx) => {
                  const isSelected = effectiveSelectedSlideIds.includes(slide.id);
                  const chorus = isChorusTag(slide.group);
                  const thumbPayload = buildSlidePayload(selectedSong, slide);
                  return (
                    <div
                      key={slide.id}
                      className="song-slide-card"
                      tabIndex={0}
                      onClick={(e) => {
                        e.currentTarget.focus();
                        // Edit-only selection — NEVER triggers presentation!
                        setSelectedSlideId(slide.id);
                        setSelectedSlideIds([slide.id]);
                      }}
                      style={{
                        cursor: "pointer",
                        borderRadius: "6px",
                        overflow: "hidden",
                        border: `2px solid ${
                          isSelected
                            ? accent
                            : chorus
                              ? chorusColor
                              : border
                        }`,
                        background: cardBg,
                        flexShrink: 0,
                        outline: "none",
                        boxShadow: isSelected
                          ? `0 0 8px ${isDark ? "rgba(0,255,153,0.22)" : "rgba(0,51,153,0.18)"}`
                          : "none",
                      }}
                    >
                      <div
                        style={{
                          padding: "3px 6px",
                          fontSize: "10px",
                          fontWeight: 700,
                          background: isSelected
                            ? isDark
                              ? "rgba(0,255,153,0.14)"
                              : "rgba(0,51,153,0.10)"
                            : chorus
                              ? chorusBg
                              : isDark
                                ? "#151515"
                                : "#f0f2f5",
                          color: chorus ? chorusColor : isSelected ? accent : "inherit",
                          borderBottom: `1px solid ${border}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "3px",
                        }}
                      >
                        <span
                          style={{
                            whiteSpace: "nowrap",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {idx + 1}
                          {slide.group && !(slide.isInheritedTag && chorus) ? `. ${slide.group}` : ""}
                        </span>
                        <div style={{ display: "flex", alignItems: "center", gap: "1px", flexShrink: 0 }}>
                          <button type="button" title="Move Up" onClick={(e) => handleMoveSlide(idx, -1, e)} style={{ cursor: "pointer", background: "transparent", border: "none", color: mutedText, fontSize: "10px", padding: "0 2px" }}>↑</button>
                          <button type="button" title="Move Down" onClick={(e) => handleMoveSlide(idx, 1, e)} style={{ cursor: "pointer", background: "transparent", border: "none", color: mutedText, fontSize: "10px", padding: "0 2px" }}>↓</button>
                          <button type="button" title="Duplicate" onClick={(e) => handleDuplicateSlide(slide, idx, e)} style={{ cursor: "pointer", background: "transparent", border: "none", color: mutedText, fontSize: "10px", padding: "0 2px" }}>⧉</button>
                          <button type="button" title="Remove slide" onClick={(e) => handleDeleteSlide(slide.id, e)} style={{ cursor: "pointer", background: "transparent", border: "none", color: "#ff6b6b", fontSize: "13px", lineHeight: 1, padding: "0 2px" }}>×</button>
                        </div>
                      </div>
                      <div
                        style={{
                          width: "100%",
                          aspectRatio: aspectRatioCss,
                          position: "relative",
                          background: "#000",
                          pointerEvents: "none",
                        }}
                      >
                        <SlideRenderer data={thumbPayload} mode="preview" dimensions={dimensions} />
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ fontSize: "10px", color: mutedText, textAlign: "center" }}>
                Click a slide, then <strong>Ctrl+A</strong> for all
              </div>
            </div>

            {/* Single Full Slide Canvas — DIRECT inline text editing (no sidebar text box!) */}
            <div
              style={{
                flex: 1,
                minWidth: 0,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: "18px",
                gap: "10px",
                background: isDark ? "#0b0b0b" : "#e9ecf1",
                overflow: "hidden",
              }}
            >
              {selectedSlide && (() => {
                const rawFam = activeSlideStyle.fontFamily || '"TamilBibleFont", Arial, sans-serif';
                const isTamilDefault = /TamilBibleFont|NotoSansTamil/i.test(rawFam);
                const resolvedEditFam = isTamilDefault
                  ? activeSlideStyle.bold === false
                    ? '"NotoSansTamilRegular", "TamilBibleFont", Arial, sans-serif'
                    : '"NotoSansTamilBlack", "NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif'
                  : rawFam;
                const resolvedColor =
                  activeSlideStyle.textColor ||
                  songBgSettings.presentationTextColor ||
                  (songBgSettings.presentationBgType === "white" ? "#000000" : "#ffffff");
                const vAlignFlex =
                  activeSlideStyle.vAlign === "top"
                    ? "flex-start"
                    : activeSlideStyle.vAlign === "bottom"
                      ? "flex-end"
                      : "center";
                const bgOnlyPayload = {
                  ...selectedSlidePayload,
                  customHtml: "",
                };
                return (
                  <>
                    <div style={{ fontSize: "12px", fontWeight: 700, color: isChorusTag(selectedSlide.group) ? chorusColor : mutedText }}>
                      Click inside slide to edit · Slide {selectedSong.slides.findIndex((s) => s.id === selectedSlide.id) + 1}
                      {selectedSlide.group ? ` · ${selectedSlide.group}` : ""}
                      {selectedSlide.fontSizeVw ? ` · ${selectedSlide.fontSizeVw}vw` : ""}
                    </div>
                    <div
                      ref={editCanvasRef}
                      style={{
                        width: "100%",
                        maxWidth: "780px",
                        maxHeight: "calc(100vh - 190px)",
                        aspectRatio: aspectRatioCss,
                        position: "relative",
                        borderRadius: "8px",
                        overflow: "hidden",
                        border: `2px solid ${isChorusTag(selectedSlide.group) ? chorusColor : border}`,
                        background: "#000",
                        boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
                      }}
                    >
                      <SlideRenderer data={bgOnlyPayload} mode="preview" dimensions={dimensions} />
                      {(() => {
                        const logW = dimensions.width;
                        const logH = dimensions.height;
                        const vwU = logW / 100;
                        const vhU = logH / 100;
                        const s = editCanvasWidth / logW;
                        return (
                          <div
                            style={{
                              position: "absolute",
                              top: 0,
                              left: 0,
                              zIndex: 5,
                              width: `${logW}px`,
                              height: `${logH}px`,
                              transform: `scale(${s})`,
                              transformOrigin: "top left",
                              boxSizing: "border-box",
                              display: "flex",
                              alignItems: vAlignFlex,
                              justifyContent: "center",
                              padding: `${3 * vhU}px ${4 * vwU}px`,
                            }}
                          >
                            {/* Zero-layout-width dashed guide matching TextRenderer's 3%×4% margin */}
                            <div
                              style={{
                                position: "absolute",
                                inset: `${2.5 * vhU}px ${3.5 * vwU}px`,
                                border: `2px dashed ${isDark ? "rgba(255,255,255,0.28)" : "rgba(255,255,255,0.4)"}`,
                                borderRadius: "10px",
                                pointerEvents: "none",
                              }}
                            />
                            <textarea
                              ref={fsTextareaRef}
                              title="Click to edit slide lyrics directly"
                              value={selectedSlide.text || ""}
                              placeholder="Type slide lyrics here..."
                              onChange={(e) => {
                                e.target.style.height = "auto";
                                e.target.style.height = `${e.target.scrollHeight + 4}px`;
                                mutateSong(
                                  selectedSong.id,
                                  (s) => ({
                                    ...s,
                                    slides: s.slides.map((sl) =>
                                      sl.id === selectedSlide.id ? { ...sl, text: e.target.value } : sl
                                    ),
                                  }),
                                  true,
                                  "slide"
                                );
                              }}
                              style={{
                                width: "100%",
                                maxHeight: "100%",
                                minHeight: "1.4em",
                                background: "transparent",
                                border: "none",
                                outline: "none",
                                resize: "none",
                                padding: 0,
                                margin: 0,
                                boxSizing: "border-box",
                                color: resolvedColor,
                                fontFamily: resolvedEditFam,
                                fontWeight: activeSlideStyle.bold === false ? 400 : 700,
                                fontStyle: activeSlideStyle.italic ? "italic" : "normal",
                                textDecoration: activeSlideStyle.underline ? "underline" : "none",
                                textAlign: activeSlideStyle.textAlign || "center",
                                lineHeight: activeSlideStyle.lineHeight || 1.3,
                                fontSize: `${effectiveFontVw * vwU}px`,
                                wordBreak: "keep-all",
                                overflowWrap: "anywhere",
                                cursor: "text",
                                overflowY: "auto",
                                overflowX: "hidden",
                              }}
                            />
                          </div>
                        );
                      })()}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        ) : centerView === "text" && outputMode === "lt" ? (
          /* TAB 3B: TEXT EDIT → LOWER-THIRD (Dedicated Tamil-first 2-Line LT Lyrics Editor) */
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              padding: "14px",
              gap: "8px",
              overflow: "hidden",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", fontSize: "11px", color: mutedText, flexWrap: "wrap" }}>
              <span>
                Dedicated <strong>Lower-Third (2-Line)</strong> lyrics (Tamil-only friendly). Separate blank lines create new 2-line LT bars. Does <strong>not</strong> modify Fullscreen slides.
              </span>
              <span style={{ color: accent, fontWeight: 700 }}>
                {selectedLtSlides.length} LT slide{selectedLtSlides.length === 1 ? "" : "s"} synced
              </span>
            </div>
            <textarea
              value={ltTextDraft}
              onChange={(e) => handleLtTextChange(e.target.value)}
              placeholder={"சந்தோஷமாயிருங்க எப்பொழுதும்\nசந்தோஷமாயிருங்க\n\nஅவர் நல்லவர்\nஅவர் கிருபை என்றும் உள்ளது"}
              spellCheck={false}
              style={{
                flex: 1,
                width: "100%",
                boxSizing: "border-box",
                resize: "none",
                padding: "14px 16px",
                borderRadius: "8px",
                border: `1px solid ${border}`,
                background: cardBg,
                color: "inherit",
                fontSize: "15px",
                fontFamily: '"NotoSansTamilRegular", "TamilBibleFont", Consolas, monospace',
                lineHeight: 1.65,
                outline: "none",
              }}
            />
          </div>
        ) : (
          /* TAB 3A: TEXT EDIT → FULLSCREEN (Full-page lyrics & slide breaks editor) */
          <div
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              padding: "14px",
              gap: "8px",
              overflow: "hidden",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", fontSize: "11px", color: mutedText, flexWrap: "wrap" }}>
              <span>
                Write manual tags like <code>[Chorus]</code> or <code>[Verse 1]</code>. Empty blank lines create new slides. Synced live with Slides &amp; Presentation.
              </span>
              <span style={{ color: accent, fontWeight: 700 }}>
                {selectedSong.slides.length} slide{selectedSong.slides.length === 1 ? "" : "s"} synced
              </span>
            </div>
            <textarea
              value={fullTextDraft}
              onChange={(e) => handleFullTextChange(e.target.value)}
              placeholder={"[Verse 1]\nFirst line\nSecond line\n\n[Chorus]\nChorus line"}
              spellCheck={false}
              style={{
                flex: 1,
                width: "100%",
                boxSizing: "border-box",
                resize: "none",
                padding: "14px 16px",
                borderRadius: "8px",
                border: `1px solid ${border}`,
                background: cardBg,
                color: "inherit",
                fontSize: "14px",
                fontFamily: "Consolas, 'Courier New', monospace",
                lineHeight: 1.6,
                outline: "none",
              }}
            />
          </div>
        )}
      </div>

      {/* ── RESIZABLE SPLITTER HANDLE ── */}
      {showRightPanel && (
        <div
          title="Drag to resize side panel"
          onMouseDown={() => setIsResizingRight(true)}
          style={{
            width: "5px",
            flexShrink: 0,
            cursor: "col-resize",
            background: isResizingRight ? accent : border,
            transition: isResizingRight ? "none" : "background 0.15s",
          }}
        />
      )}

      {/* ── RIGHT PANEL (Resizable, NO awkward bottom scroll):
          • Presentation tab: Live Output Preview + Prev/Next + Add/Reorder
          • Slides tab: Edit Controls + Font Size (no arrows) + Synced Slide Text
          • Text Edit tab (only shown when a song is live): Live Output Monitor + Prev/Next ── */}
      {showRightPanel && (
        <div
          style={{
            width: `${rightPanelWidth}px`,
            flexShrink: 0,
            background: surface,
            display: "flex",
            flexDirection: "column",
            padding: "10px",
            gap: "9px",
            boxSizing: "border-box",
            overflow: "hidden",
          }}
        >
          {/* Live Output Preview (shown in Presentation, Slides & Text Edit tabs!) */}
          {(
            <>
              <div style={{ fontSize: "12px", fontWeight: 700, color: accent, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {outputMode === "lt"
                    ? (liveLtSong ? `LT LIVE · ${liveLtSong.name}` : "LT PREVIEW")
                    : (liveSong ? `OUTPUT · ${liveSong.name}` : "PREVIEW")}
                </span>
                <span style={{ fontSize: "10px", color: mutedText, fontWeight: 500, flexShrink: 0 }}>
                  {dimensions.width}×{dimensions.height}
                </span>
              </div>

              <div
                style={{
                  width: "100%",
                  aspectRatio: aspectRatioCss,
                  maxHeight: centerView === "slides" ? "165px" : "360px",
                  position: "relative",
                  borderRadius: "6px",
                  overflow: "hidden",
                  border: `1px solid ${(outputMode === "lt" ? liveLtSong : liveSong) ? accent : border}`,
                  backgroundColor: outputMode === "lt" ? "#1e2024" : "#000",
                  backgroundImage:
                    outputMode === "lt"
                      ? "linear-gradient(45deg, #2b2e34 25%, transparent 25%), linear-gradient(-45deg, #2b2e34 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2b2e34 75%), linear-gradient(-45deg, transparent 75%, #2b2e34 75%)"
                      : "none",
                  backgroundSize: "14px 14px",
                  backgroundPosition: "0 0, 0 7px, 7px -7px, -7px 0px",
                  flexShrink: 0,
                }}
              >
                <SlideRenderer data={livePreviewPayload} mode="preview" dimensions={dimensions} />
              </div>

              {/* Pleasant rounded Prev / Next pill buttons */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "8px",
                  flexShrink: 0,
                }}
              >
                <button
                  type="button"
                  title="Previous Slide"
                  onClick={() => (outputMode === "lt" ? navigateLiveLtSlide(-1) : navigateLiveSlide(-1))}
                  style={{
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    padding: "8px 10px",
                    borderRadius: "9px",
                    border: `1px solid ${border}`,
                    background: isDark ? "linear-gradient(180deg,#23262a,#191b1e)" : "linear-gradient(180deg,#ffffff,#f1f3f6)",
                    color: "inherit",
                    fontSize: "12px",
                    fontWeight: 700,
                    boxShadow: "0 2px 6px rgba(0,0,0,0.16)",
                    transition: "transform 0.12s, border-color 0.15s",
                  }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  title="Next Slide"
                  onClick={() => (outputMode === "lt" ? navigateLiveLtSlide(1) : navigateLiveSlide(1))}
                  style={{
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "6px",
                    padding: "8px 10px",
                    borderRadius: "9px",
                    border: `1px solid ${liveSong ? accent : border}`,
                    background: isDark ? "linear-gradient(180deg,#23262a,#191b1e)" : "linear-gradient(180deg,#ffffff,#f1f3f6)",
                    color: liveSong ? accent : "inherit",
                    fontSize: "12px",
                    fontWeight: 700,
                    boxShadow: "0 2px 6px rgba(0,0,0,0.16)",
                    transition: "transform 0.12s, border-color 0.15s",
                  }}
                >
                  <span>Next</span>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
                </button>
              </div>

              {centerView === "presentation" && selectedSong && (
                <div style={{ display: "grid", gridTemplateColumns: outputMode === "lt" ? "1fr" : "1fr 1fr", gap: "6px", paddingTop: "4px", borderTop: `1px solid ${border}` }}>
                  <button
                    type="button"
                    title={outputMode === "lt" ? "Add new 2-line LT slide" : "Add new slide"}
                    onClick={() => {
                      if (outputMode === "lt") {
                        const newLt = { id: `lt_${Date.now()}`, group: "", text: "" };
                        updateLtSlides(selectedSong.id, [...selectedLtSlides, newLt]);
                        setSelectedLtSlideId(newLt.id);
                      } else {
                        handleAddSlide();
                      }
                    }}
                    style={btnStyle(false, { padding: "6px 8px", borderRadius: "8px" })}
                  >
                    {outputMode === "lt" ? "+ Add LT Slide" : "+ Add Slide"}
                  </button>
                  {outputMode !== "lt" && (
                  <button
                    type="button"
                    title="Toggle reorder slide buttons"
                    onClick={() => setIsReorderMode((v) => !v)}
                    style={btnStyle(isReorderMode, { padding: "6px 8px", borderRadius: "8px" })}
                  >
                    {isReorderMode ? "✓ Done Reorder" : "⇅ Reorder"}
                  </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* Slide Edit Controls for LT (2-Line) — FULL parity with Fullscreen projector controls */}
          {centerView === "slides" && outputMode === "lt" && selectedSong && selectedLtSlide && (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", flex: 1, minHeight: 0, overflow: "hidden" }}>
              <div
                style={{
                  padding: "9px",
                  borderRadius: "8px",
                  background: cardBg,
                  border: `1px solid ${border}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: "7px",
                  flexShrink: 0,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                  <span style={{ fontSize: "10px", fontWeight: 700, textTransform: "uppercase", opacity: 0.75 }}>
                    Font Size ({ltFontScope === "song" ? "All LT Bars" : "This Bar"})
                  </span>
                  <div style={{ display: "flex", gap: "3px" }}>
                    <button
                      type="button"
                      onClick={() => setLtFontScope("slide")}
                      style={btnStyle(ltFontScope === "slide", { padding: "2px 6px", fontSize: "10px" })}
                    >
                      This Bar
                    </button>
                    <button
                      type="button"
                      onClick={() => setLtFontScope("song")}
                      style={btnStyle(ltFontScope === "song", { padding: "2px 6px", fontSize: "10px" })}
                    >
                      All LT
                    </button>
                  </div>
                </div>

                {/* Segmented Font Size stepper (default 3.2vw, freely adjustable) */}
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "stretch",
                      borderRadius: "9px",
                      overflow: "hidden",
                      border: `1px solid ${border}`,
                      background: surface,
                    }}
                  >
                    <button
                      type="button"
                      title="Decrease font size"
                      onClick={() => stepLtFontSize(-0.2)}
                      style={{
                        cursor: "pointer",
                        width: "36px",
                        border: "none",
                        borderRight: `1px solid ${border}`,
                        background: isDark ? "#222529" : "#f0f2f5",
                        color: "inherit",
                        fontSize: "16px",
                        fontWeight: 700,
                      }}
                    >
                      −
                    </button>
                    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: "2px", padding: "0 6px" }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        title="LT font size (vw)"
                        value={ltFontSizeDraft}
                        onChange={(e) => setLtFontSizeDraft(e.target.value)}
                        onBlur={commitLtFontSizeDraft}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            commitLtFontSizeDraft();
                            e.currentTarget.blur();
                          }
                        }}
                        style={{
                          width: "40px",
                          border: "none",
                          background: "transparent",
                          color: accent,
                          fontSize: "13px",
                          fontWeight: 700,
                          textAlign: "right",
                          outline: "none",
                        }}
                      />
                      <span style={{ fontSize: "10px", color: mutedText, fontWeight: 600 }}>vw</span>
                    </div>
                    <button
                      type="button"
                      title="Increase font size"
                      onClick={() => stepLtFontSize(0.2)}
                      style={{
                        cursor: "pointer",
                        width: "36px",
                        border: "none",
                        borderLeft: `1px solid ${border}`,
                        background: isDark ? "#222529" : "#f0f2f5",
                        color: "inherit",
                        fontSize: "16px",
                        fontWeight: 700,
                      }}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    title={`Reset to default ${DEFAULT_LT_FONT_VW}vw`}
                    onClick={() => setLtFontSizeValue(null)}
                    style={btnStyle(effectiveLtFontVw === DEFAULT_LT_FONT_VW, { padding: "7px 10px", borderRadius: "9px", fontSize: "11px", fontWeight: 700 })}
                  >
                    Auto
                  </button>
                </div>

                <select
                  value={activeLtStyle.fontFamily}
                  onChange={(e) => applyLtStylePatch({ fontFamily: e.target.value })}
                  style={{
                    width: "100%",
                    padding: "4px 6px",
                    borderRadius: "5px",
                    border: `1px solid ${border}`,
                    background: surface,
                    color: "inherit",
                    fontSize: "11px",
                  }}
                >
                  {FONT_FAMILY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <div style={{ display: "flex", gap: "4px", alignItems: "center", flexWrap: "wrap" }}>
                  <button type="button" title="Bold" onClick={() => toggleLtBoolStyle("bold")} style={btnStyle(activeLtStyle.bold, { fontWeight: 900, minWidth: "26px" })}>B</button>
                  <button type="button" title="Italic" onClick={() => toggleLtBoolStyle("italic")} style={btnStyle(activeLtStyle.italic, { fontStyle: "italic", minWidth: "26px" })}>I</button>
                  <button type="button" title="Underline" onClick={() => toggleLtBoolStyle("underline")} style={btnStyle(activeLtStyle.underline, { textDecoration: "underline", minWidth: "26px" })}>U</button>
                  <div style={{ width: "1px", height: "16px", background: border }} />
                  {["left", "center", "right", "justify"].map((al) => (
                    <button
                      key={al}
                      type="button"
                      title={`Align ${al}`}
                      onClick={() => applyLtStylePatch({ textAlign: al })}
                      style={btnStyle(activeLtStyle.textAlign === al, { padding: "4px 6px", display: "flex", alignItems: "center", justifyContent: "center" })}
                    >
                      <AlignIcon type={al} />
                    </button>
                  ))}
                  <div style={{ width: "1px", height: "16px", background: border }} />
                  {[
                    { id: "top", label: "Top" },
                    { id: "center", label: "Middle" },
                    { id: "bottom", label: "Bottom" },
                  ].map((va) => (
                    <button
                      key={va.id}
                      type="button"
                      title={`Vertical align: ${va.label}`}
                      onClick={() => applyLtStylePatch({ vAlign: va.id })}
                      style={btnStyle((activeLtStyle.vAlign || "center") === va.id, { padding: "4px 6px", display: "flex", alignItems: "center", justifyContent: "center" })}
                    >
                      <VAlignIcon type={va.id} />
                    </button>
                  ))}
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", paddingTop: "4px", borderTop: `1px solid ${border}` }}>
                  <span style={{ fontSize: "11px", fontWeight: 600, opacity: 0.85 }}>Text Color</span>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ fontSize: "10px", fontFamily: "Consolas, monospace", color: mutedText }}>
                      {(activeLtStyle.textColor || "#ffffff").toUpperCase()}
                    </span>
                    <input
                      type="color"
                      title="Pick LT text color"
                      value={/^#[0-9a-fA-F]{6}$/.test(activeLtStyle.textColor || "") ? activeLtStyle.textColor : "#ffffff"}
                      onChange={(e) => applyLtStylePatch({ textColor: e.target.value })}
                      style={{
                        width: "28px",
                        height: "24px",
                        padding: 0,
                        border: `1px solid ${border}`,
                        borderRadius: "5px",
                        cursor: "pointer",
                        background: "transparent",
                      }}
                    />
                  </div>
                </div>
              </div>
              <div style={{ fontSize: "11px", color: mutedText, textAlign: "center", padding: "5px 8px", borderRadius: "6px", border: `1px dashed ${border}` }}>
                Edit 2-line lyrics directly inside the LT bar canvas.
              </div>
            </div>
          )}

          {/* Slide Edit Controls (ONLY inside the Slides → Fullscreen tab) */}
          {centerView === "slides" && outputMode === "fullscreen" && selectedSong && selectedSlide && (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", flex: 1, minHeight: 0, overflow: "hidden" }}>
              <div
                style={{
                  padding: "9px",
                  borderRadius: "8px",
                  background: cardBg,
                  border: `1px solid ${border}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: "7px",
                  flexShrink: 0,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "4px" }}>
                  <span style={{ fontSize: "10px", fontWeight: 700, textTransform: "uppercase", opacity: 0.75 }}>
                    Font Size ({scopeLabel})
                  </span>
                  {!isMultiSelected && (
                    <div style={{ display: "flex", gap: "3px" }}>
                      <button
                        type="button"
                        onClick={() => setFontScope("slide")}
                        style={btnStyle(fontScope === "slide", { padding: "2px 6px", fontSize: "10px" })}
                      >
                        This Slide
                      </button>
                      <button
                        type="button"
                        onClick={() => setFontScope("song")}
                        style={btnStyle(fontScope === "song", { padding: "2px 6px", fontSize: "10px" })}
                      >
                        All Slides
                      </button>
                    </div>
                  )}
                </div>

                {/* Pleasant segmented Font Size stepper (no arrows, no flicker) */}
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "stretch",
                      borderRadius: "9px",
                      overflow: "hidden",
                      border: `1px solid ${border}`,
                      background: surface,
                    }}
                  >
                    <button
                      type="button"
                      title="Decrease font size"
                      onClick={() => stepFontSize(-1)}
                      style={{
                        cursor: "pointer",
                        width: "36px",
                        border: "none",
                        borderRight: `1px solid ${border}`,
                        background: isDark ? "#222529" : "#f0f2f5",
                        color: "inherit",
                        fontSize: "16px",
                        fontWeight: 700,
                      }}
                    >
                      −
                    </button>
                    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: "2px", padding: "0 6px" }}>
                      <input
                        type="text"
                        inputMode="decimal"
                        title="Font size (vw)"
                        value={fontSizeDraft}
                        onChange={(e) => setFontSizeDraft(e.target.value)}
                        onBlur={commitFontSizeDraft}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            commitFontSizeDraft();
                            e.currentTarget.blur();
                          }
                        }}
                        style={{
                          width: "40px",
                          border: "none",
                          background: "transparent",
                          color: accent,
                          fontSize: "13px",
                          fontWeight: 700,
                          textAlign: "right",
                          outline: "none",
                        }}
                      />
                      <span style={{ fontSize: "10px", color: mutedText, fontWeight: 600 }}>vw</span>
                    </div>
                    <button
                      type="button"
                      title="Increase font size"
                      onClick={() => stepFontSize(1)}
                      style={{
                        cursor: "pointer",
                        width: "36px",
                        border: "none",
                        borderLeft: `1px solid ${border}`,
                        background: isDark ? "#222529" : "#f0f2f5",
                        color: "inherit",
                        fontSize: "16px",
                        fontWeight: 700,
                      }}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    title={hasPerSlideFont ? "Reset to auto line-count fit" : "Auto fit by line count"}
                    onClick={() => setFontSizeValue(null)}
                    style={btnStyle(!hasPerSlideFont, { padding: "7px 10px", borderRadius: "9px", fontSize: "11px", fontWeight: 700 })}
                  >
                    Auto
                  </button>
                </div>

                <select
                  value={activeSlideStyle.fontFamily}
                  onChange={(e) => applyStylePatch({ fontFamily: e.target.value })}
                  style={{
                    width: "100%",
                    padding: "4px 6px",
                    borderRadius: "5px",
                    border: `1px solid ${border}`,
                    background: surface,
                    color: "inherit",
                    fontSize: "11px",
                  }}
                >
                  {FONT_FAMILY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                <div style={{ display: "flex", gap: "4px", alignItems: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    title={isMultiSelected ? "Toggle Bold on all selected slides" : "Bold"}
                    onClick={() => toggleBoolStyle("bold")}
                    style={btnStyle(activeSlideStyle.bold, { fontWeight: 900, minWidth: "26px" })}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    title={isMultiSelected ? "Toggle Italic on all selected slides" : "Italic"}
                    onClick={() => toggleBoolStyle("italic")}
                    style={btnStyle(activeSlideStyle.italic, { fontStyle: "italic", minWidth: "26px" })}
                  >
                    I
                  </button>
                  <button
                    type="button"
                    title={isMultiSelected ? "Toggle Underline on all selected slides" : "Underline"}
                    onClick={() => toggleBoolStyle("underline")}
                    style={btnStyle(activeSlideStyle.underline, { textDecoration: "underline", minWidth: "26px" })}
                  >
                    U
                  </button>
                  <div style={{ width: "1px", height: "16px", background: border }} />
                  {["left", "center", "right", "justify"].map((al) => (
                    <button
                      key={al}
                      type="button"
                      title={`Align ${al}`}
                      onClick={() => applyStylePatch({ textAlign: al })}
                      style={btnStyle(activeSlideStyle.textAlign === al, { padding: "4px 6px", display: "flex", alignItems: "center", justifyContent: "center" })}
                    >
                      <AlignIcon type={al} />
                    </button>
                  ))}
                  <div style={{ width: "1px", height: "16px", background: border }} />
                  {[
                    { id: "top", label: "Top" },
                    { id: "center", label: "Middle" },
                    { id: "bottom", label: "Bottom" },
                  ].map((va) => (
                    <button
                      key={va.id}
                      type="button"
                      title={`Vertical align: ${va.label}`}
                      onClick={() => applyStylePatch({ vAlign: va.id })}
                      style={btnStyle((activeSlideStyle.vAlign || "center") === va.id, { padding: "4px 6px", display: "flex", alignItems: "center", justifyContent: "center" })}
                    >
                      <VAlignIcon type={va.id} />
                    </button>
                  ))}
                </div>
                {/* Explicit Text Color row (Line Height removed per user request) */}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", paddingTop: "4px", borderTop: `1px solid ${border}` }}>
                  <span style={{ fontSize: "11px", fontWeight: 600, opacity: 0.85 }}>Text Color</span>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ fontSize: "10px", fontFamily: "Consolas, monospace", color: mutedText }}>
                      {(activeSlideStyle.textColor || songBgSettings.presentationTextColor || "#ffffff").toUpperCase()}
                    </span>
                    <input
                      type="color"
                      title="Pick slide text color"
                      value={
                        /^#[0-9a-fA-F]{6}$/.test(activeSlideStyle.textColor || "")
                          ? activeSlideStyle.textColor
                          : songBgSettings.presentationBgType === "white"
                            ? "#000000"
                            : "#ffffff"
                      }
                      onChange={(e) => applyStylePatch({ textColor: e.target.value })}
                      style={{
                        width: "28px",
                        height: "24px",
                        padding: 0,
                        border: `1px solid ${border}`,
                        borderRadius: "5px",
                        cursor: "pointer",
                        background: "transparent",
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Edit text directly on the slide canvas in Slides tab (no duplicate textarea in sidebar) */}
              <div style={{ fontSize: "11px", color: mutedText, textAlign: "center", padding: "5px 8px", borderRadius: "6px", border: `1px dashed ${border}` }}>
                Edit lyrics directly inside the slide canvas.
              </div>

              {liveSong && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", paddingTop: "4px", borderTop: `1px solid ${border}`, flexShrink: 0 }}>
                  <button
                    type="button"
                    title={`Previous slide of "${liveSong.name}"`}
                    onClick={() => (outputMode === "lt" ? navigateLiveLtSlide(-1) : navigateLiveSlide(-1))}
                    style={btnStyle(false, { padding: "5px 6px", fontSize: "10px" })}
                  >
                    ◀ Live Prev
                  </button>
                  <button
                    type="button"
                    title={`Next slide of "${liveSong.name}"`}
                    onClick={() => (outputMode === "lt" ? navigateLiveLtSlide(1) : navigateLiveSlide(1))}
                    style={btnStyle(false, { padding: "5px 6px", fontSize: "10px" })}
                  >
                    Live Next ▶
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── FREESHOW-STYLE NEW SONG MODAL (blank lines auto-create new slides) ── */}
      {showNewSongModal && (
        <div
          onClick={() => setShowNewSongModal(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.65)",
            zIndex: 10000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "16px",
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateSongConfirm}
            style={{
              width: "min(560px, 100%)",
              background: isDark ? "#181818" : "#ffffff",
              border: `1px solid ${border}`,
              borderRadius: "12px",
              padding: "18px 20px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              boxShadow: "0 16px 40px rgba(0,0,0,0.45)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: "17px", color: accent }}>New Song</h3>
              <button
                type="button"
                onClick={() => setShowNewSongModal(false)}
                style={{ background: "transparent", border: "none", color: "inherit", fontSize: "20px", cursor: "pointer" }}
              >
                ×
              </button>
            </div>

            <div>
              <label style={{ display: "block", fontSize: "12px", fontWeight: 600, marginBottom: "5px" }}>
                Name (File Name)
              </label>
              <input
                autoFocus
                type="text"
                placeholder="e.g. Amazing Grace"
                value={newSongName}
                onChange={(e) => setNewSongName(e.target.value)}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  padding: "8px 10px",
                  borderRadius: "6px",
                  border: `1px solid ${border}`,
                  background: surface,
                  color: "inherit",
                  fontSize: "14px",
                }}
              />
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "5px" }}>
                <label style={{ fontSize: "12px", fontWeight: 600 }}>
                  Lyrics (Empty line = new slide)
                </label>
                <span style={{ fontSize: "11px", color: accent, fontWeight: 700 }}>
                  {previewModalCount} slide{previewModalCount === 1 ? "" : "s"} detected
                </span>
              </div>
              <textarea
                rows={10}
                placeholder={"[Verse 1]\nAmazing grace how sweet the sound\nThat saved a wretch like me\n\n[Chorus]\nI once was lost, but now am found\nWas blind, but now I see"}
                value={newSongLyrics}
                onChange={(e) => setNewSongLyrics(e.target.value)}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  resize: "vertical",
                  padding: "10px",
                  borderRadius: "6px",
                  border: `1px solid ${border}`,
                  background: surface,
                  color: "inherit",
                  fontSize: "13px",
                  fontFamily: "inherit",
                  lineHeight: 1.5,
                }}
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "8px" }}>
              <button
                type="button"
                onClick={() => setShowNewSongModal(false)}
                style={btnStyle(false, { padding: "7px 14px", fontSize: "12px" })}
              >
                Cancel
              </button>
              <button
                type="submit"
                style={{
                  cursor: "pointer",
                  padding: "7px 16px",
                  borderRadius: "6px",
                  border: "none",
                  background: accent,
                  color: isDark ? "#000" : "#fff",
                  fontWeight: 700,
                  fontSize: "12px",
                }}
              >
                Create Song
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
});

Songs.displayName = "Songs";

export default Songs;
