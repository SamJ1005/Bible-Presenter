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
    playlistName: "Playlist",
    playlistActiveId: null,
    playlistItems: [],
  };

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
    currentState = { ...currentState, ...(nextState || {}) };
    broadcastState();
  };

  const getDockHtml = () => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Scripture Screen - OBS Dock</title>
  <style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: "arial rounded mt", "Arial Rounded MT Bold", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #0f0e0e;
    color: #ffffff;
    height: 100vh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    user-select: none;
  }
  .topbar {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 10px 12px;
    border-bottom: 1px solid #333;
    background: #0f0e0e;
    flex-shrink: 0;
  }
  .brand {
    font-size: 18px;
    font-weight: 700;
    letter-spacing: 0.4px;
    color: #00ff99;
    white-space: nowrap;
  }
  .dock-tabs {
    display: flex;
    gap: 6px;
    padding: 6px 10px 0 10px;
    flex-shrink: 0;
  }
  .dock-tab {
    flex: 1;
    padding: 6px 8px;
    border-radius: 6px;
    border: 1px solid #333;
    background: #141414;
    color: #bbb;
    font-size: 13px;
    font-weight: 600;
    font-family: inherit;
    cursor: pointer;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }
  .dock-tab.active {
    background: rgba(0, 255, 153, 0.14);
    border-color: rgba(0, 255, 153, 0.5);
    color: #00ff99;
    font-weight: 700;
  }
  .list-panel {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    margin: 8px 10px 6px 10px;
    border: 1px solid #444;
    border-radius: 6px;
    background: #0f0e0e;
    overflow: hidden;
  }
  .list-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 10px;
    font-size: 12px;
    font-weight: 700;
    color: #00ff99;
    background: #161616;
    border-bottom: 1px solid #2c2c2c;
    gap: 8px;
    flex-shrink: 0;
  }
  .back-btn {
    background: transparent;
    border: 1px solid #444;
    border-radius: 4px;
    color: #ccc;
    padding: 2px 8px;
    font-size: 12px;
    font-family: inherit;
    cursor: pointer;
  }
  .back-btn:hover { border-color: #00ff99; color: #00ff99; }
  .list-body {
    flex: 1;
    overflow-y: auto;
    padding: 4px;
  }
  .item {
    padding: 6px 8px;
    font-size: 14px;
    border-radius: 4px;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .item:hover { background: rgba(255,255,255,0.08); }
  .item.selected {
    background: rgba(0, 255, 153, 0.22);
    color: #00ff99;
    font-weight: 700;
  }
  .num-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(46px, 1fr));
    gap: 5px;
    padding: 6px;
  }
  .num-item {
    padding: 7px 4px;
    text-align: center;
    font-size: 14px;
    border-radius: 5px;
    border: 1px solid #2c2c2c;
    background: #161616;
    cursor: pointer;
  }
  .num-item:hover { border-color: #00ff99; background: rgba(0,255,153,0.1); }
  .num-item.selected {
    background: rgba(0, 255, 153, 0.25);
    border-color: #00ff99;
    color: #00ff99;
    font-weight: 700;
  }
  .actions-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 10px 6px 10px;
    flex-shrink: 0;
  }
  .btn-group {
    display: flex;
    align-items: stretch;
    height: 34px;
    border-radius: 6px;
    background: #121212;
    border: 1px solid #444;
    overflow: hidden;
    flex: 1;
  }
  .icon-btn {
    flex: 1;
    height: 100%;
    border: none;
    background: transparent;
    color: #ccc;
    cursor: pointer;
    font-size: 15px;
    font-weight: bold;
    font-family: inherit;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: background 0.15s ease, color 0.15s ease;
  }
  .icon-btn:hover { background: rgba(255,255,255,0.08); color: #00ff99; }
  .close-btn {
    height: 34px;
    padding: 0 12px;
    border-radius: 6px;
    border: 1px solid #555;
    background: #0f0e0e;
    color: #ffffff;
    font-size: 16px;
    font-family: inherit;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
  }
  .close-btn:hover { background: rgba(231, 76, 60, 0.18); color: #ff6b6b; border-color: #ff6b6b; }
  .search-row {
    padding: 0 10px 10px 10px;
    flex-shrink: 0;
  }
  .search-input {
    width: 100%;
    height: 34px;
    padding: 0 10px;
    border-radius: 6px;
    border: 1px solid #444;
    background: #121212;
    color: #fff;
    font-size: 13.5px;
    font-family: inherit;
    outline: none;
    user-select: text;
  }
  .search-input:focus {
    border-color: #00ff99;
    box-shadow: 0 0 0 2px rgba(0, 255, 153, 0.2);
  }
  .auth-box {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 20px;
    gap: 10px;
    text-align: center;
  }
  .auth-box input {
    width: 100%;
    max-width: 240px;
    padding: 8px 10px;
    border-radius: 6px;
    border: 1px solid #444;
    background: #1a1a1a;
    color: #fff;
    font-size: 13px;
    font-family: inherit;
  }
  .auth-box button {
    padding: 7px 16px;
    border-radius: 6px;
    border: none;
    background: #00ff99;
    color: #000;
    font-weight: 700;
    font-family: inherit;
    cursor: pointer;
  }
  ::-webkit-scrollbar { width: 8px; }
  ::-webkit-scrollbar-track { background: #111; }
  ::-webkit-scrollbar-thumb { background: #333; border-radius: 4px; }
</style>
</head>
<body>
  <div id="authScreen" class="auth-box" style="display:none;">
    <div style="font-weight:700; color:#00ff99; font-size:16px;">Scripture Screen</div>
    <div style="font-size:12px; color:#aaa;">Enter Connection Password to unlock</div>
    <input id="pwInput" type="password" placeholder="Password" />
    <button id="pwBtn" type="button">Unlock</button>
    <div id="pwErr" style="font-size:12px; color:#ff6b6b;"></div>
  </div>

  <div id="dockApp" style="display:none; flex-direction:column; height:100vh;">
    <!-- Top area: Full app name -->
    <div class="topbar">
      <span class="brand">Scripture Screen</span>
    </div>

    <!-- Bible / Playlist Switcher -->
    <div class="dock-tabs">
      <button id="tabBible" class="dock-tab active" type="button">Bible</button>
      <button id="tabPlaylist" class="dock-tab" type="button">Playlist</button>
    </div>

    <!-- Below it: Drill-down Book -> Chapter -> Verse -->
    <div class="list-panel">
      <div class="list-header">
        <span id="listTitle">Books</span>
        <button id="backBtn" class="back-btn" type="button" style="display:none;">← Back</button>
      </div>
      <div id="listBody" class="list-body"></div>
    </div>

    <!-- Action buttons row (Search, Prev-Next, Close with same app icon style) -->
    <div class="actions-row">
      <div class="btn-group">
        <button id="searchBtn" class="icon-btn" type="button" title="Search Verse">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
        </button>
        <button id="prevBtn" class="icon-btn" type="button" title="Previous Verse">🡨</button>
        <button id="nextBtn" class="icon-btn" type="button" title="Next Verse">🡪</button>
      </div>
      <button id="closeBtn" class="close-btn" type="button" title="Close Presentation">☒</button>
    </div>

    <!-- Separate search bar row below -->
    <div class="search-row">
      <input id="searchInput" class="search-input" type="text" placeholder="Reference jn03 16" />
    </div>
  </div>

<script>
  const params = new URLSearchParams(window.location.search);
  let token = params.get("token") || "";
  let viewLevel = "books"; // "books" | "chapters" | "verses"
  let dockMode = "bible"; // "bible" | "playlist"
  let latestState = null;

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

  function renderState(st) {
    latestState = st;
    const titleEl = document.getElementById("listTitle");
    const backBtn = document.getElementById("backBtn");
    const listBody = document.getElementById("listBody");

    if (dockMode === "playlist") {
      titleEl.textContent = st.playlistName || "Playlist";
      backBtn.style.display = "none";
      listBody.innerHTML = "";
      const items = st.playlistItems || [];
      if (items.length === 0) {
        const empty = document.createElement("div");
        empty.style.cssText = "padding:14px 10px; font-size:12px; color:#777; text-align:center;";
        empty.textContent = "No items in selected playlist";
        listBody.appendChild(empty);
      } else {
        items.forEach((it) => {
          const d = document.createElement("div");
          d.className = "item" + (it.id === st.playlistActiveId ? " selected" : "");
          d.textContent = it.label;
          d.onclick = () => {
            sendAction({ type: "selectPlaylistItem", id: it.id });
          };
          listBody.appendChild(d);
        });
      }
    } else if (viewLevel === "books") {
      titleEl.textContent = "Books";
      backBtn.style.display = "none";
      listBody.innerHTML = "";
      (st.booksList || []).forEach((b) => {
        const d = document.createElement("div");
        d.className = "item" + (b === st.selectedBook ? " selected" : "");
        d.textContent = b;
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
        d.onclick = () => {
          sendAction({ type: "selectVerse", verse: i });
        };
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
    const setMode = (mode) => {
      dockMode = mode;
      tabBible.classList.toggle("active", mode === "bible");
      tabPlaylist.classList.toggle("active", mode === "playlist");
      if (latestState) renderState(latestState);
      api("/api/state").then(renderState).catch(() => {});
    };
    tabBible.onclick = () => setMode("bible");
    tabPlaylist.onclick = () => setMode("playlist");

    document.getElementById("backBtn").onclick = () => {
      if (viewLevel === "verses") viewLevel = "chapters";
      else viewLevel = "books";
      if (latestState) renderState(latestState);
    };

    const searchInput = document.getElementById("searchInput");
    const doSearch = () => {
      const q = searchInput.value.trim();
      if (q) sendAction({ type: "search", query: q });
    };
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") doSearch();
    });
    document.getElementById("searchBtn").onclick = doSearch;
    document.getElementById("prevBtn").onclick = () => sendAction({ type: dockMode === "playlist" ? "prevPlaylistItem" : "prevVerse" });
    document.getElementById("nextBtn").onclick = () => sendAction({ type: dockMode === "playlist" ? "nextPlaylistItem" : "nextVerse" });
    document.getElementById("closeBtn").onclick = () => sendAction({ type: "closePresentation" });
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

      if (!isTokenValid(req, reqUrl)) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Unauthorized" }));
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
