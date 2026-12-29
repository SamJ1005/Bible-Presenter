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
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
  ".mkv": "video/x-matroska",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".avi": "video/x-msvideo",
  ".flv": "video/x-flv",
  ".wmv": "video/x-ms-wmv",
  ".3gp": "video/3gpp",
  ".ts": "video/mp2t",
};

const VIDEO_EXT_RE = /\.(mp4|m4v|mkv|webm|mov|avi|flv|wmv|3gp|ts)$/i;

function resolveLocalMediaPath(raw) {
  if (!raw || typeof raw !== "string") return "";
  let p = raw.trim();
  if (/^https?:\/\//i.test(p) || /^data:/i.test(p)) return "";
  try {
    if (/^local-file:\/\//i.test(p)) {
      const u = new URL(p);
      const host = u.hostname || "";
      let pathname = decodeURIComponent(u.pathname || "");
      if (host && /^[a-zA-Z]$/.test(host)) {
        p = host.toUpperCase() + ":" + pathname;
      } else {
        pathname = pathname.replace(/^\/([a-zA-Z]:)/, "$1");
        pathname = pathname.replace(/^\/([a-zA-Z])\//, "$1:/");
        p = pathname;
      }
    } else if (/^file:\/\//i.test(p)) {
      p = decodeURIComponent(p.replace(/^file:\/\/\/?/i, ""));
      p = p.replace(/^([a-zA-Z])\//, "$1:/");
    }
  } catch {
    p = decodeURIComponent(p.replace(/^(local-file|file):\/\/\/?/i, ""));
  }
  if (/^[a-zA-Z]\//.test(p)) p = p[0].toUpperCase() + ":/" + p.slice(2);
  return path.normalize(p);
}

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
  @font-face {
    font-family: "NotoSansTamilRegular";
    src: url("/fonts/static/NotoSansTamil-Regular.ttf") format("truetype");
    font-weight: normal;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: "NotoSansTamilBold";
    src: url("/fonts/static/NotoSansTamil-Bold.ttf") format("truetype");
    font-weight: normal;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: "NotoSansTamilBlack";
    src: url("/fonts/static/NotoSansTamil-Black.ttf") format("truetype");
    font-weight: normal;
    font-style: normal;
    font-display: block;
  }
  .word-shrink {
    display: inline;
    max-width: 100%;
    overflow: visible;
    white-space: nowrap;
  }
  #canvas b, #canvas strong {
    font-weight: 900 !important;
    -webkit-text-stroke: 0.032em currentColor;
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
  #mediaVideo {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    z-index: 5;
    display: none;
    background: #000;
  }
  #videoMsg {
    position: absolute;
    inset: 0;
    z-index: 7;
    display: none;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 6%;
    background: rgba(0, 0, 0, 0.84);
    color: #f3f4f6;
    font: 600 22px/1.45 system-ui, Arial, sans-serif;
  }
  #audioBtn {
    position: fixed;
    bottom: 14px;
    right: 126px;
    z-index: 50;
    font: 600 12px/1 system-ui, sans-serif;
    padding: 8px 12px;
    border-radius: 8px;
    border: 1px solid rgba(255,255,255,0.28);
    background: rgba(0,0,0,0.62);
    color: #fff;
    cursor: pointer;
    opacity: 0.78;
    display: none;
    transition: opacity 0.2s, background 0.2s;
  }
  #audioBtn:hover { opacity: 1; background: rgba(0,255,153,0.2); border-color: #00ff99; }
  :fullscreen #audioBtn { opacity: 0; pointer-events: none; }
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
<button id="audioBtn" type="button" title="Toggle Audio (browser starts muted for autoplay)">🔇 Unmute</button>
<button id="fsBtn" type="button" title="Toggle Fullscreen (or press F / double-click)">⛶ Fullscreen</button>
<div id="viewport">
  <div id="scaleBox">
    <div id="canvas">
      <div id="bgLayer"></div>
      <img id="mediaImg" alt="" />
      <video id="mediaVideo" playsinline muted preload="auto"></video>
      <div id="videoMsg"></div>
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
  let activeVideoSrc = "";
  let userUnmuted = false;

  const mediaVideo = document.getElementById("mediaVideo");
  const videoMsg = document.getElementById("videoMsg");
  const audioBtn = document.getElementById("audioBtn");

  function stopLiveVideo() {
    if (activeVideoSrc) {
      activeVideoSrc = "";
      try { mediaVideo.pause(); } catch {}
      mediaVideo.removeAttribute("src");
      try { mediaVideo.load(); } catch {}
    }
    mediaVideo.style.display = "none";
    videoMsg.style.display = "none";
    audioBtn.style.display = "none";
  }

  function applyVideoCommand(cmd) {
    if (!cmd || !activeVideoSrc) return;
    if (cmd.isLooping !== undefined) mediaVideo.loop = Boolean(cmd.isLooping);
    if (cmd.volume !== undefined && isFinite(Number(cmd.volume))) {
      mediaVideo.volume = Math.max(0, Math.min(1, Number(cmd.volume)));
    }
    if (cmd.isMuted === true) {
      mediaVideo.muted = true;
      audioBtn.textContent = "🔇 Unmute";
    } else if (cmd.isMuted === false && userUnmuted) {
      mediaVideo.muted = false;
      audioBtn.textContent = "🔊 Mute";
    }
    if (cmd.action === "seek" && cmd.currentTime !== undefined && isFinite(Number(cmd.currentTime))) {
      try { mediaVideo.currentTime = Number(cmd.currentTime); } catch {}
    } else if (cmd.currentTime !== undefined && isFinite(Number(cmd.currentTime))) {
      const drift = Math.abs((mediaVideo.currentTime || 0) - Number(cmd.currentTime));
      if (drift > 1.2) {
        try { mediaVideo.currentTime = Number(cmd.currentTime); } catch {}
      }
    }
    if (cmd.action === "play" || cmd.isPlaying === true) {
      mediaVideo.play().catch(() => {
        mediaVideo.muted = true;
        audioBtn.textContent = "🔇 Unmute";
        mediaVideo.play().catch(() => {});
      });
    } else if (cmd.action === "pause" || cmd.isPlaying === false) {
      try { mediaVideo.pause(); } catch {}
    }
  }

  mediaVideo.addEventListener("error", () => {
    if (!activeVideoSrc) return;
    const extLabel = lastPayload && lastPayload.name ? " (" + lastPayload.name + ")" : "";
    videoMsg.textContent = "This browser cannot decode this video format" + extLabel + ". Use MP4 (H.264/AAC) for reliable playback across all phones & browsers.";
    videoMsg.style.display = "flex";
  });

  mediaVideo.addEventListener("loadeddata", () => {
    videoMsg.style.display = "none";
  });

  audioBtn.addEventListener("click", () => {
    if (mediaVideo.muted) {
      userUnmuted = true;
      mediaVideo.muted = false;
      audioBtn.textContent = "🔊 Mute";
      mediaVideo.play().catch(() => {});
    } else {
      userUnmuted = false;
      mediaVideo.muted = true;
      audioBtn.textContent = "🔇 Unmute";
    }
  });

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
    if (/^(https?:|data:|\\/bg-cache\\/|\\/local-image\\?)/i.test(img)) return img;
    if (/^(local-file|file):\\/\\//i.test(img)) {
      return "/local-image?path=" + encodeURIComponent(img);
    }
    let norm = img.replace(/\\\\/g, "/").replace(/^\\//, "");
    if (norm.startsWith("public/")) norm = norm.slice(7);
    if (norm.startsWith("dist/")) norm = norm.slice(5);
    if (norm.startsWith("templates/") || norm.startsWith("wallpapers/")) return "/" + norm;
    return "";
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || "#b4b4b4").replace("#", "");
    const a = isFinite(Number(alpha)) ? Math.max(0, Math.min(1, Number(alpha))) : 0.92;
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      return "rgba(" + parseInt(clean.slice(0,2),16) + "," + parseInt(clean.slice(2,4),16) + "," + parseInt(clean.slice(4,6),16) + "," + a + ")";
    }
    return "rgba(180,180,180," + a + ")";
  }

  function wrapWordsHtml(text) {
    if (!text) return "";
    return String(text).split(/(<[^>]+>)/g).map((tok) => {
      if (tok.startsWith("<") && tok.endsWith(">")) return tok;
      return tok.replace(/\\s+([.,:;!?])/g, "$1").split(/(\\n)/).map((seg) => {
        if (seg === "\\n") return "<br>";
        return seg.split(/(\\s+)/).map((part) => {
          if (!part || /^\\s+$/.test(part)) return part;
          return '<span class="word-shrink">' + part.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;") + "</span>";
        }).join("");
      }).join("");
    }).join("");
  }

  function fixWordOverflow(el, containerW) {
    if (!el || !containerW || containerW <= 10) return;
    const words = el.querySelectorAll(".word-shrink");
    words.forEach((span) => {
      span.style.fontSize = "";
      span.style.display = "inline";
      if (span.offsetWidth > containerW + 1) {
        span.style.display = "inline-block";
        let fs = parseFloat(getComputedStyle(span).fontSize);
        let safety = 0;
        while (span.scrollWidth > containerW + 1 && fs > 8 && safety < 200) {
          fs -= 0.5;
          span.style.fontSize = fs + "px";
          safety++;
        }
      }
    });
  }

  function getVerseCount(indexStr, tamilHtml) {
    const lines = String(tamilHtml || "").split(/<br\\s*\\/?>/i).filter((l) => l.trim()).length;
    if (lines > 1) return lines;
    const str = String(indexStr || "");
    const rm = str.match(/:(\\d+)-(\\d+)/);
    if (rm) return parseInt(rm[2], 10) - parseInt(rm[1], 10) + 1;
    const cm = str.match(/(\\d+):(\\d+(?:\\s*,\\s*\\d+)+)/);
    if (cm) return cm[2].split(",").length;
    return 1;
  }

  function hasBox(b) {
    return Boolean(b && (b.x !== null && b.x !== undefined || b.y !== null && b.y !== undefined || b.width !== null && b.width !== undefined || b.height !== null && b.height !== undefined));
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
      stopLiveVideo();
      mediaImg.style.display = "none";
      document.getElementById("customArea").style.display = "none";
      content.style.display = "none";
      wm.textContent = "";
      return;
    }

    if (p.type === "file") {
      document.getElementById("customArea").style.display = "none";
      content.style.display = "none";
      wm.textContent = "";

      const ft = String(p.fileType || (p.fileData && p.fileData.fileType) || "").toLowerCase();
      const fn = String(p.name || (p.fileData && p.fileData.name) || "");
      const isVid = Boolean(p.isVideo) || ft.startsWith("video") || /\\.(mp4|m4v|mkv|webm|mov|avi|flv|wmv|3gp|ts)$/i.test(fn);

      if (isVid) {
        mediaImg.style.display = "none";
        const vUrl = p.videoStreamUrl || safeImgUrl(p.url || (p.fileData && p.fileData.url) || "");
        if (!vUrl) {
          stopLiveVideo();
          videoMsg.textContent = "Video stream unavailable on this host.";
          videoMsg.style.display = "flex";
          return;
        }
        mediaVideo.style.display = "block";
        audioBtn.style.display = "inline-block";
        mediaVideo.loop = p.isLooping === true;
        if (p.volume !== undefined && isFinite(Number(p.volume))) {
          mediaVideo.volume = Math.max(0, Math.min(1, Number(p.volume)));
        }
        mediaVideo.muted = !userUnmuted || Boolean(p.isMuted);
        audioBtn.textContent = mediaVideo.muted ? "🔇 Unmute" : "🔊 Mute";

        if (activeVideoSrc !== vUrl) {
          activeVideoSrc = vUrl;
          videoMsg.style.display = "none";
          mediaVideo.src = vUrl;
          mediaVideo.load();
          const startPos = Number(p.currentTime || 0);
          const onMeta = () => {
            if (startPos > 0.2 && isFinite(startPos)) {
              try { mediaVideo.currentTime = startPos; } catch {}
            }
            if (p.isPlaying !== false) {
              mediaVideo.play().catch(() => {
                mediaVideo.muted = true;
                audioBtn.textContent = "🔇 Unmute";
                mediaVideo.play().catch(() => {});
              });
            }
          };
          mediaVideo.onloadedmetadata = onMeta;
        } else {
          applyVideoCommand({
            currentTime: p.currentTime,
            isPlaying: p.isPlaying,
            isMuted: p.isMuted,
            volume: p.volume,
            isLooping: p.isLooping,
          });
        }
        return;
      }

      stopLiveVideo();
      const fUrl = safeImgUrl(p.url || (p.fileData && p.fileData.url) || p.localPreview || (p.fileData && p.fileData.localPreview));
      if (fUrl) {
        mediaImg.src = fUrl;
        mediaImg.style.display = "block";
      } else {
        mediaImg.style.display = "none";
      }
      return;
    }

    stopLiveVideo();

    const customArea = document.getElementById("customArea");
    if (p.type === "custom") {
      const st = p.slideStyle || {};
      const pad = st.padding || {};
      const m = String(p.customFontSize || "7vw").match(/^([\\d.]+)vw$/i);
      const fs = m ? (parseFloat(m[1]) * vw) + "px" : (p.customFontSize || (7 * vw) + "px");
      const rawFam = st.fontFamily || '"TamilBibleFont", Arial, sans-serif';
      const isTamilDef = /TamilBibleFont|NotoSansTamil/i.test(rawFam);
      let cFam = rawFam;
      let cWt = st.bold === false ? "400" : "700";
      if (isTamilDef) {
        if (st.bold === false) { cFam = '"NotoSansTamilRegular", "TamilBibleFont", Arial, sans-serif'; cWt = "400"; }
        else if (st.bold === true) { cFam = '"NotoSansTamilBlack", "NotoSansTamilBold", "TamilBibleFont", Arial, sans-serif'; cWt = "700"; }
      }
      const pTop = pad.top !== null && pad.top !== undefined ? Number(pad.top) : 3;
      const pRight = pad.right !== null && pad.right !== undefined ? Number(pad.right) : 4;
      const pBottom = pad.bottom !== null && pad.bottom !== undefined ? Number(pad.bottom) : 3;
      const pLeft = pad.left !== null && pad.left !== undefined ? Number(pad.left) : 4;
      mediaImg.style.display = "none";
      content.style.display = "none";
      customArea.style.display = "flex";
      customArea.style.color = st.textColor || p.presentationTextColor || s.presentationTextColor || "#fff";
      customArea.style.fontFamily = cFam;
      customArea.style.fontSize = fs;
      customArea.style.fontWeight = cWt;
      customArea.style.fontStyle = st.italic ? "italic" : "normal";
      customArea.style.textDecoration = st.underline ? "underline" : "none";
      customArea.style.textAlign = st.textAlign || "center";
      customArea.style.textAlignLast = st.textAlign === "justify" ? "center" : "auto";
      const va = (st.textBox && st.textBox.vAlign) || "center";
      customArea.style.alignItems = va === "top" ? "flex-start" : (va === "bottom" ? "flex-end" : "center");
      const ha = st.textAlign || "center";
      customArea.style.justifyContent = ha === "left" ? "flex-start" : (ha === "right" ? "flex-end" : "center");
      customArea.style.padding = (Math.max(3, pTop) * vh) + "px " + (Math.max(4, pRight) * vw) + "px " + (Math.max(3, pBottom) * vh) + "px " + (Math.max(4, pLeft) * vw) + "px";
      customArea.style.lineHeight = String(st.lineHeight || 1.3);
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

    const st = p.slideStyle || {};
    const ov = p.layoutOverrides || {};
    const pad = st.padding || {};
    const refBox = st.referenceBox || {};
    const textBox = st.textBox || {};
    const align = st.textAlign || "center";
    const refAlign = refBox.hAlign || align;
    const textColor = st.textColor || p.presentationTextColor || s.presentationTextColor || "#fff";
    const fontFamily = st.fontFamily || '"TamilBibleFont", Arial, sans-serif';
    const engFontFamily = st.englishFontFamily || "Arial, sans-serif";
    const letterSp = st.letterSpacing ? (st.letterSpacing + "px") : "normal";

    refText.style.color = textColor;
    refText.style.fontFamily = fontFamily;
    refText.style.fontWeight = st.bold === false ? "400" : "bold";
    refText.style.fontStyle = st.italic ? "italic" : "normal";
    refText.style.letterSpacing = letterSp;
    refText.style.lineHeight = "1.2";
    refText.style.textAlign = refAlign;
    refText.style.textDecorationColor = hexToRgba(p.refUnderlineColor || s.refUnderlineColor || "#b4b4b4", p.refUnderlineOpacity !== undefined ? p.refUnderlineOpacity : (s.refUnderlineOpacity !== undefined ? s.refUnderlineOpacity : 0.92));
    refText.style.textUnderlineOffset = Math.max(4, Math.round(0.46 * vh)) + "px";

    const idx = p.index || "";
    const verseCount = getVerseCount(idx, p.tamilText);
    const isSingle = !idx.includes(",") && !idx.includes("-");
    const tOn = p.tamilEnabled !== false && Boolean(p.tamilText);
    const eOn = p.englishEnabled !== false && (p.viewMode === "prelist" ? true : verseCount <= 2) && Boolean(p.englishText);
    const engFirst = (p.primaryTranslation || s.primaryTranslation) === "English";
    const rawTamPlain = String(p.tamilText || "").replace(/<[^>]*>/g, "");
    const rawEngPlain = String(p.englishText || "").replace(/<[^>]*>/g, "");
    const plainLen = (tOn ? rawTamPlain.length : 0) * 1.2 + (eOn ? rawEngPlain.length : 0);
    const vType = plainLen < 80 ? "small" : (plainLen > 250 ? "large" : "medium");
    const isSmallMedium = vType === "small" || vType === "medium";

    // Exact TextRenderer.jsx padding defaults (handles null properly — never turns null into 0!)
    const defPadSides = isSingle && isSmallMedium ? 3 : 1;
    const padTop = pad.top !== null && pad.top !== undefined ? Number(pad.top) : (ov.versePaddingTop !== undefined && ov.versePaddingTop !== null ? Number(ov.versePaddingTop) : 1);
    const padRight = pad.right !== null && pad.right !== undefined ? Number(pad.right) : defPadSides;
    const padBottom = pad.bottom !== null && pad.bottom !== undefined ? Number(pad.bottom) : 0;
    const padLeft = pad.left !== null && pad.left !== undefined ? Number(pad.left) : defPadSides;

    // Exact box layout matching TextRenderer.jsx (supports dragged custom coordinates!)
    const useCustomCoords = hasBox(refBox) || hasBox(textBox);
    if (useCustomCoords) {
      content.style.position = "relative";
      refArea.style.position = "absolute";
      refArea.style.left = (refBox.x !== null && refBox.x !== undefined ? refBox.x : 4) + "%";
      refArea.style.top = (refBox.y !== null && refBox.y !== undefined ? refBox.y : 3) + "%";
      refArea.style.width = (refBox.width !== null && refBox.width !== undefined ? refBox.width : 92) + "%";
      refArea.style.height = (refBox.height !== null && refBox.height !== undefined ? refBox.height : 11) + "%";
      refArea.style.padding = "0";
      verseArea.style.position = "absolute";
      verseArea.style.left = (textBox.x !== null && textBox.x !== undefined ? textBox.x : padLeft) + "%";
      verseArea.style.top = (textBox.y !== null && textBox.y !== undefined ? textBox.y : (idx ? 14 : 6)) + "%";
      verseArea.style.width = (textBox.width !== null && textBox.width !== undefined ? textBox.width : Math.max(20, 100 - padLeft - padRight)) + "%";
      verseArea.style.height = (textBox.height !== null && textBox.height !== undefined ? textBox.height : Math.max(20, (idx ? 84 : 90) - padBottom)) + "%";
      verseArea.style.padding = "0";
      verseBox.style.height = "100%";
      verseBox.style.maxHeight = "100%";
    } else {
      refArea.style.position = "static";
      refArea.style.left = refArea.style.top = refArea.style.width = refArea.style.height = "";
      refArea.style.paddingTop = (ov.indexPaddingTop !== undefined && ov.indexPaddingTop !== null ? Number(ov.indexPaddingTop) : 2.2) * vh + "px";
      refArea.style.paddingBottom = (0.8 * vh) + "px";
      refArea.style.minHeight = ((isSingle && isSmallMedium ? 6 : 5) * vh) + "px";
      verseArea.style.position = "static";
      verseArea.style.left = verseArea.style.top = verseArea.style.width = verseArea.style.height = "";
      verseArea.style.padding = (padTop * vh) + "px " + (padRight * vw) + "px " + (padBottom * vh) + "px " + (padLeft * vw) + "px";
      verseBox.style.height = "";
      verseBox.style.maxHeight = "94%";
    }

    const vMap = { top: "flex-start", center: "center", bottom: "flex-end" };
    const hMap = { left: "flex-start", center: "center", right: "flex-end", justify: "center" };
    refArea.style.display = idx ? "flex" : "none";
    refArea.style.justifyContent = hMap[refAlign] || "center";
    refArea.style.alignItems = vMap[refBox.vAlign] || "center";
    verseArea.style.alignItems = vMap[textBox.vAlign] || "center";
    verseArea.style.justifyContent = (isSingle && isSmallMedium) || useCustomCoords ? (hMap[align] || "center") : "flex-start";
    verseBox.style.alignItems = hMap[align] || "center";
    verseBox.style.justifyContent = useCustomCoords ? (vMap[textBox.vAlign] || "center") : (isSingle && isSmallMedium ? "center" : "flex-start");
    verseBox.style.textAlign = align;

    refText.textContent = idx;
    if (idx) {
      if (st.fitMode === "fixed" && st.refFontSize) {
        refText.style.fontSize = Number(st.refFontSize) + "px";
      } else {
        const lower = idx.toLowerCase();
        const isSmallRef = lower.includes("revelation") || lower.includes("வெளிப்படுத்தின") || lower.includes("thessalonians") || lower.includes("தெச");
        const isMulti = verseCount > 1 || lower.includes("-") || lower.includes(",");
        let rv = isSmallRef || (isMulti && lower.length > 20) ? 4.6 : (isMulti ? 4.8 : 5.5);
        refText.style.fontSize = (rv * vw) + "px";
        const refCW = refArea.clientWidth > 20 ? refArea.clientWidth : w;
        const targetW = refCW * 0.82;
        let rs = 0;
        if (refText.scrollWidth > targetW) {
          while (refText.scrollWidth > targetW && rv > 2.0 && rs < 100) {
            rv -= 0.1; refText.style.fontSize = (rv * vw) + "px"; rs++;
          }
        } else if (refText.scrollWidth < targetW) {
          while (refText.scrollWidth < targetW && rv < 6.8 && rs < 100) {
            rv += 0.1; refText.style.fontSize = (rv * vw) + "px"; rs++;
          }
          if (refText.scrollWidth > targetW) { rv -= 0.1; refText.style.fontSize = (rv * vw) + "px"; }
        }
        rv = Math.max(1.2, rv + (Number(p.indexFontOffset || 0) * 0.15) + (Number(p.fontSizeOffset || 0) * 0.10));
        refText.style.fontSize = (rv * vw) + "px";
      }
    }

    // Tamil & English text styling + primaryTranslation ordering
    tamil.style.display = tOn ? "block" : "none";
    eng.style.display = eOn ? "block" : "none";
    tamil.style.order = engFirst ? "2" : "1";
    eng.style.order = engFirst ? "1" : "2";
    tamil.style.color = textColor;
    eng.style.color = textColor;
    tamil.style.fontFamily = fontFamily;
    eng.style.fontFamily = engFontFamily;
    tamil.style.fontWeight = st.bold === false ? "400" : "900";
    eng.style.fontWeight = st.bold === false ? "400" : "600";
    tamil.style.fontStyle = eng.style.fontStyle = st.italic ? "italic" : "normal";
    tamil.style.textDecoration = eng.style.textDecoration = st.underline ? "underline" : "none";
    tamil.style.textAlign = eng.style.textAlign = align;
    tamil.style.letterSpacing = eng.style.letterSpacing = letterSp;
    tamil.style.lineHeight = String(st.lineHeight !== null && st.lineHeight !== undefined ? st.lineHeight : (ov.tamilLineHeight !== undefined && ov.tamilLineHeight !== null ? ov.tamilLineHeight : (!isSingle ? 1.35 : 1.28)));
    eng.style.lineHeight = String(st.lineHeight !== null && st.lineHeight !== undefined ? st.lineHeight : (ov.englishLineHeight !== undefined && ov.englishLineHeight !== null ? ov.englishLineHeight : 1.35));
    tamil.innerHTML = wrapWordsHtml(p.tamilText || "");
    eng.innerHTML = wrapWordsHtml(p.englishText || "");

    let effType = vType;
    if (isSingle && (vType === "small" || vType === "medium" || !tOn || !eOn)) effType = "huge";
    else if (!isSingle) effType = verseCount === 2 ? "multi2" : (verseCount === 3 ? "multi3" : "multi");
    const preset = PRESETS[effType] || PRESETS.medium;

    if (st.fitMode === "fixed") {
      tamil.style.fontSize = (Number(st.tamilFontSize) || preset.tamil * vw) + "px";
      eng.style.fontSize = (Number(st.englishFontSize) || preset.eng * vw) + "px";
    } else {
      let tVW = Math.max(1.5, preset.tamil);
      let eVW = Math.max(1.2, preset.eng);
      tamil.style.fontSize = (tVW * vw) + "px";
      eng.style.fontSize = (eVW * vw) + "px";
      const hardFloor = Math.min(preset.min, 1.8);
      if (verseBox.clientHeight > 40 && verseBox.clientWidth > 40) {
        let safety = 0;
        while (
          (verseBox.scrollHeight > verseBox.clientHeight + 2 ||
           verseBox.scrollWidth > verseBox.clientWidth + 2 ||
           (tOn && tamil.scrollWidth > verseBox.clientWidth + 2) ||
           (eOn && eng.scrollWidth > verseBox.clientWidth + 2)) &&
          (tOn ? tVW > hardFloor : eVW > hardFloor) &&
          safety < 160
        ) {
          tVW -= 0.1;
          eVW -= 0.08;
          tamil.style.fontSize = (Math.max(0.5, tVW) * vw) + "px";
          eng.style.fontSize = (Math.max(0.5, eVW) * vw) + "px";
          safety++;
        }
      }
      const localOff = Number(p.fontSizeOffset || 0);
      tVW = Math.max(0.8, tVW + (Number(p.tamilFontOffset || 0) + localOff) * 0.15);
      eVW = Math.max(0.8, eVW + (Number(p.englishFontOffset || 0) + localOff) * 0.12);
      tamil.style.fontSize = (tVW * vw) + "px";
      eng.style.fontSize = (eVW * vw) + "px";
      if (tOn) fixWordOverflow(tamil, verseBox.clientWidth);
      if (eOn) fixWordOverflow(eng, verseBox.clientWidth);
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
  let activeEs = null;
  let sseHealthy = false;
  let pollTimer = null;

  const fetchStateOnce = () => {
    fetch("/state?t=" + Date.now(), { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          render(data);
          if (!sseHealthy) {
            badge.textContent = "● LIVE (Sync)";
            badge.classList.remove("off");
          }
        }
      })
      .catch(() => {});
  };

  const startPollFallback = () => {
    if (pollTimer) return;
    pollTimer = setInterval(() => {
      if (!sseHealthy) fetchStateOnce();
    }, 1500);
  };

  const connect = () => {
    if (activeEs) {
      try { activeEs.close(); } catch {}
      activeEs = null;
    }
    const es = new EventSource("/events");
    activeEs = es;
    es.onopen = () => {
      sseHealthy = true;
      badge.textContent = "● LIVE";
      badge.classList.remove("off");
      setTimeout(() => { badge.style.opacity = "0.28"; }, 1800);
    };
    es.onmessage = (ev) => {
      sseHealthy = true;
      try {
        const msg = JSON.parse(ev.data);
        if (msg && msg.__videoCommand) {
          applyVideoCommand(msg);
          return;
        }
        render(msg);
      } catch {}
    };
    es.onerror = () => {
      sseHealthy = false;
      badge.textContent = "● Reconnecting…";
      badge.classList.add("off");
      badge.style.opacity = "0.85";
      startPollFallback();
    };
  };

  // Free socket cleanly when a tab/device closes or navigates away
  window.addEventListener("pagehide", () => {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (activeEs) { try { activeEs.close(); } catch {} activeEs = null; }
  });

  if (document.fonts) {
    if (typeof document.fonts.load === "function") {
      Promise.allSettled([
        document.fonts.load('normal 100px "TamilBibleFont"'),
        document.fonts.load('normal 100px "NotoSansTamilRegular"'),
        document.fonts.load('normal 100px "NotoSansTamilBold"'),
        document.fonts.load('normal 100px "NotoSansTamilBlack"'),
      ]).then(() => { if (lastPayload) render(lastPayload); });
    }
    document.fonts.ready.then(() => { if (lastPayload) render(lastPayload); });
  }
  // Render current slide IMMEDIATELY before SSE finishes handshaking (prevents blank 4th+ device)
  fetchStateOnce();
  startPollFallback();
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
  let activeVideoPath = "";
  let activeVideoId = "";
  let heartbeatTimer = null;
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
    if (!payload || typeof payload !== "object") {
      activeVideoPath = "";
      activeVideoId = "";
      return { isBlank: true };
    }
    const { settings, ...rest } = payload;

    // Detect active video file and register its path strictly for /local-video?id=<hash>
    const rawFileType = String(rest.fileType || rest.fileData?.fileType || "").toLowerCase();
    const rawName = String(rest.name || rest.fileData?.name || "");
    const rawCandidate =
      rest.path ||
      rest.fileData?.path ||
      rest.localPreview ||
      rest.fileData?.localPreview ||
      rest.url ||
      rest.fileData?.url ||
      "";
    const isVideoFile =
      rest.type === "file" &&
      (rawFileType.startsWith("video") || VIDEO_EXT_RE.test(rawName) || VIDEO_EXT_RE.test(String(rawCandidate)));

    let videoStreamUrl = "";
    if (isVideoFile) {
      if (/^https?:\/\//i.test(String(rawCandidate))) {
        videoStreamUrl = String(rawCandidate);
        activeVideoPath = "";
        activeVideoId = "";
      } else {
        const resolvedPath = resolveLocalMediaPath(rawCandidate);
        if (resolvedPath && fs.existsSync(resolvedPath)) {
          activeVideoPath = resolvedPath;
          activeVideoId = crypto.createHash("sha1").update(resolvedPath).digest("hex").slice(0, 12);
          videoStreamUrl = `/local-video?id=${activeVideoId}`;
        } else {
          activeVideoPath = "";
          activeVideoId = "";
        }
      }
    } else {
      activeVideoPath = "";
      activeVideoId = "";
    }

    const leanBg = cacheDataImage(rest.presentationBgImage || settings?.presentationBgImage || "");
    const leanSettings = settings
      ? {
          presentationDimensions: settings.presentationDimensions,
          presentationBgType: settings.presentationBgType,
          presentationBgFit: settings.presentationBgFit,
          presentationBgOpacity: settings.presentationBgOpacity,
          presentationBgColor: settings.presentationBgColor,
          presentationTextColor: settings.presentationTextColor,
          primaryTranslation: settings.primaryTranslation,
          refUnderlineColor: settings.refUnderlineColor,
          refUnderlineOpacity: settings.refUnderlineOpacity,
          customWatermark: settings.customWatermark,
          watermarkOpacity: settings.watermarkOpacity,
        }
      : undefined;
    return {
      ...rest,
      isVideo: isVideoFile,
      videoStreamUrl,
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

  const broadcastVideoCommand = (command) => {
    if (!command || typeof command !== "object" || !currentPayload?.isVideo) return;
    if (command.currentTime !== undefined && Number.isFinite(Number(command.currentTime))) {
      currentPayload.currentTime = Number(command.currentTime);
    }
    if (command.isPlaying !== undefined) currentPayload.isPlaying = Boolean(command.isPlaying);
    if (command.isMuted !== undefined) currentPayload.isMuted = Boolean(command.isMuted);
    if (command.volume !== undefined && Number.isFinite(Number(command.volume))) {
      currentPayload.volume = Math.max(0, Math.min(1, Number(command.volume)));
    }
    if (command.isLooping !== undefined) currentPayload.isLooping = Boolean(command.isLooping);

    const line = `data: ${JSON.stringify({ __videoCommand: true, ...command })}\n\n`;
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
        if (req.socket) {
          req.socket.setNoDelay(true);
          req.socket.setKeepAlive(true, 15000);
          req.socket.setTimeout(0);
        }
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
        const cleanup = () => {
          clients.delete(res);
        };
        req.on("close", cleanup);
        req.on("aborted", cleanup);
        res.on("close", cleanup);
        res.on("error", cleanup);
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

      if (pathname === "/local-video" && (req.method === "GET" || req.method === "HEAD")) {
        const reqId = reqUrl.searchParams.get("id") || "";
        if (!activeVideoPath || !activeVideoId || reqId !== activeVideoId || !fs.existsSync(activeVideoPath)) {
          res.writeHead(404, { "Content-Type": "text/plain" });
          res.end("Video not found");
          return;
        }
        let stat;
        try {
          stat = fs.statSync(activeVideoPath);
        } catch {
          res.writeHead(404);
          res.end();
          return;
        }
        const totalSize = stat.size;
        const ext = path.extname(activeVideoPath).toLowerCase();
        const contentType = MIME_MAP[ext] || "video/mp4";
        const range = req.headers.range;

        if (range) {
          const m = range.match(/bytes=(\d*)-(\d*)/);
          const start = m && m[1] ? parseInt(m[1], 10) : 0;
          const end = m && m[2] ? Math.min(totalSize - 1, parseInt(m[2], 10)) : totalSize - 1;
          if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= totalSize) {
            res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
            res.end();
            return;
          }
          res.writeHead(206, {
            "Content-Range": `bytes ${start}-${end}/${totalSize}`,
            "Accept-Ranges": "bytes",
            "Content-Length": end - start + 1,
            "Content-Type": contentType,
            "Cache-Control": "no-store",
            "Access-Control-Allow-Origin": "*",
          });
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          const stream = fs.createReadStream(activeVideoPath, { start, end });
          const closeStream = () => { try { stream.destroy(); } catch {} };
          req.on("close", closeStream);
          res.on("close", closeStream);
          stream.on("error", () => { if (!res.headersSent) res.writeHead(500); res.end(); });
          stream.pipe(res);
          return;
        }

        res.writeHead(200, {
          "Content-Length": totalSize,
          "Accept-Ranges": "bytes",
          "Content-Type": contentType,
          "Cache-Control": "no-store",
          "Access-Control-Allow-Origin": "*",
        });
        if (req.method === "HEAD") {
          res.end();
          return;
        }
        const stream = fs.createReadStream(activeVideoPath);
        const closeStream = () => { try { stream.destroy(); } catch {} };
        req.on("close", closeStream);
        res.on("close", closeStream);
        stream.on("error", () => { if (!res.headersSent) res.writeHead(500); res.end(); });
        stream.pipe(res);
        return;
      }

      if (pathname === "/local-image" && req.method === "GET") {
        const rawPath = reqUrl.searchParams.get("path") || "";
        let p = rawPath.trim();
        if (/^local-file:\/\/\//i.test(p)) p = decodeURIComponent(p.replace(/^local-file:\/\/\//i, ""));
        else if (/^local-file:\/\//i.test(p)) p = decodeURIComponent(p.replace(/^local-file:\/\//i, ""));
        else if (/^file:\/\/\//i.test(p)) p = decodeURIComponent(p.replace(/^file:\/\/\//i, ""));
        if (/^[a-zA-Z]\//.test(p)) p = p[0] + ":/" + p.slice(2);
        const ext = path.extname(p).toLowerCase();
        if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"].includes(ext) && fs.existsSync(p)) {
          res.writeHead(200, {
            "Content-Type": MIME_MAP[ext] || "image/jpeg",
            "Cache-Control": "public, max-age=3600",
            "Access-Control-Allow-Origin": "*",
          });
          fs.createReadStream(p).pipe(res);
          return;
        }
        res.writeHead(404);
        res.end();
        return;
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

    // Support many simultaneous LAN devices cleanly + keep SSE sockets alive past idle Wi-Fi timeouts
    server.maxConnections = 200;
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 70000;
    if (!heartbeatTimer) {
      heartbeatTimer = setInterval(() => {
        for (const res of Array.from(clients)) {
          try {
            if (res.writableEnded || res.destroyed) {
              clients.delete(res);
            } else {
              res.write(": ping\n\n");
            }
          } catch {
            clients.delete(res);
          }
        }
      }, 15000);
    }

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
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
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

  return { start, stop, broadcast, broadcastVideoCommand, getInfo, setEnabled };
}

module.exports = { createLiveOutputServer };
