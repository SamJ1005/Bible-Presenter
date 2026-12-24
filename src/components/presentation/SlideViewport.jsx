import React, { useRef, useState, useEffect } from "react";
import { calculateContainScale } from "../../utils/presentationDimensions";

/**
 * Proportional CONTAIN viewport wrapper.
 *
 * Measures the available outer container and centers the fixed logical canvas
 * (canvasWidth × canvasHeight) using:
 *   scale = min(viewportWidth / canvasWidth, viewportHeight / canvasHeight)
 *
 * Never stretches, distortion-scales, or crops the slide canvas.
 */
const SlideViewport = ({
  canvasWidth = 1920,
  canvasHeight = 1080,
  transparent = false,
  backgroundColor = "#000000",
  style = {},
  className = "",
  onScaleChange,
  children,
}) => {
  const viewportRef = useRef(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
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

  const scale =
    size.width > 0 && size.height > 0
      ? calculateContainScale(size.width, size.height, canvasWidth, canvasHeight)
      : 0.25;

  useEffect(() => {
    if (onScaleChange && size.width > 0 && size.height > 0) {
      onScaleChange(scale);
    }
  }, [scale, size.width, size.height, onScaleChange]);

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
