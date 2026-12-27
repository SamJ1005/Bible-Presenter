import React, { useRef, useState, useLayoutEffect, useEffect } from "react";
import { calculateContainScale } from "../../utils/presentationDimensions";

/**
 * Proportional CONTAIN viewport wrapper.
 *
 * Measures the available outer container synchronously in useLayoutEffect
 * (and seeds present-mode size from window dimensions) so slides NEVER flash
 * small in the middle during transitions.
 */
const SlideViewport = ({
  canvasWidth = 1920,
  canvasHeight = 1080,
  transparent = false,
  backgroundColor = "#000000",
  isPresentMode = false,
  style = {},
  className = "",
  onScaleChange,
  children,
}) => {
  const viewportRef = useRef(null);
  const [size, setSize] = useState(() => {
    if (isPresentMode && typeof window !== "undefined") {
      return { width: window.innerWidth, height: window.innerHeight };
    }
    return { width: 0, height: 0 };
  });

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (w > 0 && h > 0) {
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const fallbackW = isPresentMode && typeof window !== "undefined" ? window.innerWidth : 0;
  const fallbackH = isPresentMode && typeof window !== "undefined" ? window.innerHeight : 0;
  const effW = size.width > 0 ? size.width : fallbackW;
  const effH = size.height > 0 ? size.height : fallbackH;

  const scale =
    effW > 0 && effH > 0
      ? calculateContainScale(effW, effH, canvasWidth, canvasHeight)
      : 0.25;

  useEffect(() => {
    if (onScaleChange && effW > 0 && effH > 0) {
      onScaleChange(scale);
    }
  }, [scale, effW, effH, onScaleChange]);

  const scaledW = canvasWidth * scale;
  const scaledH = canvasHeight * scale;

  return (
    <div
      ref={viewportRef}
      className={`bp-slide-viewport ${className}`}
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        overflow: "hidden",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: transparent ? "transparent" : backgroundColor,
        ...style,
      }}
    >
      <div
        style={{
          position: "relative",
          width: `${scaledW}px`,
          height: `${scaledH}px`,
          flexShrink: 0,
        }}
      >
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: `${canvasWidth}px`,
            height: `${canvasHeight}px`,
            transform: `scale(${scale})`,
            transformOrigin: "top left",
          }}
        >
          {typeof children === "function" ? children({ scale }) : children}
        </div>
      </div>
    </div>
  );
};

export default SlideViewport;
