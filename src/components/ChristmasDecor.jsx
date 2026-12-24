import React from "react";

export function SantaHat({ size = 28, style = {} }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 52"
      fill="none"
      aria-hidden="true"
      style={{
        pointerEvents: "none",
        filter: "drop-shadow(0 2px 3px rgba(0,0,0,0.4))",
        ...style,
      }}
    >
      {/* Red cap */}
      <path
        d="M10 40 C12 16, 32 5, 50 13 C54 15, 56 22, 51 26 C44 24, 40 28, 42 40 Z"
        fill="#d62828"
      />
      <path
        d="M17 36 C19 21, 32 11, 47 15"
        stroke="#f04a4a"
        strokeWidth="3"
        strokeLinecap="round"
        opacity="0.65"
      />
      {/* White pom-pom */}
      <circle cx="53" cy="22" r="6.5" fill="#ffffff" stroke="#e2e8f0" strokeWidth="1" />
      {/* White fur brim sitting flush at bottom */}
      <rect
        x="6"
        y="37"
        width="40"
        height="13"
        rx="6.5"
        fill="#ffffff"
        stroke="#e2e8f0"
        strokeWidth="1.2"
      />
    </svg>
  );
}

export function SnowBorder({ theme = "dark", height = 10, style = {} }) {
  const fill = theme === "dark" ? "#f8fafc" : "#e3f0ff";
  const stroke = theme === "dark" ? "rgba(255,255,255,0.72)" : "rgba(110,165,220,0.75)";
  return (
    <svg
      viewBox="0 0 220 18"
      preserveAspectRatio="none"
      aria-hidden="true"
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        width: "100%",
        height: `${height}px`,
        pointerEvents: "none",
        display: "block",
        ...style,
      }}
    >
      {/* Natural tapered snow drift: slopes gently down to 0 at both left & right edges */}
      <path
        d="M0,18 C6,18 10,11 19,8 C32,4 44,10 60,5 C76,1 92,9 112,4 C132,0 150,9 168,5 C182,2 194,7 204,11 C211,14 215,18 220,18 Z"
        fill={fill}
        stroke={stroke}
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const FLAKES = Array.from({ length: 24 }, (_, i) => ({
  id: i,
  left: ((i * 37 + 11) % 98) + 1,
  size: 6 + (i % 4) * 2.5,
  duration: 7 + (i % 6) * 1.8,
  delay: -((i * 1.3) % 10),
  opacity: 0.28 + (i % 4) * 0.14,
}));

export function ChristmasSnowfall({ theme = "dark" }) {
  const color = theme === "dark" ? "#ffffff" : "#8ec5fc";
  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        pointerEvents: "none",
        zIndex: 9998,
        overflow: "hidden",
      }}
    >
      {FLAKES.map((f) => (
        <span
          key={f.id}
          className="christmas-flake"
          style={{
            left: `${f.left}%`,
            fontSize: `${f.size}px`,
            color,
            opacity: f.opacity,
            animationDuration: `${f.duration}s`,
            animationDelay: `${f.delay}s`,
          }}
        >
          ❄
        </span>
      ))}
    </div>
  );
}
