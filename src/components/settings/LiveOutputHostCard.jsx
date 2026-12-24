import React, { useState, useEffect } from "react";
import toast from "react-hot-toast";

/**
 * Host control card in Settings -> Connection & Output.
 * Allows enabling/disabling the localhost + LAN live output mirror so operators
 * can check the exact live slide from any phone, tablet, or browser on the network.
 */
const LiveOutputHostCard = ({ theme }) => {
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (window.api?.getLiveOutputInfo) {
      window.api.getLiveOutputInfo().then((res) => {
        if (res) setInfo(res);
      });
    }
  }, []);

  const isDark = theme === "dark";
  const accent = isDark ? "#00ff99" : "#003399";
  const border = isDark ? "#444" : "#ccc";
  const inputBg = isDark ? "#121212" : "#f5f5f5";

  const copyUrl = (url) => {
    navigator.clipboard?.writeText(url);
    toast.success("URL copied!");
  };

  const toggleHost = async (checked) => {
    if (!window.api?.setLiveOutputEnabled) return;
    setBusy(true);
    try {
      const next = await window.api.setLiveOutputEnabled(checked);
      if (next) setInfo(next);
      toast.success(checked ? "Live Output Host started" : "Live Output Host stopped");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        marginBottom: "14px",
        padding: "14px 16px",
        borderRadius: "10px",
        background: "rgba(128, 128, 128, 0.06)",
        border: "1px solid rgba(128, 128, 128, 0.15)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: "10px",
          borderBottom: "1px solid rgba(128, 128, 128, 0.12)",
          paddingBottom: "8px",
        }}
      >
        <h3 style={{ margin: 0, fontSize: "14px", fontWeight: 700, letterSpacing: "0.3px", opacity: 0.85 }}>
          Live Output Host (Multi-Device Check)
        </h3>
        {info && (
          <span
            style={{
              fontSize: "11px",
              fontWeight: 700,
              padding: "2px 8px",
              borderRadius: "10px",
              background: info.enabled ? "rgba(0,255,153,0.14)" : "rgba(128,128,128,0.14)",
              color: info.enabled ? accent : isDark ? "#999" : "#666",
            }}
          >
            {info.enabled ? `Hosting · Port ${info.port}` : "OFF"}
          </span>
        )}
      </div>

      <div style={{ fontSize: "12px", color: isDark ? "#a0a0a0" : "#555", marginBottom: "10px", lineHeight: 1.45 }}>
        Host a live read-only view of the presentation on your local network so you can verify output from a phone, tablet, or second laptop browser.
      </div>

      {!info ? (
        <div style={{ fontSize: "12px", opacity: 0.7 }}>Live Output Host is only available in the desktop app.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <label style={{ cursor: busy ? "wait" : "pointer", display: "flex", alignItems: "center", gap: "8px", fontSize: "14px", fontWeight: 600 }}>
            <input
              type="checkbox"
              checked={Boolean(info.enabled)}
              disabled={busy}
              onChange={(e) => toggleHost(e.target.checked)}
              style={{ width: "16px", height: "16px" }}
            />
            <span>Enable Live Output Web Host</span>
          </label>

          {info.enabled && (
            <>
              <div>
                <div style={{ fontSize: "11px", fontWeight: 600, opacity: 0.8, marginBottom: "4px" }}>
                  This Device (Localhost)
                </div>
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
                  <input
                    type="text"
                    readOnly
                    value={info.localhostUrl}
                    style={{
                      flex: 1,
                      minWidth: "220px",
                      padding: "6px 10px",
                      borderRadius: "6px",
                      fontSize: "12px",
                      fontFamily: "Consolas, monospace",
                      border: `1px solid ${border}`,
                      background: inputBg,
                      color: accent,
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => copyUrl(info.localhostUrl)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "6px",
                      border: "none",
                      background: accent,
                      color: isDark ? "#000" : "#fff",
                      fontWeight: 700,
                      fontSize: "12px",
                      cursor: "pointer",
                    }}
                  >
                    Copy
                  </button>
                  <button
                    type="button"
                    onClick={() => window.api?.openExternalUrl?.(info.localhostUrl)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "6px",
                      border: `1px solid ${border}`,
                      background: "transparent",
                      color: "inherit",
                      fontWeight: 600,
                      fontSize: "12px",
                      cursor: "pointer",
                    }}
                  >
                    Open
                  </button>
                </div>
              </div>

              {info.lanUrls?.length > 0 && (
                <div>
                  <div style={{ fontSize: "11px", fontWeight: 600, opacity: 0.8, marginBottom: "4px" }}>
                    Other Devices on Same Wi-Fi / LAN
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    {info.lanUrls.map((url) => (
                      <div key={url} style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                        <input
                          type="text"
                          readOnly
                          value={url}
                          style={{
                            flex: 1,
                            minWidth: "220px",
                            padding: "6px 10px",
                            borderRadius: "6px",
                            fontSize: "12px",
                            fontFamily: "Consolas, monospace",
                            border: `1px solid ${border}`,
                            background: inputBg,
                            color: accent,
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => copyUrl(url)}
                          style={{
                            padding: "6px 12px",
                            borderRadius: "6px",
                            border: `1px solid ${border}`,
                            background: "transparent",
                            color: "inherit",
                            fontWeight: 600,
                            fontSize: "12px",
                            cursor: "pointer",
                          }}
                        >
                          Copy
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default LiveOutputHostCard;
