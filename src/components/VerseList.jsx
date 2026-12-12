// VerseList.jsx
import React, { useEffect } from "react";

export default function VerseList({ count = 0, selectedVerse, setSelectedVerse, verseScrollRef, theme, selectedBook, selectedChapter, sendToPresentation, settings, resetFontOffsets, zeroedSettings }) {
  
  // Auto-scroll to selected verse
  useEffect(() => {
    if (verseScrollRef.current) {
      const selectedEl = verseScrollRef.current.querySelector(".verse-item.selected");
      if (selectedEl) {
        // use manual scrollTop to avoid scrolling the whole page and ensure precise centering
        const container = verseScrollRef.current;
        const offset = selectedEl.offsetTop;
        const height = selectedEl.clientHeight; 
        const containerHeight = container.clientHeight;
        
        // Center the item: ScrollTop = ItemTop - (ContainerHeight/2) + (ItemHeight/2)
        container.scrollTop = offset - (containerHeight / 2) + (height / 2);
      }
    }
  }, [selectedVerse]);

  return (
    <div style={{ width: "25%", display: "flex", flexDirection: "column", minWidth: 0 }}>
      <h3 style={{ marginBottom: "10px", opacity: 0.8, fontSize: "1.1rem" }}>Verse</h3>
      <div style={{ flex: 1, minHeight: 0, border: "1px solid #aaa", borderRadius: "6px", overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div ref={verseScrollRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", position: "relative", background: theme === "dark" ? "#0f0e0eff" : "#eee" }}>
          {Array.from({ length: count }, (_, i) => i + 1).map((v, idx) => {
            const isSelected = Number(v) === Number(selectedVerse);
            const isTabStop = isSelected || ((Number(selectedVerse) < 1 || Number(selectedVerse) > count) && idx === 0);
            const selectAndPresent = (targetV) => {
              setSelectedVerse(targetV);
              resetFontOffsets?.();
              sendToPresentation({
                selectedBook,
                selectedChapter,
                selectedVerse: targetV,
                settings: zeroedSettings ? zeroedSettings(settings) : settings,
              });
            };
            return (
              <div
                key={v}
                tabIndex={isTabStop ? 0 : -1}
                role="button"
                aria-pressed={isSelected}
                className={`verse-item ${isSelected ? "selected" : ""}`}
                onClick={() => selectAndPresent(v)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    selectAndPresent(v);
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    e.stopPropagation();
                    const nextV = Math.min(count, v + 1);
                    setSelectedVerse(nextV);
                    e.currentTarget.nextElementSibling?.focus();
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    e.stopPropagation();
                    const prevV = Math.max(1, v - 1);
                    setSelectedVerse(prevV);
                    e.currentTarget.previousElementSibling?.focus();
                  }
                }}
                style={{
                  padding: 4,
                  cursor: "pointer",
                  borderRadius: 4,
                  background: isSelected
                    ? (theme === "dark" ? "rgba(0, 255, 153, 0.25)" : "rgba(0, 51, 153, 0.18)")
                    : "transparent",
                  color: isSelected
                    ? (theme === "dark" ? "#00ff99" : "#003399")
                    : (theme === "dark" ? "#ffffff" : "#000000"),
                  fontWeight: isSelected ? "700" : "400",
                  transition: "background 0.2s ease, color 0.2s ease",
                }}
              >
                {v}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
//When the arrow buttons is added, the output is blank. why is the output blank so?