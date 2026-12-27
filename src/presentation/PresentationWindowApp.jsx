import React, { useState, useEffect, useRef } from "react";
import SlideRenderer from "../components/presentation/SlideRenderer";

const TRANSITION_KEYFRAMES_CSS = `
@keyframes ss-enter-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes ss-exit-fade {
  from { opacity: 1; }
  to { opacity: 0; }
}

@keyframes ss-enter-blur {
  from { opacity: 0; filter: blur(18px); transform: scale(1.03); }
  to { opacity: 1; filter: blur(0px); transform: scale(1); }
}
@keyframes ss-exit-blur {
  from { opacity: 1; filter: blur(0px); transform: scale(1); }
  to { opacity: 0; filter: blur(18px); transform: scale(0.97); }
}

@keyframes ss-enter-slide {
  from { opacity: 0.15; transform: translateX(100%); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes ss-exit-slide {
  from { opacity: 1; transform: translateX(0); }
  to { opacity: 0.15; transform: translateX(-100%); }
}

@keyframes ss-enter-slide-left {
  from { opacity: 0.15; transform: translateX(100%); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes ss-exit-slide-left {
  from { opacity: 1; transform: translateX(0); }
  to { opacity: 0.15; transform: translateX(-100%); }
}

@keyframes ss-enter-slide-right {
  from { opacity: 0.15; transform: translateX(-100%); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes ss-exit-slide-right {
  from { opacity: 1; transform: translateX(0); }
  to { opacity: 0.15; transform: translateX(100%); }
}

@keyframes ss-enter-slide-up {
  from { opacity: 0.15; transform: translateY(100%); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes ss-exit-slide-up {
  from { opacity: 1; transform: translateY(0); }
  to { opacity: 0.15; transform: translateY(-100%); }
}

@keyframes ss-enter-spin {
  from { opacity: 0; transform: rotate(-180deg) scale(0.35); }
  to { opacity: 1; transform: rotate(0deg) scale(1); }
}
@keyframes ss-exit-spin {
  from { opacity: 1; transform: rotate(0deg) scale(1); }
  to { opacity: 0; transform: rotate(180deg) scale(0.35); }
}

@keyframes ss-enter-zoom {
  from { opacity: 0; transform: scale(0.75); }
  to { opacity: 1; transform: scale(1); }
}
@keyframes ss-exit-zoom {
  from { opacity: 1; transform: scale(1); }
  to { opacity: 0; transform: scale(1.2); }
}
`;

const SUPPORTED_TRANSITIONS = new Set([
  "fade",
  "blur",
  "slide",
  "slide-left",
  "slide-right",
  "slide-up",
  "spin",
  "zoom",
]);

/**
 * Shared runtime shell for both presentation entry points (Bible & Prelist/Songs).
 * Uses hardware-accelerated CSS @keyframes two-layer transitions (fade, blur, slide, spin, zoom)
 * honoring exact duration in ms with zero black flash between slides.
 */
export default function PresentationWindowApp({ enableVideoCommands = false, verticalArrowKeys = false }) {
  const [current, setCurrent] = useState({ data: null, key: 0 });
  const [exiting, setExiting] = useState(null);
  const [activeTransition, setActiveTransition] = useState({ type: "none", duration: 0 });
  const [windowVisible, setWindowVisible] = useState(false);

  const slideSeqRef = useRef(0);
  const currentPayloadRef = useRef(null);
  const transitionTimerRef = useRef(null);
  const mediaRef = useRef(null);
  const hasShownFirstPayloadRef = useRef(false);

  const urlParams = new URLSearchParams(window.location.search);
  const initialIsPrimary = urlParams.get("isPrimary") !== "0";
  const initialIsLowerThird = urlParams.get("isLowerThird") === "1";

  // Keep lower-third overlay strictly transparent from frame 0 (never paints black over screen)
  useEffect(() => {
    if (initialIsLowerThird) {
      document.documentElement.style.background = "transparent";
      document.body.style.background = "transparent";
    }
  }, [initialIsLowerThird]);

  // Preload TamilBibleFont & Bold/Regular weights immediately for crisp first-frame rendering
  useEffect(() => {
    if (document.fonts && typeof document.fonts.load === "function") {
      document.fonts.load('normal 100px "TamilBibleFont"').catch(() => {});
      document.fonts.load('normal 100px "NotoSansTamilRegular"').catch(() => {});
      document.fonts.load('normal 100px "NotoSansTamilBlack"').catch(() => {});
    }
  }, []);

  useEffect(() => {
    const clearPending = () => {
      if (transitionTimerRef.current) {
        clearTimeout(transitionTimerRef.current);
        transitionTimerRef.current = null;
      }
    };

    const handlePayload = (incoming) => {
      if (!incoming) {
        clearPending();
        slideSeqRef.current += 1;
        setExiting(null);
        setActiveTransition({ type: "none", duration: 0 });
        currentPayloadRef.current = { isBlank: true };
        setCurrent({ data: { isBlank: true }, key: slideSeqRef.current });
        requestAnimationFrame(() => setWindowVisible(true));
        return;
      }

      if (incoming.fadeOutOnly) {
        setWindowVisible(false);
        return;
      }

      const layout = initialIsLowerThird
        ? "lowerThird"
        : incoming.presentationLayout || incoming.settings?.presentationLayout || "fullscreen";
      document.documentElement.style.background = layout === "lowerThird" ? "transparent" : "#000000";
      document.body.style.background = layout === "lowerThird" ? "transparent" : "#000000";

      clearPending();

      const isFirst = !hasShownFirstPayloadRef.current;
      hasShownFirstPayloadRef.current = true;
      setWindowVisible(true);

      const rawType = incoming.transitionType ?? incoming.settings?.transitionType ?? null;
      const enableFlag =
        incoming.enableTransition === true || incoming.settings?.enableTransition === true;
      const resolvedType =
        rawType && SUPPORTED_TRANSITIONS.has(rawType)
          ? rawType
          : rawType === "none"
            ? "none"
            : enableFlag
              ? "fade"
              : "none";

      const rawDuration = incoming.transitionDuration ?? incoming.settings?.transitionDuration;
      const resolvedDuration =
        Number.isFinite(Number(rawDuration)) && Number(rawDuration) >= 0
          ? Math.max(0, Math.min(3000, Number(rawDuration)))
          : rawType
            ? 350
            : 180;

      const prev = currentPayloadRef.current;
      const prevKey = slideSeqRef.current;
      const canAnimate =
        !isFirst &&
        prev &&
        !prev.isBlank &&
        !incoming.isBlank &&
        incoming.type !== "file" &&
        prev.type !== "file" &&
        resolvedType !== "none" &&
        resolvedDuration > 0 &&
        enableFlag;

      slideSeqRef.current += 1;
      const nextKey = slideSeqRef.current;
      currentPayloadRef.current = incoming;

      if (!canAnimate) {
        setExiting(null);
        setActiveTransition({ type: "none", duration: 0 });
        setCurrent({ data: incoming, key: nextKey });
        return;
      }

      setExiting({ data: prev, key: prevKey });
      setActiveTransition({ type: resolvedType, duration: resolvedDuration });
      setCurrent({ data: incoming, key: nextKey });

      transitionTimerRef.current = setTimeout(() => {
        setExiting(null);
        setActiveTransition({ type: "none", duration: 0 });
        transitionTimerRef.current = null;
      }, resolvedDuration + 60);
    };

    let cleanupVerse = null;
    let cleanupVideo = null;
    let pollTimer = null;

    const attach = () => {
      if (window.presentationAPI?.onVerse) {
        cleanupVerse = window.presentationAPI.onVerse(handlePayload);
        if (enableVideoCommands && window.presentationAPI?.onVideoCommand) {
          cleanupVideo = window.presentationAPI.onVideoCommand((cmd) => {
            mediaRef.current?.handleCommand?.(cmd);
          });
        }
      } else {
        pollTimer = setTimeout(attach, 50);
      }
    };

    const onMessage = (event) => {
      if (event.data && event.data.type === "SHOW_VERSE") {
        handlePayload(event.data.payload);
      }
    };
    window.addEventListener("message", onMessage);

    const onKeyDown = (e) => {
      if (!window.presentationAPI) return;
      const isVid = mediaRef.current?.isVideoActive?.();

      if (e.key === "Escape") {
        setWindowVisible(false);
        setTimeout(() => window.presentationAPI?.close?.(), 150);
        return;
      }

      // When a video is displayed, Space toggles play/pause & ArrowLeft/Right seek ±5s preserving mute!
      if (isVid) {
        if (e.key === " " || e.code === "Space") {
          e.preventDefault();
          e.stopPropagation();
          mediaRef.current.togglePlay?.();
          return;
        }
        if (e.key === "ArrowRight") {
          e.preventDefault();
          e.stopPropagation();
          mediaRef.current.seekBy?.(5);
          return;
        }
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          e.stopPropagation();
          mediaRef.current.seekBy?.(-5);
          return;
        }
      }

      if (e.key === "ArrowRight" || (verticalArrowKeys && e.key === "ArrowDown")) {
        window.presentationAPI?.nextVerse?.();
      } else if (e.key === "ArrowLeft" || (verticalArrowKeys && e.key === "ArrowUp")) {
        window.presentationAPI?.previousVerse?.();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);

    attach();

    return () => {
      if (pollTimer) clearTimeout(pollTimer);
      clearPending();
      cleanupVerse?.();
      cleanupVideo?.();
      window.removeEventListener("message", onMessage);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [enableVideoCommands, verticalArrowKeys]);

  const payload = current.data;
  const layout = initialIsLowerThird
    ? "lowerThird"
    : payload?.presentationLayout || payload?.settings?.presentationLayout || "fullscreen";
  const isLowerThird = layout === "lowerThird";
  const isBlank = !payload || payload.isBlank === true;
  const showExit =
    Boolean(payload?.showExitControl ?? initialIsPrimary) &&
    (layout === "fullscreen" || isBlank) &&
    !isLowerThird;

  const isAnimating = Boolean(exiting) && activeTransition.type !== "none" && activeTransition.duration > 0;
  const easing = activeTransition.type === "spin"
    ? "cubic-bezier(0.34, 1.2, 0.64, 1)"
    : "cubic-bezier(0.22, 1, 0.36, 1)";
  const durMs = activeTransition.duration;

  // Avoid GPU offscreen filter/willChange layers on transparent Windows overlay windows (prevents DWM blank-out)
  const useSafeLtFade = isLowerThird && isAnimating;
  const ltAnimType = useSafeLtFade && activeTransition.type === "blur" ? "fade" : activeTransition.type;

  const enteringStyle = {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    zIndex: 2,
    animation: isAnimating ? `ss-enter-${ltAnimType} ${durMs}ms ${easing} both` : "none",
    willChange: isAnimating && !isLowerThird ? "opacity, transform, filter" : "auto",
  };

  const exitingStyle = {
    position: "absolute",
    inset: 0,
    width: "100%",
    height: "100%",
    zIndex: 1,
    pointerEvents: "none",
    animation: isAnimating ? `ss-exit-${ltAnimType} ${durMs}ms ${easing} both` : "none",
    willChange: isAnimating && !isLowerThird ? "opacity, transform, filter" : "auto",
  };

  return (
    <div
      style={{
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        background: isLowerThird ? "transparent" : "#000000",
        opacity: windowVisible ? 1 : 0,
        transition: windowVisible ? "opacity 0.18s ease-out" : "opacity 0.15s ease-in",
        position: "relative",
      }}
    >
      <style>{TRANSITION_KEYFRAMES_CSS}</style>

      {showExit && (
        <button
          id="presentationExit"
          type="button"
          aria-label="Exit presentation"
          title="Exit presentation"
          onClick={() => {
            setWindowVisible(false);
            setTimeout(() => window.presentationAPI?.close?.(), 150);
          }}
          style={{
            position: "fixed",
            top: "18px",
            left: "18px",
            zIndex: 2000,
            width: "44px",
            height: "44px",
            border: "1.5px solid rgba(255, 255, 255, 0.45)",
            borderRadius: "50%",
            background: "rgba(0, 0, 0, 0.35)",
            color: "rgba(255, 255, 255, 0.9)",
            font: "28px/1 Arial, sans-serif",
            cursor: "pointer",
            opacity: 0.35,
            outline: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            transition: "opacity 160ms ease, background 160ms ease, transform 160ms ease",
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = "0.95";
            e.currentTarget.style.background = "rgba(220, 38, 38, 0.85)";
            e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.9)";
            e.currentTarget.style.transform = "scale(1.05)";
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = "0.35";
            e.currentTarget.style.background = "rgba(0, 0, 0, 0.35)";
            e.currentTarget.style.borderColor = "rgba(255, 255, 255, 0.45)";
            e.currentTarget.style.transform = "scale(1)";
          }}
        >
          ×
        </button>
      )}

      <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
        {exiting && (
          <div key={`exit-${exiting.key}`} style={exitingStyle}>
            <SlideRenderer
              data={exiting.data}
              mode="present"
              isSecondaryDisplay={Boolean(exiting.data?.isSecondaryDisplay)}
            />
          </div>
        )}
        <div key={`cur-${current.key}`} style={enteringStyle}>
          <SlideRenderer
            ref={mediaRef}
            data={payload || { isBlank: true }}
            mode="present"
            isSecondaryDisplay={Boolean(payload?.isSecondaryDisplay)}
          />
        </div>
      </div>
    </div>
  );
}
