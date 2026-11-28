import { defineConfig } from "vite";
import preact from "@preact/preset-vite";
import { NOW_PLAYING_SOURCES } from "./worker/sources";

// In dev, Vite stands in for the Worker: /api/np/<key> is proxied to the same upstream.
const proxy = Object.fromEntries(
  Object.entries(NOW_PLAYING_SOURCES).map(([key, target]) => {
    const u = new URL(target);
    return [
      `/api/np/${key}`,
      { target: u.origin, changeOrigin: true, rewrite: () => u.pathname },
    ];
  }),
);

export default defineConfig({
  plugins: [preact()],
  server: { port: 5190, proxy },
});
