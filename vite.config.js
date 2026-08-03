import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        // Public landing page (the AI coach)
        main: resolve(__dirname, "index.html"),
        // Private client manager
        clients: resolve(__dirname, "clients.html"),
      },
    },
  },
});
