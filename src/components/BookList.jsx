import React, { useEffect } from "react";

export default function BookList({ booksList = [], selectedBook, setSelectedBook, bookScrollRef, theme }) {
  
  // Auto-scroll to selected book
  useEffect(() => {
    if (bookScrollRef.current) {
      const selectedEl = bookScrollRef.current.querySelector(".book-item.selected");
      if (selectedEl) {
        const container = bookScrollRef.current;
        const offset = selectedEl.offsetTop;
        const height = selectedEl.clientHeight;
        const containerHeight = container.clientHeight;
        container.scrollTop = offset - (containerHeight / 2) + (height / 2);
      }
    }
  }, [selectedBook]);

  return (
    <div style={{ width: "50%", display: "flex", flexDirection: "column", minWidth: 0 }}>
      <h3 style={{ marginBottom: "10px", opacity: 0.8, fontSize: "1.1rem" }}>Books</h3>
      <div style={{ flex: 1, minHeight: 0, border: "1px solid #aaa", borderRadius: "6px", overflow: "hidden", display: "flex", flexDirection: "column" }}>
        
        <div ref={bookScrollRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", position: "relative", background: theme === "dark" ? "#0f0e0eff" : "#eee" }}>
          {booksList.map((book, idx) => {
            const isSelected = book === selectedBook;
            const isTabStop = isSelected || (!booksList.includes(selectedBook) && idx === 0);
            return (
              <div
                className={`book-item ${isSelected ? "selected" : ""}`}
                key={book}
                tabIndex={isTabStop ? 0 : -1}
                role="button"
                aria-pressed={isSelected}
                onClick={() => {
                  setSelectedBook(book);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSelectedBook(book);
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    e.stopPropagation();
                    const nextIdx = Math.min(booksList.length - 1, idx + 1);
                    setSelectedBook(booksList[nextIdx]);
                    e.currentTarget.nextElementSibling?.focus();
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    e.stopPropagation();
                    const prevIdx = Math.max(0, idx - 1);
                    setSelectedBook(booksList[prevIdx]);
                    e.currentTarget.previousElementSibling?.focus();
                  }
                }}
                style={{
                  padding: "4px",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  background: isSelected ? (theme === "dark" ? "#3acc9298" : "#c0d5ffff") : "transparent",
                }}
              >
                {book}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
//This is the book list. The arrow key works here. The output is blank only in VerseList.jsx. check why the arrow buttons doesn't work in verselist.jsx