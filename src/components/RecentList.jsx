import React from "react";

export default function RecentList({ recent = [], onSelect, recentScrollRef, theme }) {
  return (
    <div style={{ width: "100%", display: "flex", flexDirection: "column" }}>
      <h3 style={{ marginTop: "0px", marginBottom: "6px", fontSize: "17px", fontWeight: 700, opacity: 0.92 }}>
        Recent
      </h3>

      <div
        style={{
          height: "175px",
          border: `1px solid ${theme === "dark" ? "#444" : "#aaa"}`,
          borderRadius: "6px",
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div
          ref={recentScrollRef}
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "5px 6px",
            background: theme === "dark" ? "#0f0e0eff" : "#eee",
          }}
        >
          {recent.length === 0 && (
            <div style={{ padding: "6px", fontSize: "14px", fontStyle: "italic", opacity: 0.7 }}>
              No recent verses
            </div>
          )}
          {recent.map((ref, i) => (
            <div
              key={i}
              className="recent-item"
              tabIndex={i === 0 ? 0 : -1}
              role="button"
              onClick={() => onSelect(ref)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(ref);
                } else if (e.key === "ArrowDown") {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.nextElementSibling?.focus();
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  e.stopPropagation();
                  e.currentTarget.previousElementSibling?.focus();
                }
              }}
              style={{
                padding: "5px 6px",
                marginBottom: "2px",
                cursor: "pointer",
                fontSize: "14px",
                borderBottom: "none",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
                borderRadius: "4px",
              }}
            >
              {ref}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
