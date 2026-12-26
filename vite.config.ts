import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { TanStackRouterVite } from "@tanstack/router-plugin/vite";

export default defineConfig({
  plugins: [
    TanStackRouterVite({
      routesDirectory: "./src/routes",
      generatedRouteTree: "./src/routeTree.gen.ts",
      quoteStyle: "double",
    }),
    react(),
    tailwindcss(),
    tsconfigPaths(),
  ],
  // Browsers have no `process`: code reading process.env?.[...] must get undefined, not crash the page.
  // An empty object, so no server environment value can reach the bundle.
  define: { "process.env": {} },
  // VITE_* plus public UPI, post-order WiFi, WhatsApp, and QR base URL values reach the browser
  envPrefix: ["VITE_", "CAFE_UPI_ID", "CAFE_UPI_NAME", "CAFE_PAYEE_NAME", "WIFI_SSID", "WIFI_PASSWORD", "CAFE_WHATSAPP_NUMBER", "APP_BASE_URL"],
  server: {
    port: 3000,
    host: true,
  },
  build: {
    rollupOptions: {
      // nodemailer is a Node.js-only package (uses node:stream, node:crypto, etc.)
      // It must never be bundled into the browser build.
      // The email.provider.ts already guards with `typeof window === "undefined"`
      // before dynamically importing it, so this is safe.
      external: ["nodemailer"],
    },
  },
});
