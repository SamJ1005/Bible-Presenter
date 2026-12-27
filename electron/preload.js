// electron/preload.js
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("electron", {
  openBlankPresentation: () => ipcRenderer.invoke("open-blank-presentation"),
  sendPresentation: (payload) => ipcRenderer.send("send-presentation", payload),
  getPresentationStatus: () => ipcRenderer.invoke("get-presentation-status"),
  getDisplays: () => ipcRenderer.invoke("get-displays"),
  onDisplaysChanged: (cb) => {
    const listener = () => cb && cb();
    ipcRenderer.on("displays-changed", listener);
    return () => ipcRenderer.removeListener("displays-changed", listener);
  },
  setPreferredDisplay: (id) => ipcRenderer.send("set-preferred-display", id),
  saveMediaFile: (path) => ipcRenderer.invoke("save-media-file", path),
  downloadMediaFile: (url, uniqueId) => ipcRenderer.invoke("download-media-file", url, uniqueId),
  // WYSIWYG iframe preview — expose electron path and HTML content
  getElectronPath: () => ipcRenderer.invoke("get-electron-path"),
  getPrelistHtml: () => ipcRenderer.invoke("get-prelist-html"),
  sendVideoCommand: (cmd) => ipcRenderer.send("control-presentation-video", cmd),
  onVideoCommand: (cb) => {
    const listener = (_, cmd) => cb && cb(cmd);
    ipcRenderer.on("control-video", listener);
    return () => ipcRenderer.removeListener("control-video", listener);
  },
  onPresentationClosed: (cb) => {
    const listener = () => cb && cb();
    ipcRenderer.on("presentation-closed", listener);
    return () => ipcRenderer.removeListener("presentation-closed", listener);
  },
  checkForUpdates: () => ipcRenderer.invoke("check-for-updates"),
  openExternalUrl: (url) => ipcRenderer.invoke("open-external-url", url),
  readClipboardMedia: () => ipcRenderer.invoke("read-clipboard-media"),
});

contextBridge.exposeInMainWorld("api", {
  // Open blank presentation (no payload needed)
  openPresentation: () => ipcRenderer.invoke("open-blank-presentation"),
  // Send presentation with payload
  sendPresentation: (payload) => ipcRenderer.send("send-presentation", payload),
  // Close presentation window
  closePresentation: () => ipcRenderer.send("close-presentation"),
  getDisplays: () => ipcRenderer.invoke("get-displays"),
  onDisplaysChanged: (cb) => {
    const listener = () => cb && cb();
    ipcRenderer.on("displays-changed", listener);
    return () => ipcRenderer.removeListener("displays-changed", listener);
  },
  setPreferredDisplay: (id) => ipcRenderer.send("set-preferred-display", id),
  saveMediaFile: (path) => ipcRenderer.invoke("save-media-file", path),
  downloadMediaFile: (url, uniqueId) => ipcRenderer.invoke("download-media-file", url, uniqueId),
  readClipboardMedia: () => ipcRenderer.invoke("read-clipboard-media"),
  checkForUpdates: () => ipcRenderer.invoke("check-for-updates"),
  openExternalUrl: (url) => ipcRenderer.invoke("open-external-url", url),

  // Durable offline song cache (survives offline startup without 5MB localStorage limit)
  saveSongsLocal: (songs) => ipcRenderer.invoke("save-songs-local", songs),
  loadSongsLocal: () => ipcRenderer.invoke("load-songs-local"),

  // Live Output Host (multi-device localhost/LAN mirror)
  getLiveOutputInfo: () => ipcRenderer.invoke("live-output-get-info"),
  setLiveOutputEnabled: (enabled) => ipcRenderer.invoke("live-output-set-enabled", enabled),

  // OBS Dock integration
  getObsInfo: () => ipcRenderer.invoke("obs-get-info"),
  setObsEnabled: (enabled) => ipcRenderer.invoke("obs-set-enabled", enabled),
  setObsPassword: (pw) => ipcRenderer.invoke("obs-set-password", pw),
  regenerateObsPassword: () => ipcRenderer.invoke("obs-regenerate-password"),
  updateObsState: (state) => ipcRenderer.send("obs-update-state", state),
  onObsAction: (cb) => {
    const listener = (_, action) => cb && cb(action);
    ipcRenderer.on("obs-action", listener);
    return () => ipcRenderer.removeListener("obs-action", listener);
  },

  // React can listen for navigation requests coming from presentation window (arrow keys)
  onNavigateNext: (cb) => {
    const listener = () => cb && cb();
    ipcRenderer.on("navigate-next-verse", listener);
    // return cleanup
    return () => ipcRenderer.removeListener("navigate-next-verse", listener);
  },
  onNavigatePrev: (cb) => {
    const listener = () => cb && cb();
    ipcRenderer.on("navigate-prev-verse", listener);
    return () => ipcRenderer.removeListener("navigate-prev-verse", listener);
  },
});
