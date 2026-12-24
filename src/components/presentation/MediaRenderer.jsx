import React, { useEffect, useRef, forwardRef, useImperativeHandle } from "react";
import { normalizeMediaUrl } from "./slideDefaults";

const INVALID_URLS = new Set([
  "[uploading]",
  "[upload-failed]",
  "[offline-or-failed-upload]",
  "[local-file]",
  "[local-only]",
]);

function resolveDisplayUrl(data) {
  const rawUrl =
    data.url && !INVALID_URLS.has(data.url)
      ? data.url
      : data.localPreview ||
        data.localUrl ||
        data.fileData?.url ||
        data.fileData?.localPreview ||
        (data.path ? `local-file:///${data.path.replace(/\\/g, "/")}` : null);
  return normalizeMediaUrl(rawUrl);
}

/**
 * Shared image & video renderer for Prelist file slides.
 * Preserves existing video playback, looping, mute, volume, seek, and IPC sync.
 */
const MediaRenderer = forwardRef(({ data = {}, isSecondaryDisplay = false }, ref) => {
  const videoRef = useRef(null);

  const fType = (data.fileType || data.fileData?.fileType || "").toLowerCase();
  const fName = (data.name || data.fileData?.name || data.url || "").toLowerCase();
  const isImage = fType.startsWith("image") || /\.(jpg|jpeg|png|webp|gif|bmp|svg)$/i.test(fName);
  const isVideo = fType.startsWith("video") || /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ts)$/i.test(fName);
  const displayUrl = resolveDisplayUrl(data);

  useImperativeHandle(ref, () => ({
    handleCommand(cmd) {
      const v = videoRef.current;
      if (!v || !cmd) return;
      if (cmd.action === "play") {
        if (cmd.currentTime !== undefined && Math.abs(v.currentTime - cmd.currentTime) > 1.0) {
          try {
            v.currentTime = cmd.currentTime;
          } catch {}
        }
        v.play().catch((e) => console.error("[MediaRenderer] Play error:", e));
      } else if (cmd.action === "pause") {
        v.pause();
        if (cmd.currentTime !== undefined && Math.abs(v.currentTime - cmd.currentTime) > 1.0) {
          try {
            v.currentTime = cmd.currentTime;
          } catch {}
        }
      } else if (cmd.action === "seek") {
        if (cmd.currentTime !== undefined) {
          try {
            v.currentTime = cmd.currentTime;
          } catch {}
        }
        if (cmd.isPlaying) {
          v.play().catch((e) => console.error("[MediaRenderer] Play error:", e));
        } else {
          v.pause();
        }
      } else if (cmd.action === "sync") {
        if (cmd.currentTime !== undefined && Math.abs(v.currentTime - cmd.currentTime) > 1.5) {
          try {
            v.currentTime = cmd.currentTime;
          } catch {}
        }
        if (cmd.isPlaying !== undefined) {
          if (cmd.isPlaying && v.paused) {
            if (!v.loop && (v.ended || (v.duration > 0 && Math.abs(v.currentTime - v.duration) < 0.3))) {
              // Do not restart ended non-looping video
            } else {
              v.play().catch(() => {});
            }
          } else if (!cmd.isPlaying && !v.paused) {
            v.pause();
          }
        }
      } else if (cmd.action === "volume") {
        if (cmd.volume !== undefined) {
          v.volume = Math.max(0, Math.min(1, cmd.volume));
        }
        if (cmd.isMuted !== undefined) {
          v.muted = Boolean(cmd.isMuted);
        }
      } else if (cmd.action === "loop") {
        if (cmd.isLooping !== undefined) {
          v.loop = Boolean(cmd.isLooping);
          if (!cmd.isLooping && (v.ended || (v.duration > 0 && Math.abs(v.currentTime - v.duration) < 0.3))) {
            v.pause();
          }
        }
      }
    },
    pause() {
      videoRef.current?.pause();
    },
  }));

  useEffect(() => {
    const v = videoRef.current;
    if (!isVideo || !v || !displayUrl) return;

    v.loop = data.isLooping === true;
    if (data.volume !== undefined) {
      v.volume = Math.max(0, Math.min(1, data.volume));
    }
    if (data.isMuted !== undefined) {
      v.muted = Boolean(data.isMuted);
    }

    const normalizeCmp = (s) => {
      if (!s) return "";
      let str = decodeURIComponent(s).replace(/\\/g, "/").toLowerCase();
      str = str.replace(/^(file|local-file):\/\/\/?/, "");
      if (/^[a-z]\//.test(str)) {
        str = str[0] + ":/" + str.slice(2);
      }
      return str;
    };

    const currentSrc = v.currentSrc || v.src || "";
    const isSameVideo = currentSrc && normalizeCmp(currentSrc) === normalizeCmp(displayUrl);

    const applyPlayState = () => {
      if (data.currentTime !== undefined && data.currentTime > 0) {
        try {
          v.currentTime = data.currentTime;
        } catch {}
      }
      if (data.isPlaying !== false) {
        v.play().catch((e) => console.error("[MediaRenderer] Auto-play failed:", e));
      } else {
        v.pause();
      }
    };

    if (!isSameVideo) {
      v.src = displayUrl;
      v.load();
      if (v.readyState >= 1) {
        applyPlayState();
      } else {
        v.onloadedmetadata = applyPlayState;
      }
    } else {
      if (data.currentTime !== undefined && Math.abs(v.currentTime - data.currentTime) > 1.5) {
        try {
          v.currentTime = data.currentTime;
        } catch {}
      }
      if (data.isPlaying === true && v.paused) {
        v.play().catch((e) => console.error("[MediaRenderer] Play error:", e));
      } else if (data.isPlaying === false && !v.paused) {
        v.pause();
      }
    }
  }, [isVideo, displayUrl, data.isPlaying, data.isLooping, data.volume, data.isMuted, data.currentTime]);

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 10,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#000000",
      }}
    >
      {isImage && displayUrl && (
        <img
          src={displayUrl}
          alt={data.name || ""}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
            display: "block",
          }}
        />
      )}
      {isVideo && displayUrl && (
        <video
          ref={videoRef}
          controls={!isSecondaryDisplay}
          autoPlay={data.isPlaying !== false}
          loop={data.isLooping === true}
          onEnded={() => {
            const v = videoRef.current;
            if (!v) return;
            if (v.loop) {
              v.currentTime = 0;
              v.play().catch(() => {});
            } else {
              v.pause();
            }
          }}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
            cursor: isSecondaryDisplay ? "none" : "default",
            display: "block",
          }}
        />
      )}
    </div>
  );
});

MediaRenderer.displayName = "MediaRenderer";

export default MediaRenderer;
