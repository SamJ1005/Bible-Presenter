import React, { useState, useRef, useEffect } from "react";
import Login from "./Login/Login";
import { auth } from "../firebase";
import { signOut } from "firebase/auth";

import packageInfo from "../../package.json";
import { isMaintenanceAllowed } from "../utils/maintenanceAuth";
import { toast } from "react-hot-toast";
import { getBundledFullscreenWallpapers, getBundledLowerThirdWallpapers } from "../utils/defaultWallpapers";
import VSCodeColorPicker from "./VSCodeColorPicker";
import PresentationDimensionsCard from "./settings/PresentationDimensionsCard";
import LiveOutputHostCard from "./settings/LiveOutputHostCard";

// Reusable section card component
const SettingsCard = ({ title, children, style = {} }) => (
  <div style={{
    marginBottom: "14px",
    padding: "14px 16px",
    borderRadius: "10px",
    background: "rgba(128, 128, 128, 0.06)",
    border: "1px solid rgba(128, 128, 128, 0.15)",
    ...style
  }}>
    {title && (
      <h3 style={{
        margin: "0 0 10px 0",
        fontSize: "14px",
        fontWeight: 700,
        letterSpacing: "0.3px",
        opacity: 0.85,
        borderBottom: "1px solid rgba(128, 128, 128, 0.12)",
        paddingBottom: "8px"
      }}>
        {title}
      </h3>
    )}
    {children}
  </div>
);

// Font Offset Control with A+/a- buttons (matches playlist style)
const FontOffsetControl = ({ label, value, onChange, theme }) => {
  const offset = value || 0;

  const btnBase = {
    cursor: 'pointer',
    background: theme === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)',
    border: `1px solid ${theme === 'dark' ? '#444' : '#ccc'}`,
    borderRadius: '6px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontWeight: 'bold',
    lineHeight: 1,
    transition: 'all 0.2s ease',
    userSelect: 'none',
    outline: 'none',
    padding: '4px 8px',
  };

  const handleDelta = (delta) => {
    let next = offset + delta;
    if (next < -15) next = -15;
    if (next > 15) next = 15;
    onChange(next);
  };

  return (
    <div style={{ marginBottom: "16px" }}>
      <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "8px", opacity: 0.7 }}>
        {label}
      </label>
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
        {/* a- button */}
        <button
          style={{
            ...btnBase,
            color: theme === 'dark' ? '#00ff99' : '#505050ff',
            fontSize: '12px',
            height: '34px',
          }}
          onClick={() => handleDelta(-1)}
          title="Decrease font size"
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = theme === 'dark' ? '#00ff99' : '#003399';
            e.currentTarget.style.background = theme === 'dark' ? 'rgba(0,255,153,0.1)' : 'rgba(0,51,153,0.05)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = theme === 'dark' ? '#444' : '#ccc';
            e.currentTarget.style.background = theme === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)';
          }}
        >
          a-
        </button>

        {/* Reset button */}
        <button
          style={{
            ...btnBase,
            height: '34px',
            fontSize: '14px',
            color: offset !== 0 ? '#ff9800' : (theme === 'dark' ? '#555' : '#999'),
            background: offset !== 0 ? (theme === 'dark' ? 'rgba(255, 152, 0, 0.1)' : 'rgba(255, 152, 0, 0.05)') : btnBase.background,
          }}
          onClick={() => onChange(0)}
          title="Reset to default (0)"
        >
          ↺
        </button>

        {/* Offset display */}
        <div style={{
          minWidth: '54px',
          height: '34px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: theme === 'dark' ? '#000' : '#fff',
          border: `1px solid ${theme === 'dark' ? '#333' : '#ddd'}`,
          borderRadius: '6px',
          fontSize: '14px',
          fontWeight: '700',
          color: offset > 0
            ? '#4caf50'
            : offset < 0
              ? '#ff9800'
              : (theme === 'dark' ? '#666' : '#999'),
        }}>
          {offset > 0 ? `+${offset}` : offset}
        </div>

        {/* A+ button */}
        <button
          style={{
            ...btnBase,
            color: theme === 'dark' ? '#bbb' : '#333',
            fontSize: '14px',
            height: '34px',
          }}
          onClick={() => handleDelta(1)}
          title="Increase font size"
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = theme === 'dark' ? '#00ff99' : '#003399';
            e.currentTarget.style.background = theme === 'dark' ? 'rgba(0,255,153,0.1)' : 'rgba(0,51,153,0.05)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = theme === 'dark' ? '#444' : '#ccc';
            e.currentTarget.style.background = theme === 'dark' ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)';
          }}
        >
          A+
        </button>
      </div>
    </div>
  );
};

// Cloud SVG icon (matches the one from the playlist sidebar)
const CloudIcon = ({ size = 20, color = "#888" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
  >
    <path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"></path>
  </svg>
);

// Checkmark SVG
const CheckIcon = ({ size = 14, color = "#00ff99" }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
  >
    <polyline points="20 6 9 17 4 12"></polyline>
  </svg>
);

export default function SettingsPage({ settings, setSettings, theme, setTheme, user, onShowUpdateModal }) {
  const isAuthorizedAdmin = isMaintenanceAllowed(user);
  const [showLogin, setShowLogin] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [displays, setDisplays] = React.useState([]);
  const [obsInfo, setObsInfo] = useState(null);
  const [obsPasswordInput, setObsPasswordInput] = useState("");
  const [showObsPassword, setShowObsPassword] = useState(false);

  useEffect(() => {
    if (window.api?.getObsInfo) {
      window.api.getObsInfo().then((info) => {
        if (info) {
          setObsInfo(info);
          setObsPasswordInput(info.password || "");
        }
      }).catch(() => {});
    }
  }, []);

  const [activeTab, setActiveTab] = useState(() => {
    try {
      return localStorage.getItem("settings_active_subtab") || "display";
    } catch {
      return "display";
    }
  });

  const handleTabChange = (tabId) => {
    setActiveTab(tabId);
    try {
      localStorage.setItem("settings_active_subtab", tabId);
    } catch {}
  };

  const [ltSubTab, setLtSubTab] = useState(() => {
    try {
      const saved = localStorage.getItem("settings_lt_template_subtab");
      return saved === "full" || saved === "song" || saved === "verse" ? saved : (settings?.lowerThirdTemplate || "full");
    } catch {
      return settings?.lowerThirdTemplate || "full";
    }
  });

  const handleLtSubTabChange = (tplId) => {
    setLtSubTab(tplId);
    try {
      localStorage.setItem("settings_lt_template_subtab", tplId);
    } catch {}
  };

  // Software Update Check State
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateStatus, setUpdateStatus] = useState(null);
  const [latestVersionInfo, setLatestVersionInfo] = useState(null);
  const currentAppVersion = packageInfo.version || "4.4.2";

  // Editable Preview Message State (persisted locally so admin drafts are never lost)
  const DEFAULT_PREVIEW_NOTES = `### 🎉 What's New in Scripture Screen:

- 📋 Quick Media Copy-Paste: Copy images or videos from File Explorer or browser and press Ctrl+V to paste directly into queue.
- 🔁 Continuous Video Looping: Presented videos now loop automatically and seamlessly without stopping.
- ⚡ High-Speed Local Media Streaming: Fast timeline scrubber seeking with native byte ranges.
- 🖥️ Display Device & Clean Layout: Select displays directly in Settings with zero scrolling.`;

  const [previewVersion, setPreviewVersion] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("custom_update_preview_draft") || "{}");
      return saved.version || "4.5.0";
    } catch {
      return "4.5.0";
    }
  });

  const [previewNotes, setPreviewNotes] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("custom_update_preview_draft") || "{}");
      return saved.notes || DEFAULT_PREVIEW_NOTES;
    } catch {
      return DEFAULT_PREVIEW_NOTES;
    }
  });

  const [showEditUpdateModal, setShowEditUpdateModal] = useState(false);

  // Save preview draft to localStorage
  const savePreviewDraft = (v = previewVersion, notes = previewNotes) => {
    try {
      localStorage.setItem("custom_update_preview_draft", JSON.stringify({ version: v, notes }));
    } catch (e) {
      console.warn("Failed to save preview draft:", e);
    }
  };

  // Auto-fetch latest release info from GitHub on mount
  React.useEffect(() => {
    let isMounted = true;
    const fetchLatest = async () => {
      try {
        const checker = window.electron?.checkForUpdates || window.api?.checkForUpdates;
        if (!checker) return;
        const info = await checker();
        if (isMounted && info) {
          setLatestVersionInfo(info);
        }
      } catch (err) {
        console.warn("[Settings] Auto update check failed:", err);
      }
    };
    fetchLatest();
    return () => { isMounted = false; };
  }, []);

  const handleManualUpdateCheck = async () => {
    setCheckingUpdate(true);
    setUpdateStatus(null);
    try {
      const checker = window.electron?.checkForUpdates || window.api?.checkForUpdates;
      if (!checker) {
        setUpdateStatus({ type: "info", message: "Update checking is only available in the desktop app." });
        setCheckingUpdate(false);
        return;
      }

      const info = await checker();
      setCheckingUpdate(false);
      if (info) {
        setLatestVersionInfo(info);
      }

      if (info?.error) {
        setUpdateStatus({ type: "error", message: `Check failed: ${info.error}` });
      } else if (info?.updateAvailable) {
        setUpdateStatus({
          type: "success",
          message: `Update v${info.latestVersion} available!`,
          info
        });
        if (onShowUpdateModal) {
          onShowUpdateModal(info);
        }
      } else {
        setUpdateStatus({
          type: "info",
          message: `You're running the latest version (v${info?.currentVersion || currentAppVersion}).`
        });
      }
    } catch (err) {
      setCheckingUpdate(false);
      setUpdateStatus({ type: "error", message: "Failed to reach update server." });
    }
  };

  // Preview test update dialog with custom user-edited message without needing to deploy to GitHub
  const handlePreviewUpdateModal = (customV = previewVersion, customNotes = previewNotes) => {
    savePreviewDraft(customV, customNotes);
    const mockInfo = {
      updateAvailable: true,
      currentVersion: currentAppVersion,
      latestVersion: customV || "4.5.0",
      releaseNotes: customNotes || DEFAULT_PREVIEW_NOTES,
      releaseUrl: "https://github.com/SamJ1005/Bible-Presenter/releases",
      downloadUrl: "https://github.com/SamJ1005/Bible-Presenter/releases",
      assetName: `Scripture Screen Setup ${customV || "4.5.0"}.exe`,
      assetSize: 85240000,
      publishedAt: new Date().toISOString(),
    };
    if (onShowUpdateModal) {
      onShowUpdateModal(mockInfo);
    }
  };

  const handleCopyNotesForGitHub = () => {
    try {
      navigator.clipboard.writeText(previewNotes);
      toast.success("📋 Copied release notes! Ready to paste into GitHub release.", { duration: 3500 });
    } catch {
      toast.error("Failed to copy to clipboard.");
    }
  };

  React.useEffect(() => {
    if (window.api?.getDisplays) {
      window.api.getDisplays()
        .then(setDisplays)
        .catch(() => {
          // Electron main process may not have the handler yet (needs restart)
          console.warn('Display detection not available. Restart the app to enable.');
          setDisplays([]);
        });
    }
  }, []);

  const handleLogout = async () => {
    try {
      await signOut(auth);
      setShowLogoutConfirm(false);
    } catch (error) {
      console.error("Error signing out:", error);
    }
  };

  // Background image uploader — stores base64 in settings (persisted to localStorage)
  const handleBgUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setSettings((prev) => ({
        ...prev,
        presentationBgImage: reader.result,
        presentationBgImageName: file.name,
        presentationBgType: "image",
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleClearBgImage = () => {
    setSettings((prev) => ({
      ...prev,
      presentationBgImage: null,
      presentationBgImageName: null,
      presentationBgType: "black",
    }));
  };

  const isCloudSyncOn = settings.cloudSyncEnabled !== false;
  const cloudSyncAccent = theme === "dark" ? "#00ff99" : "#238b50";
  const cloudSyncAccentRgb = theme === "dark" ? "0, 255, 153" : "35, 139, 80";

  return (
    <div style={{ padding: "20px", height: "calc(100vh - 61px)", boxSizing: "border-box", overflowY: "auto" }}>
      {/* Header: Title + Auth */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <h2 style={{ margin: 0, fontSize: "22px", fontWeight: 700 }}>Settings</h2>
        <div>
          {user ? (
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <span style={{ fontSize: "13px", opacity: 0.7 }}>{user.email}</span>
              <button
                onClick={() => setShowLogoutConfirm(true)}
                style={{
                  padding: "6px 14px",
                  borderRadius: "6px",
                  borderWidth: "1px",
                  borderStyle: "solid",
                  borderColor: "rgba(128,128,128,0.3)",
                  background: "transparent",
                  color: "inherit",
                  cursor: "pointer",
                  fontSize: "13px",
                  fontWeight: 600,
                  transition: "all 0.2s"
                }}
              >
                Logout
              </button>

              {/* Logout Confirmation Dialog */}
              {showLogoutConfirm && (
                <div style={{
                  position: "fixed",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: "100%",
                  background: "rgba(0,0,0,0.4)",
                  backdropFilter: "blur(4px)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  zIndex: 2000
                }}
                  onClick={() => setShowLogoutConfirm(false)}
                >
                  <div style={{
                    background: theme === "dark" ? "#1e1e1e" : "#fff",
                    color: theme === "dark" ? "#e0e0e0" : "#222",
                    borderRadius: "14px",
                    padding: "28px 32px",
                    boxShadow: "0 10px 40px rgba(0,0,0,0.3)",
                    textAlign: "center",
                    maxWidth: "340px",
                    width: "90%"
                  }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div style={{ fontSize: "28px", marginBottom: "12px" }}>👋</div>
                    <div style={{
                      fontSize: "16px",
                      fontWeight: 700,
                      marginBottom: "6px"
                    }}>
                      Are you sure you want to log out?
                    </div>
                    <div style={{
                      fontSize: "13px",
                      opacity: 0.6,
                      marginBottom: "22px",
                      lineHeight: 1.4
                    }}>
                      Your playlists are saved locally. Cloud sync will pause until you log in again.
                    </div>
                    <div style={{ display: "flex", gap: "10px", justifyContent: "center" }}>
                      <button
                        onClick={() => setShowLogoutConfirm(false)}
                        style={{
                          padding: "9px 22px",
                          borderRadius: "8px",
                          borderWidth: "1px",
                          borderStyle: "solid",
                          borderColor: "rgba(128,128,128,0.3)",
                          background: "transparent",
                          color: "inherit",
                          cursor: "pointer",
                          fontSize: "14px",
                          fontWeight: 600
                        }}
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleLogout}
                        style={{
                          padding: "9px 22px",
                          borderRadius: "8px",
                          border: "none",
                          background: "#e74c3c",
                          color: "#fff",
                          cursor: "pointer",
                          fontSize: "14px",
                          fontWeight: 600,
                          transition: "background 0.2s"
                        }}
                      >
                        Yes, Logout
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={() => setShowLogin(true)}
              style={{
                padding: "8px 18px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "#ecc906",
                color: "#000",
                fontWeight: "bold",
                cursor: "pointer",
                fontSize: "14px",
                transition: "background 0.2s"
              }}
            >
              Login or Sign up
            </button>
          )}
        </div>
      </div>

      <Login isOpen={showLogin} onClose={() => setShowLogin(false)} />

      <div style={{
        display: "flex",
        alignItems: "center",
        gap: "16px",
        marginBottom: "20px",
        borderBottom: `1px solid ${theme === "dark" ? "rgba(255,255,255,0.1)" : "rgba(0,0,0,0.1)"}`,
        paddingBottom: "12px"
      }}>
      {/* Compact Cloud Sync control */}
      {user && (
        <div
          role="switch"
          tabIndex={0}
          aria-checked={isCloudSyncOn}
          onClick={() => setSettings(prev => ({ ...prev, cloudSyncEnabled: !isCloudSyncOn }))}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setSettings(prev => ({ ...prev, cloudSyncEnabled: !isCloudSyncOn }));
            }
          }}
      style={{
        width: "fit-content",
        maxWidth: "270px",
        marginBottom: "0",
        marginLeft: "auto",
        order: 2,
        padding: "7px 10px",
        borderRadius: "10px",
        background: isCloudSyncOn
          ? `linear-gradient(135deg, rgba(${cloudSyncAccentRgb}, 0.10) 0%, rgba(${cloudSyncAccentRgb}, 0.02) 100%)`
          : "rgba(128, 128, 128, 0.06)",
        border: isCloudSyncOn
          ? `1px solid rgba(${cloudSyncAccentRgb}, 0.28)`
          : "1px solid rgba(128, 128, 128, 0.15)",
        display: "flex",
        alignItems: "center",
        gap: "8px",
        cursor: "pointer",
        transition: "all 0.25s ease",
        userSelect: "none"
      }}
        >
          {/* Cloud Icon Container */}
          <div style={{
            width: "36px",
            height: "36px",
            borderRadius: "10px",
            background: isCloudSyncOn
              ? `rgba(${cloudSyncAccentRgb}, 0.12)`
              : "rgba(128, 128, 128, 0.1)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
            transition: "all 0.3s ease",
            position: "relative"
          }}>
            <CloudIcon
              size={20}
              color={isCloudSyncOn
                ? cloudSyncAccent
                : (theme === "dark" ? "#666" : "#999")}
            />
            {/* Sync checkmark badge */}
            {isCloudSyncOn && (
              <div style={{
                position: "absolute",
                bottom: "-2px",
                right: "-2px",
                width: "16px",
                height: "16px",
                borderRadius: "50%",
                background: theme === "dark" ? "#0f0e0e" : "#fff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                border: `2px solid rgba(${cloudSyncAccentRgb}, 0.4)`
              }}>
                <CheckIcon size={10} color={cloudSyncAccent} />
              </div>
            )}
          </div>

          {/* Text */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{
              fontSize: "14px",
              fontWeight: 700,
              marginBottom: "3px",
              color: isCloudSyncOn
                ? (theme === "dark" ? "#e0e0e0" : "#222")
                : (theme === "dark" ? "#888" : "#666")
            }}>
              Cloud Sync
              <span style={{
                marginLeft: "8px",
                fontSize: "11px",
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: "10px",
                background: isCloudSyncOn
                  ? `rgba(${cloudSyncAccentRgb}, 0.15)`
                  : "rgba(128, 128, 128, 0.12)",
                color: isCloudSyncOn
                  ? cloudSyncAccent
                  : (theme === "dark" ? "#666" : "#999"),
              }}>
                {isCloudSyncOn ? "ON" : "OFF"}
              </span>
            </div>
            <div style={{
              display: "block",
              fontSize: "11px",
              opacity: 0.78,
              lineHeight: 1.25,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}>
              {isCloudSyncOn
                ? "Auto-syncs when online"
                : "Auto-sync paused"}
            </div>
          </div>

          {/* Toggle Switch */}
          <div style={{
            width: "38px",
            height: "22px",
            borderRadius: "11px",
            background: isCloudSyncOn
              ? cloudSyncAccent
              : (theme === "dark" ? "#333" : "#ccc"),
            position: "relative",
            transition: "background 0.3s ease",
            flexShrink: 0
          }}>
            <div style={{
              width: "18px",
              height: "18px",
              borderRadius: "50%",
              background: "#fff",
              position: "absolute",
              top: "2px",
              left: isCloudSyncOn ? "18px" : "2px",
              transition: "left 0.3s ease",
              boxShadow: "0 1px 3px rgba(0,0,0,0.3)"
            }} />
          </div>
        </div>
      )}

      {/* CATEGORIZED SUB-TABS NAVIGATION */}
      <div style={{
        display: "flex",
        gap: "6px",
        marginBottom: "0",
        flex: 1,
        minWidth: 0,
        flexWrap: "wrap",
        alignItems: "center"
      }}>
        {[
          { id: "display", label: "General & Display", icon: "🌐" },
          { id: "fullscreen", label: "Fullscreen Presentation", icon: "🖥️" },
          { id: "lowerthird", label: "Lower Third Presentation", icon: "📺" },
          { id: "connection", label: "Connection & Output", icon: "🔗" }
        ].map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => handleTabChange(tab.id)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                borderRadius: "7px",
                border: isActive
                  ? (theme === "dark" ? "1px solid rgba(0, 255, 153, 0.4)" : "1px solid rgba(0, 51, 153, 0.4)")
                  : "1px solid transparent",
                background: isActive
                  ? (theme === "dark" ? "rgba(0, 255, 153, 0.12)" : "rgba(0, 51, 153, 0.08)")
                  : (theme === "dark" ? "rgba(255, 255, 255, 0.03)" : "rgba(0, 0, 0, 0.03)"),
                color: isActive
                  ? (theme === "dark" ? "#00ff99" : "#003399")
                  : (theme === "dark" ? "#aaa" : "#555"),
                fontWeight: isActive ? 700 : 500,
                fontSize: "13px",
                cursor: "pointer",
                transition: "all 0.2s ease",
              }}
            >
              <span style={{ fontSize: "14px" }}>{tab.icon}</span>
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
      </div>

      {/* TAB CONTENT AREAS (kept in DOM with display toggle for zero load time) */}

      {/* TAB 1: GENERAL & DISPLAY */}
      <div style={{
        display: activeTab === "display" ? "grid" : "none",
        gridTemplateColumns: "1fr 1fr",
        gap: "20px",
        alignItems: "flex-start"
      }}>
          {/* COLUMN 1: Primary Language -> General App Preferences -> Display Device */}
          <div>
            {/* Primary Translation */}
            <SettingsCard title="Primary Language">
              <div style={{ fontSize: '12px', color: theme === 'dark' ? '#a0a0a0' : '#555', marginBottom: '12px', lineHeight: 1.5 }}>
                Sets which language appears first — in the Bible tab and on-screen presentation.
              </div>
              {["Tamil", "English"].map((lang) => (
                <div key={lang} style={{ marginBottom: "10px" }}>
                  <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "10px" }}>
                    <input
                      type="radio"
                      name="primaryTranslation"
                      checked={(settings.primaryTranslation || "Tamil") === lang}
                      onChange={() => setSettings((prev) => ({ ...prev, primaryTranslation: lang }))}
                    />
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '14px' }}>{lang}</div>
                      <div style={{ fontSize: '12px', color: theme === 'dark' ? '#8e8e8e' : '#666', marginTop: '1px' }}>
                        {lang === "Tamil" ? "Tamil on left / top" : "English on left / top"}
                      </div>
                    </div>
                  </label>
                </div>
              ))}
            </SettingsCard>

            {/* Display Device - Moved above General App Preferences */}
            <SettingsCard title="Display Device">
              <div style={{ fontSize: '12px', color: theme === 'dark' ? '#a0a0a0' : '#555', marginBottom: '8px', lineHeight: 1.5 }}>
                Select which connected screen or projector to use for presentation:
              </div>
              <select
                value={settings.preferredDisplayId || 'auto'}
                onChange={(e) => {
                  const val = e.target.value;
                  setSettings(prev => ({ ...prev, preferredDisplayId: val }));
                  if (window.api?.setPreferredDisplay) window.api.setPreferredDisplay(val);
                }}
                style={{
                  width: "100%",
                  padding: "8px 10px",
                  border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                  background: theme === 'dark' ? '#1a1a1a' : '#fff',
                  color: theme === 'dark' ? '#e0e0e0' : '#222',
                  borderRadius: "6px",
                  fontSize: "13px",
                  outline: 'none'
                }}
              >
                <option value="auto">Auto (Prefer Secondary Display)</option>
                {displays.filter(d => d.isPrimary).map(d => (
                  <option key={d.id} value={d.id}>Primary Screen — {d.width}×{d.height}</option>
                ))}
                {displays.filter(d => !d.isPrimary).map((d, i) => (
                  <option key={d.id} value={d.id}>Secondary Display{displays.filter(x => !x.isPrimary).length > 1 ? ` (${i + 1})` : ''} — {d.width}×{d.height}</option>
                ))}
              </select>
              <div style={{ fontSize: '12px', color: theme === 'dark' ? '#8e8e8e' : '#666', marginTop: '6px', lineHeight: 1.4 }}>
                'Auto' detects and projects directly to the external monitor or projector when plugged in.
              </div>
            </SettingsCard>

            {/* General App Preferences */}
            <SettingsCard title="General App Preferences">
              <div style={{ marginBottom: "14px" }}>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "8px", fontSize: "14px", fontWeight: 600 }} title="Enable slide transition across Bible, Playlist, and Songs">
                  <input type="checkbox" checked={settings.enableTransition !== false} onChange={(e) => setSettings((prev) => ({ ...prev, enableTransition: e.target.checked }))} style={{ width: "16px", height: "16px" }} />
                  <span>Enable Slide Transition</span>
                </label>
                <div style={{ fontSize: '12px', color: theme === 'dark' ? '#a0a0a0' : '#666', marginTop: '3px', marginLeft: '24px', lineHeight: 1.4 }}>
                  Applies across Bible, Playlist, and Songs presentations.
                </div>
                {settings.enableTransition !== false && (
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "9px", marginLeft: "24px", flexWrap: "wrap" }}>
                    <select
                      title="Global transition effect"
                      value={settings.transitionType || "fade"}
                      onChange={(e) => setSettings((prev) => ({ ...prev, transitionType: e.target.value }))}
                      style={{
                        padding: "5px 8px",
                        borderRadius: "6px",
                        fontSize: "12px",
                        border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                        background: theme === 'dark' ? '#1a1a1a' : '#fff',
                        color: 'inherit',
                        cursor: "pointer",
                      }}
                    >
                      <option value="none">None (Instant)</option>
                      <option value="fade">Fade</option>
                      <option value="blur">Blur</option>
                      <option value="slide">Slide</option>
                      <option value="spin">Spin</option>
                      <option value="zoom">Zoom</option>
                    </select>
                    {(settings.transitionType || "fade") !== "none" && (
                      <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                        <button
                          type="button"
                          title="Decrease transition duration (-50ms)"
                          onClick={() => setSettings((prev) => ({ ...prev, transitionDuration: Math.max(50, (Number(prev.transitionDuration) || 300) - 50) }))}
                          style={{
                            cursor: "pointer",
                            padding: "4px 8px",
                            borderRadius: "5px",
                            border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                            background: theme === 'dark' ? '#1a1a1a' : '#f4f4f4',
                            color: 'inherit',
                            fontWeight: 700,
                            fontSize: "12px",
                          }}
                        >
                          −
                        </button>
                        <span
                          title="Transition duration in milliseconds"
                          style={{
                            minWidth: "52px",
                            textAlign: "center",
                            fontSize: "12px",
                            fontWeight: 700,
                            color: theme === "dark" ? "#00ff99" : "#003399",
                          }}
                        >
                          {Number(settings.transitionDuration) > 0 ? Number(settings.transitionDuration) : 300}ms
                        </span>
                        <button
                          type="button"
                          title="Increase transition duration (+50ms)"
                          onClick={() => setSettings((prev) => ({ ...prev, transitionDuration: Math.min(2500, (Number(prev.transitionDuration) || 300) + 50) }))}
                          style={{
                            cursor: "pointer",
                            padding: "4px 8px",
                            borderRadius: "5px",
                            border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                            background: theme === 'dark' ? '#1a1a1a' : '#f4f4f4',
                            color: 'inherit',
                            fontWeight: 700,
                            fontSize: "12px",
                          }}
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div>
                <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "6px" }}>Custom Watermark</label>
                <input type="text" value={settings.customWatermark || ""} placeholder="e.g. Church Name / Logo" onChange={(e) => setSettings((prev) => ({ ...prev, customWatermark: e.target.value }))}
                  style={{ width: "100%", padding: "7px 10px", borderRadius: "6px", fontSize: "13px", boxSizing: "border-box", border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc', background: theme === 'dark' ? '#1a1a1a' : '#fff', color: theme === 'dark' ? '#e0e0e0' : '#222' }}
                />
                <div style={{ marginTop: "10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "4px" }}>
                    <span style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85 }}>Watermark Transparency:</span>
                    <span style={{ fontSize: "12px", fontWeight: 700, color: theme === "dark" ? "#00ff99" : "#003399" }}>
                      {Math.round((settings.watermarkOpacity !== undefined ? settings.watermarkOpacity : 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round((settings.watermarkOpacity !== undefined ? settings.watermarkOpacity : 1) * 100)}
                    onChange={(e) => setSettings((prev) => ({ ...prev, watermarkOpacity: Number(e.target.value) / 100 }))}
                    style={{ width: "50%", maxWidth: "200px", cursor: "pointer" }}
                  />
                </div>
              </div>
            </SettingsCard>
          </div>

          {/* COLUMN 2: About & Software Updates (Top) -> Presentation Windows */}
          <div>
            {/* About & Software Updates Card - Moved above to balance height and avoid small scrolling */}
            <SettingsCard title="About & Software Updates">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "14px" }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: "15px", display: "flex", alignItems: "center", gap: "8px" }}>
                    <span>Scripture Screen</span>
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 700,
                        padding: "2px 8px",
                        borderRadius: "12px",
                        background: theme === "dark" ? "rgba(0, 255, 153, 0.15)" : "rgba(0, 51, 153, 0.1)",
                        color: theme === "dark" ? "#00ff99" : "#003399",
                        letterSpacing: "0.5px"
                      }}
                    >
                      v{currentAppVersion}
                    </span>
                  </div>
                  <div style={{ fontSize: "12px", color: theme === "dark" ? "#a0a0a0" : "#666", marginTop: "3px" }}>
                    Modern Church Bible Presentation Software
                  </div>
                </div>

                {/* Auto-detected latest version badge from GitHub */}
                {latestVersionInfo?.latestVersion && (
                  <div style={{
                    fontSize: "11px",
                    fontWeight: 600,
                    padding: "3px 9px",
                    borderRadius: "8px",
                    background: latestVersionInfo.updateAvailable
                      ? (theme === "dark" ? "rgba(255, 170, 0, 0.18)" : "rgba(230, 140, 0, 0.15)")
                      : (theme === "dark" ? "rgba(0, 255, 153, 0.12)" : "rgba(0, 153, 51, 0.1)"),
                    color: latestVersionInfo.updateAvailable
                      ? (theme === "dark" ? "#ffb700" : "#d97706")
                      : (theme === "dark" ? "#00ff99" : "#059669"),
                    border: `1px solid ${latestVersionInfo.updateAvailable
                      ? (theme === "dark" ? "rgba(255, 170, 0, 0.3)" : "rgba(230, 140, 0, 0.3)")
                      : (theme === "dark" ? "rgba(0, 255, 153, 0.25)" : "rgba(0, 153, 51, 0.25)")}`,
                  }}>
                    {latestVersionInfo.updateAvailable
                      ? `New v${latestVersionInfo.latestVersion} Available!`
                      : `Latest: v${latestVersionInfo.latestVersion} ✓`}
                  </div>
                )}
              </div>

              {/* Action Buttons: Check for Updates (All Users) */}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
                <button
                  onClick={handleManualUpdateCheck}
                  disabled={checkingUpdate}
                  style={{
                    padding: "7px 14px",
                    borderRadius: "6px",
                    background: theme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(0, 0, 0, 0.05)",
                    border: theme === "dark" ? "1px solid #444" : "1px solid #ccc",
                    color: "inherit",
                    fontWeight: 600,
                    fontSize: "12px",
                    cursor: checkingUpdate ? "wait" : "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    transition: "all 0.2s ease"
                  }}
                  onMouseEnter={(e) => {
                    if (!checkingUpdate) {
                      e.currentTarget.style.borderColor = theme === "dark" ? "#00ff99" : "#003399";
                    }
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.borderColor = theme === "dark" ? "#444" : "#ccc";
                  }}
                >
                  <span>{checkingUpdate ? "🔄" : "✨"}</span>
                  <span>{checkingUpdate ? "Checking..." : "Check for Updates"}</span>
                </button>
              </div>

              {/* Authorized Admin Only: Preview and Edit Update Message Tools */}
              {isAuthorizedAdmin && (
                <div style={{
                  marginTop: "8px",
                  marginBottom: "12px",
                  padding: "10px 12px",
                  borderRadius: "8px",
                  background: theme === "dark" ? "rgba(0, 255, 153, 0.05)" : "rgba(0, 51, 153, 0.04)",
                  border: `1px dashed ${theme === "dark" ? "rgba(0, 255, 153, 0.3)" : "rgba(0, 51, 153, 0.25)"}`,
                }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
                    <span style={{ fontSize: "11px", fontWeight: 700, color: theme === "dark" ? "#00ff99" : "#003399", letterSpacing: "0.3px", textTransform: "uppercase" }}>
                      🛡️ Release & Popup Preview Tools
                    </span>
                    <span style={{ fontSize: "11px", color: theme === "dark" ? "#888" : "#777" }}>
                      Only visible to your admin account
                    </span>
                  </div>

                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <button
                      onClick={() => handlePreviewUpdateModal(previewVersion, previewNotes)}
                      style={{
                        padding: "6px 12px",
                        borderRadius: "6px",
                        background: theme === "dark" ? "#00ff99" : "#003399",
                        color: theme === "dark" ? "#000" : "#fff",
                        fontWeight: 700,
                        fontSize: "12px",
                        border: "none",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        transition: "opacity 0.2s",
                      }}
                      title="Preview update popup with your custom message"
                    >
                      <span>👁️</span>
                      <span>Preview Update Popup</span>
                    </button>

                    <button
                      onClick={() => setShowEditUpdateModal(true)}
                      style={{
                        padding: "6px 12px",
                        borderRadius: "6px",
                        background: "transparent",
                        border: `1px solid ${theme === "dark" ? "#555" : "#bbb"}`,
                        color: "inherit",
                        fontWeight: 600,
                        fontSize: "12px",
                        cursor: "pointer",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        transition: "border-color 0.2s",
                      }}
                      title="Edit the message and release notes"
                    >
                      <span>✏️</span>
                      <span>Edit Update Message</span>
                    </button>
                  </div>
                </div>
              )}

              {updateStatus && (
                <div
                  style={{
                    padding: "9px 12px",
                    borderRadius: "6px",
                    fontSize: "12px",
                    marginBottom: "10px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    background:
                      updateStatus.type === "success"
                        ? (theme === "dark" ? "rgba(0, 255, 153, 0.12)" : "rgba(0, 153, 51, 0.1)")
                        : updateStatus.type === "error"
                        ? "rgba(231, 76, 60, 0.15)"
                        : (theme === "dark" ? "rgba(255, 255, 255, 0.05)" : "rgba(0, 0, 0, 0.04)"),
                    color:
                      updateStatus.type === "success"
                        ? (theme === "dark" ? "#00ff99" : "#007722")
                        : updateStatus.type === "error"
                        ? "#e74c3c"
                        : "inherit",
                    border: `1px solid ${
                      updateStatus.type === "success"
                        ? (theme === "dark" ? "rgba(0, 255, 153, 0.3)" : "rgba(0, 153, 51, 0.3)")
                        : updateStatus.type === "error"
                        ? "rgba(231, 76, 60, 0.3)"
                        : (theme === "dark" ? "rgba(255, 255, 255, 0.1)" : "rgba(0, 0, 0, 0.1)")
                    }`
                  }}
                >
                  <span>{updateStatus.message}</span>
                  {updateStatus.type === "success" && updateStatus.info && (
                    <button
                      onClick={() => onShowUpdateModal && onShowUpdateModal(updateStatus.info)}
                      style={{
                        padding: "4px 10px",
                        fontSize: "11px",
                        fontWeight: 700,
                        background: theme === "dark" ? "#00ff99" : "#003399",
                        color: theme === "dark" ? "#000" : "#fff",
                        border: "none",
                        borderRadius: "4px",
                        cursor: "pointer"
                      }}
                    >
                      View & Install
                    </button>
                  )}
                </div>
              )}

              <div style={{ fontSize: "12px", color: theme === "dark" ? "#8e8e8e" : "#777", lineHeight: 1.45 }}>
                Automatic release checks run quietly when Scripture Screen starts.
              </div>
            </SettingsCard>

            {/* Presentation Windows */}
            <SettingsCard title="Presentation Windows">
              <div style={{ fontSize: '12px', color: theme === 'dark' ? '#a0a0a0' : '#555', marginBottom: '12px', lineHeight: 1.5 }}>
                Choose which presentation windows to display.
              </div>
              <div style={{ marginBottom: '10px' }}>
                <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px' }}>
                  <input
                    type="checkbox"
                    checked={settings.showFullscreenWindow !== false}
                    onChange={(e) => setSettings((prev) => ({ ...prev, showFullscreenWindow: e.target.checked }))}
                    style={{ width: '16px', height: '16px' }}
                  />
                  <span>Show Fullscreen Window</span>
                </label>
                <div style={{ fontSize: '12px', color: theme === 'dark' ? '#8e8e8e' : '#666', marginTop: '2px', marginLeft: '26px' }}>
                  Primary projector or stage display
                </div>
              </div>
              <div>
                <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '14px' }}>
                  <input
                    type="checkbox"
                    checked={settings.showLowerThirdWindow === true}
                    onChange={(e) => setSettings((prev) => ({ ...prev, showLowerThirdWindow: e.target.checked }))}
                    style={{ width: '16px', height: '16px' }}
                  />
                  <span>Show Lower Third Window</span>
                </label>
                <div style={{ fontSize: '12px', color: theme === 'dark' ? '#8e8e8e' : '#666', marginTop: '2px', marginLeft: '26px' }}>
                  Transparent overlay window for live stream
                </div>
              </div>

              <div style={{ marginTop: '14px', paddingTop: '12px', borderTop: `1px solid ${theme === 'dark' ? '#2d2d2d' : '#e0e0e0'}` }}>
                <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '8px' }}>Song Output Mode</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' }}>
                  {[
                    { id: 'separate', label: 'Follow Active Tab', desc: 'FS tab → Fullscreen, LT tab → LT' },
                    { id: 'both', label: 'Both (FS + LT)', desc: 'Present fullscreen & 2-line LT together' },
                    { id: 'fullscreen', label: 'Fullscreen Only', desc: 'Projector display only' },
                    { id: 'lt', label: 'Lower-Third Only', desc: '2-line overlay only' },
                  ].map((opt) => {
                    const active = (settings.songOutputMode || 'separate') === opt.id;
                    const ac = theme === 'dark' ? '#00ff99' : '#003399';
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSettings((prev) => ({ ...prev, songOutputMode: opt.id }))}
                        style={{
                          cursor: 'pointer',
                          textAlign: 'left',
                          padding: '7px 9px',
                          borderRadius: '7px',
                          border: active ? `1.5px solid ${ac}` : `1px solid ${theme === 'dark' ? '#3a3a3a' : '#ccc'}`,
                          background: active
                            ? (theme === 'dark' ? 'rgba(0,255,153,0.12)' : 'rgba(0,51,153,0.08)')
                            : 'transparent',
                          color: 'inherit',
                        }}
                      >
                        <div style={{ fontSize: '12px', fontWeight: 700, color: active ? ac : 'inherit' }}>{opt.label}</div>
                        <div style={{ fontSize: '10px', opacity: 0.68, marginTop: '1px' }}>{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </SettingsCard>

            {/* Reference Underline Color & Transparency (shared across both presentation types) */}
            <SettingsCard title="Reference Underline">
              <div style={{ fontSize: '12px', color: theme === 'dark' ? '#a0a0a0' : '#555', marginBottom: '10px', lineHeight: 1.5 }}>
                Customize the underline color and transparency under the scripture reference (applies to both Bible and Playlist presentations).
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "18px", flexWrap: "wrap" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85 }}>Color:</span>
                  <VSCodeColorPicker
                    value={settings.refUnderlineColor || "#b4b4b4"}
                    onChange={(hex) => setSettings((prev) => ({ ...prev, refUnderlineColor: hex }))}
                    theme={theme}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: 1, minWidth: "160px" }}>
                  <span style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85, whiteSpace: "nowrap" }}>Opacity:</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round((settings.refUnderlineOpacity !== undefined ? settings.refUnderlineOpacity : 0.92) * 100)}
                    onChange={(e) => setSettings((prev) => ({ ...prev, refUnderlineOpacity: Number(e.target.value) / 100 }))}
                    style={{ width: "50%", maxWidth: "140px", cursor: "pointer" }}
                  />
                  <span style={{ fontSize: "12px", fontWeight: 700, color: theme === "dark" ? "#00ff99" : "#003399", minWidth: "36px" }}>
                    {Math.round((settings.refUnderlineOpacity !== undefined ? settings.refUnderlineOpacity : 0.92) * 100)}%
                  </span>
                </div>
              </div>
            </SettingsCard>
          </div>
        </div>

      {/* TAB 2: FULLSCREEN PRESENTATION */}
      <div style={{
        display: activeTab === "fullscreen" ? "grid" : "none",
        gridTemplateColumns: "1fr 1fr",
        gap: "20px",
        alignItems: "flex-start"
      }}>
          <div>
            {/* Verse BG (Bible + Playlist) — compact horizontal row */}
            <SettingsCard title="Verse BG (Bible & Playlist)">
              <div style={{ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap", marginBottom: "10px" }}>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="White Verse BG">
                  <input
                    type="radio"
                    name="bg"
                    checked={settings.presentationBgType === "white"}
                    onChange={() =>
                      setSettings((prev) => ({
                        ...prev,
                        presentationBgType: "white",
                        presentationBgImage: null,
                        presentationTextColor: "black",
                      }))
                    }
                  />
                  <span>White BG</span>
                </label>

                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="Black Verse BG">
                  <input
                    type="radio"
                    name="bg"
                    checked={settings.presentationBgType === "black"}
                    onChange={() =>
                      setSettings((prev) => ({
                        ...prev,
                        presentationBgType: "black",
                        presentationBgImage: null,
                        presentationTextColor: "white",
                      }))
                    }
                  />
                  <span>Black BG</span>
                </label>

                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="Custom Image Verse BG">
                  <input
                    type="radio"
                    name="bg"
                    checked={settings.presentationBgType === "image"}
                    onChange={() => setSettings((prev) => ({ ...prev, presentationBgType: "image" }))}
                  />
                  <span>Custom Image</span>
                </label>

                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="Custom Color Verse BG">
                  <input
                    type="radio"
                    name="bg"
                    checked={settings.presentationBgType === "custom"}
                    onChange={() => setSettings((prev) => ({ ...prev, presentationBgType: "custom", presentationBgImage: null, presentationBgColor: prev.presentationBgColor || "#1a1a2e" }))}
                  />
                  <span>Custom Color</span>
                </label>

                {settings.presentationBgType === "custom" && (
                  <VSCodeColorPicker
                    value={settings.presentationBgColor || "#1a1a2e"}
                    onChange={(hex) => setSettings((prev) => ({ ...prev, presentationBgColor: hex }))}
                    theme={theme}
                  />
                )}
              </div>

              {settings.presentationBgType === "image" && (
                <div style={{ marginBottom: "8px" }}>
                  {(() => {
                    const bundledFs = getBundledFullscreenWallpapers();
                    const userGallery = settings.bgImageGallery || [];
                    const fullGallery = [...bundledFs, ...userGallery];

                    return fullGallery.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '7px', marginBottom: '8px' }}>
                        {fullGallery.map((img) => {
                          const isActive = settings.presentationBgImage === img.data;
                          return (
                            <div key={img.id} style={{ position: 'relative', cursor: 'pointer' }} title={img.name}>
                              <img
                                src={img.data} alt={img.name}
                                onClick={() => setSettings((prev) => ({ ...prev, presentationBgImage: img.data, presentationBgImageName: img.name, presentationBgType: 'image' }))}
                                style={{ width: '74px', height: '48px', objectFit: 'cover', borderRadius: '6px', border: isActive ? '2px solid #00ff99' : '2px solid transparent', display: 'block', transition: 'border-color 0.2s' }}
                              />
                              {isActive && (<div style={{ position: 'absolute', top: 2, left: 2, background: '#00ff99', color: '#000', fontSize: '9px', fontWeight: 700, padding: '1px 4px', borderRadius: '3px' }}>✓</div>)}
                              {!img.isDefault && (
                                <button title="Remove image" onClick={(e) => { e.stopPropagation(); setSettings((prev) => { const gallery = (prev.bgImageGallery || []).filter(x => x.id !== img.id); const wasActive = prev.presentationBgImage === img.data; return { ...prev, bgImageGallery: gallery, presentationBgImage: wasActive ? (gallery[0]?.data || null) : prev.presentationBgImage, presentationBgImageName: wasActive ? (gallery[0]?.name || null) : prev.presentationBgImageName, presentationBgType: wasActive && gallery.length === 0 ? 'black' : prev.presentationBgType }; }); }}
                                  style={{ position: 'absolute', top: 2, right: 2, width: '16px', height: '16px', background: 'rgba(231,76,60,0.85)', color: '#fff', border: 'none', borderRadius: '50%', cursor: 'pointer', fontSize: '10px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1, padding: 0 }}
                                >×</button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}

                  <label title="Add custom BG image" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', padding: '5px 11px', borderRadius: '6px', border: `1.5px dashed ${theme === 'dark' ? '#888' : '#666'}`, color: theme === 'dark' ? '#eee' : '#555', fontWeight: '600', background: theme === 'dark' ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)' }}>
                    + Add Image
                    <input type="file" accept="image/*" multiple style={{ display: 'none' }}
                      onChange={(e) => { const files = Array.from(e.target.files); files.forEach((file) => { const reader = new FileReader(); reader.onload = () => { const newImg = { id: Date.now() + Math.random(), name: file.name, data: reader.result }; setSettings((prev) => ({ ...prev, bgImageGallery: [...(prev.bgImageGallery || []), newImg], presentationBgImage: prev.presentationBgImage || reader.result, presentationBgImageName: prev.presentationBgImageName || file.name, presentationBgType: 'image' })); }; reader.readAsDataURL(file); }); e.target.value = ''; }}
                    />
                  </label>
                </div>
              )}

              <div style={{ marginTop: "8px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85 }}>BG Fit:</span>
                {[
                  { id: "fill", label: "Fill" },
                  { id: "cover", label: "Cover" },
                  { id: "contain", label: "Contain" },
                ].map((opt) => {
                  const selected = (settings.presentationBgFit || "fill") === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={`Set verse BG image fit to ${opt.label}`}
                      onClick={() => setSettings((prev) => ({ ...prev, presentationBgFit: opt.id }))}
                      style={{
                        cursor: "pointer",
                        padding: "3px 10px",
                        borderRadius: "5px",
                        fontSize: "11px",
                        fontWeight: selected ? 700 : 500,
                        border: selected
                          ? `1.5px solid ${theme === "dark" ? "#00ff99" : "#003399"}`
                          : `1px solid ${theme === "dark" ? "#444" : "#ccc"}`,
                        background: selected
                          ? (theme === "dark" ? "rgba(0, 255, 153, 0.14)" : "rgba(0, 51, 153, 0.1)")
                          : "transparent",
                        color: selected ? (theme === "dark" ? "#00ff99" : "#003399") : "inherit",
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </SettingsCard>

            {/* Show Languages — left column directly below Verse BG */}
            <SettingsCard title="Show Languages">
              <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }} title="Show Tamil text on fullscreen">
                  <input
                    type="checkbox"
                    checked={settings.isTamilEnabled !== false}
                    onChange={(e) => setSettings((prev) => ({ ...prev, isTamilEnabled: e.target.checked }))}
                    style={{ width: '16px', height: '16px' }}
                  />
                  <span>Show Tamil</span>
                </label>
                <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px' }} title="Show English text on fullscreen">
                  <input
                    type="checkbox"
                    checked={settings.isEnglishEnabled !== false}
                    onChange={(e) => setSettings((prev) => ({ ...prev, isEnglishEnabled: e.target.checked }))}
                    style={{ width: '16px', height: '16px' }}
                  />
                  <span>Show English</span>
                </label>
              </div>
            </SettingsCard>

            {/* BG Opacity — below Show Languages */}
            <SettingsCard title="BG Opacity">
              <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  title="Adjust fullscreen BG opacity"
                  value={Math.round((settings.presentationBgOpacity !== undefined ? settings.presentationBgOpacity : 1) * 100)}
                  onChange={(e) => setSettings((prev) => ({ ...prev, presentationBgOpacity: Number(e.target.value) / 100 }))}
                  style={{ flex: 1, maxWidth: "240px", cursor: "pointer" }}
                />
                <span style={{ fontSize: "12px", fontWeight: 700, color: theme === "dark" ? "#00ff99" : "#003399" }}>
                  {Math.round((settings.presentationBgOpacity !== undefined ? settings.presentationBgOpacity : 1) * 100)}%
                </span>
              </div>
            </SettingsCard>
          </div>

          <div>
            {/* Separate Song BG Card — compact horizontal row */}
            <SettingsCard title="Song BG">
              <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", marginBottom: "8px" }}>
                {[
                  { id: "same", label: "Same as Verse" },
                  { id: "black", label: "Black BG" },
                  { id: "white", label: "White BG" },
                  { id: "image", label: "Custom Image" },
                  { id: "custom", label: "Custom Color" },
                ].map((opt) => (
                  <label key={opt.id} title={`Song ${opt.label}`} style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
                    <input
                      type="radio"
                      name="songBg"
                      checked={(settings.songBgType || "same") === opt.id}
                      onChange={() =>
                        setSettings((prev) => ({
                          ...prev,
                          songBgType: opt.id,
                          songBgColor: opt.id === "custom" ? (prev.songBgColor || "#1a1a2e") : prev.songBgColor,
                        }))
                      }
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>

              {(settings.songBgType || "same") === "image" && (
                <div style={{ marginTop: "8px", marginLeft: "4px" }}>
                  {(() => {
                    const bundledFs = getBundledFullscreenWallpapers();
                    const userGallery = settings.bgImageGallery || [];
                    const fullGallery = [...bundledFs, ...userGallery];
                    return fullGallery.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", marginBottom: "8px" }}>
                        {fullGallery.map((img) => {
                          const isActive = settings.songBgImage === img.data;
                          return (
                            <div key={`song_${img.id}`} style={{ position: "relative", cursor: "pointer" }} title={img.name}>
                              <img
                                src={img.data}
                                alt={img.name}
                                onClick={() =>
                                  setSettings((prev) => ({
                                    ...prev,
                                    songBgType: "image",
                                    songBgImage: img.data,
                                    songBgImageName: img.name,
                                  }))
                                }
                                style={{
                                  width: "72px",
                                  height: "46px",
                                  objectFit: "cover",
                                  borderRadius: "6px",
                                  border: isActive ? "2px solid #00ff99" : "2px solid transparent",
                                  display: "block",
                                }}
                              />
                              {isActive && (
                                <div style={{ position: "absolute", top: 2, left: 2, background: "#00ff99", color: "#000", fontSize: "9px", fontWeight: 700, padding: "1px 4px", borderRadius: "3px" }}>
                                  ✓
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                  <label style={{ cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px", padding: "5px 10px", borderRadius: "6px", border: `1.5px dashed ${theme === "dark" ? "#888" : "#666"}`, color: theme === "dark" ? "#eee" : "#555", fontWeight: 600 }}>
                    + Add Song Image
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const files = Array.from(e.target.files || []);
                        files.forEach((file) => {
                          const reader = new FileReader();
                          reader.onload = () => {
                            const newImg = { id: Date.now() + Math.random(), name: file.name, data: reader.result };
                            setSettings((prev) => ({
                              ...prev,
                              bgImageGallery: [...(prev.bgImageGallery || []), newImg],
                              songBgImage: reader.result,
                              songBgImageName: file.name,
                              songBgType: "image",
                            }));
                          };
                          reader.readAsDataURL(file);
                        });
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
              )}

              {(settings.songBgType || "same") === "custom" && (
                <div style={{ marginTop: "8px", marginLeft: "24px" }}>
                  <VSCodeColorPicker
                    value={settings.songBgColor || "#1a1a2e"}
                    onChange={(hex) => setSettings((prev) => ({ ...prev, songBgType: "custom", songBgColor: hex }))}
                    theme={theme}
                  />
                </div>
              )}

              {(settings.songBgType || "same") !== "same" && (
                <>
                  <div style={{ marginTop: "10px", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85 }}>Song Image Fit:</span>
                    {[
                      { id: "fill", label: "Fill" },
                      { id: "cover", label: "Cover" },
                      { id: "contain", label: "Contain" },
                    ].map((opt) => {
                      const selected = (settings.songBgFit || "fill") === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSettings((prev) => ({ ...prev, songBgFit: opt.id }))}
                          style={{
                            cursor: "pointer",
                            padding: "3px 9px",
                            borderRadius: "5px",
                            fontSize: "11px",
                            fontWeight: selected ? 700 : 500,
                            border: selected
                              ? `1.5px solid ${theme === "dark" ? "#00ff99" : "#003399"}`
                              : `1px solid ${theme === "dark" ? "#444" : "#ccc"}`,
                            background: selected
                              ? (theme === "dark" ? "rgba(0,255,153,0.14)" : "rgba(0,51,153,0.1)")
                              : "transparent",
                            color: selected ? (theme === "dark" ? "#00ff99" : "#003399") : "inherit",
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <div style={{ marginTop: "10px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                      <span style={{ fontSize: "12px", fontWeight: 600, opacity: 0.85 }}>Song Background Opacity:</span>
                      <span style={{ fontSize: "12px", fontWeight: 700, color: theme === "dark" ? "#00ff99" : "#003399" }}>
                        {Math.round((settings.songBgOpacity !== undefined ? settings.songBgOpacity : 1) * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      value={Math.round((settings.songBgOpacity !== undefined ? settings.songBgOpacity : 1) * 100)}
                      onChange={(e) => setSettings((prev) => ({ ...prev, songBgOpacity: Number(e.target.value) / 100 }))}
                      style={{ width: "60%", maxWidth: "240px", cursor: "pointer" }}
                    />
                  </div>
                </>
              )}
            </SettingsCard>

            {/* Fullscreen Font Color — horizontal row */}
            <SettingsCard title="Fullscreen Font Color">
              <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="White font color">
                  <input type="radio" name="fontColor" checked={settings.presentationTextColor === "white"} onChange={() => setSettings((prev) => ({ ...prev, presentationTextColor: "white" }))} />
                  <span>White</span>
                </label>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="Black font color">
                  <input type="radio" name="fontColor" checked={settings.presentationTextColor === "black"} onChange={() => setSettings((prev) => ({ ...prev, presentationTextColor: "black" }))} />
                  <span>Black</span>
                </label>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="Custom font color">
                  <input type="radio" name="fontColor" checked={settings.presentationTextColor !== "white" && settings.presentationTextColor !== "black"} onChange={() => setSettings((prev) => ({ ...prev, presentationTextColor: prev.presentationTextColor && prev.presentationTextColor !== "white" && prev.presentationTextColor !== "black" ? prev.presentationTextColor : "#ffdd57" }))} />
                  <span>Custom</span>
                </label>
                {settings.presentationTextColor !== "white" && settings.presentationTextColor !== "black" && (
                  <VSCodeColorPicker
                    value={settings.presentationTextColor || "#ffdd57"}
                    onChange={(hex) => setSettings((prev) => ({ ...prev, presentationTextColor: hex }))}
                    theme={theme}
                  />
                )}
              </div>
            </SettingsCard>
          </div>
        </div>

      {/* TAB 3: LOWER THIRD PRESENTATION — 3 Template Sub-Tabs */}
      <div style={{
        display: activeTab === "lowerthird" ? "block" : "none",
      }}>
        {/* 3 Template Sub-Tab Bar */}
        {(() => {
          const ac = theme === "dark" ? "#00ff99" : "#003399";
          const activeVerseTpl = settings.lowerThirdTemplate === "verse" ? "verse" : "full";
          const subTabs = [
            { id: "full", label: "Full Lower-Third", badge: activeVerseTpl === "full" ? "Active" : null },
            { id: "song", label: "Song Lower-Third (2-Line)", badge: "Songs LT" },
            { id: "verse", label: "Verse Lower-Third (Card)", badge: activeVerseTpl === "verse" ? "Active" : null },
          ];
          return (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                marginBottom: "18px",
                flexWrap: "wrap",
                padding: "6px",
                borderRadius: "10px",
                background: theme === "dark" ? "#161616" : "#f0f2f5",
                border: `1px solid ${theme === "dark" ? "#2d2d2d" : "#d8d8d8"}`,
              }}
            >
              {subTabs.map((st) => {
                const isCur = ltSubTab === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => handleLtSubTabChange(st.id)}
                    style={{
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "8px",
                      padding: "8px 14px",
                      borderRadius: "7px",
                      fontSize: "13px",
                      fontWeight: isCur ? 700 : 500,
                      border: isCur ? `1.5px solid ${ac}` : "1px solid transparent",
                      background: isCur
                        ? (theme === "dark" ? "rgba(0,255,153,0.12)" : "rgba(0,51,153,0.08)")
                        : "transparent",
                      color: isCur ? ac : "inherit",
                      transition: "all 0.15s ease",
                    }}
                  >
                    <span>{st.label}</span>
                    {st.badge && (
                      <span
                        style={{
                          fontSize: "10px",
                          fontWeight: 700,
                          padding: "1px 6px",
                          borderRadius: "999px",
                          background: theme === "dark" ? "rgba(0,255,153,0.16)" : "rgba(0,51,153,0.12)",
                          color: ac,
                        }}
                      >
                        {st.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })()}

        {/* SUB-TAB 1: FULL LOWER-THIRD (Wallpaper) */}
        <div
          style={{
            display: ltSubTab === "full" ? "grid" : "none",
            gridTemplateColumns: "1fr 1fr",
            gap: "20px",
            alignItems: "flex-start",
          }}
        >
          <div>
            <SettingsCard title="Full Lower-Third (Wallpaper)">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginBottom: "10px" }}>
                <div style={{ fontSize: "12px", opacity: 0.78, flex: 1 }}>
                  Uses bottom wallpaper strip with customizable text area position.
                </div>
                <button
                  type="button"
                  onClick={() => setSettings((prev) => ({ ...prev, lowerThirdTemplate: "full" }))}
                  style={{
                    cursor: "pointer",
                    padding: "6px 12px",
                    borderRadius: "7px",
                    fontSize: "12px",
                    fontWeight: 700,
                    border: `1.5px solid ${theme === "dark" ? "#00ff99" : "#003399"}`,
                    background: (settings.lowerThirdTemplate || "full") === "full"
                      ? (theme === "dark" ? "#00ff99" : "#003399")
                      : "transparent",
                    color: (settings.lowerThirdTemplate || "full") === "full"
                      ? (theme === "dark" ? "#000" : "#fff")
                      : (theme === "dark" ? "#00ff99" : "#003399"),
                  }}
                >
                  {(settings.lowerThirdTemplate || "full") === "full" ? "✓ Active for Verses" : "Use for Verses"}
                </button>
              </div>
              {(() => {
                const pos = settings.lowerThirdTextPos || {};
                const setPos = (k, v) =>
                  setSettings((prev) => ({
                    ...prev,
                    lowerThirdTextPos: {
                      left: 20,
                      right: 1.5,
                      bottom: 3,
                      height: 15.5,
                      align: "left",
                      ...(prev.lowerThirdTextPos || {}),
                      [k]: v,
                    },
                  }));
                return (
                  <>
                    <div style={{ fontSize: "11px", fontWeight: 700, textTransform: "uppercase", opacity: 0.65, marginBottom: "8px" }}>
                      Text Area Position (Custom Wallpapers)
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      {[
                        { k: "left", label: "Left", val: pos.left ?? 20, min: 0, max: 50 },
                        { k: "right", label: "Right", val: pos.right ?? 1.5, min: 0, max: 50 },
                        { k: "bottom", label: "Bottom", val: pos.bottom ?? 3, min: 0, max: 25 },
                        { k: "height", label: "Height", val: pos.height ?? 15.5, min: 8, max: 28 },
                      ].map((f) => (
                        <label key={f.k} style={{ fontSize: "11px", fontWeight: 600, display: "flex", flexDirection: "column", gap: "4px" }}>
                          <span>{f.label}: {f.val}%</span>
                          <input
                            type="range"
                            min={f.min}
                            max={f.max}
                            step="0.5"
                            value={f.val}
                            onChange={(e) => setPos(f.k, Number(e.target.value))}
                            style={{ cursor: "pointer" }}
                          />
                        </label>
                      ))}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "12px" }}>
                      <span style={{ fontSize: "11px", fontWeight: 600 }}>Align:</span>
                      {["left", "center", "right"].map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => setPos("align", a)}
                          style={{
                            cursor: "pointer",
                            padding: "3px 9px",
                            borderRadius: "5px",
                            fontSize: "11px",
                            border: (pos.align || "left") === a
                              ? `1.5px solid ${theme === "dark" ? "#00ff99" : "#003399"}`
                              : `1px solid ${theme === "dark" ? "#444" : "#ccc"}`,
                            background: "transparent",
                            color: (pos.align || "left") === a ? (theme === "dark" ? "#00ff99" : "#003399") : "inherit",
                          }}
                        >
                          {a[0].toUpperCase() + a.slice(1)}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSettings((prev) => ({ ...prev, lowerThirdTextPos: null }))}
                        style={{ marginLeft: "auto", cursor: "pointer", padding: "3px 8px", borderRadius: "5px", fontSize: "11px", border: `1px solid ${theme === "dark" ? "#444" : "#ccc"}`, background: "transparent", color: "inherit" }}
                      >
                        Reset
                      </button>
                    </div>
                  </>
                );
              })()}
            </SettingsCard>

            {/* Select Language Radio Button for Lower Third */}
            <SettingsCard title="Lower Third Language">
              <div style={{ fontSize: '12px', color: theme === 'dark' ? '#a0a0a0' : '#555', marginBottom: '12px', lineHeight: 1.5 }}>
                Select which single language is displayed during verse lower-third presentation.
              </div>
              <div style={{ display: "flex", gap: "18px", flexWrap: "wrap" }}>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
                  <input
                    type="radio"
                    name="lowerThirdLang"
                    checked={(settings.lowerThirdLanguage || "tamil") === "tamil"}
                    onChange={() => setSettings((prev) => ({ ...prev, lowerThirdLanguage: "tamil" }))}
                  />
                  <span style={{ fontWeight: 600 }}>Tamil Only</span>
                </label>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
                  <input
                    type="radio"
                    name="lowerThirdLang"
                    checked={settings.lowerThirdLanguage === "english"}
                    onChange={() => setSettings((prev) => ({ ...prev, lowerThirdLanguage: "english" }))}
                  />
                  <span style={{ fontWeight: 600 }}>English Only</span>
                </label>
              </div>
            </SettingsCard>

            {/* Lower Third Font Color — horizontal row */}
            <SettingsCard title="Lower Third Font Color">
              <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap" }}>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="White lower-third font">
                  <input type="radio" name="ltFontColor" checked={!settings.lowerThirdTextColor || settings.lowerThirdTextColor === "white"} onChange={() => setSettings((prev) => ({ ...prev, lowerThirdTextColor: "white" }))} />
                  <span>White</span>
                </label>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="Black lower-third font">
                  <input type="radio" name="ltFontColor" checked={settings.lowerThirdTextColor === "black"} onChange={() => setSettings((prev) => ({ ...prev, lowerThirdTextColor: "black" }))} />
                  <span>Black</span>
                </label>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }} title="Custom lower-third font">
                  <input type="radio" name="ltFontColor" checked={settings.lowerThirdTextColor && settings.lowerThirdTextColor !== "white" && settings.lowerThirdTextColor !== "black"} onChange={() => setSettings((prev) => ({ ...prev, lowerThirdTextColor: prev.lowerThirdTextColor && prev.lowerThirdTextColor !== "white" && prev.lowerThirdTextColor !== "black" ? prev.lowerThirdTextColor : "#ffdd57" }))} />
                  <span>Custom</span>
                </label>
                {settings.lowerThirdTextColor && settings.lowerThirdTextColor !== "white" && settings.lowerThirdTextColor !== "black" && (
                  <VSCodeColorPicker
                    value={settings.lowerThirdTextColor || "#ffdd57"}
                    onChange={(hex) => setSettings((prev) => ({ ...prev, lowerThirdTextColor: hex }))}
                    theme={theme}
                  />
                )}
              </div>
            </SettingsCard>
          </div>

          <div>
            {/* Lower Third Background — Transparent / Color + Transparency / Image + Transparency */}
            <SettingsCard title="Full LT Wallpaper BG">
              <div style={{ fontSize: '12px', color: theme === 'dark' ? '#a0a0a0' : '#555', marginBottom: '10px', lineHeight: 1.5 }}>
                Choose a transparent, semi-transparent solid color, or image background to overlay over video.
              </div>

              {(() => {
                const ltBgType = settings.lowerThirdBgType || (settings.lowerThirdBgImage ? "image" : "transparent");
                const ltOpacity = settings.lowerThirdBgOpacity !== undefined ? Number(settings.lowerThirdBgOpacity) : 0.75;
                const ltColor = settings.lowerThirdBgColor || "#000000";

                return (
                  <>
                    <div style={{ display: "flex", gap: "14px", flexWrap: "wrap", marginBottom: "12px" }}>
                      <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
                        <input
                          type="radio"
                          name="ltBgType"
                          checked={ltBgType === "transparent"}
                          onChange={() => setSettings((prev) => ({ ...prev, lowerThirdBgType: "transparent", lowerThirdBgImage: null, lowerThirdBgImageName: null }))}
                        />
                        <span>Transparent</span>
                      </label>
                      <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
                        <input
                          type="radio"
                          name="ltBgType"
                          checked={ltBgType === "color"}
                          onChange={() => setSettings((prev) => ({ ...prev, lowerThirdBgType: "color", lowerThirdBgColor: prev.lowerThirdBgColor || "#000000", lowerThirdBgOpacity: prev.lowerThirdBgOpacity !== undefined ? prev.lowerThirdBgOpacity : 0.75 }))}
                        />
                        <span>Color</span>
                      </label>
                      <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "6px", fontSize: "13px" }}>
                        <input
                          type="radio"
                          name="ltBgType"
                          checked={ltBgType === "image"}
                          onChange={() => setSettings((prev) => ({ ...prev, lowerThirdBgType: "image" }))}
                        />
                        <span>Image</span>
                      </label>
                    </div>

                    {ltBgType === "color" && (
                      <div style={{ marginBottom: "12px", display: "flex", alignItems: "center", gap: "10px" }}>
                        <span style={{ fontSize: "12px", fontWeight: 600, opacity: 0.8 }}>Color:</span>
                        <VSCodeColorPicker
                          value={ltColor}
                          onChange={(hex) => setSettings((prev) => ({ ...prev, lowerThirdBgType: "color", lowerThirdBgColor: hex }))}
                          theme={theme}
                        />
                      </div>
                    )}

                    {(ltBgType === "color" || ltBgType === "image") && (
                      <div style={{
                        marginBottom: "12px",
                        padding: "10px 12px",
                        borderRadius: "8px",
                        background: theme === "dark" ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.03)",
                        border: `1px solid ${theme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)"}`,
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "6px" }}>
                          <span style={{ fontSize: "12px", fontWeight: 600 }}>BG Opacity:</span>
                          <span style={{ fontSize: "12px", fontWeight: 700, color: theme === "dark" ? "#00ff99" : "#003399" }}>
                            {Math.round(ltOpacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="100"
                          step="1"
                          value={Math.round(ltOpacity * 100)}
                          onChange={(e) => setSettings((prev) => ({ ...prev, lowerThirdBgOpacity: Number(e.target.value) / 100 }))}
                          style={{ width: "60%", maxWidth: "240px", cursor: "pointer" }}
                        />
                      </div>
                    )}
                  </>
                );
              })()}

              <div style={{ marginBottom: "8px" }}>
                {(() => {
                  const bundledTemplates = getBundledLowerThirdWallpapers();
                  const userGallery = settings.lowerThirdBgGallery || [];
                  const fullGallery = [...bundledTemplates, ...userGallery];

                  return fullGallery.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                      {fullGallery.map((img) => {
                        const isActive = (settings.lowerThirdBgType || (settings.lowerThirdBgImage ? "image" : "transparent")) === "image" && settings.lowerThirdBgImage === img.data;
                        return (
                          <div key={img.id} style={{ position: 'relative', cursor: 'pointer' }} title={img.name}>
                            <img src={img.data} alt={img.name}
                              onClick={() => setSettings((prev) => ({ ...prev, lowerThirdBgType: "image", lowerThirdBgImage: img.data, lowerThirdBgImageName: img.name }))}
                              style={{ width: '80px', height: '52px', objectFit: 'cover', borderRadius: '6px', border: isActive ? '2px solid #00ff99' : '2px solid transparent', display: 'block', transition: 'border-color 0.2s', backgroundImage: 'linear-gradient(45deg, #555 25%, transparent 25%), linear-gradient(-45deg, #555 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #555 75%), linear-gradient(-45deg, transparent 75%, #555 75%)', backgroundSize: '12px 12px', backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px', backgroundColor: '#333' }}
                            />
                            {isActive && (<div style={{ position: 'absolute', top: 2, left: 2, background: '#00ff99', color: '#000', fontSize: '9px', fontWeight: 700, padding: '1px 4px', borderRadius: '3px' }}>✓</div>)}
                            {!img.isDefault && (
                              <button onClick={(e) => { e.stopPropagation(); setSettings((prev) => { const gallery = (prev.lowerThirdBgGallery || []).filter(x => x.id !== img.id); const wasActive = prev.lowerThirdBgImage === img.data; return { ...prev, lowerThirdBgGallery: gallery, lowerThirdBgImage: wasActive ? null : prev.lowerThirdBgImage, lowerThirdBgImageName: wasActive ? null : prev.lowerThirdBgImageName, lowerThirdBgType: wasActive ? "transparent" : prev.lowerThirdBgType }; }); }}
                                style={{ position: 'absolute', top: 2, right: 2, width: '16px', height: '16px', background: 'rgba(231,76,60,0.85)', color: '#fff', border: 'none', borderRadius: '50%', cursor: 'pointer', fontSize: '10px', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1, padding: 0 }}
                              >×</button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}

                <label style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', padding: '6px 12px', borderRadius: '6px', border: `1.5px dashed ${theme === 'dark' ? '#888' : '#666'}`, color: theme === 'dark' ? '#eee' : '#555', fontWeight: '600', transition: 'all 0.2s ease', background: theme === 'dark' ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.02)' }}>
                  + Add Custom Image
                  <input type="file" accept="image/*" multiple style={{ display: 'none' }}
                    onChange={(e) => { const files = Array.from(e.target.files); files.forEach((file) => { const reader = new FileReader(); reader.onload = () => { const newImg = { id: Date.now() + Math.random(), name: file.name, data: reader.result }; setSettings((prev) => ({ ...prev, lowerThirdBgType: "image", lowerThirdBgGallery: [...(prev.lowerThirdBgGallery || []), newImg], lowerThirdBgImage: prev.lowerThirdBgImage || reader.result, lowerThirdBgImageName: prev.lowerThirdBgImageName || file.name })); }; reader.readAsDataURL(file); }); e.target.value = ''; }}
                  />
                </label>

                {(settings.lowerThirdBgType === "color" || (settings.lowerThirdBgType !== "transparent" && settings.lowerThirdBgImage)) && (
                  <div style={{ marginTop: '14px' }}>
                    <div style={{
                      position: 'relative',
                      width: '100%',
                      height: '64px',
                      borderRadius: '8px',
                      overflow: 'hidden',
                      backgroundImage: 'linear-gradient(45deg, #555 25%, transparent 25%), linear-gradient(-45deg, #555 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #555 75%), linear-gradient(-45deg, transparent 75%, #555 75%)',
                      backgroundSize: '16px 16px',
                      backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                      backgroundColor: '#333',
                      border: `1.5px solid ${theme === 'dark' ? 'rgba(0,255,153,0.6)' : '#003399'}`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
                    }}>
                      {settings.lowerThirdBgType === "color" ? (
                        <div style={{
                          width: '100%',
                          height: '100%',
                          backgroundColor: settings.lowerThirdBgColor || '#000000',
                          opacity: settings.lowerThirdBgOpacity !== undefined ? settings.lowerThirdBgOpacity : 0.75,
                        }} />
                      ) : (
                        <img
                          src={settings.lowerThirdBgImage}
                          alt=""
                          style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'cover',
                            display: 'block',
                            opacity: settings.lowerThirdBgOpacity !== undefined ? settings.lowerThirdBgOpacity : 1,
                          }}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => setSettings((prev) => ({ ...prev, lowerThirdBgType: "transparent", lowerThirdBgImage: null, lowerThirdBgImageName: null }))}
                        title="Remove / Clear background"
                        style={{
                          position: 'absolute',
                          top: 6,
                          right: 6,
                          width: '20px',
                          height: '20px',
                          background: 'rgba(231,76,60,0.9)',
                          color: '#fff',
                          border: 'none',
                          borderRadius: '50%',
                          cursor: 'pointer',
                          fontSize: '11px',
                          fontWeight: 700,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          lineHeight: 1,
                          padding: 0,
                          boxShadow: '0 1px 4px rgba(0,0,0,0.4)',
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </SettingsCard>
          </div>
        </div>

        {/* SUB-TAB 2: SONG LOWER-THIRD (2-Line Streaming Bar — previews live in Songs tab) */}
        <div
          style={{
            display: ltSubTab === "song" ? "block" : "none",
            maxWidth: "680px",
          }}
        >
          <SettingsCard title="Song Lower-Third Bar Style (2-Line)">
            <div style={{ fontSize: "12px", opacity: 0.78, marginBottom: "12px", lineHeight: 1.5 }}>
              Overlay is always transparent outside the lyric bar (no fullscreen background). Live previews appear directly inside <strong>Songs → Lower-Third (2-Line)</strong>.
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", marginBottom: "12px" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", cursor: "pointer" }}>
                <input type="radio" name="songLtBgType" checked={(settings.songLtBgType || "transparent") === "transparent"} onChange={() => setSettings((prev) => ({ ...prev, songLtBgType: "transparent" }))} />
                <span>Transparent</span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", cursor: "pointer" }}>
                <input type="radio" name="songLtBgType" checked={settings.songLtBgType === "color"} onChange={() => setSettings((prev) => ({ ...prev, songLtBgType: "color" }))} />
                <span>Color BG</span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", cursor: "pointer" }}>
                <input type="radio" name="songLtBgType" checked={settings.songLtBgType === "image"} onChange={() => setSettings((prev) => ({ ...prev, songLtBgType: "image" }))} />
                <span>Image BG</span>
              </label>
              {settings.songLtBgType === "color" && (
                <VSCodeColorPicker
                  value={settings.songLtBgColor || "#000000"}
                  onChange={(hex) => setSettings((prev) => ({ ...prev, songLtBgColor: hex }))}
                  theme={theme}
                />
              )}
            </div>

            {settings.songLtBgType === "image" && (() => {
              const fullGallery = [...getBundledLowerThirdWallpapers(), ...(settings.lowerThirdBgGallery || [])];
              return (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: "12px" }}>
                  {fullGallery.map((img) => {
                    const active = settings.songLtBgImage === img.data;
                    return (
                      <img
                        key={img.id}
                        src={img.data}
                        alt={img.name}
                        title={img.name}
                        onClick={() => setSettings((prev) => ({ ...prev, songLtBgType: "image", songLtBgImage: img.data }))}
                        style={{
                          width: "76px",
                          height: "46px",
                          objectFit: "cover",
                          borderRadius: "6px",
                          cursor: "pointer",
                          border: active ? `2px solid ${theme === "dark" ? "#00ff99" : "#003399"}` : "2px solid transparent",
                          background: "#222",
                        }}
                      />
                    );
                  })}
                </div>
              );
            })()}

            <div style={{ display: "grid", gridTemplateColumns: settings.songLtBgType === "transparent" || !settings.songLtBgType ? "1fr 1fr" : "1fr 1fr 1fr", gap: "12px" }}>
              {settings.songLtBgType && settings.songLtBgType !== "transparent" && (
                <label style={{ fontSize: "12px", fontWeight: 600, display: "flex", flexDirection: "column", gap: "5px" }}>
                  <span>BG Opacity: {Math.round((settings.songLtBgOpacity !== undefined ? settings.songLtBgOpacity : 0.72) * 100)}%</span>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={Math.round((settings.songLtBgOpacity !== undefined ? settings.songLtBgOpacity : 0.72) * 100)}
                    onChange={(e) => setSettings((prev) => ({ ...prev, songLtBgOpacity: Number(e.target.value) / 100 }))}
                    style={{ cursor: "pointer" }}
                  />
                </label>
              )}
              <label style={{ fontSize: "12px", fontWeight: 600, display: "flex", flexDirection: "column", gap: "5px" }}>
                <span>Bar Height: {settings.songLtHeight ?? 11}%</span>
                <input
                  type="range"
                  min="6"
                  max="35"
                  step="0.5"
                  value={settings.songLtHeight ?? 11}
                  onChange={(e) => setSettings((prev) => ({ ...prev, songLtHeight: Number(e.target.value) }))}
                  style={{ cursor: "pointer" }}
                />
              </label>
              <label style={{ fontSize: "12px", fontWeight: 600, display: "flex", flexDirection: "column", gap: "5px" }}>
                <span>Bottom Pad: {settings.songLtBottomPad ?? 8}%</span>
                <input
                  type="range"
                  min="0"
                  max="20"
                  step="0.5"
                  value={settings.songLtBottomPad ?? 8}
                  onChange={(e) => setSettings((prev) => ({ ...prev, songLtBottomPad: Number(e.target.value) }))}
                  style={{ cursor: "pointer" }}
                />
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "10px" }}>
              <button
                type="button"
                onClick={() => setSettings((prev) => ({ ...prev, songLtHeight: 11, songLtBottomPad: 8 }))}
                style={{
                  cursor: "pointer",
                  padding: "4px 10px",
                  borderRadius: "6px",
                  fontSize: "11px",
                  fontWeight: 600,
                  border: `1px solid ${theme === "dark" ? "#444" : "#ccc"}`,
                  background: "transparent",
                  color: "inherit",
                }}
              >
                Reset Height &amp; Padding
              </button>
            </div>
          </SettingsCard>
        </div>

        {/* SUB-TAB 3: VERSE LOWER-THIRD (Framed Broadcast Card — no Settings preview) */}
        <div
          style={{
            display: ltSubTab === "verse" ? "block" : "none",
            maxWidth: "680px",
          }}
        >
            <SettingsCard title="Verse Lower-Third Card Style">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginBottom: "12px" }}>
                <div style={{ fontSize: "12px", opacity: 0.78, flex: 1 }}>
                  Padded broadcast card with top-center reference tab over livestream video.
                </div>
                <button
                  type="button"
                  onClick={() => setSettings((prev) => ({ ...prev, lowerThirdTemplate: "verse" }))}
                  style={{
                    cursor: "pointer",
                    padding: "6px 12px",
                    borderRadius: "7px",
                    fontSize: "12px",
                    fontWeight: 700,
                    border: `1.5px solid ${theme === "dark" ? "#00ff99" : "#003399"}`,
                    background: settings.lowerThirdTemplate === "verse"
                      ? (theme === "dark" ? "#00ff99" : "#003399")
                      : "transparent",
                    color: settings.lowerThirdTemplate === "verse"
                      ? (theme === "dark" ? "#000" : "#fff")
                      : (theme === "dark" ? "#00ff99" : "#003399"),
                  }}
                >
                  {settings.lowerThirdTemplate === "verse" ? "✓ Active for Verses" : "Use for Verses"}
                </button>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "16px", flexWrap: "wrap", marginBottom: "12px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px" }}>
                  <span>Card BG</span>
                  <VSCodeColorPicker
                    value={settings.verseLtBgColor || "#ffffff"}
                    onChange={(hex) => setSettings((prev) => ({ ...prev, verseLtBgColor: hex }))}
                    theme={theme}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px" }}>
                  <span>Border</span>
                  <VSCodeColorPicker
                    value={settings.verseLtBorderColor || "#7a1c1c"}
                    onChange={(hex) => setSettings((prev) => ({ ...prev, verseLtBorderColor: hex }))}
                    theme={theme}
                  />
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px" }}>
                  <span>Text</span>
                  <VSCodeColorPicker
                    value={settings.verseLtTextColor || "#111111"}
                    onChange={(hex) => setSettings((prev) => ({ ...prev, verseLtTextColor: hex }))}
                    theme={theme}
                  />
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "10px" }}>
                <label style={{ fontSize: "11px", fontWeight: 600, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span>Opacity: {Math.round((settings.verseLtBgOpacity !== undefined ? settings.verseLtBgOpacity : 0.96) * 100)}%</span>
                  <input type="range" min="20" max="100" step="1" value={Math.round((settings.verseLtBgOpacity !== undefined ? settings.verseLtBgOpacity : 0.96) * 100)} onChange={(e) => setSettings((prev) => ({ ...prev, verseLtBgOpacity: Number(e.target.value) / 100 }))} style={{ cursor: "pointer" }} />
                </label>
                <label style={{ fontSize: "11px", fontWeight: 600, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span>Side Pad: {settings.verseLtSidePad ?? 11}%</span>
                  <input type="range" min="2" max="24" step="0.5" value={settings.verseLtSidePad ?? 11} onChange={(e) => setSettings((prev) => ({ ...prev, verseLtSidePad: Number(e.target.value) }))} style={{ cursor: "pointer" }} />
                </label>
                <label style={{ fontSize: "11px", fontWeight: 600, display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span>Bottom: {settings.verseLtBottomPad ?? 6}%</span>
                  <input type="range" min="0" max="22" step="0.5" value={settings.verseLtBottomPad ?? 6} onChange={(e) => setSettings((prev) => ({ ...prev, verseLtBottomPad: Number(e.target.value) }))} style={{ cursor: "pointer" }} />
                </label>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "10px" }}>
                <button
                  type="button"
                  onClick={() => setSettings((prev) => ({ ...prev, verseLtSidePad: 11, verseLtBottomPad: 6 }))}
                  style={{
                    cursor: "pointer",
                    padding: "4px 10px",
                    borderRadius: "6px",
                    fontSize: "11px",
                    fontWeight: 600,
                    border: `1px solid ${theme === "dark" ? "#444" : "#ccc"}`,
                    background: "transparent",
                    color: "inherit",
                  }}
                >
                  Reset Padding to Default
                </button>
              </div>
            </SettingsCard>

            <SettingsCard title="Lower Third Language">
              <div style={{ display: "flex", gap: "18px", flexWrap: "wrap" }}>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
                  <input
                    type="radio"
                    name="verseLtLang"
                    checked={(settings.lowerThirdLanguage || "tamil") === "tamil"}
                    onChange={() => setSettings((prev) => ({ ...prev, lowerThirdLanguage: "tamil" }))}
                  />
                  <span style={{ fontWeight: 600 }}>Tamil Only</span>
                </label>
                <label style={{ cursor: "pointer", display: "flex", alignItems: "center", gap: "8px", fontSize: "13px" }}>
                  <input
                    type="radio"
                    name="verseLtLang"
                    checked={settings.lowerThirdLanguage === "english"}
                    onChange={() => setSettings((prev) => ({ ...prev, lowerThirdLanguage: "english" }))}
                  />
                  <span style={{ fontWeight: 600 }}>English Only</span>
                </label>
              </div>
            </SettingsCard>
        </div>
      </div>

      {/* TAB 4: CONNECTION & OUTPUT (OBS Dock + Canvas Dimensions) */}
      <div style={{
        display: activeTab === "connection" ? "block" : "none",
      }}>
        <PresentationDimensionsCard
          settings={settings}
          setSettings={setSettings}
          theme={theme}
        />

        <LiveOutputHostCard theme={theme} />

        <SettingsCard title="OBS Studio Dock Connection">
          <div style={{ fontSize: '12px', color: theme === 'dark' ? '#a0a0a0' : '#555', marginBottom: '12px', lineHeight: 1.5 }}>
            Share and control Bible presentation directly inside OBS Studio using a password-protected Custom Browser Dock.
          </div>

          {!obsInfo ? (
            <div style={{ fontSize: '13px', opacity: 0.7 }}>OBS Dock server is only available in the desktop app.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Enable toggle */}
              <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={!!obsInfo.enabled}
                  onChange={async (e) => {
                    const next = await window.api.setObsEnabled(e.target.checked);
                    if (next) setObsInfo(next);
                  }}
                  style={{ width: '16px', height: '16px' }}
                />
                <span>Enable OBS Dock Server (Port {obsInfo.port})</span>
              </label>

              {/* Clean OBS Dock URL (without password) */}
              <div>
                <label style={{ fontSize: '12px', fontWeight: 600, display: 'block', marginBottom: '6px', opacity: 0.85 }}>
                  OBS Dock URL
                </label>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    readOnly
                    value={obsInfo.baseDockUrl || (obsInfo.dockUrl || "").split("?")[0]}
                    style={{
                      flex: 1,
                      minWidth: '280px',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      fontSize: '12px',
                      fontFamily: 'Consolas, monospace',
                      border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                      background: theme === 'dark' ? '#121212' : '#f5f5f5',
                      color: theme === 'dark' ? '#00ff99' : '#003399',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const cleanUrl = obsInfo.baseDockUrl || (obsInfo.dockUrl || "").split("?")[0];
                      navigator.clipboard?.writeText(cleanUrl);
                      toast.success("OBS Dock URL copied!");
                    }}
                    style={{
                      padding: '7px 14px',
                      borderRadius: '6px',
                      border: 'none',
                      background: theme === 'dark' ? '#00ff99' : '#003399',
                      color: theme === 'dark' ? '#000' : '#fff',
                      fontWeight: 700,
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    Copy URL
                  </button>
                </div>
              </div>

              {/* Password label + custom password editor below the URL */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                  <label style={{ fontSize: '12px', fontWeight: 600, opacity: 0.85 }}>
                    Password:
                  </label>
                  <code style={{
                    fontSize: '12px',
                    fontFamily: 'Consolas, monospace',
                    padding: '2px 8px',
                    borderRadius: '5px',
                    background: theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
                    color: theme === 'dark' ? '#00ff99' : '#003399',
                    fontWeight: 700,
                  }}>
                    {showObsPassword ? (obsInfo.password || "") : "••••••••"}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(obsInfo.password || "");
                      toast.success("OBS password copied!");
                    }}
                    style={{
                      padding: '2px 8px',
                      borderRadius: '5px',
                      border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                      background: 'transparent',
                      color: 'inherit',
                      fontSize: '11px',
                      cursor: 'pointer',
                    }}
                  >
                    Copy
                  </button>
                </div>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    type={showObsPassword ? "text" : "password"}
                    value={obsPasswordInput}
                    onChange={(e) => setObsPasswordInput(e.target.value)}
                    placeholder="Set custom password"
                    style={{
                      width: '180px',
                      padding: '7px 10px',
                      borderRadius: '6px',
                      fontSize: '13px',
                      fontFamily: 'Consolas, monospace',
                      border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                      background: theme === 'dark' ? '#1a1a1a' : '#fff',
                      color: theme === 'dark' ? '#e0e0e0' : '#222',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowObsPassword((s) => !s)}
                    style={{
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                      background: 'transparent',
                      color: 'inherit',
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    {showObsPassword ? "Hide" : "Show"}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!obsPasswordInput.trim()) return;
                      const next = await window.api.setObsPassword(obsPasswordInput.trim());
                      if (next) {
                        setObsInfo(next);
                        toast.success("OBS password updated");
                      }
                    }}
                    style={{
                      padding: '7px 12px',
                      borderRadius: '6px',
                      border: 'none',
                      background: theme === 'dark' ? '#00ff99' : '#003399',
                      color: theme === 'dark' ? '#000' : '#fff',
                      fontWeight: 700,
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    Save Password
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const next = await window.api.regenerateObsPassword();
                      if (next) {
                        setObsInfo(next);
                        setObsPasswordInput(next.password);
                        toast.success("New OBS password generated");
                      }
                    }}
                    style={{
                      padding: '7px 10px',
                      borderRadius: '6px',
                      border: theme === 'dark' ? '1px solid #444' : '1px solid #ccc',
                      background: 'transparent',
                      color: 'inherit',
                      fontSize: '12px',
                      cursor: 'pointer',
                    }}
                  >
                    ↻ Regenerate
                  </button>
                </div>
              </div>

              {/* Setup instructions */}
              <div style={{
                padding: '10px 12px',
                borderRadius: '8px',
                background: theme === 'dark' ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)',
                border: `1px solid ${theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}`,
                fontSize: '12px',
                lineHeight: 1.6,
              }}>
                <strong>How to add in OBS Studio:</strong>
                <div>1. Open OBS → <strong>Docks</strong> → <strong>Custom Browser Docks...</strong></div>
                <div>2. Enter Dock Name (e.g. <em>Scripture Screen</em>) and paste the <strong>OBS Dock URL</strong> above.</div>
                <div>3. Click <strong>Apply</strong>, then enter the <strong>Password</strong> shown above to unlock the dock.</div>
              </div>
            </div>
          )}
        </SettingsCard>
      </div>

      {/* ── Admin Edit Update Message Modal ── */}
      {isAuthorizedAdmin && showEditUpdateModal && (
        <div
          style={{
            position: "fixed",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: "rgba(0, 0, 0, 0.65)",
            backdropFilter: "blur(5px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 3000,
            padding: "20px",
          }}
          onClick={() => setShowEditUpdateModal(false)}
        >
          <div
            style={{
              width: "100%",
              maxWidth: "580px",
              background: theme === "dark" ? "#1a1a20" : "#ffffff",
              color: theme === "dark" ? "#f0f0f0" : "#222222",
              borderRadius: "14px",
              boxShadow: theme === "dark"
                ? "0 24px 48px rgba(0,0,0,0.8), 0 0 0 1px rgba(255,255,255,0.1)"
                : "0 20px 40px rgba(0,0,0,0.2), 0 0 0 1px rgba(0,0,0,0.08)",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: "18px 22px 14px",
                borderBottom: theme === "dark" ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.08)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <div
                  style={{
                    width: "36px",
                    height: "36px",
                    borderRadius: "10px",
                    background: theme === "dark" ? "rgba(0, 255, 153, 0.15)" : "rgba(0, 51, 153, 0.1)",
                    color: theme === "dark" ? "#00ff99" : "#003399",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "18px",
                  }}
                >
                  ✏️
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>
                    Edit Update Popup & Release Notes
                  </h3>
                  <div style={{ fontSize: "12px", color: theme === "dark" ? "#a0a0a0" : "#666", marginTop: "2px" }}>
                    Only accessible by your admin account. Test updates without deploying to GitHub.
                  </div>
                </div>
              </div>
              <button
                onClick={() => setShowEditUpdateModal(false)}
                style={{
                  background: "transparent",
                  border: "none",
                  color: theme === "dark" ? "#aaa" : "#666",
                  fontSize: "18px",
                  cursor: "pointer",
                  padding: "4px 8px",
                  borderRadius: "6px",
                  lineHeight: 1,
                }}
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: "16px" }}>
              {/* Target Version Input */}
              <div>
                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, marginBottom: "6px", textTransform: "uppercase", letterSpacing: "0.5px" }}>
                  Target Release Version
                </label>
                <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                  <input
                    type="text"
                    value={previewVersion}
                    onChange={(e) => {
                      setPreviewVersion(e.target.value);
                      savePreviewDraft(e.target.value, previewNotes);
                    }}
                    placeholder="e.g. 4.5.0"
                    style={{
                      width: "140px",
                      padding: "8px 12px",
                      borderRadius: "6px",
                      border: theme === "dark" ? "1px solid #444" : "1px solid #ccc",
                      background: theme === "dark" ? "#121215" : "#f9f9f9",
                      color: "inherit",
                      fontSize: "13px",
                      fontWeight: 600,
                      outline: "none",
                    }}
                  />
                  <div style={{ fontSize: "12px", color: theme === "dark" ? "#888" : "#666" }}>
                    Installed: <span style={{ fontWeight: 600 }}>v{currentAppVersion}</span>
                  </div>
                </div>
              </div>

              {/* Release Notes Textarea */}
              <div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                  <label style={{ fontSize: "12px", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.5px" }}>
                    "What's New" Content & Release Notes
                  </label>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      onClick={() => {
                        setPreviewNotes(DEFAULT_PREVIEW_NOTES);
                        savePreviewDraft(previewVersion, DEFAULT_PREVIEW_NOTES);
                        toast.success("Reset to default template");
                      }}
                      style={{
                        background: "transparent",
                        border: "none",
                        fontSize: "11px",
                        color: theme === "dark" ? "#00ff99" : "#003399",
                        cursor: "pointer",
                        fontWeight: 600,
                        textDecoration: "underline",
                        padding: 0,
                      }}
                    >
                      Reset Template
                    </button>
                    <span style={{ fontSize: "11px", color: "#555" }}>•</span>
                    <button
                      onClick={handleCopyNotesForGitHub}
                      style={{
                        background: "transparent",
                        border: "none",
                        fontSize: "11px",
                        color: theme === "dark" ? "#00ff99" : "#003399",
                        cursor: "pointer",
                        fontWeight: 600,
                        textDecoration: "underline",
                        padding: 0,
                      }}
                    >
                      Copy for GitHub
                    </button>
                  </div>
                </div>
                <textarea
                  rows={8}
                  value={previewNotes}
                  onChange={(e) => {
                    setPreviewNotes(e.target.value);
                    savePreviewDraft(previewVersion, e.target.value);
                  }}
                  placeholder="Enter release notes, features, and announcement text here..."
                  style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    border: theme === "dark" ? "1px solid #444" : "1px solid #ccc",
                    background: theme === "dark" ? "#121215" : "#f9f9f9",
                    color: "inherit",
                    fontSize: "12px",
                    lineHeight: "1.6",
                    fontFamily: "inherit",
                    outline: "none",
                    resize: "vertical",
                  }}
                />
              </div>

              {/* Tip Box */}
              <div
                style={{
                  padding: "10px 14px",
                  borderRadius: "8px",
                  background: theme === "dark" ? "rgba(255,255,255,0.03)" : "rgba(0,0,0,0.03)",
                  border: theme === "dark" ? "1px solid rgba(255,255,255,0.06)" : "1px solid rgba(0,0,0,0.06)",
                  fontSize: "11px",
                  lineHeight: "1.5",
                  color: theme === "dark" ? "#aaa" : "#555",
                }}
              >
                💡 <strong>Tip:</strong> Changes save automatically as your draft. When ready to publish on GitHub Releases, click <strong>"Copy for GitHub"</strong> and paste it directly into your release description.
              </div>
            </div>

            {/* Modal Footer */}
            <div
              style={{
                padding: "14px 22px",
                borderTop: theme === "dark" ? "1px solid rgba(255,255,255,0.08)" : "1px solid rgba(0,0,0,0.08)",
                display: "flex",
                justifyContent: "flex-end",
                gap: "10px",
                background: theme === "dark" ? "rgba(0,0,0,0.2)" : "rgba(0,0,0,0.02)",
              }}
            >
              <button
                onClick={() => setShowEditUpdateModal(false)}
                style={{
                  padding: "7px 14px",
                  borderRadius: "6px",
                  border: theme === "dark" ? "1px solid #444" : "1px solid #ccc",
                  background: "transparent",
                  color: "inherit",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>

              <button
                onClick={() => {
                  savePreviewDraft(previewVersion, previewNotes);
                  setShowEditUpdateModal(false);
                  handlePreviewUpdateModal(previewVersion, previewNotes);
                }}
                style={{
                  padding: "7px 18px",
                  borderRadius: "6px",
                  border: "none",
                  background: theme === "dark" ? "#00ff99" : "#003399",
                  color: theme === "dark" ? "#000" : "#fff",
                  fontSize: "12px",
                  fontWeight: 700,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <span>👁️</span>
                <span>Test & Preview Now</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
