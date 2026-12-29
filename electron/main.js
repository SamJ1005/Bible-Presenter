// electron/main.js
const { app, BrowserWindow, ipcMain, screen, Menu, protocol, net, shell, clipboard } = require("electron");
const path = require("path");
const fs = require("fs");
const { Readable } = require("stream");
const { pathToFileURL } = require("url");
const bibleKJV = require("./assets/bible/kjv.json");
const { createObsServer } = require("./obs-server");
const { createLiveOutputServer } = require("./live-output-server");
let obsServer = null;
let liveOutputServer = null;

// Register custom privileged schemes before app is ready for zero-copy video streaming and byte-range seeking
protocol.registerSchemesAsPrivileged([
  {
    scheme: "local-file",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      bypassCSP: true,
      stream: true,
    },
  },
  {
    scheme: "local-media",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      bypassCSP: true,
      stream: true,
    },
  },
]);

// Helper function to get icon path (call after app is ready)
function getIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "ss_chris.ico")
    : path.join(process.cwd(), "public", "ss_chris.ico");
}

let mainWin = null;
let presentationWin = null;
let lowerThirdWin = null;
let currentPresentationPayload = null;
let preferredDisplayId = 'auto'; // 'auto', 'primary', or specific display ID
let currentPresentationFile = { fullscreen: null, lowerThird: null };

/* ---- App configuration (must be before app.whenReady) ----  */
app.setAppUserModelId("com.scripturescreen.app");
app.commandLine.appendSwitch("disable-gpu-vsync");
app.commandLine.appendSwitch("disable-quic"); // Fix for Firebase Storage net::ERR_QUIC_PROTOCOL_ERROR
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required"); // Allow seamless video playback on presentation displays
app.commandLine.appendSwitch(
  "disable-features",
  "CalculateNativeWinOcclusion"
);

/* ------------ Main Window ------------ */
function createMainWindow() {
  if (mainWin) return;

  const iconPath = getIconPath();

  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: screenW, height: screenH } = primaryDisplay.workAreaSize;

  mainWin = new BrowserWindow({
    title: "Scripture Screen - Control Panel",
    width: 1300,
    height: 800,
    minWidth: 960,
    minHeight: 600,
    show: false, // IMPORTANT: show only when ready
    icon: iconPath,
    backgroundColor: "#ffffff",
    backgroundThrottling: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: false,
      webSecurity: false, // Allow local file streaming and custom protocols in control panel
      devTools: !app.isPackaged, // Enable DevTools only during development, disabled in production build
    },
  });

  if (fs.existsSync(iconPath)) {
    mainWin.setIcon(iconPath);
  }

  if (app.isPackaged) {
    mainWin.loadFile(path.join(__dirname, "../dist/index.html"));
  } else {
    mainWin.loadURL("http://localhost:5173");
  }

  mainWin.once("ready-to-show", () => {
    mainWin.show();
  });

  mainWin.on("closed", () => {
    // Close presentation windows when main window closes
    if (presentationWin && !presentationWin.isDestroyed()) presentationWin.close();
    if (lowerThirdWin && !lowerThirdWin.isDestroyed()) lowerThirdWin.close();
    mainWin = null;
  });
}

function loadPresentationEntry(win, entryFile, isPrimary, isLowerThird = false) {
  if (!win || win.isDestroyed()) return;
  const query = {
    isPackaged: app.isPackaged ? "1" : "0",
    isPrimary: isPrimary ? "1" : "0",
    isLowerThird: isLowerThird ? "1" : "0",
  };

  if (app.isPackaged) {
    win.loadFile(path.join(__dirname, "../dist", entryFile), { query });
  } else {
    const qs = new URLSearchParams(query).toString();
    win.loadURL(`http://localhost:5173/${entryFile}?${qs}`);
  }
}

/* ------------ Presentation Window (KIOSK MODE) ------------ */
function createPresentationWindow(type = 'fullscreen', startFile = "presentation-bible.html") {
  const isLowerThird = type === 'lowerThird';
  let win = isLowerThird ? lowerThirdWin : presentationWin;

  if (win && !win.isDestroyed()) {
    win.focus();
    return win;
  }

  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  
  let targetDisplay;
  if (preferredDisplayId === 'primary') {
    targetDisplay = primary;
  } else if (preferredDisplayId === 'auto') {
    targetDisplay = displays.find((d) => d.id !== primary.id) || primary;
  } else {
    targetDisplay = displays.find(d => d.id.toString() === preferredDisplayId.toString()) || primary;
  }

  const iconPath = getIconPath();

  win = new BrowserWindow({
    title: isLowerThird ? "Scripture Screen - Lower Third" : "Scripture Screen - Fullscreen Presentation",
    icon: iconPath,
    x: targetDisplay.bounds.x,
    y: targetDisplay.bounds.y,
    width: targetDisplay.bounds.width,
    height: targetDisplay.bounds.height,
    kiosk: !isLowerThird,
    frame: false,
    show: false,
    transparent: isLowerThird,
    backgroundColor: isLowerThird ? undefined : "#000000",
    focusable: !isLowerThird,
    alwaysOnTop: isLowerThird,
    skipTaskbar: isLowerThird,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, "presentation-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      devTools: !app.isPackaged,
      webSecurity: false,
    },
  });

  win.setIcon(iconPath);

  if (isLowerThird) {
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, "screen-saver");
    win.setBounds(targetDisplay.bounds);
    lowerThirdWin = win;
    currentPresentationFile.lowerThird = startFile;
  } else {
    presentationWin = win;
    currentPresentationFile.fullscreen = startFile;
  }

  const isPrimary = targetDisplay.id === primary.id;

  loadPresentationEntry(win, startFile, isPrimary, isLowerThird);
  console.log(`[MAIN] Created ${type} window, loading:`, startFile);

  win.webContents.once("dom-ready", () => {
    if (win && !win.isDestroyed()) win.show();
  });

  win.once("ready-to-show", () => {
    if (win && !win.isDestroyed()) {
      win.show();
      if (!isLowerThird) win.focus();
    }
  });

  win.on("closed", () => {
    if (isLowerThird) lowerThirdWin = null;
    else presentationWin = null;
    console.log(`[MAIN] ${type} window closed`);

    const hasOpenPresentation = (presentationWin && !presentationWin.isDestroyed()) || (lowerThirdWin && !lowerThirdWin.isDestroyed());
    if (!hasOpenPresentation && mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send("control-video", { action: "pause", isPlaying: false });
      mainWin.webContents.send("presentation-closed");
    }
  });

  return win;
}

function sendDisplayVerse(win, payload, presentationLayout) {
  if (!win || win.isDestroyed()) return;
  const primary = screen.getPrimaryDisplay();
  const windowDisplay = screen.getDisplayMatching(win.getBounds());
  const isPrimary = windowDisplay.id === primary.id;
  win.webContents.send("display-verse", {
    ...(payload || {}),
    presentationLayout,
    showExitControl: isPrimary,
    isPrimaryDisplay: isPrimary,
    isSecondaryDisplay: !isPrimary,
    isPackaged: app.isPackaged,
  });
}

/* ------------ IPC ------------ */
ipcMain.handle("open-blank-presentation", () => {
  const blankPayload = {
    ...(currentPresentationPayload || {}),
    isBlank: true,
  };
  currentPresentationPayload = blankPayload;
  if (presentationWin && !presentationWin.isDestroyed()) {
    sendDisplayVerse(presentationWin, blankPayload, 'fullscreen');
  } else {
    const win = createPresentationWindow('fullscreen', "presentation-bible.html");
    win.webContents.once("did-finish-load", () => {
      if (win && !win.isDestroyed()) sendDisplayVerse(win, blankPayload, 'fullscreen');
    });
  }
  return true;
});

ipcMain.on("send-presentation", (_, payload) => {
  console.log('[MAIN] Received presentation payload.');
  const isSongLTOnly = payload && payload.isSongLowerThird === true;
  const dualLtPayload = payload && payload.dualSongLtPayload ? payload.dualSongLtPayload : null;
  if (!isSongLTOnly) {
    const cleanPayload = dualLtPayload ? { ...payload, dualSongLtPayload: undefined } : payload;
    currentPresentationPayload = cleanPayload;
    if (liveOutputServer) liveOutputServer.broadcast(cleanPayload);
  }

  const targetFile = (payload && (payload.viewMode === "prelist" || payload.type === "file" || payload.type === "custom"))
    ? "presentation-prelist.html"
    : "presentation-bible.html";

  const showFS = isSongLTOnly
    ? false
    : !payload || payload.isBlank
      ? true
      : payload.showFullscreenWindow !== false;
  const showLT =
    isSongLTOnly ||
    Boolean(dualLtPayload && payload && !payload.isBlank) ||
    (payload && !payload.isBlank && payload.showLowerThirdWindow === true);

  // Fullscreen (skip touching projector window when presenting Song LT streaming bar only)
  if (isSongLTOnly) {
    // Keep existing presentationWin untouched!
  } else if (showFS) {
    let fsWin = presentationWin;
    if (!fsWin || fsWin.isDestroyed()) {
      fsWin = createPresentationWindow('fullscreen', targetFile);
    }
    
    if (currentPresentationFile.fullscreen !== targetFile) {
      currentPresentationFile.fullscreen = targetFile;
      const primary = screen.getPrimaryDisplay();
      const fsDisplay = screen.getDisplayMatching(fsWin.getBounds());
      loadPresentationEntry(fsWin, targetFile, fsDisplay.id === primary.id);
      fsWin.webContents.once("did-finish-load", () => {
        if (fsWin && !fsWin.isDestroyed()) {
          sendDisplayVerse(fsWin, payload, 'fullscreen');
        }
      });
    } else {
      if (fsWin.webContents.isLoading()) {
        fsWin.webContents.once("did-finish-load", () => {
          if (fsWin && !fsWin.isDestroyed()) {
            sendDisplayVerse(fsWin, payload, 'fullscreen');
          }
        });
      } else {
        sendDisplayVerse(fsWin, payload, 'fullscreen');
      }
    }
  } else {
    if (presentationWin && !presentationWin.isDestroyed()) presentationWin.close();
  }

  // Lower Third (uses dualSongLtPayload when Song Output Mode = "both")
  if (showLT) {
    const ltPayload = dualLtPayload || payload;
    const ltTargetFile = (ltPayload && (ltPayload.viewMode === "prelist" || ltPayload.type === "file" || ltPayload.type === "custom"))
      ? "presentation-prelist.html"
      : targetFile;
    let ltWin = lowerThirdWin;
    if (!ltWin || ltWin.isDestroyed()) {
      ltWin = createPresentationWindow('lowerThird', ltTargetFile);
    }

    if (currentPresentationFile.lowerThird !== ltTargetFile) {
      currentPresentationFile.lowerThird = ltTargetFile;
      const primary = screen.getPrimaryDisplay();
      const ltDisplay = screen.getDisplayMatching(ltWin.getBounds());
      loadPresentationEntry(ltWin, ltTargetFile, ltDisplay.id === primary.id, true);
      ltWin.webContents.once("did-finish-load", () => {
        if (ltWin && !ltWin.isDestroyed()) {
          sendDisplayVerse(ltWin, ltPayload, 'lowerThird');
        }
      });
    } else {
      if (ltWin.webContents.isLoading()) {
        ltWin.webContents.once("did-finish-load", () => {
          if (ltWin && !ltWin.isDestroyed()) {
            sendDisplayVerse(ltWin, ltPayload, 'lowerThird');
          }
        });
      } else {
        sendDisplayVerse(ltWin, ltPayload, 'lowerThird');
      }
    }
  } else {
    if (lowerThirdWin && !lowerThirdWin.isDestroyed()) lowerThirdWin.close();
  }
});

ipcMain.on("close-presentation", () => {
  const closingFS = presentationWin && !presentationWin.isDestroyed() ? presentationWin : null;
  const closingLT = lowerThirdWin && !lowerThirdWin.isDestroyed() ? lowerThirdWin : null;

  // Smooth fade-out transition before closing presentation windows
  if (closingFS) {
    try { closingFS.webContents.send("display-verse", { fadeOutOnly: true }); } catch {}
  }
  if (closingLT) {
    try { closingLT.webContents.send("display-verse", { fadeOutOnly: true }); } catch {}
  }

  setTimeout(() => {
    if (closingFS && !closingFS.isDestroyed()) closingFS.close();
    if (closingLT && !closingLT.isDestroyed()) closingLT.close();
    if (liveOutputServer) liveOutputServer.broadcast({ isBlank: true, closed: true });
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send("control-video", { action: "pause", isPlaying: false });
      mainWin.webContents.send("presentation-closed");
    }
  }, (closingFS || closingLT) ? 160 : 0);
});

ipcMain.on("presentation-next-verse", () => {
  mainWin?.webContents.send("navigate-next-verse");
});

ipcMain.on("presentation-prev-verse", () => {
  mainWin?.webContents.send("navigate-prev-verse");
});

ipcMain.on("control-presentation-video", (event, command) => {
  // Mirror playback controls (play/pause/seek/mute/volume/loop) to Live Output viewers
  if (liveOutputServer) liveOutputServer.broadcastVideoCommand(command);
  // If sent from main control window, forward to presentation windows
  if (mainWin && !mainWin.isDestroyed() && event.sender === mainWin.webContents) {
    if (presentationWin && !presentationWin.isDestroyed()) {
      presentationWin.webContents.send("control-video", command);
    }
    if (lowerThirdWin && !lowerThirdWin.isDestroyed()) {
      lowerThirdWin.webContents.send("control-video", command);
    }
  } else {
    // If sent from a presentation window (e.g. primary screen controls), forward to main window
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send("control-video", command);
    }
    if (presentationWin && !presentationWin.isDestroyed() && event.sender !== presentationWin.webContents) {
      presentationWin.webContents.send("control-video", command);
    }
    if (lowerThirdWin && !lowerThirdWin.isDestroyed() && event.sender !== lowerThirdWin.webContents) {
      lowerThirdWin.webContents.send("control-video", command);
    }
  }
});
ipcMain.handle("get-verse", (_, ref) => {
  try {
    return (
      bibleKJV?.[ref.book]?.[ref.chapter]?.[ref.verse] || null
    );
  } catch {
    return null;
  }
});

// Save media file to local userData folder and return path
ipcMain.handle("save-media-file", async (_, sourcePath) => {
  try {
    if (!sourcePath || !fs.existsSync(sourcePath)) return null;

    // For videos or large media (>25MB), DO NOT copy synchronously or duplicate GBs to userData!
    // Return direct file:// protocol URL immediately for instant zero-copy streaming!
    const stats = fs.statSync(sourcePath);
    if (stats.size > 25 * 1024 * 1024 || /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ts)$/i.test(sourcePath)) {
      return `file:///${sourcePath.replace(/\\/g, "/")}`;
    }

    const mediaDir = path.join(app.getPath("userData"), "media");
    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }

    const fileName = path.basename(sourcePath);
    const destPath = path.join(mediaDir, fileName);

    // Only copy if it exists and is not already at the destination
    if (sourcePath !== destPath) {
      await fs.promises.copyFile(sourcePath, destPath);
    }
    
    // Return a URL using our custom protocol
    return `local-media://${fileName}`;
  } catch (err) {
    console.error("Failed to save media file:", err);
    return sourcePath ? `file:///${sourcePath.replace(/\\/g, "/")}` : null;
  }
});

// Download media from a remote URL (like Firebase Storage Download URL) and save to local userData folder
ipcMain.handle("download-media-file", async (_, fileUrl, uniqueId) => {
  try {
    const mediaDir = path.join(app.getPath("userData"), "media");
    if (!fs.existsSync(mediaDir)) {
      fs.mkdirSync(mediaDir, { recursive: true });
    }

    // Determine a filename: Use uniqueId if provided, else extract from URL or use a timestamp
    let fileName;
    if (uniqueId) {
      fileName = `${uniqueId}.jpg`; // typically we are saving jpgs
    } else {
      // Very basic extraction, might not work perfectly with Firebase tokens
      const urlObj = new URL(fileUrl);
      fileName = path.basename(urlObj.pathname);
      if (!fileName || fileName.includes("%")) {
         fileName = `download_${Date.now()}.jpg`;
      }
    }
    
    // Sanitize
    fileName = fileName.replace(/[^a-zA-Z0-9.-_]/g, '_');
    
    const destPath = path.join(mediaDir, fileName);

    // If it already exists, assume it was already successfully downloaded/cached to save bandwidth
    if (fs.existsSync(destPath)) {
       return `local-media://${fileName}`;
    }

    const fetch = (...args) => import('node-fetch').then(({default: fetch}) => fetch(...args));
    const response = await fetch(fileUrl);
    
    if (!response.ok) {
        console.warn("[MAIN] Can't upload/fetch large file:", fileName);
        return null;
    }
    
    const buffer = await response.buffer();
    fs.writeFileSync(destPath, buffer);
    
    return `local-media://${fileName}`;
  } catch (err) {
    console.warn("[MAIN] Can't upload/fetch large file");
    return null;
  }
});

// Read media from clipboard (image data or copied file from Windows Explorer)
ipcMain.handle("read-clipboard-media", async () => {
  try {
    // 1. Check if clipboard has file path copied from Windows Explorer (FileNameW / CF_HDROP)
    if (process.platform === "win32") {
      try {
        const buffer = clipboard.readBuffer("FileNameW");
        if (buffer && buffer.length > 0) {
          const rawFilePath = buffer.toString("ucs2");
          const filePath = rawFilePath.replace(new RegExp(String.fromCharCode(0), "g"), "").trim();
          if (filePath && fs.existsSync(filePath)) {
            const stats = fs.statSync(filePath);
            const ext = path.extname(filePath).toLowerCase();
            const isImg = /\.(png|jpe?g|webp|gif|bmp|svg|ico)$/i.test(ext);
            const isVid = /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ts)$/i.test(ext);
            if (isImg || isVid) {
              return {
                type: isVid ? "video" : "image",
                path: filePath,
                name: path.basename(filePath),
                size: stats.size,
                mimeType: isVid ? `video/${ext.slice(1)}` : `image/${ext.slice(1)}`,
              };
            }
          }
        }
      } catch (err) {
        console.warn("[MAIN] Error reading FileNameW from clipboard:", err);
      }
    }

    // 2. Check if clipboard has raw image pixels (browser "Copy image", screenshot, snipping tool, etc.)
    const img = clipboard.readImage();
    if (!img.isEmpty()) {
      const dataUrl = img.toDataURL();
      const pngBuffer = img.toPNG();
      const mediaDir = path.join(app.getPath("userData"), "media");
      if (!fs.existsSync(mediaDir)) {
        fs.mkdirSync(mediaDir, { recursive: true });
      }
      const fileName = `pasted_image_${Date.now()}.png`;
      const filePath = path.join(mediaDir, fileName);
      await fs.promises.writeFile(filePath, pngBuffer);

      return {
        type: "image",
        name: fileName,
        path: filePath,
        dataUrl,
        size: pngBuffer.length,
        mimeType: "image/png",
      };
    }

    // 3. Fallback: check plain text in clipboard - could be a local file path
    const text = clipboard.readText().trim();
    if (text && fs.existsSync(text)) {
      const ext = path.extname(text).toLowerCase();
      const isImg = /\.(png|jpe?g|webp|gif|bmp|svg|ico)$/i.test(ext);
      const isVid = /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ts)$/i.test(ext);
      if (isImg || isVid) {
        const stats = fs.statSync(text);
        return {
          type: isVid ? "video" : "image",
          path: text,
          name: path.basename(text),
          size: stats.size,
          mimeType: isVid ? `video/${ext.slice(1)}` : `image/${ext.slice(1)}`,
        };
      }
    }

    return null;
  } catch (err) {
    console.error("[MAIN] read-clipboard-media failed:", err);
    return null;
  }
});

// Expose the electron directory path so the renderer can build file:// URLs for iframe src
ipcMain.handle("get-electron-path", () => __dirname.replace(/\\/g, "/"));

// Read presentation_prelist.html as a string for blob URL generation (WYSIWYG preview)
ipcMain.handle("get-prelist-html", () => {
  try {
    const htmlPath = path.join(__dirname, "presentation_prelist.html");
    let html = fs.readFileSync(htmlPath, "utf-8");
    
    // Inject lower_third.js directly into the HTML for the Prelist blob
    try {
      const ltPath = path.join(__dirname, "lower_third.js");
      const ltScript = fs.readFileSync(ltPath, "utf-8");
      html = html.replace('<script src="lower_third.js"></script>', `<script>\n${ltScript}\n</script>`);
    } catch(e) {
      console.warn("Could not inject lower_third.js", e);
    }
    
    return html;
  } catch (err) {
    console.error("[MAIN] Failed to read presentation_prelist.html:", err);
    return null;
  }
});

ipcMain.handle("get-displays", () => {
  return screen.getAllDisplays().map(d => ({
    id: d.id.toString(),
    label: d.label || (d.id === screen.getPrimaryDisplay().id ? "Primary Display" : "Secondary Display"),
    width: d.bounds.width,
    height: d.bounds.height,
    isPrimary: d.id === screen.getPrimaryDisplay().id
  }));
});

ipcMain.on("set-preferred-display", (_, displayId) => {
  preferredDisplayId = displayId;
  
  // If presentation window is already open, move it immediately
  if (presentationWin && !presentationWin.isDestroyed()) {
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    let targetDisplay;
    
    if (displayId === 'primary') {
      targetDisplay = primary;
    } else if (displayId === 'auto') {
      // Prioritize secondary, fallback to primary
      targetDisplay = displays.find(d => d.id !== primary.id) || primary;
    } else {
      // Find specific display by ID
      targetDisplay = displays.find(d => d.id.toString() === displayId.toString()) || primary;
    }
    
    if (targetDisplay) {
      // Ensure we are in kiosk mode if needed, then move
      presentationWin.setKiosk(false); // Temporarily exit kiosk to move smoothly
      presentationWin.setBounds({
        x: targetDisplay.bounds.x,
        y: targetDisplay.bounds.y,
        width: targetDisplay.bounds.width,
        height: targetDisplay.bounds.height
      });
      presentationWin.setKiosk(true);
    }
  }
});

/* ------------ Auto Update Checker (GitHub Releases) ------------ */
const GITHUB_REPO_OWNER = "SamJ1005";
const GITHUB_REPO_NAME = "Bible-Presenter";

function isNewerVersion(latest, current) {
  if (!latest || !current) return false;
  const parseParts = (v) => v.replace(/^[^\d]*/, "").trim().split(/[-+.]/).map(n => parseInt(n, 10) || 0);
  const l = parseParts(latest);
  const c = parseParts(current);
  const maxLen = Math.max(l.length, c.length);
  for (let i = 0; i < maxLen; i++) {
    const lPart = l[i] || 0;
    const cPart = c[i] || 0;
    if (lPart > cPart) return true;
    if (lPart < cPart) return false;
  }
  return false;
}

ipcMain.handle("check-for-updates", async () => {
  try {
    const currentVersion = app.getVersion();
    const fetchFn = typeof fetch === "function" ? fetch : net.fetch;
    const response = await fetchFn(
      `https://api.github.com/repos/${GITHUB_REPO_OWNER}/${GITHUB_REPO_NAME}/releases/latest`,
      {
        headers: {
          "User-Agent": "Scripture-Screen-App",
          "Accept": "application/vnd.github.v3+json",
        },
      }
    );

    if (!response.ok) {
      return { updateAvailable: false, error: `GitHub API status ${response.status}: ${response.statusText}` };
    }

    const release = await response.json();
    const latestTag = release.tag_name || "";
    const updateAvailable = isNewerVersion(latestTag, currentVersion);

    let downloadUrl = release.html_url;
    let exeAsset = null;
    if (Array.isArray(release.assets)) {
      exeAsset = release.assets.find(a => a.name && a.name.toLowerCase().endsWith(".exe"));
      if (exeAsset && exeAsset.browser_download_url) {
        downloadUrl = exeAsset.browser_download_url;
      }
    }

    return {
      updateAvailable,
      currentVersion,
      latestVersion: latestTag.replace(/^[^\d]*/, ""),
      releaseNotes: release.body || "A new update is available with performance improvements and updates.",
      downloadUrl,
      releaseUrl: release.html_url,
      publishedAt: release.published_at,
      assetName: exeAsset ? exeAsset.name : null,
      assetSize: exeAsset ? exeAsset.size : null,
    };
  } catch (err) {
    console.error("[MAIN] Update check error:", err);
    return { updateAvailable: false, error: err.message };
  }
});

ipcMain.handle("open-external-url", async (_, url) => {
  if (url && (url.startsWith("http://") || url.startsWith("https://"))) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

// Helper to parse custom standard scheme URL into a real filesystem path on Windows/Unix
function urlToLocalFilePath(requestUrl) {
  try {
    const parsed = new URL(requestUrl);
    let drive = parsed.host;
    let restPath = decodeURIComponent(parsed.pathname);

    let filePath = "";
    if (process.platform === "win32") {
      // Chromium treats "C:" in standard URLs as the host "c" or "c:"
      if (drive && (/^[a-zA-Z]$/.test(drive) || /^[a-zA-Z]:$/.test(drive))) {
        filePath = `${drive.replace(/:$/, "").toUpperCase()}:${restPath}`;
      } else if (/^\/?[a-zA-Z]:/.test(restPath)) {
        filePath = restPath.replace(/^\//, "");
      } else {
        filePath = path.join(drive, restPath);
      }
      filePath = filePath.replace(/^\//, "");
    } else {
      filePath = path.join(drive, restPath);
    }
    return path.normalize(filePath);
  } catch (e) {
    let raw = requestUrl.replace(/^local-file:\/\/\/?/, "");
    return decodeURIComponent(raw);
  }
}

// MIME types map for common media and asset formats
const MEDIA_MIME_TYPES = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".avi": "video/x-msvideo",
  ".flv": "video/x-flv",
  ".wmv": "video/x-ms-wmv",
  ".m4v": "video/mp4",
  ".3gp": "video/3gpp",
  ".ts": "video/mp2t",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".aac": "audio/aac",
  ".m4a": "audio/mp4",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
};

/* ------------ App Lifecycle ------------ */
app.whenReady().then(() => {
  // Helper for streaming media files with HTTP 206 byte-range seeking support
  function handleMediaFileStream(filePath, request) {
    if (!fs.existsSync(filePath)) {
      return new Response("File not found", { status: 404 });
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MEDIA_MIME_TYPES[ext] || "application/octet-stream";

    // For image files, read buffer directly to prevent stream abort
    if (/^\.(png|jpe?g|webp|gif|bmp|svg|ico)$/i.test(ext)) {
      const fileBuf = fs.readFileSync(filePath);
      return new Response(fileBuf, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Length": fileBuf.length.toString(),
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const rangeHeader = request.headers.get("range") || request.headers.get("Range");

    const toWebStream = (nodeStream) => {
      let closed = false;
      return new ReadableStream({
        start(controller) {
          nodeStream.on("data", (chunk) => {
            if (closed) return;
            try {
              controller.enqueue(chunk);
            } catch {
              closed = true;
              nodeStream.destroy();
            }
          });
          nodeStream.on("end", () => {
            if (closed) return;
            closed = true;
            try { controller.close(); } catch {}
          });
          nodeStream.on("error", (err) => {
            if (closed) return;
            closed = true;
            try { controller.error(err); } catch {}
          });
        },
        cancel() {
          closed = true;
          try { nodeStream.destroy(); } catch {}
        },
      });
    };

    if (rangeHeader) {
      const matches = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (matches) {
        let start = matches[1] ? parseInt(matches[1], 10) : 0;
        let end = matches[2] ? parseInt(matches[2], 10) : fileSize - 1;

        if (isNaN(start)) start = 0;
        if (isNaN(end) || end >= fileSize) end = fileSize - 1;

        if (start >= fileSize || start > end) {
          return new Response(null, {
            status: 416,
            headers: {
              "Content-Range": `bytes */${fileSize}`,
              "Accept-Ranges": "bytes",
            },
          });
        }

        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(filePath, { start, end });
        return new Response(toWebStream(nodeStream), {
          status: 206,
          statusText: "Partial Content",
          headers: {
            "Content-Range": `bytes ${start}-${end}/${fileSize}`,
            "Accept-Ranges": "bytes",
            "Content-Length": chunkSize.toString(),
            "Content-Type": contentType,
            "Access-Control-Allow-Origin": "*",
          },
        });
      }
    }

    // Default: full file stream with Accept-Ranges
    const nodeStream = fs.createReadStream(filePath);
    return new Response(toWebStream(nodeStream), {
      status: 200,
      headers: {
        "Content-Length": fileSize.toString(),
        "Content-Type": contentType,
        "Accept-Ranges": "bytes",
        "Access-Control-Allow-Origin": "*",
      },
    });
  }

  // Protocol handlers for streaming local media files with byte-range (HTTP 206) support
  protocol.handle("local-file", async (request) => {
    try {
      const realPath = urlToLocalFilePath(request.url);
      return handleMediaFileStream(realPath, request);
    } catch (err) {
      console.error("[MAIN] local-file protocol error:", err);
      return new Response("File error", { status: 500 });
    }
  });

  protocol.handle("local-media", async (request) => {
    try {
      const parsed = new URL(request.url);
      const fileName = decodeURIComponent(parsed.pathname.replace(/^\//, "") || parsed.host);
      const mediaDir = path.join(app.getPath("userData"), "media");
      const fullPath = path.join(mediaDir, fileName);
      return handleMediaFileStream(fullPath, request);
    } catch (err) {
      console.error("[MAIN] local-media protocol error:", err);
      return new Response("File error", { status: 500 });
    }
  });

  const isDev = !app.isPackaged;

  // Create custom menu
  const menuTemplate = [
    {
      label: 'View',
      submenu: [
        ...(isDev
          ? [
              { role: 'reload' },
              { role: 'forceReload' },
              { role: 'toggleDevTools' },
              { type: 'separator' },
            ]
          : []),
        { role: 'resetZoom' },
        {
          role: 'zoomIn',
          accelerator: 'CommandOrControl+='
        },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'close' }
      ]
    },
    {
      label: 'Bible',
      submenu: [
        {
          label: 'Select Version',
          submenu: [
            { label: 'English: NKJV (Default)', type: 'radio', checked: true },
            { label: 'English: KJV', type: 'radio' },
            { label: 'Tamil', type: 'radio', checked: true }
          ]
        },
        { type: 'separator' },
        {
          label: 'Manage Versions...',
          click: () => {
            // Future implementation for importing/managing JSON/XML/CSV
            console.log('Manage versions clicked');
            if (mainWin) mainWin.webContents.send('open-manage-versions');
          }
        }
      ]
    },
    {
      role: 'help',
      submenu: [
        {
          label: 'Learn More',
          click: async () => {
            const { shell } = require('electron');
            await shell.openExternal('https://github.com');
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(menuTemplate);
  Menu.setApplicationMenu(menu);

  createMainWindow();

  // Start local OBS Dock HTTP+SSE server
  obsServer = createObsServer({ app, getMainWin: () => mainWin });
  obsServer.start();

  // Start optional Live Output multi-device host server
  liveOutputServer = createLiveOutputServer({ app });
  liveOutputServer.start();

  ipcMain.handle("live-output-get-info", () => (liveOutputServer ? liveOutputServer.getInfo() : null));
  ipcMain.handle("live-output-set-enabled", (_, enabled) => (liveOutputServer ? liveOutputServer.setEnabled(enabled) : null));

  ipcMain.handle("obs-get-info", () => (obsServer ? obsServer.getInfo() : null));
  ipcMain.handle("obs-set-enabled", (_, enabled) => (obsServer ? obsServer.setEnabled(enabled) : null));
  ipcMain.handle("obs-set-password", (_, pw) => (obsServer ? obsServer.setPassword(pw) : null));
  ipcMain.handle("obs-regenerate-password", () => (obsServer ? obsServer.regeneratePassword() : null));
  ipcMain.on("obs-update-state", (_, state) => {
    if (obsServer) obsServer.updateState(state);
  });

  // Durable offline song list cache stored on disk (survives offline startup & cache clears)
  const offlineSongsCachePath = path.join(app.getPath("userData"), "songs-offline-cache.json");
  ipcMain.handle("save-songs-local", (_, songsList) => {
    try {
      if (!Array.isArray(songsList)) return { ok: false };
      fs.writeFileSync(
        offlineSongsCachePath,
        JSON.stringify({ updatedAt: new Date().toISOString(), songs: songsList }),
        "utf8"
      );
      return { ok: true, count: songsList.length };
    } catch (err) {
      console.warn("[MAIN] save-songs-local failed:", err.message);
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle("load-songs-local", () => {
    try {
      if (!fs.existsSync(offlineSongsCachePath)) return [];
      const parsed = JSON.parse(fs.readFileSync(offlineSongsCachePath, "utf8"));
      return Array.isArray(parsed?.songs) ? parsed.songs : [];
    } catch (err) {
      console.warn("[MAIN] load-songs-local failed:", err.message);
      return [];
    }
  });

  const notifyDisplaysChanged = () => {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send("displays-changed");
    }
  };
  screen.on("display-added", notifyDisplaysChanged);
  screen.on("display-removed", notifyDisplaysChanged);
  screen.on("display-metrics-changed", notifyDisplaysChanged);
});

app.on("window-all-closed", () => {
  if (obsServer) obsServer.stop();
  if (liveOutputServer) liveOutputServer.stop();
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createMainWindow();
  }
});
