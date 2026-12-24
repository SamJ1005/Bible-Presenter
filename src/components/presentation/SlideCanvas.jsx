import React from "react";

/**
 * Authoritative logical presentation canvas container (e.g. 1920×1080, 1024×768, custom).
 * All slide layout, typography, positioning, and watermark coordinates are relative to this box.
 */
const SlideCanvas = ({ width, height, transparent = false, children, className = "", style = {} }) => {
  return (
    <div
      className={`bp-slide-canvas ${className}`}
      data-canvas-width={width}
      data-canvas-height={height}
      style={{
        position: "relative",
        width: `${width}px`,
        height: `${height}px`,
        overflow: "hidden",
        boxSizing: "border-box",
        backgroundColor: transparent ? "transparent" : "#000000",
        fontFamily: "Arial, sans-serif",
        ...style,
      }}
    >
      {children}
    </div>
  );
};

export default SlideCanvas;
