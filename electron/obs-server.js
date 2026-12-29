// electron/obs-server.js
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function createObsServer({ app, getMainWin }) {
  const configPath = path.join(app.getPath("userData"), "obs-config.json");
  let config = {
    enabled: true,
    password: crypto.randomBytes(4).toString("hex"),
  };

  try {
    if (fs.existsSync(configPath)) {
      const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
      if (typeof saved.enabled === "boolean") config.enabled = saved.enabled;
      if (typeof saved.password === "string" && saved.password.trim()) {
        config.password = saved.password.trim();
      }
    } else {
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    }
  } catch (err) {
    console.warn("[OBS] Failed to load obs-config.json:", err.message);
  }

  const saveConfig = () => {
    try {
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    } catch (err) {
      console.warn("[OBS] Failed to save obs-config.json:", err.message);
    }
  };

  let server = null;
  let activePort = 3940;
  const sseClients = new Set();

  let currentState = {
    booksList: [],
    selectedBook: "Genesis",
    selectedChapter: 1,
    selectedVerse: 1,
    chapterCount: 50,
    verseCount: 31,
    search: "",
    isPresenting: false,
    isBlank: false,
    playlistName: "Playlist",
    playlistActiveId: null,
    playlistItems: [],
    songs: [],
    liveSongId: null,
    liveSlideId: null,
    liveLtSongId: null,
    liveLtSlideId: null,
    theme: {
      width: 1920,
      height: 1080,
      bgType: "color",
      bgColor: "#000000",
      bgImage: "",
      bgFit: "fill",
      bgOpacity: 1,
      textColor: "#ffffff",
      songBgType: "color",
      songBgColor: "#000000",
      songBgImage: "",
      songBgFit: "fill",
      songBgOpacity: 1,
      songTextColor: "#ffffff",
      songLtBgType: "transparent",
      songLtBgColor: "#000000",
      songLtBgImage: "",
      songLtBgOpacity: 0.72,
      songLtHeight: 11,
      songLtBottomPad: 8,
    },
  };

  const bgCaches = {
    bible: { buf: null, mime: "image/png", key: "" },
    song: { buf: null, mime: "image/png", key: "" },
    songLt: { buf: null, mime: "image/png", key: "" },
  };
  let cachedBgBuf = null;
  let cachedBgMime = "image/png";
  let cachedBgKey = "";
  const itemThumbCache = new Map();

  const cacheDataImageForItem = (itemId, rawDataUrl) => {
    const m = String(rawDataUrl || "").match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!m || !itemId) return "";
    const hash = crypto.createHash("sha1").update(rawDataUrl).digest("hex").slice(0, 10);
    const existing = itemThumbCache.get(itemId);
    if (!existing || existing.hash !== hash) {
      itemThumbCache.set(itemId, {
        hash,
        mime: m[1],
        buf: Buffer.from(m[2], "base64"),
      });
    }
    return `/api/item-img?id=${encodeURIComponent(itemId)}&v=${hash}`;
  };

  const resolveLocalImagePath = (rawPath) => {
    if (!rawPath || typeof rawPath !== "string") return null;
    let p = rawPath.trim();
    if (p.startsWith("local-file://")) {
      try {
        p = decodeURIComponent(p.replace(/^local-file:\/\/+/, ""));
        if (/^[a-zA-Z]\//.test(p)) p = p[0].toUpperCase() + ":" + p.slice(1);
      } catch {
        return null;
      }
    }
    const ext = path.extname(p).toLowerCase();
    if (![".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"].includes(ext)) return null;
    return p;
  };

  const refreshNamedBgCache = (slot, rawImg, apiPath) => {
    const cache = bgCaches[slot];
    if (!rawImg || typeof rawImg !== "string") {
      cache.buf = null;
      cache.key = "";
      if (slot === "bible") { cachedBgBuf = null; cachedBgKey = ""; }
      return "";
    }
    if (/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.test(rawImg)) {
      const m = rawImg.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      const hash = crypto.createHash("sha1").update(rawImg).digest("hex").slice(0, 12);
      if (hash !== cache.key) {
        cache.mime = m[1];
        cache.buf = Buffer.from(m[2], "base64");
        cache.key = hash;
      }
      if (slot === "bible") { cachedBgBuf = cache.buf; cachedBgMime = cache.mime; cachedBgKey = cache.key; }
      return `${apiPath}?v=${hash}`;
    }
    if (/^https?:\/\//i.test(rawImg)) return rawImg;
    let norm = rawImg.replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\//, "");
    if (norm.startsWith("public/")) norm = norm.slice(7);
    if (norm.startsWith("dist/")) norm = norm.slice(5);
    if (norm.startsWith("templates/") || norm.startsWith("wallpapers/")) return "/" + norm;
    return "";
  };

  const refreshBgCache = (rawImg) => refreshNamedBgCache("bible", rawImg, "/api/bg");

  const isTokenValid = (req, reqUrl) => {
    const queryToken = reqUrl.searchParams.get("token") || "";
    const headerToken = req.headers["x-obs-token"] || "";
    const cookieHeader = req.headers.cookie || "";
    const cookieMatch = cookieHeader.match(/(?:^|;\s*)obs_token=([^;]+)/);
    const cookieToken = cookieMatch ? decodeURIComponent(cookieMatch[1]) : "";
    const candidate = String(queryToken || headerToken || cookieToken);
    if (!candidate || candidate.length !== config.password.length) return false;
    return crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(config.password));
  };

  const broadcastState = () => {
    const payload = `data: ${JSON.stringify(currentState)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  };

  const updateState = (nextState) => {
    const merged = { ...currentState, ...(nextState || {}) };
    if (merged.theme && typeof merged.theme === "object") {
      const safeBg = refreshBgCache(merged.theme.bgImage);
      const safeSongBg = refreshNamedBgCache("song", merged.theme.songBgImage, "/api/song-bg");
      const safeSongLtBg = refreshNamedBgCache("songLt", merged.theme.songLtBgImage, "/api/song-lt-bg");
      merged.theme = {
        ...merged.theme,
        bgImage: safeBg,
        songBgImage: safeSongBg,
        songLtBgImage: safeSongLtBg,
      };
    }
    if (Array.isArray(merged.playlistItems)) {
      const validIds = new Set();
      merged.playlistItems = merged.playlistItems.map((it) => {
        if (!it || typeof it !== "object") return it;
        validIds.add(it.id);
        const rawFt = String(it.fileType || "").toLowerCase();
        const isImg =
          rawFt.startsWith("image") ||
          (!rawFt && /\.(png|jpe?g|webp|gif|bmp)$/i.test(it.label || it.localPath || ""));
        const isVid =
          rawFt.startsWith("video") ||
          /\.(mp4|mkv|webm|mov|avi|m4v|wmv)$/i.test(it.label || it.localPath || "");
        const normFt = it.type === "file" ? (isVid ? "video" : "image") : it.fileType;
        let thumbUrl = it.thumbUrl || "";
        if (!thumbUrl && it.thumbData) {
          thumbUrl = cacheDataImageForItem(it.id, it.thumbData);
        }
        if (!thumbUrl && isImg && it.localPath) {
          thumbUrl = `/api/local-image?path=${encodeURIComponent(it.localPath)}`;
        }
        const { thumbData, ...leanItem } = it;
        return { ...leanItem, fileType: normFt, thumbUrl };
      });
      for (const key of Array.from(itemThumbCache.keys())) {
        if (!validIds.has(key)) itemThumbCache.delete(key);
      }
    }
    currentState = merged;
    broadcastState();
  };

  const getDockHtml = () => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Scripture Screen - OBS Dock</title>
<style>
  @font-face {
    font-family: "TamilBibleFont";
    src: url("/fonts/NotoSansTamil-SemiBold.ttf") format("truetype");
    font-weight: 400 700;
    font-style: normal;
    font-display: swap;
  }
  :root {
    --bg: #0c0d0e;
    --surface: #141517;
    --card: #1a1c1f;
    --card-hover: #23262a;
    --border: #2a2d32;
    --text: #eceef1;
    --muted: #8b929c;
    --accent: #00ff99;
    --accent-soft: rgba(0, 255, 153, 0.14);
    --accent-border: rgba(0, 255, 153, 0.48);
    --chorus: #f5b041;
    --chorus-soft: rgba(245, 176, 65, 0.13);
    --danger: #ff6b6b;
    --danger-soft: rgba(255, 107, 107, 0.15);
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    background: var(--bg);
    color: var(--text);
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    user-select: none;
    -webkit-font-smoothing: antialiased;
  }

  /* ── Header ── */
  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 9px 11px;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    gap: 8px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13.5px;
    font-weight: 700;
    letter-spacing: 0.2px;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .brand-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--accent);
    flex-shrink: 0;
    box-shadow: 0 0 8px rgba(0, 255, 153, 0.65);
  }
  .status-pill {
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.6px;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
    color: var(--muted);
    background: var(--card);
    text-transform: uppercase;
    flex-shrink: 0;
  }
  .status-pill.live {
    border-color: var(--accent-border);
    background: var(--accent-soft);
    color: var(--accent);
  }
  .status-pill.blank {
    border-color: rgba(245, 176, 65, 0.5);
    background: var(--chorus-soft);
    color: var(--chorus);
  }

  /* ── Primary Tabs: Bible | Playlist | Songs ── */
  .dock-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 3px;
    margin: 8px 9px 0 9px;
    padding: 3px;
    border-radius: 8px;
    background: var(--surface);
    border: 1px solid var(--border);
    flex-shrink: 0;
  }
  .dock-tab {
    padding: 6px 4px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 600;
    font-family: inherit;
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease, border-color 0.14s ease;
  }
  .dock-tab:hover { color: var(--text); background: rgba(255,255,255,0.04); }
  .dock-tab.active {
    background: var(--accent-soft);
    border-color: var(--accent-border);
    color: var(--accent);
    font-weight: 700;
  }

  /* ── Main Content Card ── */
  .list-panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    margin: 7px 9px;
    border: 1px solid var(--border);
    border-radius: 9px;
    background: var(--surface);
    overflow: hidden;
  }
  .list-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 9px;
    background: var(--card);
    border-bottom: 1px solid var(--border);
    gap: 6px;
    flex-shrink: 0;
  }
  .list-title {
    font-size: 11.5px;
    font-weight: 700;
    color: var(--accent);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .back-btn {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 5px;
    color: var(--text);
    padding: 2px 7px;
    font-size: 10.5px;
    font-weight: 600;
    font-family: inherit;
    cursor: pointer;
    flex-shrink: 0;
    transition: border-color 0.12s, color 0.12s;
  }
  .back-btn:hover { border-color: var(--accent-border); color: var(--accent); }
  .list-body {
    flex: 1;
    overflow-y: auto;
    padding: 5px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .empty-state {
    padding: 18px 12px;
    text-align: center;
    font-size: 11.5px;
    color: var(--muted);
    line-height: 1.5;
  }

  /* ── List Items (Books, Playlist, Songs) ── */
  .item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 7px 9px;
    border-radius: 6px;
    border: 1px solid transparent;
    background: transparent;
    cursor: pointer;
    transition: background 0.12s, border-color 0.12s;
  }
  .item:hover { background: var(--card-hover); }
  .item.selected {
    background: var(--accent-soft);
    border-color: var(--accent-border);
  }
  .item.pinned {
    background: var(--accent-soft);
    border-color: var(--accent);
  }
  .item-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }
  .item-main {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .item.selected .item-main,
  .item.pinned .item-main {
    color: var(--accent);
    font-weight: 700;
  }
  .item-meta {
    font-size: 10px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .item-badge {
    font-size: 9px;
    font-weight: 700;
    padding: 1px 5px;
    border-radius: 4px;
    border: 1px solid var(--border);
    color: var(--muted);
    text-transform: uppercase;
    flex-shrink: 0;
  }

  /* ── Mini Preview Slide Cards (Songs & Playlist) ── */
  .preview-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
    gap: 7px;
    padding: 2px;
  }
  .slide-card {
    border-radius: 7px;
    border: 1.5px solid var(--border);
    background: var(--card);
    cursor: pointer;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transition: background 0.12s, border-color 0.12s, box-shadow 0.12s;
  }
  .slide-card:hover { border-color: #4b5563; }
  .slide-card.chorus {
    border-color: var(--chorus);
  }
  .slide-card.live {
    border-color: var(--accent);
    box-shadow: 0 0 11px rgba(0, 255, 153, 0.30);
  }
  .slide-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 5px;
    padding: 3.5px 6.5px;
    background: #17191c;
    border-bottom: 1px solid var(--border);
  }
  .slide-card.chorus .slide-head { background: var(--chorus-soft); }
  .slide-card.live .slide-head { background: var(--accent-soft); }
  .slide-label {
    font-size: 10px;
    font-weight: 700;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .slide-card.chorus .slide-label { color: var(--chorus); }
  .slide-card.live .slide-label { color: var(--accent); }
  .mini-stage {
    position: relative;
    width: 100%;
    aspect-ratio: var(--slide-ar, 16 / 9);
    background: #000;
    overflow: hidden;
    container-type: inline-size;
  }
  .mini-bg {
    position: absolute;
    inset: 0;
    background-position: center;
    background-repeat: no-repeat;
  }
  .mini-content {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    padding: 5% 6%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    overflow: hidden;
    color: #fff;
    gap: 3px;
    font-family: "TamilBibleFont", "Nirmala UI", "Segoe UI", Arial, sans-serif;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.85);
  }
  .mini-ref {
    font-size: clamp(6px, 4.6cqw, 14px);
    font-weight: 700;
    line-height: 1.15;
    padding-bottom: 1.5px;
    border-bottom: 1px solid rgba(180, 180, 180, 0.9);
    max-width: 96%;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex-shrink: 0;
  }
  .mini-verse-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1.5cqw;
    width: 100%;
    min-height: 0;
    overflow: hidden;
  }
  .mini-text {
    font-size: clamp(6px, 4.6cqw, 15px);
    line-height: 1.28;
    font-weight: 700;
    white-space: pre-line;
    display: -webkit-box;
    -webkit-line-clamp: 6;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: keep-all;
    overflow-wrap: anywhere;
    width: 100%;
  }
  .mini-text.eng {
    font-size: clamp(5.5px, 3.6cqw, 12px);
    font-weight: 600;
    opacity: 0.94;
    -webkit-line-clamp: 4;
  }
  .mini-text.tam {
    font-size: clamp(6px, 3.9cqw, 13px);
    -webkit-line-clamp: 4;
  }
  .mini-img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #000;
    display: block;
  }
  .mini-video-badge {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    color: #e5e7eb;
    font-size: 10px;
    font-weight: 600;
  }

  /* ── Chapter / Verse Number Grid ── */
  .num-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(44px, 1fr));
    gap: 4px;
    padding: 2px;
  }
  .num-item {
    padding: 7px 2px;
    text-align: center;
    font-size: 12.5px;
    font-weight: 600;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--text);
    cursor: pointer;
    transition: background 0.12s, border-color 0.12s, color 0.12s;
  }
  .num-item:hover { border-color: var(--accent-border); background: var(--card-hover); }
  .num-item.selected {
    background: var(--accent-soft);
    border-color: var(--accent);
    color: var(--accent);
    font-weight: 700;
  }

  mark {
    background: rgba(0, 255, 153, 0.2);
    color: var(--accent);
    border-radius: 2px;
    padding: 0 1px;
  }

  /* ── Bottom Control Bar ── */
  .footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 0 9px 9px 9px;
    flex-shrink: 0;
  }
  .actions-row {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr 1fr;
    gap: 5px;
  }
  .ctrl-btn {
    height: 33px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--text);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    font-family: inherit;
    transition: background 0.13s, color 0.13s, border-color 0.13s;
  }
  .ctrl-btn:hover { background: var(--card-hover); border-color: var(--accent-border); color: var(--accent); }
  .ctrl-btn.blank-active {
    border-color: rgba(245, 176, 65, 0.6);
    background: var(--chorus-soft);
    color: var(--chorus);
  }
  .ctrl-btn.danger:hover {
    border-color: var(--danger);
    background: var(--danger-soft);
    color: var(--danger);
  }
  .search-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }
  .search-input {
    width: 100%;
    height: 33px;
    padding: 0 28px 0 30px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 12.5px;
    font-family: inherit;
    outline: none;
    user-select: text;
    transition: border-color 0.14s, box-shadow 0.14s;
  }
  .search-input:focus {
    border-color: var(--accent-border);
    box-shadow: 0 0 0 2px rgba(0, 255, 153, 0.14);
  }
  .search-icon {
    position: absolute;
    left: 9px;
    color: var(--muted);
    pointer-events: none;
    display: flex;
  }
  .clear-btn {
    position: absolute;
    right: 5px;
    background: transparent;
    border: none;
    color: var(--muted);
    cursor: pointer;
    font-size: 15px;
    line-height: 1;
    padding: 2px 5px;
    display: none;
  }
  .clear-btn:hover { color: var(--text); }

  /* ── Auth Screen ── */
  .auth-box {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px;
    gap: 10px;
    text-align: center;
  }
  .auth-box input {
    width: 100%;
    max-width: 240px;
    padding: 8px 11px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--text);
    font-size: 13px;
    font-family: inherit;
    outline: none;
  }
  .auth-box input:focus { border-color: var(--accent-border); }
  .auth-box button {
    padding: 8px 18px;
    border-radius: 7px;
    border: none;
    background: var(--accent);
    color: #000;
    font-weight: 700;
    font-size: 12.5px;
    font-family: inherit;
    cursor: pointer;
  }

  ::-webkit-scrollbar { width: 6px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: #2c3036; border-radius: 4px; }
  ::-webkit-scrollbar-thumb:hover { background: #3c424b; }
</style>
</head>
<body>
  <div id="authScreen" class="auth-box" style="display:none;">
    <div style="font-weight:700; color:var(--accent); font-size:16px;">Scripture Screen</div>
    <div style="font-size:12px; color:var(--muted);">Enter Connection Password to unlock dock</div>
    <input id="pwInput" type="password" placeholder="Password" />
    <button id="pwBtn" type="button">Unlock</button>
    <div id="pwErr" style="font-size:12px; color:var(--danger);"></div>
  </div>

  <div id="dockApp" style="display:none; flex-direction:column; height:100vh;">
    <div class="topbar">
      <div class="brand">
        <span class="brand-dot"></span>
        <span>Scripture Screen</span>
      </div>
      <span id="statusPill" class="status-pill">Idle</span>
    </div>

    <div class="dock-tabs">
      <button id="tabBible" class="dock-tab active" type="button">Bible</button>
      <button id="tabPlaylist" class="dock-tab" type="button">Playlist</button>
      <button id="tabSongs" class="dock-tab" type="button">Songs</button>
    </div>

    <div class="list-panel">
      <div class="list-header">
        <span id="listTitle" class="list-title">Books</span>
        <button id="backBtn" class="back-btn" type="button" style="display:none;">← Back</button>
      </div>
      <div id="listBody" class="list-body"></div>
    </div>

    <div class="footer">
      <div class="actions-row">
        <button id="prevBtn" class="ctrl-btn" type="button" title="Previous">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>
        </button>
        <button id="nextBtn" class="ctrl-btn" type="button" title="Next">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>
        </button>
        <button id="blankBtn" class="ctrl-btn" type="button" title="Blank Screen">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8"/></svg>
          <span>Blank</span>
        </button>
        <button id="closeBtn" class="ctrl-btn danger" type="button" title="Close Presentation">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
          <span>Close</span>
        </button>
      </div>

      <div class="search-wrap">
        <span class="search-icon">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
        </span>
        <input id="searchInput" class="search-input" type="text" placeholder="Reference e.g. jn03 16" />
        <button id="clearSearchBtn" class="clear-btn" type="button" title="Clear">×</button>
      </div>
    </div>
  </div>

<script>
  const params = new URLSearchParams(window.location.search);
  let token = params.get("token") || "";
  let dockMode = "bible"; // "bible" | "playlist" | "songs"
  let songDockSubMode = "fullscreen"; // "fullscreen" | "lt"
  let songSortBy = (() => {
    try { return localStorage.getItem("obs_dock_song_sort") || "name-asc"; } catch { return "name-asc"; }
  })();
  let viewLevel = "books"; // "books" | "chapters" | "verses"
  let selectedSongId = null;
  let songQuery = "";
  let latestState = null;

  function isChorus(tag) {
    return /\\b(chorus|refrain|hook)\\b/i.test(String(tag || ""));
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function highlight(text, q) {
    const src = String(text || "");
    const cleanQ = String(q || "").trim();
    if (!cleanQ) return escapeHtml(src);
    const idx = src.toLowerCase().indexOf(cleanQ.toLowerCase());
    if (idx === -1) return escapeHtml(src);
    return (
      escapeHtml(src.slice(0, idx)) +
      "<mark>" + escapeHtml(src.slice(idx, idx + cleanQ.length)) + "</mark>" +
      escapeHtml(src.slice(idx + cleanQ.length))
    );
  }

  function findLyricMatch(song, qLower) {
    if (!qLower || !Array.isArray(song.slides)) return null;
    for (const sl of song.slides) {
      const lines = String(sl.text || "").split("\\n");
      for (const ln of lines) {
        const t = ln.trim();
        if (t && t.toLowerCase().includes(qLower)) return t;
      }
    }
    return null;
  }

  async function api(path, opts = {}) {
    const headers = Object.assign({}, opts.headers || {}, token ? { "x-obs-token": token } : {});
    const res = await fetch(path + (token ? "?token=" + encodeURIComponent(token) : ""), Object.assign({}, opts, { headers }));
    if (res.status === 401) throw new Error("UNAUTHORIZED");
    return res.json();
  }

  function sendAction(payload) {
    return api("/api/action", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => {});
  }

  function updateStatusPill(st) {
    const pill = document.getElementById("statusPill");
    const blankBtn = document.getElementById("blankBtn");
    if (st && st.isBlank) {
      pill.textContent = "Blank";
      pill.className = "status-pill blank";
      blankBtn.classList.add("blank-active");
    } else if (st && (st.isPresenting || st.liveSongId)) {
      pill.textContent = "Live";
      pill.className = "status-pill live";
      blankBtn.classList.remove("blank-active");
    } else {
      pill.textContent = "Idle";
      pill.className = "status-pill";
      blankBtn.classList.remove("blank-active");
    }
  }

  function buildMiniBg(st, isSong) {
    const t = (st && st.theme) || {};
    const bg = document.createElement("div");
    bg.className = "mini-bg";
    const bgType = isSong ? (t.songBgType || t.bgType) : t.bgType;
    const bgColor = isSong ? (t.songBgColor || t.bgColor) : t.bgColor;
    const bgImage = isSong ? (t.songBgImage || t.bgImage) : t.bgImage;
    const bgFit = isSong ? (t.songBgFit || t.bgFit) : t.bgFit;
    const rawOp = isSong && t.songBgOpacity !== undefined ? t.songBgOpacity : t.bgOpacity;
    const op = rawOp !== undefined ? Number(rawOp) : 1;
    bg.style.opacity = String(isFinite(op) ? op : 1);
    const fit = bgFit === "cover" ? "cover" : (bgFit === "contain" ? "contain" : "100% 100%");
    bg.style.backgroundSize = fit;
    if (bgType === "image" && bgImage) {
      const imgUrl = (bgImage.startsWith("/api/") && token)
        ? bgImage + (bgImage.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(token)
        : bgImage;
      bg.style.backgroundImage = 'url("' + imgUrl + '")';
      bg.style.backgroundColor = "#000";
    } else if (bgType === "white") {
      bg.style.backgroundColor = "#fff";
    } else if (bgType === "custom") {
      bg.style.backgroundColor = bgColor || "#000";
    } else {
      bg.style.backgroundColor = "#000";
    }
    return bg;
  }

  function withAuthToken(url) {
    if (!url || !token) return url;
    if (url.startsWith("/api/")) {
      return url + (url.includes("?") ? "&" : "?") + "token=" + encodeURIComponent(token);
    }
    return url;
  }

  function createMiniSlideCard({ label, badge, text, indexText, tamilText, englishText, primaryTranslation, chorus, live, fileType, thumbUrl, style, st, isSong, isLt, onClick }) {
    const card = document.createElement("div");
    card.className = "slide-card" + (live ? " live" : (chorus ? " chorus" : ""));

    const head = document.createElement("div");
    head.className = "slide-head";
    const lbl = document.createElement("span");
    lbl.className = "slide-label";
    lbl.textContent = label || "Slide";
    head.appendChild(lbl);
    if (badge) {
      const b = document.createElement("span");
      b.className = "item-badge";
      b.textContent = badge;
      head.appendChild(b);
    }
    card.appendChild(head);

    const stage = document.createElement("div");
    stage.className = "mini-stage";

    const normFt = String(fileType || "").toLowerCase();
    const isVidType = normFt.startsWith("video");
    const isImgType = normFt.startsWith("image");

    const appendImgPlaceholder = () => {
      const content = document.createElement("div");
      content.className = "mini-content";
      content.style.background = "#181a1f";
      const ib = document.createElement("div");
      ib.className = "mini-video-badge";
      ib.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg><span>Image</span>';
      content.appendChild(ib);
      stage.appendChild(content);
    };

    if (isImgType && thumbUrl) {
      const img = document.createElement("img");
      img.className = "mini-img";
      img.src = withAuthToken(thumbUrl);
      img.alt = label || "";
      img.loading = "lazy";
      img.onerror = () => {
        img.remove();
        appendImgPlaceholder();
      };
      stage.appendChild(img);
    } else if (isVidType) {
      const content = document.createElement("div");
      content.className = "mini-content";
      content.style.background = "linear-gradient(135deg, #111827, #1f2937)";
      const vb = document.createElement("div");
      vb.className = "mini-video-badge";
      vb.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg><span>Video</span>';
      content.appendChild(vb);
      stage.appendChild(content);
    } else if (isImgType) {
      appendImgPlaceholder();
    } else if (isLt) {
      const t = (st && st.theme) || {};
      stage.style.backgroundImage = "linear-gradient(45deg, #2a2d32 25%, transparent 25%), linear-gradient(-45deg, #2a2d32 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #2a2d32 75%), linear-gradient(-45deg, transparent 75%, #2a2d32 75%)";
      stage.style.backgroundSize = "10px 10px";
      stage.style.backgroundPosition = "0 0, 0 5px, 5px -5px, -5px 0px";
      stage.style.backgroundColor = "#1a1c20";
      const wrap = document.createElement("div");
      const botPad = t.songLtBottomPad !== undefined ? Number(t.songLtBottomPad) : 8;
      const barH = t.songLtHeight !== undefined ? Number(t.songLtHeight) : 11;
      wrap.style.cssText = "position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end;padding-bottom:" + botPad + "%;box-sizing:border-box;";
      const bar = document.createElement("div");
      bar.style.cssText = "width:100%;min-height:" + Math.max(20, barH * 1.4) + "%;display:flex;align-items:center;justify-content:center;padding:2px 6px;box-sizing:border-box;overflow:hidden;";
      const ltType = t.songLtBgType || "transparent";
      const op = t.songLtBgOpacity !== undefined ? Number(t.songLtBgOpacity) : 0.72;
      if (ltType === "color") {
        const hex = String(t.songLtBgColor || "#000000").replace("#", "");
        let rgba = "rgba(0,0,0," + op + ")";
        if (/^[0-9a-fA-F]{6}$/.test(hex)) {
          rgba = "rgba(" + parseInt(hex.slice(0,2),16) + "," + parseInt(hex.slice(2,4),16) + "," + parseInt(hex.slice(4,6),16) + "," + op + ")";
        }
        bar.style.backgroundColor = rgba;
      } else if (ltType === "image" && t.songLtBgImage) {
        bar.style.backgroundImage = 'url("' + withAuthToken(t.songLtBgImage) + '")';
        bar.style.backgroundSize = "100% 100%";
      }
      const tx = document.createElement("div");
      tx.style.cssText = "width:100%;max-width:94%;font-family:'TamilBibleFont',Arial,sans-serif;font-size:clamp(5.5px, 2.5cqw, 11px);line-height:1.26;white-space:pre-line;word-break:keep-all;overflow-wrap:anywhere;text-shadow:0 1px 4px rgba(0,0,0,0.9);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;";
      tx.style.color = (style && style.textColor) || "#ffffff";
      tx.style.textAlign = (style && style.textAlign) || "center";
      tx.style.fontWeight = (style && style.bold === false) ? "400" : "700";
      tx.style.fontStyle = (style && style.italic) ? "italic" : "normal";
      tx.textContent = text || "";
      bar.appendChild(tx);
      wrap.appendChild(bar);
      stage.appendChild(wrap);
    } else {
      stage.appendChild(buildMiniBg(st, isSong));
      const content = document.createElement("div");
      content.className = "mini-content";
      const t = (st && st.theme) || {};
      const activeBgType = isSong ? (t.songBgType || t.bgType) : t.bgType;
      const defaultTxt = isSong ? (t.songTextColor || t.textColor) : t.textColor;
      const resolvedColor = (style && style.textColor) || defaultTxt || (activeBgType === "white" ? "#000" : "#fff");
      content.style.color = resolvedColor;
      if (resolvedColor === "#000" || resolvedColor === "#000000") content.style.textShadow = "none";

      if (indexText || tamilText || englishText) {
        if (indexText) {
          const refEl = document.createElement("div");
          refEl.className = "mini-ref";
          refEl.textContent = indexText;
          if (t.refUnderlineColor) refEl.style.borderBottomColor = t.refUnderlineColor;
          content.appendChild(refEl);
        }
        const wrap = document.createElement("div");
        wrap.className = "mini-verse-wrap";
        const engFirst = (primaryTranslation || t.primaryTranslation) === "English";
        const addBlock = (val, cls) => {
          if (!val) return;
          const el = document.createElement("div");
          el.className = "mini-text " + cls;
          el.textContent = val;
          if (style) {
            el.style.fontWeight = style.bold === false ? "400" : (cls === "eng" ? "600" : "700");
            el.style.fontStyle = style.italic ? "italic" : "normal";
            el.style.textDecoration = style.underline ? "underline" : "none";
            el.style.textAlign = style.textAlign || "center";
          }
          wrap.appendChild(el);
        };
        if (engFirst) {
          addBlock(englishText, "eng");
          addBlock(tamilText, "tam");
        } else {
          addBlock(tamilText, "tam");
          addBlock(englishText, "eng");
        }
        content.appendChild(wrap);
      } else {
        const tx = document.createElement("div");
        tx.className = "mini-text";
        tx.textContent = text || label || "";
        if (style) {
          tx.style.fontWeight = style.bold === false ? "400" : "700";
          tx.style.fontStyle = style.italic ? "italic" : "normal";
          tx.style.textDecoration = style.underline ? "underline" : "none";
          tx.style.textAlign = style.textAlign || "center";
        }
        content.appendChild(tx);
      }
      stage.appendChild(content);
    }

    card.appendChild(stage);
    card.onclick = onClick;
    return card;
  }

  function renderSongs(st, titleEl, backBtn, listBody) {
    const allSongs = Array.isArray(st.songs) ? st.songs : [];
    const openSong = selectedSongId ? allSongs.find((s) => s.id === selectedSongId) : null;

    if (openSong) {
      titleEl.textContent = openSong.name || "Song";
      backBtn.style.display = "inline-block";
      backBtn.textContent = "← Songs";
      listBody.innerHTML = "";

      // Fullscreen | LT (2-Line) switch bar inside OBS Dock
      const modeBar = document.createElement("div");
      modeBar.style.cssText = "display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-bottom:8px;padding:3px;border-radius:7px;background:var(--surface);border:1px solid var(--border);";
      [
        { id: "fullscreen", label: "Fullscreen" },
        { id: "lt", label: "LT (2-Line)" },
      ].forEach((m) => {
        const btn = document.createElement("button");
        btn.type = "button";
        const active = songDockSubMode === m.id;
        btn.textContent = m.label;
        btn.style.cssText = "cursor:pointer;padding:5px 8px;border-radius:5px;border:none;font-size:11px;font-weight:" + (active ? "700" : "500") + ";background:" + (active ? "var(--accent-soft)" : "transparent") + ";color:" + (active ? "var(--accent)" : "var(--muted)") + ";";
        btn.onclick = () => {
          songDockSubMode = m.id;
          renderState(latestState);
        };
        modeBar.appendChild(btn);
      });
      listBody.appendChild(modeBar);

      const isLtMode = songDockSubMode === "lt";
      const slides = isLtMode
        ? (Array.isArray(openSong.ltSlides) ? openSong.ltSlides : [])
        : (Array.isArray(openSong.slides) ? openSong.slides : []);
      if (slides.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = isLtMode ? "No 2-line LT slides in this song" : "No slides in this song";
        listBody.appendChild(empty);
        return;
      }
      const grid = document.createElement("div");
      grid.className = "preview-grid";
      slides.forEach((sl, idx) => {
        const live = isLtMode
          ? (st.liveLtSongId === openSong.id && st.liveLtSlideId === sl.id)
          : (st.liveSongId === openSong.id && st.liveSlideId === sl.id);
        const chorus = isChorus(sl.group);
        grid.appendChild(
          createMiniSlideCard({
            label: (isLtMode ? "LT " : "") + (idx + 1) + (sl.group && !(sl.isInheritedTag && chorus) ? ". " + sl.group : ""),
            text: String(sl.text || ""),
            chorus,
            live,
            isSong: !isLtMode,
            isLt: isLtMode,
            style: sl,
            st,
            onClick: () =>
              sendAction(
                isLtMode
                  ? { type: "selectSongLtSlide", songId: openSong.id, slideId: sl.id }
                  : { type: "selectSongSlide", songId: openSong.id, slideId: sl.id }
              ),
          })
        );
      });
      listBody.appendChild(grid);
      const sel = listBody.querySelector(".live");
      if (sel) sel.scrollIntoView({ block: "nearest" });
      return;
    }

    selectedSongId = null;
    titleEl.textContent = "Songs (" + allSongs.length + ")";
    backBtn.style.display = "none";
    listBody.innerHTML = "";

    // Sort dropdown bar matching Songs tab (A → Z | Z → A | Recent)
    const sortRow = document.createElement("div");
    sortRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;";
    const sortLbl = document.createElement("span");
    sortLbl.style.cssText = "font-size:10px;font-weight:700;text-transform:uppercase;color:var(--muted);letter-spacing:0.04em;";
    sortLbl.textContent = "Sort Songs";
    sortRow.appendChild(sortLbl);

    const sortSel = document.createElement("select");
    sortSel.title = "Sort songs";
    sortSel.style.cssText = "padding:4px 6px;border-radius:6px;border:1px solid var(--border);background:var(--card);color:var(--text);font-size:11px;font-weight:600;cursor:pointer;outline:none;";
    [
      { value: "name-asc", label: "A → Z" },
      { value: "name-desc", label: "Z → A" },
      { value: "updated", label: "Recent" },
    ].forEach((opt) => {
      const o = document.createElement("option");
      o.value = opt.value;
      o.textContent = opt.label;
      if (songSortBy === opt.value) o.selected = true;
      sortSel.appendChild(o);
    });
    sortSel.onchange = () => {
      songSortBy = sortSel.value;
      try { localStorage.setItem("obs_dock_song_sort", songSortBy); } catch {}
      renderState(latestState);
    };
    sortRow.appendChild(sortSel);
    listBody.appendChild(sortRow);

    const sortFn = (a, b) => {
      if (songSortBy === "name-desc") return String(b.name || "").localeCompare(String(a.name || ""));
      if (songSortBy === "updated") return String(b.updatedAt || "").localeCompare(String(a.updatedAt || ""));
      return String(a.name || "").localeCompare(String(b.name || ""));
    };

    const q = songQuery.trim().toLowerCase();
    let ordered = [];
    if (!q) {
      ordered = [...allSongs].sort(sortFn);
    } else {
      const titleHits = [];
      const lyricHits = [];
      for (const s of allSongs) {
        const nameHit = String(s.name || "").toLowerCase().includes(q) || String(s.fileName || "").toLowerCase().includes(q);
        const fsHit = Array.isArray(s.slides) && s.slides.some((sl) => String(sl.text || "").toLowerCase().includes(q));
        const ltHit = Array.isArray(s.ltSlides) && s.ltSlides.some((sl) => String(sl.text || "").toLowerCase().includes(q));
        if (nameHit) titleHits.push(s);
        else if (fsHit || ltHit) lyricHits.push(s);
      }
      ordered = [...titleHits.sort(sortFn), ...lyricHits.sort(sortFn)];
    }

    // Pin currently presenting song (Fullscreen or LT) at top
    const activePinId = st.liveSongId || st.liveLtSongId;
    if (activePinId) {
      const idx = ordered.findIndex((s) => s.id === activePinId);
      if (idx > 0) {
        const [pinned] = ordered.splice(idx, 1);
        ordered.unshift(pinned);
      }
    }

    if (ordered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = q ? 'No songs match "' + songQuery + '"' : "No songs yet — add or import in the app.";
      listBody.appendChild(empty);
      return;
    }

    ordered.forEach((s) => {
      const isFsLive = st.liveSongId === s.id;
      const isLtLive = st.liveLtSongId === s.id;
      const pinned = isFsLive || isLtLive;
      const d = document.createElement("div");
      d.className = "item" + (pinned ? " pinned" : "");
      const row = document.createElement("div");
      row.className = "item-row";
      const main = document.createElement("div");
      main.className = "item-main";
      main.innerHTML = highlight(s.name || "Untitled", songQuery);
      row.appendChild(main);
      if (pinned) {
        const badge = document.createElement("span");
        badge.className = "item-badge";
        badge.style.cssText = "color:var(--accent);border-color:var(--accent-border);background:var(--accent-soft);";
        badge.textContent = isFsLive && isLtLive ? "Live FS+LT" : (isLtLive ? "Live LT" : "Pinned");
        row.appendChild(badge);
      }
      d.appendChild(row);

      const lyricHit = q && !String(s.name || "").toLowerCase().includes(q) ? findLyricMatch(s, q) : null;
      const meta = document.createElement("div");
      meta.className = "item-meta";
      if (lyricHit) {
        meta.innerHTML = highlight(lyricHit, songQuery);
      } else {
        const fsCnt = (s.slides || []).length;
        const ltCnt = (s.ltSlides || []).length;
        meta.textContent = fsCnt + " slide" + (fsCnt === 1 ? "" : "s") + (ltCnt > 0 ? " · " + ltCnt + " LT" : "");
      }
      d.appendChild(meta);
      d.onclick = () => {
        selectedSongId = s.id;
        renderState(latestState);
      };
      listBody.appendChild(d);
    });
  }

  function renderState(st) {
    latestState = st;
    if (st && st.theme && st.theme.width && st.theme.height) {
      document.documentElement.style.setProperty("--slide-ar", st.theme.width + " / " + st.theme.height);
    }
    updateStatusPill(st);
    const titleEl = document.getElementById("listTitle");
    const backBtn = document.getElementById("backBtn");
    const listBody = document.getElementById("listBody");

    if (dockMode === "songs") {
      renderSongs(st, titleEl, backBtn, listBody);
      return;
    }

    if (dockMode === "playlist") {
      titleEl.textContent = st.playlistName || "Playlist";
      backBtn.style.display = "none";
      listBody.innerHTML = "";
      const items = st.playlistItems || [];
      if (items.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = "No items in selected playlist";
        listBody.appendChild(empty);
      } else {
        const grid = document.createElement("div");
        grid.className = "preview-grid";
        items.forEach((it) => {
          const isLive = it.id === st.playlistActiveId;
          grid.appendChild(
            createMiniSlideCard({
              label: it.label || "Slide",
              badge: it.type === "file"
                ? (String(it.fileType || "").toLowerCase().startsWith("video") ? "VIDEO" : "IMG")
                : (it.type === "custom" ? "CUSTOM" : ""),
              text: it.previewText || "",
              indexText: it.indexText || "",
              tamilText: it.tamilText || "",
              englishText: it.englishText || "",
              primaryTranslation: it.primaryTranslation || "",
              live: isLive,
              fileType: it.type === "file" ? (it.fileType || "image") : null,
              thumbUrl: it.thumbUrl || "",
              style: it.slideStyle || null,
              st,
              onClick: () => sendAction({ type: "selectPlaylistItem", id: it.id }),
            })
          );
        });
        listBody.appendChild(grid);
      }
      const sel = listBody.querySelector(".live");
      if (sel) sel.scrollIntoView({ block: "nearest" });
      return;
    }

    if (viewLevel === "books") {
      titleEl.textContent = "Books";
      backBtn.style.display = "none";
      listBody.innerHTML = "";
      (st.booksList || []).forEach((b) => {
        const d = document.createElement("div");
        d.className = "item" + (b === st.selectedBook ? " selected" : "");
        const main = document.createElement("div");
        main.className = "item-main";
        main.textContent = b;
        d.appendChild(main);
        d.onclick = () => {
          sendAction({ type: "selectBook", book: b });
          viewLevel = "chapters";
          renderState({ ...st, selectedBook: b });
        };
        listBody.appendChild(d);
      });
    } else if (viewLevel === "chapters") {
      titleEl.textContent = st.selectedBook || "Chapters";
      backBtn.style.display = "inline-block";
      backBtn.textContent = "← Books";
      listBody.innerHTML = "";
      const grid = document.createElement("div");
      grid.className = "num-grid";
      const cCount = Number(st.chapterCount || 0);
      for (let i = 1; i <= cCount; i++) {
        const d = document.createElement("div");
        d.className = "num-item" + (i === Number(st.selectedChapter) ? " selected" : "");
        d.textContent = String(i);
        d.onclick = () => {
          sendAction({ type: "selectChapter", chapter: i });
          viewLevel = "verses";
          renderState({ ...st, selectedChapter: i });
        };
        grid.appendChild(d);
      }
      listBody.appendChild(grid);
    } else {
      titleEl.textContent = (st.selectedBook || "") + " " + (st.selectedChapter || "");
      backBtn.style.display = "inline-block";
      backBtn.textContent = "← Chapters";
      listBody.innerHTML = "";
      const grid = document.createElement("div");
      grid.className = "num-grid";
      const vCount = Number(st.verseCount || 0);
      for (let i = 1; i <= vCount; i++) {
        const d = document.createElement("div");
        d.className = "num-item" + (i === Number(st.selectedVerse) ? " selected" : "");
        d.textContent = String(i);
        d.onclick = () => sendAction({ type: "selectVerse", verse: i });
        grid.appendChild(d);
      }
      listBody.appendChild(grid);
    }

    const sel = listBody.querySelector(".selected");
    if (sel) sel.scrollIntoView({ block: "nearest" });
  }

  function startApp() {
    document.getElementById("authScreen").style.display = "none";
    document.getElementById("dockApp").style.display = "flex";

    api("/api/state").then(renderState).catch(() => {});

    const es = new EventSource("/api/events" + (token ? "?token=" + encodeURIComponent(token) : ""));
    es.onmessage = (ev) => {
      try { renderState(JSON.parse(ev.data)); } catch {}
    };

    const tabBible = document.getElementById("tabBible");
    const tabPlaylist = document.getElementById("tabPlaylist");
    const tabSongs = document.getElementById("tabSongs");
    const searchInput = document.getElementById("searchInput");
    const clearSearchBtn = document.getElementById("clearSearchBtn");

    const setMode = (mode) => {
      dockMode = mode;
      tabBible.classList.toggle("active", mode === "bible");
      tabPlaylist.classList.toggle("active", mode === "playlist");
      tabSongs.classList.toggle("active", mode === "songs");
      if (mode === "songs") {
        searchInput.placeholder = "Filter songs & lyrics...";
        searchInput.value = songQuery;
      } else {
        searchInput.placeholder = "Reference e.g. jn03 16";
        searchInput.value = "";
      }
      clearSearchBtn.style.display = searchInput.value ? "block" : "none";
      if (latestState) renderState(latestState);
    };

    tabBible.onclick = () => setMode("bible");
    tabPlaylist.onclick = () => setMode("playlist");
    tabSongs.onclick = () => setMode("songs");

    document.getElementById("backBtn").onclick = () => {
      if (dockMode === "songs") {
        selectedSongId = null;
      } else if (viewLevel === "verses") {
        viewLevel = "chapters";
      } else {
        viewLevel = "books";
      }
      if (latestState) renderState(latestState);
    };

    const doBibleSearch = () => {
      const q = searchInput.value.trim();
      if (q) sendAction({ type: "search", query: q });
    };

    searchInput.addEventListener("input", () => {
      clearSearchBtn.style.display = searchInput.value ? "block" : "none";
      if (dockMode === "songs") {
        songQuery = searchInput.value;
        selectedSongId = null;
        if (latestState) renderState(latestState);
      }
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && dockMode !== "songs") doBibleSearch();
    });
    clearSearchBtn.onclick = () => {
      searchInput.value = "";
      clearSearchBtn.style.display = "none";
      if (dockMode === "songs") {
        songQuery = "";
        if (latestState) renderState(latestState);
      }
      searchInput.focus();
    };

    document.getElementById("prevBtn").onclick = () => {
      const t = dockMode === "songs"
        ? (songDockSubMode === "lt" ? "prevSongLtSlide" : "prevSongSlide")
        : (dockMode === "playlist" ? "prevPlaylistItem" : "prevVerse");
      sendAction({ type: t });
    };
    document.getElementById("nextBtn").onclick = () => {
      const t = dockMode === "songs"
        ? (songDockSubMode === "lt" ? "nextSongLtSlide" : "nextSongSlide")
        : (dockMode === "playlist" ? "nextPlaylistItem" : "nextVerse");
      sendAction({ type: t });
    };
    document.getElementById("blankBtn").onclick = () => sendAction({ type: "blankPresentation" });
    document.getElementById("closeBtn").onclick = () => sendAction({ type: "closePresentation" });

    // Keyboard arrow navigation inside OBS Dock (works across Bible, Playlist, Songs FS & LT)
    document.addEventListener("keydown", (e) => {
      const tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (document.activeElement && document.activeElement.isContentEditable)) {
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        document.getElementById("nextBtn").click();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        document.getElementById("prevBtn").click();
      } else if (e.key === "Escape") {
        e.preventDefault();
        document.getElementById("blankBtn").click();
      }
    });
  }

  async function init() {
    try {
      await api("/api/state");
      startApp();
    } catch {
      document.getElementById("authScreen").style.display = "flex";
      document.getElementById("dockApp").style.display = "none";
    }
  }

  document.getElementById("pwBtn").onclick = async () => {
    token = document.getElementById("pwInput").value.trim();
    try {
      await api("/api/state");
      document.getElementById("pwErr").textContent = "";
      startApp();
    } catch {
      document.getElementById("pwErr").textContent = "Invalid password";
    }
  };
  document.getElementById("pwInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") document.getElementById("pwBtn").click();
  });

  init();
</script>
</body>
</html>`;

  const start = () => {
    if (server || !config.enabled) return;
    server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url, `http://127.0.0.1:${activePort}`);
      const pathname = reqUrl.pathname;

      if (pathname === "/obs-dock") {
        if (isTokenValid(req, reqUrl)) {
          res.setHeader("Set-Cookie", `obs_token=${encodeURIComponent(config.password)}; Path=/; HttpOnly; SameSite=Lax`);
        }
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store, no-cache, must-revalidate",
        });
        res.end(getDockHtml());
        return;
      }

      // Serve bundled wallpaper / template backgrounds safely for mini slide previews
      if (pathname.startsWith("/templates/") || pathname.startsWith("/wallpapers/")) {
        const rel = decodeURIComponent(pathname).replace(/^\/+/, "");
        const rootDir = app.isPackaged ? path.join(__dirname, "../dist") : path.join(__dirname, "../public");
        const full = path.resolve(rootDir, rel);
        if (full.startsWith(path.resolve(rootDir)) && fs.existsSync(full) && fs.statSync(full).isFile()) {
          const ext = path.extname(full).toLowerCase();
          const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
          res.writeHead(200, { "Content-Type": mime, "Cache-Control": "public, max-age=86400" });
          fs.createReadStream(full).pipe(res);
          return;
        }
      }

      if (!isTokenValid(req, reqUrl)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized" }));
        return;
      }

      // Serve Tamil presentation font safely so dock mini-slides match app typography
      if (pathname === "/fonts/NotoSansTamil-SemiBold.ttf") {
        const fontCandidates = [
          path.join(__dirname, "fonts/NotoSansTamil-SemiBold.ttf"),
          path.join(__dirname, "../public/fonts/static/NotoSansTamil-SemiBold.ttf"),
          path.join(__dirname, "../dist/fonts/static/NotoSansTamil-SemiBold.ttf"),
        ];
        const foundFont = fontCandidates.find((f) => fs.existsSync(f));
        if (foundFont) {
          res.writeHead(200, { "Content-Type": "font/ttf", "Cache-Control": "public, max-age=86400" });
          fs.createReadStream(foundFont).pipe(res);
          return;
        }
      }

      if ((pathname === "/api/bg" || pathname === "/api/song-bg" || pathname === "/api/song-lt-bg") && req.method === "GET") {
        const entry = pathname === "/api/song-bg" ? bgCaches.song : (pathname === "/api/song-lt-bg" ? bgCaches.songLt : bgCaches.bible);
        if (!entry.buf) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": entry.mime,
          "Cache-Control": "public, max-age=3600",
        });
        res.end(entry.buf);
        return;
      }

      if (pathname === "/api/item-img" && req.method === "GET") {
        const id = reqUrl.searchParams.get("id") || "";
        const entry = itemThumbCache.get(id);
        if (!entry) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": entry.mime,
          "Cache-Control": "public, max-age=3600",
        });
        res.end(entry.buf);
        return;
      }

      if (pathname === "/api/local-image" && req.method === "GET") {
        const rawPath = reqUrl.searchParams.get("path") || "";
        const fullPath = resolveLocalImagePath(rawPath);
        if (!fullPath || !fs.existsSync(fullPath)) {
          res.writeHead(404);
          res.end();
          return;
        }
        const ext = path.extname(fullPath).toLowerCase();
        const mime =
          ext === ".png" ? "image/png" :
          ext === ".webp" ? "image/webp" :
          ext === ".gif" ? "image/gif" :
          ext === ".bmp" ? "image/bmp" : "image/jpeg";
        res.writeHead(200, { "Content-Type": mime, "Cache-Control": "public, max-age=3600" });
        fs.createReadStream(fullPath).pipe(res);
        return;
      }

      if (pathname === "/api/state" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(currentState));
        return;
      }

      if (pathname === "/api/events" && req.method === "GET") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.write(`data: ${JSON.stringify(currentState)}\n\n`);
        sseClients.add(res);
        req.on("close", () => sseClients.delete(res));
        return;
      }

      if (pathname === "/api/action" && req.method === "POST") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 16384) req.destroy();
        });
        req.on("end", () => {
          try {
            const action = JSON.parse(body || "{}");
            const mainWin = getMainWin();
            if (mainWin && !mainWin.isDestroyed()) {
              mainWin.webContents.send("obs-action", action);
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
          } catch {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Invalid JSON" }));
          }
        });
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
    });

    const tryListen = (port) => {
      activePort = port;
      server.once("error", (err) => {
        if (err.code === "EADDRINUSE" && port < 3950) {
          tryListen(port + 1);
        } else {
          console.warn("[OBS] Server error:", err.message);
        }
      });
      server.listen(port, "127.0.0.1", () => {
        console.log(`[OBS] Dock server listening at http://127.0.0.1:${port}/obs-dock`);
      });
    };

    tryListen(3940);
  };

  const stop = () => {
    for (const res of sseClients) {
      try { res.end(); } catch {}
    }
    sseClients.clear();
    if (server) {
      try { server.close(); } catch {}
      server = null;
    }
  };

  const getInfo = () => ({
    enabled: config.enabled,
    port: activePort,
    password: config.password,
    baseDockUrl: `http://127.0.0.1:${activePort}/obs-dock`,
    dockUrl: `http://127.0.0.1:${activePort}/obs-dock?token=${encodeURIComponent(config.password)}`,
  });

  const setEnabled = (enabled) => {
    config.enabled = !!enabled;
    saveConfig();
    if (config.enabled) start();
    else stop();
    return getInfo();
  };

  const setPassword = (pw) => {
    const clean = String(pw || "").trim();
    if (clean) {
      config.password = clean;
      saveConfig();
    }
    return getInfo();
  };

  const regeneratePassword = () => {
    config.password = crypto.randomBytes(4).toString("hex");
    saveConfig();
    return getInfo();
  };

  return {
    start,
    stop,
    updateState,
    getInfo,
    setEnabled,
    setPassword,
    regeneratePassword,
  };
}

module.exports = { createObsServer };
