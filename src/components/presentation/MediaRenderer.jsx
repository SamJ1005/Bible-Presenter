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
 * Supports true universal bi-directional sync (play, pause, seek, volume, mute, loop)
 * between the preview card and the presentation window, plus spacebar/click/±5s arrows.
 */
const MediaRenderer = forwardRef(({ data = {}, isSecondaryDisplay = false }, ref) => {
  const videoRef = useRef(null);
  const isRemoteSyncRef = useRef(false);
  const remoteTimerRef = useRef(null);
  // Preserve latest mute/volume state so arrow-key seeks never accidentally unmute audio
  const mutePrefRef = useRef(Boolean(data.isMuted));
  const volPrefRef = useRef(data.volume !== undefined ? Math.max(0, Math.min(1, data.volume)) : 1);

  const fType = (data.fileType || data.fileData?.fileType || "").toLowerCase();
  const fName = (data.name || data.fileData?.name || data.url || "").toLowerCase();
  const isImage = fType.startsWith("image") || /\.(jpg|jpeg|png|webp|gif|bmp|svg)$/i.test(fName);
  const isVideo = fType.startsWith("video") || /\.(mp4|webm|mov|mkv|avi|flv|wmv|m4v|3gp|ts)$/i.test(fName);
  const displayUrl = resolveDisplayUrl(data);

  const markRemote = () => {
    isRemoteSyncRef.current = true;
    if (remoteTimerRef.current) clearTimeout(remoteTimerRef.current);
    remoteTimerRef.current = setTimeout(() => {
      isRemoteSyncRef.current = false;
      remoteTimerRef.current = null;
    }, 150);
  };

  const emitVideoSync = (action, v) => {
    if (!v || isRemoteSyncRef.current) return;
    window.presentationAPI?.sendVideoCommand?.({
      action,
      currentTime: v.currentTime || 0,
      isPlaying: !v.paused && !v.ended,
      volume: v.volume,
      isMuted: Boolean(v.muted),
      isLooping: Boolean(v.loop),
    });
  };

  useEffect(() => {
    return () => {
      if (remoteTimerRef.current) clearTimeout(remoteTimerRef.current);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    handleCommand(cmd) {
      const v = videoRef.current;
      if (!v || !cmd) return;
      markRemote();
      if (cmd.volume !== undefined) {
        const clamped = Math.max(0, Math.min(1, Number(cmd.volume)));
        volPrefRef.current = clamped;
        v.volume = clamped;
      }
      if (cmd.isMuted !== undefined) {
        mutePrefRef.current = Boolean(cmd.isMuted);
        v.muted = Boolean(cmd.isMuted);
      }
      if (cmd.isLooping !== undefined) {
        v.loop = Boolean(cmd.isLooping);
      }

      if (cmd.action === "play") {
        if (cmd.currentTime !== undefined && Math.abs(v.currentTime - cmd.currentTime) > 1.0) {
          try { v.currentTime = cmd.currentTime; } catch {}
        }
        v.muted = mutePrefRef.current;
        v.play().catch((e) => console.error("[MediaRenderer] Play error:", e));
      } else if (cmd.action === "pause") {
        v.pause();
        if (cmd.currentTime !== undefined && Math.abs(v.currentTime - cmd.currentTime) > 1.0) {
          try { v.currentTime = cmd.currentTime; } catch {}
        }
      } else if (cmd.action === "seek") {
        if (cmd.currentTime !== undefined) {
          try { v.currentTime = cmd.currentTime; } catch {}
        }
        v.muted = mutePrefRef.current;
        if (cmd.isPlaying) {
          v.play().catch((e) => console.error("[MediaRenderer] Play error:", e));
        } else {
          v.pause();
        }
      } else if (cmd.action === "sync") {
        if (cmd.currentTime !== undefined && Math.abs(v.currentTime - cmd.currentTime) > 1.5) {
          try { v.currentTime = cmd.currentTime; } catch {}
        }
        if (cmd.isPlaying !== undefined) {
          if (cmd.isPlaying && v.paused) {
            if (!v.loop && (v.ended || (v.duration > 0 && Math.abs(v.currentTime - v.duration) < 0.3))) {
              // Do not restart ended non-looping video
            } else {
              v.muted = mutePrefRef.current;
              v.play().catch(() => {});
            }
          } else if (!cmd.isPlaying && !v.paused) {
            v.pause();
          }
        }
      } else if (cmd.action === "loop") {
        if (cmd.isLooping !== undefined && !cmd.isLooping && (v.ended || (v.duration > 0 && Math.abs(v.currentTime - v.duration) < 0.3))) {
          v.pause();
        }
      }
    },
    togglePlay() {
      const v = videoRef.current;
      if (!v) return false;
      v.muted = mutePrefRef.current;
      if (v.paused || v.ended) {
        if (v.ended) {
          try { v.currentTime = 0; } catch {}
        }
        v.play().catch(() => {});
      } else {
        v.pause();
      }
      return true;
    },
    seekBy(deltaSeconds) {
      const v = videoRef.current;
      if (!v || !Number.isFinite(v.duration)) return false;
      const keepMuted = mutePrefRef.current;
      const keepVol = volPrefRef.current;
      const nextTime = Math.max(0, Math.min(v.duration || 0, (v.currentTime || 0) + deltaSeconds));
      try { v.currentTime = nextTime; } catch {}
      v.muted = keepMuted;
      v.volume = keepVol;
      emitVideoSync("seek", v);
      return true;
    },
    isVideoActive() {
      return Boolean(isVideo && videoRef.current);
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
      const clamped = Math.max(0, Math.min(1, Number(data.volume)));
      volPrefRef.current = clamped;
      v.volume = clamped;
    }
    if (data.isMuted !== undefined) {
      mutePrefRef.current = Boolean(data.isMuted);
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
      markRemote();
      v.muted = mutePrefRef.current;
      v.volume = volPrefRef.current;
      if (data.currentTime !== undefined && data.currentTime > 0) {
        try { v.currentTime = data.currentTime; } catch {}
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
      markRemote();
      if (data.currentTime !== undefined && Math.abs(v.currentTime - data.currentTime) > 1.5) {
        try { v.currentTime = data.currentTime; } catch {}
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
          muted={Boolean(data.isMuted)}
          onClick={(e) => {
            // Avoid double-toggle when clicking the native bottom control bar
            const rect = e.currentTarget.getBoundingClientRect();
            if (e.clientY > rect.bottom - 56) return;
            e.preventDefault();
            e.stopPropagation();
            const v = videoRef.current;
            if (!v) return;
            v.muted = mutePrefRef.current;
            if (v.paused || v.ended) v.play().catch(() => {});
            else v.pause();
          }}
          onPlay={(e) => {
            const v = e.currentTarget;
            v.muted = mutePrefRef.current;
            emitVideoSync("play", v);
          }}
          onPause={(e) => emitVideoSync("pause", e.currentTarget)}
          onSeeked={(e) => {
            const v = e.currentTarget;
            v.muted = mutePrefRef.current;
            emitVideoSync("seek", v);
          }}
          onVolumeChange={(e) => {
            const v = e.currentTarget;
            if (isRemoteSyncRef.current) return;
            mutePrefRef.current = Boolean(v.muted);
            volPrefRef.current = v.volume;
            emitVideoSync("volume", v);
          }}
          onEnded={() => {
            const v = videoRef.current;
            if (!v) return;
            if (v.loop) {
              v.currentTime = 0;
              v.muted = mutePrefRef.current;
              v.play().catch(() => {});
            } else {
              v.pause();
              emitVideoSync("pause", v);
            }
          }}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "contain",
            cursor: isSecondaryDisplay ? "none" : "pointer",
            display: "block",
          }}
        />
      )}
    </div>
  );
});

MediaRenderer.displayName = "MediaRenderer";

export default MediaRenderer;
