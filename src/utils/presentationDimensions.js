/**
 * Presentation logical canvas dimensions presets, validation, and formatting.
 *
 * Logical dimensions are authoritative and independent of the operator's
 * laptop monitor or projector resolution. Scaling uses CONTAIN so the entire
 * canvas stays visible without cropping or distortion.
 */

export const DIMENSION_LIMITS = {
  minWidth: 320,
  minHeight: 240,
  maxWidth: 2560,
  maxHeight: 1600,
};

export const PRESENTATION_DIMENSION_PRESETS = [
  {
    id: "16:9",
    label: "16:9 — 1920 × 1080",
    shortLabel: "16:9",
    width: 1920,
    height: 1080,
  },
  {
    id: "4:3",
    label: "4:3 — 1024 × 768",
    shortLabel: "4:3",
    width: 1024,
    height: 768,
  },
  {
    id: "21:9",
    label: "21:9 — 2560 × 1080",
    shortLabel: "21:9",
    width: 2560,
    height: 1080,
  },
  {
    id: "custom",
    label: "Custom dimensions",
    shortLabel: "Custom",
    width: null,
    height: null,
  },
];

export const DEFAULT_PRESENTATION_DIMENSIONS = {
  preset: "16:9",
  width: 1920,
  height: 1080,
};

function gcd(a, b) {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

/**
 * Validates custom pixel dimensions.
 * Returns { valid, width, height, errors: { width?, height?, general? } }.
 */
export function validateDimensions(rawWidth, rawHeight) {
  const errors = {};
  const wNum = Number(rawWidth);
  const hNum = Number(rawHeight);

  if (rawWidth === "" || rawWidth === null || rawWidth === undefined || !Number.isFinite(wNum)) {
    errors.width = "Enter a valid width in pixels.";
  } else if (!Number.isInteger(wNum)) {
    errors.width = "Width must be a whole number.";
  } else if (wNum <= 0) {
    errors.width = "Width must be greater than 0.";
  } else if (wNum < DIMENSION_LIMITS.minWidth || wNum > DIMENSION_LIMITS.maxWidth) {
    errors.width = `Width must be between ${DIMENSION_LIMITS.minWidth} and ${DIMENSION_LIMITS.maxWidth} px.`;
  }

  if (rawHeight === "" || rawHeight === null || rawHeight === undefined || !Number.isFinite(hNum)) {
    errors.height = "Enter a valid height in pixels.";
  } else if (!Number.isInteger(hNum)) {
    errors.height = "Height must be a whole number.";
  } else if (hNum <= 0) {
    errors.height = "Height must be greater than 0.";
  } else if (hNum < DIMENSION_LIMITS.minHeight || hNum > DIMENSION_LIMITS.maxHeight) {
    errors.height = `Height must be between ${DIMENSION_LIMITS.minHeight} and ${DIMENSION_LIMITS.maxHeight} px.`;
  }

  const valid = Object.keys(errors).length === 0;
  return {
    valid,
    width: valid ? wNum : null,
    height: valid ? hNum : null,
    errors,
  };
}

/**
 * Formats an aspect ratio from logical width/height (e.g. "16:9 (1.78:1)").
 */
export function formatAspectRatio(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return "Invalid";
  }
  const divisor = gcd(w, h);
  const rw = Math.round(w / divisor);
  const rh = Math.round(h / divisor);
  const decimal = (w / h).toFixed(2);
  // Show exact 21:9 label for 2560x1080 (exact GCD is 64:27)
  if (w === 2560 && h === 1080) {
    return `21:9 (${decimal}:1)`;
  }
  if (rw > 40 || rh > 40) {
    return `${decimal}:1`;
  }
  return `${rw}:${rh} (${decimal}:1)`;
}

/**
 * Short ratio string suitable for legacy presentationAspectRatio field.
 */
export function getShortAspectRatio(width, height) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    return "16:9";
  }
  if (w === 2560 && h === 1080) return "21:9";
  const divisor = gcd(w, h);
  const rw = Math.round(w / divisor);
  const rh = Math.round(h / divisor);
  if (rw > 40 || rh > 40) return `${(w / h).toFixed(2)}:1`;
  return `${rw}:${rh}`;
}

/**
 * Resolves authoritative logical canvas dimensions from settings or payload.
 * Always falls back safely to 1920x1080 (16:9) for legacy/missing values.
 */
export function resolvePresentationDimensions(source = {}) {
  const dims = source?.presentationDimensions || source?.settings?.presentationDimensions;
  if (dims && typeof dims === "object") {
    const presetObj = PRESENTATION_DIMENSION_PRESETS.find(
      (p) => p.id === dims.preset && p.id !== "custom"
    );
    if (presetObj) {
      return {
        preset: presetObj.id,
        width: presetObj.width,
        height: presetObj.height,
      };
    }
    const check = validateDimensions(dims.width, dims.height);
    if (check.valid) {
      return {
        preset: dims.preset === "custom" ? "custom" : matchPresetId(check.width, check.height),
        width: check.width,
        height: check.height,
      };
    }
  }

  // Fallback to legacy presentationAspectRatio string if present
  const legacyRatio = source?.presentationAspectRatio || source?.settings?.presentationAspectRatio;
  if (legacyRatio) {
    const matched = PRESENTATION_DIMENSION_PRESETS.find((p) => p.id === legacyRatio && p.width);
    if (matched) {
      return {
        preset: matched.id,
        width: matched.width,
        height: matched.height,
      };
    }
  }

  return { ...DEFAULT_PRESENTATION_DIMENSIONS };
}

export function matchPresetId(width, height) {
  const matched = PRESENTATION_DIMENSION_PRESETS.find(
    (p) => p.id !== "custom" && p.width === Number(width) && p.height === Number(height)
  );
  return matched ? matched.id : "custom";
}

/**
 * Calculates CONTAIN scale factor so the full canvas fits inside viewport without cropping.
 */
export function calculateContainScale(viewportWidth, viewportHeight, canvasWidth, canvasHeight) {
  if (
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    !Number.isFinite(canvasWidth) ||
    !Number.isFinite(canvasHeight) ||
    canvasWidth <= 0 ||
    canvasHeight <= 0
  ) {
    return 1;
  }
  return Math.min(viewportWidth / canvasWidth, viewportHeight / canvasHeight);
}
