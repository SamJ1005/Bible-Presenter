// electron/live-output-server.js
// Hosts a live browser-viewable mirror of the current presentation output
// on localhost and LAN IPs so operators can check output across devices.

const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const MIME_MAP = {
  ".ttf": "font/ttf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
};

function getLanIpv4Addresses() {
  const result = [];
  try {
    const nets = os.networkInterfaces();
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        if (!net || net.family !== "IPv4" || net.internal) continue;
        // Skip APIPA / link-local 169.254.x.x addresses (unreachable from other devices)
        if (net.address.startsWith("169.254.")) continue;
        result.push(net.address);
      }
    }
  } catch {}
  // Prefer standard LAN subnets (192.168.x.x, then 10.x.x.x, then 172.16-31.x.x)
  const rank = (ip) => {
    if (ip.startsWith("192.168.")) return 0;
    if (ip.startsWith("10.")) return 1;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
    return 3;
  };
  return [...new Set(result)].sort((a, b) => rank(a) - rank(b));
}

function getOutputViewerHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Scripture Screen — Live Output</title>
<style>
  @font-face {
    font-family: "TamilBibleFont";
    src: url("/fonts/static/NotoSansTamil-SemiBold.ttf") format("truetype");
    font-weight: normal;
    font-style: normal;
    font-display: block;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #000;
    color: #fff;
    font-family: Arial, sans-serif;
  }
  #viewport {
    position: relative;
    width: 100vw;
    height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #000;
    overflow: hidden;
  }
  #scaleBox {
    position: relative;
    flex-shrink: 0;
  }
  #canvas {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: top left;
    overflow: hidden;
    background: #000;
  }
  #bgLayer {
    position: absolute;
    inset: 0;
    background-position: center;
    background-repeat: no-repeat;
    background-size: 100% 100%;
    z-index: 0;
  }
  #content {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  #refArea {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }
  #refText {
    font-family: "TamilBibleFont", Arial, sans-serif;
    font-weight: bold;
    text-decoration: underline;
    text-decoration-skip-ink: none;
    white-space: nowrap;
  }
  #verseArea {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  #verseBox {
    width: 100%;
    max-height: 94%;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    overflow: hidden;
  }
  #tamilText {
    font-family: "TamilBibleFont", Arial, sans-serif;
    font-weight: 900;
    line-height: 1.28;
    word-break: keep-all;
    overflow-wrap: anywhere;
    width: 100%;
  }
  #englishText {
    font-weight: 600;
    line-height: 1.35;
    word-break: keep-all;
    overflow-wrap: anywhere;
    width: 100%;
  }
  #mediaImg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    z-index: 5;
    display: none;
    background: #000;
  }
  #watermark {
    position: absolute;
    z-index: 6;
    pointer-events: none;
  }
  #badge {
    position: fixed;
    top: 10px;
    right: 12px;
    z-index: 50;
    font: 600 11px/1 system-ui, sans-serif;
    padding: 5px 9px;
    border-radius: 999px;
    background: rgba(0,0,0,0.55);
    color: #00ff99;
    border: 1px solid rgba(0,255,153,0.35);
    opacity: 0.7;
    transition: opacity 0.2s;
  }
  #badge.off { color: #ff8a80; border-color: rgba(255,138,128,0.4); }
  #fsBtn {
    position: fixed;
    bottom: 14px;
    right: 14px;
    z-index: 50;
    font: 600 12px/1 system-ui, sans-serif;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid rgba(255,255,255,0.28);
    background: rgba(0,0,0,0.62);
    color: #fff;
    cursor: pointer;
    opacity: 0.75;
    transition: opacity 0.2s, background 0.2s;
  }
  #fsBtn:hover { opacity: 1; background: rgba(0,255,153,0.2); border-color: #00ff99; }
  :fullscreen #fsBtn, :fullscreen #badge { opacity: 0; pointer-events: none; }
  :fullscreen #viewport { cursor: none; }
  #customArea {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    display: none;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 4% 6%;
    box-sizing: border-box;
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
</style>
</head>
<body>
<div id="badge">● Connecting…</div>
<button id="fsBtn" type="button" title="Toggle Fullscreen (or press F / double-click)">⛶ Fullscreen</button>
<div id="viewport">
  <div id="scaleBox">
    <div id="canvas">
      <div id="bgLayer"></div>
      <img id="mediaImg" alt="" />
      <div id="customArea"></div>
      <div id="content">
        <div id="refArea"><div id="refText"></div></div>
        <div id="verseArea"><div id="verseBox"><div id="tamilText"></div><div id="englishText"></div></div></div>
      </div>
      <div id="watermark"></div>
    </div>
  </div>
</div>
<script>
  const PRESETS = {
    small: { tamil: 8.2, eng: 6.5, min: 0 },
    medium: { tamil: 6.2, eng: 5.2, min: 3.5 },
    large: { tamil: 4.7, eng: 3.9, min: 2.8 },
    huge: { tamil: 9.8, eng: 7.8, min: 3.0 },
    multi2: { tamil: 5.5, eng: 4.5, min: 3.0 },
    multi3: { tamil: 5.0, eng: 4.0, min: 2.8 },
    multi: { tamil: 4.2, eng: 3.5, min: 2.0 },
  };
  let lastPayload = null;

  function resolveDims(p) {
    const d = (p && (p.presentationDimensions || (p.settings && p.settings.presentationDimensions))) || {};
    const w = Number(d.width) > 0 ? Number(d.width) : 1920;
    const h = Number(d.height) > 0 ? Number(d.height) : 1080;
    return { w, h };
  }

  function applyScale(w, h) {
    const vpW = window.innerWidth;
    const vpH = window.innerHeight;
    const scale = Math.min(vpW / w, vpH / h);
    const scaleBox = document.getElementById("scaleBox");
    const canvas = document.getElementById("canvas");
    scaleBox.style.width = (w * scale) + "px";
    scaleBox.style.height = (h * scale) + "px";
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
    canvas.style.transform = "scale(" + scale + ")";
  }

  function safeImgUrl(img) {
    if (!img || typeof img !== "string") return "";
    if (/^(https?:|data:|\\/bg-cache\\/)/i.test(img)) return img;
    let norm = img.replace(/\\\\/g, "/").replace(/^\\//, "");
    if (norm.startsWith("public/")) norm = norm.slice(7);
    if (norm.startsWith("dist/")) norm = norm.slice(5);
    if (norm.startsWith("templates/") || norm.startsWith("wallpapers/")) return "/" + norm;
    return "";
  }

  function render(p) {
    lastPayload = p;
    const { w, h } = resolveDims(p);
    applyScale(w, h);
    const vw = w / 100;
    const vh = h / 100;

    const bg = document.getElementById("bgLayer");
    const mediaImg = document.getElementById("mediaImg");
    const content = document.getElementById("content");
    const refArea = document.getElementById("refArea");
    const refText = document.getElementById("refText");
    const verseArea = document.getElementById("verseArea");
    const verseBox = document.getElementById("verseBox");
    const tamil = document.getElementById("tamilText");
    const eng = document.getElementById("englishText");
    const wm = document.getElementById("watermark");

    const s = (p && p.settings) || p || {};
    const bgType = (p && p.presentationBgType) || s.presentationBgType || "black";
    const bgFit = (p && p.presentationBgFit) || s.presentationBgFit || "fill";
    const bgOpacity = p && p.presentationBgOpacity !== undefined ? Number(p.presentationBgOpacity) : (s.presentationBgOpacity !== undefined ? Number(s.presentationBgOpacity) : 1);
    bg.style.opacity = String(isFinite(bgOpacity) ? bgOpacity : 1);
    bg.style.backgroundSize = bgFit === "cover" ? "cover" : (bgFit === "contain" ? "contain" : "100% 100%");
    const bgUrl = safeImgUrl((p && p.presentationBgImage) || s.presentationBgImage);
    if (bgType === "image" && bgUrl) {
      bg.style.backgroundImage = 'url("' + bgUrl + '")';
      bg.style.backgroundColor = "#000";
    } else if (bgType === "white") {
      bg.style.backgroundImage = "none";
      bg.style.backgroundColor = "#fff";
    } else if (bgType === "custom") {
      bg.style.backgroundImage = "none";
      bg.style.backgroundColor = (p && p.presentationBgColor) || s.presentationBgColor || "#000";
    } else {
      bg.style.backgroundImage = "none";
      bg.style.backgroundColor = "#000";
    }

    if (!p || p.isBlank || p.closed) {
      mediaImg.style.display = "none";
      document.getElementById("customArea").style.display = "none";
      content.style.display = "none";
      wm.textContent = "";
      return;
    }

    if (p.type === "file") {
      const fUrl = safeImgUrl(p.url || (p.fileData && p.fileData.url));
      if (fUrl) {
        mediaImg.src = fUrl;
        mediaImg.style.display = "block";
      } else {
        mediaImg.style.display = "none";
      }
      document.getElementById("customArea").style.display = "none";
      content.style.display = "none";
      wm.textContent = "";
      return;
    }

    const customArea = document.getElementById("customArea");
    if (p.type === "custom") {
      const st = p.slideStyle || {};
      const m = String(p.customFontSize || "5.5vw").match(/^([\\d.]+)vw$/i);
      const fs = m ? (parseFloat(m[1]) * vw) + "px" : (p.customFontSize || (5.5 * vw) + "px");
      mediaImg.style.display = "none";
      content.style.display = "none";
      customArea.style.display = "flex";
      customArea.style.color = st.textColor || p.presentationTextColor || s.presentationTextColor || "#fff";
      customArea.style.fontFamily = st.fontFamily || '"TamilBibleFont", Arial, sans-serif';
      customArea.style.fontSize = fs;
      customArea.style.fontWeight = st.bold === false ? "400" : "700";
      customArea.style.fontStyle = st.italic ? "italic" : "normal";
      customArea.style.textDecoration = st.underline ? "underline" : "none";
      customArea.style.textAlign = st.textAlign || "center";
      customArea.style.textAlignLast = st.textAlign === "justify" ? "center" : "auto";
      const va = (st.textBox && st.textBox.vAlign) || "center";
      customArea.style.alignItems = va === "top" ? "flex-start" : (va === "bottom" ? "flex-end" : "center");
      customArea.style.lineHeight = String(st.lineHeight || 1.32);
      customArea.style.letterSpacing = st.letterSpacing ? (st.letterSpacing + "px") : "normal";
      customArea.innerHTML = p.customHtml || "";
      const trType = p.transitionType || s.transitionType || "none";
      const trDur = Number(p.transitionDuration !== undefined ? p.transitionDuration : (s.transitionDuration || 0));
      const useTr = p.enableTransition !== false && s.enableTransition !== false && trType && trType !== "none" && trDur > 0;
      if (useTr && typeof customArea.animate === "function") {
        let fromFrame = { opacity: 0, transform: "none" };
        if (trType === "blur") fromFrame = { opacity: 0, filter: "blur(16px)", transform: "scale(1.03)" };
        else if (trType === "slide" || trType === "slide-left") fromFrame = { opacity: 0.15, transform: "translateX(35%)" };
        else if (trType === "slide-right") fromFrame = { opacity: 0.15, transform: "translateX(-35%)" };
        else if (trType === "slide-up") fromFrame = { opacity: 0.15, transform: "translateY(35%)" };
        else if (trType === "spin") fromFrame = { opacity: 0, transform: "rotate(-180deg) scale(0.4)" };
        else if (trType === "zoom") fromFrame = { opacity: 0, transform: "scale(0.75)" };
        try {
          customArea.animate(
            [fromFrame, { opacity: 1, filter: "blur(0px)", transform: "none" }],
            { duration: Math.min(3000, trDur), easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
          );
        } catch {}
      }
      const wmText = p.customWatermark || s.customWatermark || "";
      wm.textContent = wmText;
      wm.style.color = customArea.style.color;
      wm.style.fontSize = (1.5 * vw) + "px";
      wm.style.bottom = ((15 / 1080) * h) + "px";
      wm.style.right = ((25 / 1920) * w) + "px";
      wm.style.opacity = String(p.watermarkOpacity !== undefined ? p.watermarkOpacity : 1);
      return;
    }

    customArea.style.display = "none";
    mediaImg.style.display = "none";
    content.style.display = "flex";

    const textColor = (p.slideStyle && p.slideStyle.textColor) || p.presentationTextColor || s.presentationTextColor || "#fff";
    refText.style.color = textColor;
    tamil.style.color = textColor;
    eng.style.color = textColor;
    refText.style.textDecorationColor = p.refUnderlineColor || s.refUnderlineColor || "#b4b4b4";

    const idx = p.index || "";
    refText.textContent = idx;
    refArea.style.display = idx ? "flex" : "none";
    refArea.style.paddingTop = (2.2 * vh) + "px";
    refArea.style.paddingBottom = (0.8 * vh) + "px";
    refText.style.fontSize = (5.0 * vw) + "px";
    let rv = 5.0;
    let rs = 0;
    while (refText.scrollWidth > w * 0.84 && rv > 2.0 && rs < 80) {
      rv -= 0.1;
      refText.style.fontSize = (rv * vw) + "px";
      rs++;
    }

    const tOn = p.tamilEnabled !== false && Boolean(p.tamilText);
    const eOn = p.englishEnabled !== false && Boolean(p.englishText);
    tamil.style.display = tOn ? "block" : "none";
    eng.style.display = eOn ? "block" : "none";
    tamil.innerHTML = (p.tamilText || "").replace(/\\n/g, "<br>");
    eng.innerHTML = (p.englishText || "").replace(/\\n/g, "<br>");

    const isSingle = !idx.includes(",") && !idx.includes("-");
    const plainLen = (tamil.innerText || "").length * 1.2 + (eng.innerText || "").length;
    const type = plainLen < 80 ? "small" : (plainLen > 250 ? "large" : "medium");
    const preset = isSingle && (type !== "large" || !tOn || !eOn) ? PRESETS.huge : (PRESETS[type] || PRESETS.medium);
    let tVW = preset.tamil, eVW = preset.eng;
    tamil.style.fontSize = (tVW * vw) + "px";
    eng.style.fontSize = (eVW * vw) + "px";
    verseArea.style.padding = (1 * vh) + "px " + (2 * vw) + "px";
    verseBox.style.justifyContent = isSingle ? "center" : "flex-start";
    let safety = 0;
    while (
      (verseBox.scrollHeight > verseBox.clientHeight + 2 ||
       (tOn && tamil.scrollWidth > verseBox.clientWidth + 2) ||
       (eOn && eng.scrollWidth > verseBox.clientWidth + 2)) &&
      (tOn ? tVW > preset.min : eVW > preset.min) &&
      safety < 120
    ) {
      tVW -= 0.1;
      eVW -= 0.08;
      tamil.style.fontSize = (Math.max(0.8, tVW) * vw) + "px";
      eng.style.fontSize = (Math.max(0.8, eVW) * vw) + "px";
      safety++;
    }

    const wmText = p.customWatermark || s.customWatermark || "";
    wm.textContent = wmText;
    wm.style.color = textColor;
    wm.style.fontSize = (1.5 * vw) + "px";
    wm.style.bottom = ((15 / 1080) * h) + "px";
    wm.style.right = ((25 / 1920) * w) + "px";
    wm.style.opacity = String(p.watermarkOpacity !== undefined ? p.watermarkOpacity : 1);
  }

  window.addEventListener("resize", () => {
    if (lastPayload) {
      const { w, h } = resolveDims(lastPayload);
      applyScale(w, h);
    }
  });

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }
  document.getElementById("fsBtn").addEventListener("click", toggleFullscreen);
  document.getElementById("viewport").addEventListener("dblclick", toggleFullscreen);
  document.addEventListener("keydown", (e) => {
    if (e.key === "f" || e.key === "F") toggleFullscreen();
  });

  const badge = document.getElementById("badge");
  const connect = () => {
    const es = new EventSource("/events");
    es.onopen = () => { badge.textContent = "● LIVE"; badge.classList.remove("off"); setTimeout(() => { badge.style.opacity = "0.28"; }, 1800); };
    es.onmessage = (ev) => {
      try {
        render(JSON.parse(ev.data));
      } catch {}
    };
    es.onerror = () => {
      badge.textContent = "● Reconnecting…";
      badge.classList.add("off");
      badge.style.opacity = "0.85";
    };
  };
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => { if (lastPayload) render(lastPayload); });
  }
  connect();
</script>
</body>
</html>`;
}

function createLiveOutputServer({ app }) {
  const configPath = path.join(app.getPath("userData"), "live-output-config.json");
  let config = { enabled: false };
  try {
    if (fs.existsSync(configPath)) {
      const saved = JSON.parse(fs.readFileSync(configPath, "utf8"));
      if (typeof saved.enabled === "boolean") config.enabled = saved.enabled;
    }
  } catch {}

  const saveConfig = () => {
    try {
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
    } catch {}
  };

  let server = null;
  let activePort = 3951;
  let currentPayload = { isBlank: true };
  const clients = new Set();
  const bgCache = new Map(); // hash -> { contentType, buffer }

  const cacheDataImage = (dataUrl) => {
    if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return dataUrl;
    const hash = crypto.createHash("sha1").update(dataUrl).digest("hex").slice(0, 16);
    if (!bgCache.has(hash)) {
      const m = dataUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (!m) return dataUrl;
      // Keep cache bounded
      if (bgCache.size > 16) {
        const firstKey = bgCache.keys().next().value;
        bgCache.delete(firstKey);
      }
      bgCache.set(hash, { contentType: m[1], buffer: Buffer.from(m[2], "base64") });
    }
    return `/bg-cache/${hash}`;
  };

  const makeLeanBroadcastPayload = (payload) => {
    if (!payload || typeof payload !== "object") return { isBlank: true };
    const { settings, ...rest } = payload;
    const leanBg = cacheDataImage(rest.presentationBgImage || settings?.presentationBgImage || "");
    const leanSettings = settings
      ? {
          presentationDimensions: settings.presentationDimensions,
          presentationBgType: settings.presentationBgType,
          presentationBgFit: settings.presentationBgFit,
          presentationBgOpacity: settings.presentationBgOpacity,
          presentationBgColor: settings.presentationBgColor,
          presentationTextColor: settings.presentationTextColor,
          refUnderlineColor: settings.refUnderlineColor,
          refUnderlineOpacity: settings.refUnderlineOpacity,
          customWatermark: settings.customWatermark,
          watermarkOpacity: settings.watermarkOpacity,
        }
      : undefined;
    return {
      ...rest,
      presentationBgImage: leanBg,
      settings: leanSettings,
    };
  };

  const broadcast = (payload) => {
    currentPayload = makeLeanBroadcastPayload(payload);
    const line = `data: ${JSON.stringify(currentPayload)}\n\n`;
    for (const res of clients) {
      try {
        res.write(line);
      } catch {
        clients.delete(res);
      }
    }
  };

  const resolveStaticRoot = () => {
    return app.isPackaged
      ? path.join(__dirname, "../dist")
      : path.join(process.cwd(), "public");
  };

  const start = () => {
    if (server || !config.enabled) return;

    server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      const pathname = decodeURIComponent(reqUrl.pathname);

      if (pathname === "/" || pathname === "/output") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(getOutputViewerHtml());
        return;
      }

      if (pathname === "/events") {
        if (req.socket) req.socket.setNoDelay(true);
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Accel-Buffering": "no",
          "Access-Control-Allow-Origin": "*",
        });
        res.flushHeaders?.();
        res.write(`data: ${JSON.stringify(currentPayload)}\n\n`);
        clients.add(res);
        req.on("close", () => clients.delete(res));
        return;
      }

      if (pathname.startsWith("/bg-cache/")) {
        const hash = pathname.slice("/bg-cache/".length);
        const entry = bgCache.get(hash);
        if (entry) {
          res.writeHead(200, {
            "Content-Type": entry.contentType,
            "Content-Length": entry.buffer.length,
            "Cache-Control": "public, max-age=604800, immutable",
            "Access-Control-Allow-Origin": "*",
          });
          res.end(entry.buffer);
          return;
        }
      }

      if (pathname === "/state") {
        res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
        res.end(JSON.stringify(currentPayload));
        return;
      }

      // Safely serve fonts, wallpapers, and templates to remote devices
      if (
        pathname.startsWith("/fonts/") ||
        pathname.startsWith("/wallpapers/") ||
        pathname.startsWith("/templates/")
      ) {
        const root = resolveStaticRoot();
        const safeRel = path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, "").replace(/^[\\/]+/, "");
        const target = path.join(root, safeRel);
        if (target.startsWith(root) && fs.existsSync(target) && fs.statSync(target).isFile()) {
          const ext = path.extname(target).toLowerCase();
          res.writeHead(200, {
            "Content-Type": MIME_MAP[ext] || "application/octet-stream",
            "Cache-Control": "public, max-age=86400",
            "Access-Control-Allow-Origin": "*",
          });
          fs.createReadStream(target).pipe(res);
          return;
        }
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
    });

    const tryListen = (port) => {
      activePort = port;
      server.once("error", (err) => {
        if (err.code === "EADDRINUSE" && port < 3965) {
          tryListen(port + 1);
        } else {
          console.warn("[LIVE-OUTPUT] Server error:", err.message);
        }
      });
      server.listen(port, "0.0.0.0", () => {
        console.log(`[LIVE-OUTPUT] Hosting live preview at http://localhost:${port}/output`);
      });
    };

    tryListen(3951);
  };

  const stop = () => {
    for (const res of clients) {
      try { res.end(); } catch {}
    }
    clients.clear();
    if (server) {
      try { server.close(); } catch {}
      server = null;
    }
  };

  const getInfo = () => {
    const lanIps = getLanIpv4Addresses();
    return {
      enabled: config.enabled,
      port: activePort,
      localhostUrl: `http://localhost:${activePort}/output`,
      lanUrls: lanIps.map((ip) => `http://${ip}:${activePort}/output`),
    };
  };

  const setEnabled = (enabled) => {
    config.enabled = Boolean(enabled);
    saveConfig();
    if (config.enabled) start();
    else stop();
    return getInfo();
  };

  return { start, stop, broadcast, getInfo, setEnabled };
}

module.exports = { createLiveOutputServer };
