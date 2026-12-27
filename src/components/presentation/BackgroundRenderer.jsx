import React from "react";
import { getSafeBgUrl } from "./slideDefaults";

/**
 * Shared background renderer for both preview and live presentation output.
 * Handles fullscreen solid/white/black/custom/image and lower-third image/color/transparent.
 */
const BackgroundRenderer = ({ data = {}, layout = "fullscreen" }) => {
  const settings = data.settings || data;
  const bgType = data.presentationBgType ?? settings.presentationBgType ?? "black";
  const bgImage = data.presentationBgImage ?? settings.presentationBgImage ?? "";
  const bgColor = data.presentationBgColor ?? settings.presentationBgColor ?? settings.presentationSolidColor ?? "#000000";

  if (layout === "lowerThird") {
    const ltTemplate = data.lowerThirdTemplate || settings.lowerThirdTemplate || (data.type === "custom" ? "song" : "full");
    // Templates "song" (2-line streaming bar) and "verse" (framed card) draw their own floating BG
    if (ltTemplate === "song" || ltTemplate === "verse") {
      return null;
    }
    const ltBgType =
      data.lowerThirdBgType ??
      settings.lowerThirdBgType ??
      (data.lowerThirdBgImage || settings.lowerThirdBgImage ? "image" : "transparent");
    const ltBgImage = data.lowerThirdBgImage ?? settings.lowerThirdBgImage ?? "";
    const ltBgColor = data.lowerThirdBgColor ?? settings.lowerThirdBgColor ?? "#000000";
    const rawOpacity = data.lowerThirdBgOpacity ?? settings.lowerThirdBgOpacity;
    const ltOpacity = Math.max(0, Math.min(1, Number.isFinite(Number(rawOpacity)) ? Number(rawOpacity) : 1));

    const style = {
      position: "absolute",
      left: 0,
      bottom: 0,
      width: "100%",
      height: "20%",
      zIndex: 0,
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
      backgroundSize: "100% 100%",
      pointerEvents: "none",
      transition: "background-image 0.5s ease, background-color 0.5s ease, opacity 0.2s ease",
    };

    if (ltBgType === "image" && ltBgImage) {
      style.backgroundImage = getSafeBgUrl(ltBgImage);
      style.backgroundColor = "transparent";
      style.opacity = ltOpacity;
    } else if (ltBgType === "color") {
      style.backgroundImage = "none";
      style.backgroundColor = ltBgColor;
      style.opacity = ltOpacity;
    } else {
      style.backgroundImage = "none";
      style.backgroundColor = "transparent";
      style.opacity = 1;
    }

    return <div className="bp-bg-layer" style={style} />;
  }

  const rawFsOpacity = data.presentationBgOpacity ?? settings.presentationBgOpacity;
  const fsOpacity = Math.max(0, Math.min(1, Number.isFinite(Number(rawFsOpacity)) ? Number(rawFsOpacity) : 1));
  const bgFit = data.presentationBgFit ?? settings.presentationBgFit ?? "fill";
  const resolvedBgSize = bgFit === "cover" ? "cover" : bgFit === "contain" ? "contain" : "100% 100%";

  const style = {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
    zIndex: 0,
    backgroundSize: resolvedBgSize,
    backgroundPosition: "center",
    backgroundRepeat: "no-repeat",
    backgroundColor: "#000000",
    opacity: fsOpacity,
    pointerEvents: "none",
    transition: "background-image 0.35s ease, background-color 0.35s ease, opacity 0.2s ease",
  };

  if (bgType === "image" && bgImage) {
    style.backgroundImage = getSafeBgUrl(bgImage);
    style.backgroundColor = "transparent";
  } else if (bgType === "white") {
    style.backgroundImage = "none";
    style.backgroundColor = "#ffffff";
  } else if (bgType === "custom" && bgColor) {
    style.backgroundImage = "none";
    style.backgroundColor = bgColor;
  } else {
    style.backgroundImage = "none";
    style.backgroundColor = "#000000";
  }

  return <div className="bp-bg-layer" style={style} />;
};

export default BackgroundRenderer;
