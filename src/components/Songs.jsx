import React, {
  useState,
  useEffect,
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
import { FONT_FAMILY_OPTIONS } from "./presentation/slideDefaults";
import SlideRenderer from "./presentation/SlideRenderer";

const SUPPORTED_FILE_RE = /\.(show|json|freeshow|txt|text)$/i;
const FIRESTORE_BATCH_LIMIT = 400;
const RIGHT_PANEL_STORAGE_KEY = "songs_right_panel_width_v1";
const TRANSITION_STORAGE_KEY = "songs_transition_v1";

const SONG_TRANSITION_OPTIONS = [
  { value: "none", label: "None (Instant)" },
  { value: "fade", label: "Fade" },
  { value: "slide-left", label: "Slide Left" },
  { value: "slide-right", label: "Slide Right" },
  { value: "slide-up", label: "Slide Up" },
  { value: "zoom", label: "Zoom" },
];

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

function computeAutoFontVw(text) {
  const s = String(text || "");
  const lineCount = s.split("\n").length;
  const len = s.length;
  if (len < 70 && lineCount <= 2) return 6.8;
  if (len > 220 || lineCount >= 6) return 3.8;
  if (len > 130 || lineCount >= 4) return 4.6;
  return 5.5;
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
    textAlign: ["left", "center", "right"].includes(s.textAlign) ? s.textAlign : "center",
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
    textAlign: ["left", "center", "right"].includes(ov.textAlign) ? ov.textAlign : base.textAlign,
    lineHeight:
      Number.isFinite(Number(ov.lineHeight)) && Number(ov.lineHeight) > 0
        ? Number(ov.lineHeight)
        : base.lineHeight,
    textColor: ov.textColor !== undefined ? ov.textColor : base.textColor,
  };
}

function resolveSlideFontVw(song, slide) {
  if (slide && Number.isFinite(Number(slide.fontSizeVw)) && Number(slide.fontSizeVw) > 0) {
    return Number(slide.fontSizeVw);
  }
  const songStyle = normalizeSongStyle(song?.style);
  if (songStyle.fontSizeVw) return songStyle.fontSizeVw;
  return computeAutoFontVw(slide?.text || "");
}

function sanitizeForFirestore(value) {
  if (value === undefined) return null;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(sanitizeForFirestore);
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) out[k] = sanitizeForFirestore(v);
  }
  return out;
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

const Songs = forwardRef(({
  theme,
  settings,
  user,
  sendToPresentation,
  openBlankPresentation,
}, ref) => {
  const storageKey = getSongsStorageKey(user);
  const [songs, setSongs] = useState(() => loadMemory(storageKey, []));
  const [selectedSongId, setSelectedSongId] = useState(null);
  const [selectedSlideId, setSelectedSlideId] = useState(null);
  const [selectedSlideIds, setSelectedSlideIds] = useState([]);
  const [liveSongId, setLiveSongId] = useState(null);
  const [liveSlideId, setLiveSlideId] = useState(null);
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("name-asc"); // name-asc | name-desc | updated
  const [gridZoom, setGridZoom] = useState(230); // controlled via − / + buttons
  const [centerView, setCenterView] = useState("presentation"); // "presentation" | "slides" | "text"
  const [isReorderMode, setIsReorderMode] = useState(false);
  const [fontScope, setFontScope] = useState("slide"); // "slide" | "song"
  const [fullTextDraft, setFullTextDraft] = useState("");
  const [fontSizeDraft, setFontSizeDraft] = useState("");
  const [cloudState, setCloudState] = useState(user ? "syncing" : "local");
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
  const songsRef = useRef(songs);
  const pendingCloudMapRef = useRef(new Map());
  const pendingCloudTimerRef = useRef(null);
  const hasLoadedServerRef = useRef(false);
  const lastTextSourceRef = useRef("external");

  songsRef.current = songs;

  const isDark = theme === "dark";
  const accent = isDark ? "#00ff99" : "#003399";
  const chorusColor = isDark ? "#f5b041" : "#b45309";
  const chorusBg = isDark ? "rgba(245,176,65,0.14)" : "rgba(180,83,9,0.10)";
  const border = isDark ? "#2d2d2d" : "#d8d8d8";
  const surface = isDark ? "#131313" : "#f5f6f8";
  const cardBg = isDark ? "#1a1a1a" : "#ffffff";
  const mutedText = isDark ? "#8e8e8e" : "#666666";

  const dimensions = useMemo(() => resolvePresentationDimensions(settings), [settings]);

  // Reload local cache when user account changes
  useEffect(() => {
    const local = loadMemory(getSongsStorageKey(user), []);
    setSongs(Array.isArray(local) ? local : []);
    setSelectedSongId(null);
    setSelectedSlideId(null);
    setSelectedSlideIds([]);
    hasLoadedServerRef.current = false;
  }, [user?.uid]);

  // Save locally whenever songs change
  useEffect(() => {
    saveMemory(storageKey, songs);
  }, [storageKey, songs]);

  // Notify App.jsx / OBS Dock whenever songs or live song slide changes
  useEffect(() => {
    try {
      window.dispatchEvent(
        new CustomEvent("ss-songs-updated", {
          detail: { songs, liveSongId, liveSlideId },
        })
      );
    } catch {}
  }, [songs, liveSongId, liveSlideId]);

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

  // Persist right panel width
  useEffect(() => {
    saveMemory(RIGHT_PANEL_STORAGE_KEY, rightPanelWidth);
  }, [rightPanelWidth]);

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

  // Commit a batch of songs to Firestore (chunked 400 docs/batch)
  const commitSongsBatchToCloud = useCallback(
    async (songList) => {
      if (!user || settings?.cloudSyncEnabled === false) return { ok: false, count: 0 };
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
            const payload = sanitizeForFirestore({
              ...song,
              updatedAt: song.updatedAt || nowIso,
            });
            batch.set(doc(db, "users", user.uid, "songs", String(song.id)), payload, { merge: true });
          }
          await batch.commit();
          committed += chunk.length;
        }
        setCloudState("synced");
        setHasUnsavedCloud(false);
        return { ok: true, count: committed };
      } catch {
        setCloudState("offline");
        return { ok: false, count: committed };
      }
    },
    [user, settings?.cloudSyncEnabled]
  );

  const syncSongToCloud = useCallback(
    async (song) => {
      if (!user || settings?.cloudSyncEnabled === false || !song?.id) return false;
      try {
        setCloudState("syncing");
        await setDoc(
          doc(db, "users", user.uid, "songs", String(song.id)),
          sanitizeForFirestore({ ...song, updatedAt: song.updatedAt || new Date().toISOString() }),
          { merge: true }
        );
        setCloudState("synced");
        if (pendingCloudMapRef.current.size === 0) setHasUnsavedCloud(false);
        return true;
      } catch {
        setCloudState("offline");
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
      toast.error("Could not save to cloud — check your internet connection.");
    }
  }, [user, settings?.cloudSyncEnabled, commitSongsBatchToCloud]);

  const deleteSongFromCloud = useCallback(
    async (songId) => {
      if (!user || settings?.cloudSyncEnabled === false || !songId) return;
      try {
        await deleteDoc(doc(db, "users", user.uid, "songs", String(songId)));
      } catch {
        // Offline safe
      }
    },
    [user, settings?.cloudSyncEnabled]
  );

  // Flush queued edits on unmount
  useEffect(() => {
    return () => {
      if (pendingCloudTimerRef.current) {
        clearTimeout(pendingCloudTimerRef.current);
        pendingCloudTimerRef.current = null;
      }
      if (pendingCloudMapRef.current.size > 0) {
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
        if (remote.length > 0) {
          hasLoadedServerRef.current = true;
          lastTextSourceRef.current = "external";
          setSongs(remote);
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
      () => {
        setCloudState("offline");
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
  const effectiveFontVw =
    selectedSong && selectedSlide ? resolveSlideFontVw(selectedSong, selectedSlide) : 5.5;
  useEffect(() => {
    setFontSizeDraft(String(effectiveFontVw));
  }, [effectiveFontVw, selectedSlide?.id, selectedSong?.id]);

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
        },
        settings: {
          ...settings,
          presentationLayout: "fullscreen",
        },
      });
    },
    [settings]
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
      const useSongTr = !opts.instant && songTransition.type !== "none" && songTransition.duration > 0;
      sendToPresentation({
        viewMode: "prelist",
        type: "custom",
        customHtml: escapeHtml(slide.text || ""),
        customFontSize: `${fontVw}vw`,
        transitionType: opts.instant ? "none" : songTransition.type,
        transitionDuration: opts.instant ? 0 : songTransition.duration,
        slideStyle: {
          fontFamily: style.fontFamily,
          englishFontFamily: style.fontFamily,
          bold: style.bold,
          italic: style.italic,
          underline: style.underline,
          textAlign: style.textAlign,
          lineHeight: style.lineHeight,
          textColor: style.textColor,
        },
        settings: {
          ...settings,
          presentationLayout: "fullscreen",
          enableTransition: useSongTr,
          transitionType: opts.instant ? "none" : songTransition.type,
          transitionDuration: opts.instant ? 0 : songTransition.duration,
        },
      });
    },
    [sendToPresentation, settings, songTransition]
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

  // Sync live slide when global presentation settings change
  const settingsSyncKey = [
    settings?.presentationBgType,
    settings?.presentationBgImage,
    settings?.presentationBgColor,
    settings?.presentationBgFit,
    settings?.presentationBgOpacity,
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

  // Expose goNext / goPrev to App.jsx so presentation window & Header arrow keys
  // navigate Song slides instead of falling through to Bible verses!
  useImperativeHandle(
    ref,
    () => ({
      goNext: () => navigateLiveSlide(1),
      goPrev: () => navigateLiveSlide(-1),
    }),
    [navigateLiveSlide]
  );

  // Keyboard shortcuts:
  //   - Esc: close modal/menu/rename first; otherwise Blank Screen
  //   - Ctrl+A: select all slides when focus is inside the slide area (Presentation or Slides tab)
  //   - Arrow keys:
  //       • If a song IS live: ALWAYS navigate the PINNED LIVE song's slides invisibly
  //         in the background (without touching the song you're currently editing!)
  //       • If NO song is live: ArrowUp/ArrowDown navigate BETWEEN songs in the list!
  useEffect(() => {
    const onKey = (e) => {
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
        setLiveSongId(null);
        setLiveSlideId(null);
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

      // Case 1: A song is currently LIVE -> arrow keys ALWAYS control the live song in the background!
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

      // ArrowLeft / ArrowRight when nothing is live -> step selected slide in editor
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && selectedSong && selectedSong.slides.length > 0) {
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
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    selectedSong,
    selectedSlide,
    liveSong,
    sortedFilteredSongs,
    navigateLiveSlide,
    showNewSongModal,
    menuSongId,
    renameSongId,
    openBlankPresentation,
    centerView,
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

  // Right-panel Live Output preview ALWAYS shows the pinned live song/slide if one is live
  const livePreviewPayload = useMemo(() => {
    if (liveSong && liveSlide) return buildSlidePayload(liveSong, liveSlide);
    if (selectedSong && selectedSlide) return buildSlidePayload(selectedSong, selectedSlide);
    return buildPresentationPayload({
      viewMode: "prelist",
      type: "custom",
      customHtml: "",
      settings: { ...settings, presentationLayout: "fullscreen" },
    });
  }, [liveSong, liveSlide, selectedSong, selectedSlide, buildSlidePayload, settings]);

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

  const showRightPanel = centerView !== "text" || Boolean(liveSong);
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
              style={{
                fontSize: "10px",
                fontWeight: 600,
                padding: "2px 6px",
                borderRadius: "10px",
                border: `1px solid ${cloudState === "synced" && !hasUnsavedCloud ? accent : border}`,
                color: cloudState === "synced" && !hasUnsavedCloud ? accent : mutedText,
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
                          {slide.group ? `. ${slide.group}` : ""}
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
                          {slide.group ? `. ${slide.group}` : ""}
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

            {/* Single Full Slide View (read/edit preview only — no presentation trigger) */}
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
              {selectedSlide && (
                <>
                  <div style={{ fontSize: "12px", fontWeight: 700, color: isChorusTag(selectedSlide.group) ? chorusColor : mutedText }}>
                    Editing Slide {selectedSong.slides.findIndex((s) => s.id === selectedSlide.id) + 1}
                    {selectedSlide.group ? ` · ${selectedSlide.group}` : ""}
                    {selectedSlide.fontSizeVw ? ` · ${selectedSlide.fontSizeVw}vw` : ""}
                  </div>
                  <div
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
                    <SlideRenderer data={selectedSlidePayload} mode="preview" dimensions={dimensions} />
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          /* TAB 3: TEXT EDIT (Full-page lyrics & slide breaks editor) */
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
          {/* Live Output Preview (shown in Presentation & Text Edit tabs) */}
          {centerView !== "slides" && (
            <>
              <div style={{ fontSize: "12px", fontWeight: 700, color: accent, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                  {liveSong ? `OUTPUT · ${liveSong.name}` : "PREVIEW"}
                </span>
                <span style={{ fontSize: "10px", color: mutedText, fontWeight: 500, flexShrink: 0 }}>
                  {dimensions.width}×{dimensions.height}
                </span>
              </div>

              <div
                style={{
                  width: "100%",
                  aspectRatio: aspectRatioCss,
                  maxHeight: "360px",
                  position: "relative",
                  borderRadius: "6px",
                  overflow: "hidden",
                  border: `1px solid ${liveSong ? accent : border}`,
                  background: "#000",
                  flexShrink: 0,
                }}
              >
                <SlideRenderer data={livePreviewPayload} mode="preview" dimensions={dimensions} />
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                <button
                  type="button"
                  title="Previous Slide"
                  onClick={() => navigateLiveSlide(-1)}
                  style={btnStyle(false, { padding: "6px 8px" })}
                >
                  ◀ Previous
                </button>
                <button
                  type="button"
                  title="Next Slide"
                  onClick={() => navigateLiveSlide(1)}
                  style={btnStyle(false, { padding: "6px 8px" })}
                >
                  Next ▶
                </button>
              </div>

              {centerView === "presentation" && selectedSong && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", paddingTop: "4px", borderTop: `1px solid ${border}` }}>
                  <button
                    type="button"
                    onClick={handleAddSlide}
                    style={btnStyle(false, { padding: "6px 8px" })}
                  >
                    + Add Slide
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsReorderMode((v) => !v)}
                    style={btnStyle(isReorderMode, { padding: "6px 8px" })}
                  >
                    {isReorderMode ? "✓ Done Reorder" : "⇅ Reorder"}
                  </button>
                </div>
              )}

              {/* Transition Type & Timing Controls (applied to song slide changes) */}
              <div
                style={{
                  padding: "8px 9px",
                  borderRadius: "8px",
                  background: cardBg,
                  border: `1px solid ${border}`,
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  flexShrink: 0,
                }}
              >
                <span style={{ fontSize: "10px", fontWeight: 700, textTransform: "uppercase", opacity: 0.75 }}>
                  Transition
                </span>
                <select
                  title="Song slide transition type"
                  value={songTransition.type}
                  onChange={(e) =>
                    setSongTransition((prev) => ({ ...prev, type: e.target.value }))
                  }
                  style={{
                    width: "100%",
                    padding: "5px 6px",
                    borderRadius: "5px",
                    border: `1px solid ${border}`,
                    background: surface,
                    color: "inherit",
                    fontSize: "11px",
                    cursor: "pointer",
                  }}
                >
                  {SONG_TRANSITION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {songTransition.type !== "none" && (
                  <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                    <span style={{ fontSize: "10px", color: mutedText, fontWeight: 600 }}>Time</span>
                    <button
                      type="button"
                      title="Decrease transition duration"
                      onClick={() =>
                        setSongTransition((prev) => ({
                          ...prev,
                          duration: Math.max(50, prev.duration - 50),
                        }))
                      }
                      style={btnStyle(false, { padding: "3px 8px", fontSize: "12px", fontWeight: 700 })}
                    >
                      −
                    </button>
                    <div
                      style={{
                        flex: 1,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "3px",
                        padding: "3px 6px",
                        borderRadius: "5px",
                        border: `1px solid ${border}`,
                        background: surface,
                      }}
                    >
                      <input
                        type="text"
                        inputMode="numeric"
                        value={transitionDurDraft}
                        onChange={(e) => setTransitionDurDraft(e.target.value)}
                        onBlur={() => {
                          const parsed = parseInt(transitionDurDraft, 10);
                          if (Number.isFinite(parsed)) {
                            setSongTransition((prev) => ({
                              ...prev,
                              duration: Math.max(0, Math.min(2500, parsed)),
                            }));
                          } else {
                            setTransitionDurDraft(String(songTransition.duration));
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            const parsed = parseInt(transitionDurDraft, 10);
                            if (Number.isFinite(parsed)) {
                              setSongTransition((prev) => ({
                                ...prev,
                                duration: Math.max(0, Math.min(2500, parsed)),
                              }));
                            }
                            e.currentTarget.blur();
                          }
                        }}
                        style={{
                          width: "44px",
                          border: "none",
                          background: "transparent",
                          color: "inherit",
                          fontSize: "12px",
                          fontWeight: 700,
                          textAlign: "right",
                          outline: "none",
                        }}
                      />
                      <span style={{ fontSize: "10px", color: mutedText, fontWeight: 600 }}>ms</span>
                    </div>
                    <button
                      type="button"
                      title="Increase transition duration"
                      onClick={() =>
                        setSongTransition((prev) => ({
                          ...prev,
                          duration: Math.min(2500, prev.duration + 50),
                        }))
                      }
                      style={btnStyle(false, { padding: "3px 8px", fontSize: "12px", fontWeight: 700 })}
                    >
                      +
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Slide Edit Controls (ONLY inside the Slides tab — no Manual Slide Tag box, no bottom scroll) */}
          {centerView === "slides" && selectedSong && selectedSlide && (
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

                {/* No native spinner arrows — plain text decimal input + − / + buttons */}
                <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                  <button
                    type="button"
                    title="Decrease font size"
                    onClick={() => stepFontSize(-1)}
                    style={btnStyle(false, { padding: "5px 10px", fontSize: "13px", fontWeight: 700 })}
                  >
                    −
                  </button>
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: "3px",
                      padding: "4px 6px",
                      borderRadius: "5px",
                      border: `1px solid ${border}`,
                      background: surface,
                    }}
                  >
                    <input
                      type="text"
                      inputMode="decimal"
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
                        width: "46px",
                        border: "none",
                        background: "transparent",
                        color: "inherit",
                        fontSize: "13px",
                        fontWeight: 700,
                        textAlign: "right",
                        outline: "none",
                      }}
                    />
                    <span style={{ fontSize: "11px", color: mutedText, fontWeight: 600 }}>vw</span>
                  </div>
                  <button
                    type="button"
                    title="Increase font size"
                    onClick={() => stepFontSize(1)}
                    style={btnStyle(false, { padding: "5px 10px", fontSize: "13px", fontWeight: 700 })}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    title={hasPerSlideFont ? "Reset to auto font size" : "Auto fit"}
                    onClick={() => setFontSizeValue(null)}
                    style={btnStyle(false, { padding: "5px 7px", fontSize: "10px" })}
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
                  {["left", "center", "right"].map((al) => (
                    <button
                      key={al}
                      type="button"
                      onClick={() => applyStylePatch({ textAlign: al })}
                      style={btnStyle(activeSlideStyle.textAlign === al, { padding: "4px 6px", fontSize: "10px" })}
                    >
                      {al === "left" ? "L" : al === "center" ? "C" : "R"}
                    </button>
                  ))}
                  <input
                    type="text"
                    inputMode="decimal"
                    title="Line height"
                    value={activeSlideStyle.lineHeight}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val) && val >= 0.8 && val <= 3) {
                        applyStylePatch({ lineHeight: val });
                      }
                    }}
                    style={{
                      width: "42px",
                      padding: "3px 4px",
                      borderRadius: "4px",
                      border: `1px solid ${border}`,
                      background: surface,
                      color: "inherit",
                      fontSize: "11px",
                      textAlign: "center",
                    }}
                  />
                  <input
                    type="color"
                    title="Text color"
                    value={activeSlideStyle.textColor || "#ffffff"}
                    onChange={(e) => applyStylePatch({ textColor: e.target.value })}
                    style={{
                      width: "24px",
                      height: "22px",
                      padding: 0,
                      border: `1px solid ${border}`,
                      borderRadius: "4px",
                      cursor: "pointer",
                      background: "transparent",
                    }}
                  />
                </div>
              </div>

              {/* Synced Slide Text Editor (fills remaining height cleanly, no outer sidebar scroll) */}
              <div style={{ display: "flex", flexDirection: "column", gap: "4px", flex: 1, minHeight: 0 }}>
                <span style={{ fontSize: "10px", fontWeight: 700, textTransform: "uppercase", opacity: 0.75 }}>
                  Slide Text (Synced)
                </span>
                <textarea
                  value={selectedSlide.text || ""}
                  onChange={(e) =>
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
                    )
                  }
                  style={{
                    flex: 1,
                    width: "100%",
                    minHeight: 0,
                    boxSizing: "border-box",
                    resize: "none",
                    padding: "8px",
                    borderRadius: "6px",
                    border: `1px solid ${border}`,
                    background: cardBg,
                    color: "inherit",
                    fontSize: "12px",
                    fontFamily: "inherit",
                    lineHeight: 1.45,
                  }}
                />
              </div>

              {/* Compact Transition control inside Slides tab */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "6px 8px",
                  borderRadius: "7px",
                  background: cardBg,
                  border: `1px solid ${border}`,
                  flexShrink: 0,
                }}
              >
                <span style={{ fontSize: "10px", fontWeight: 700, color: mutedText, textTransform: "uppercase" }}>FX</span>
                <select
                  title="Song slide transition type"
                  value={songTransition.type}
                  onChange={(e) =>
                    setSongTransition((prev) => ({ ...prev, type: e.target.value }))
                  }
                  style={{
                    flex: 1,
                    minWidth: 0,
                    padding: "3px 4px",
                    borderRadius: "4px",
                    border: `1px solid ${border}`,
                    background: surface,
                    color: "inherit",
                    fontSize: "11px",
                    cursor: "pointer",
                  }}
                >
                  {SONG_TRANSITION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                {songTransition.type !== "none" && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setSongTransition((prev) => ({ ...prev, duration: Math.max(50, prev.duration - 50) }))
                      }
                      style={btnStyle(false, { padding: "2px 6px", fontSize: "11px", fontWeight: 700 })}
                    >
                      −
                    </button>
                    <span style={{ fontSize: "10px", fontWeight: 700, minWidth: "36px", textAlign: "center" }}>
                      {songTransition.duration}ms
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSongTransition((prev) => ({ ...prev, duration: Math.min(2500, prev.duration + 50) }))
                      }
                      style={btnStyle(false, { padding: "2px 6px", fontSize: "11px", fontWeight: 700 })}
                    >
                      +
                    </button>
                  </>
                )}
              </div>

              {liveSong && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px", paddingTop: "4px", borderTop: `1px solid ${border}`, flexShrink: 0 }}>
                  <button
                    type="button"
                    title={`Previous slide of "${liveSong.name}"`}
                    onClick={() => navigateLiveSlide(-1)}
                    style={btnStyle(false, { padding: "5px 6px", fontSize: "10px" })}
                  >
                    ◀ Live Prev
                  </button>
                  <button
                    type="button"
                    title={`Next slide of "${liveSong.name}"`}
                    onClick={() => navigateLiveSlide(1)}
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
