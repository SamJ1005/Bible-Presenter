import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    watch: {
      ignored: ["**/release/**", "**/dist/**", "**/out/**", "**/*.log"],
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: "./index.html",
        presentationBible: "./presentation-bible.html",
        presentationPrelist: "./presentation-prelist.html",
      },
    },
  },
});
