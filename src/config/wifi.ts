/**
 * Single source of truth for CafeQ guest WiFi credentials.
 * Uses literal `import.meta.env.KEY` accesses so Vite statically inlines them at build time.
 */

const procEnv: Record<string, string | undefined> =
  typeof process !== "undefined" && process?.env ? process.env : {};

const clean = (value: string | undefined): string => (typeof value === "string" ? value.trim() : "");

export const CAFE_WIFI = {
  ssid: clean(import.meta.env?.WIFI_SSID) || clean(procEnv.WIFI_SSID) || "CafeQ28",
  password: clean(import.meta.env?.WIFI_PASSWORD) || clean(procEnv.WIFI_PASSWORD) || "WCL.@2028",
} as const;
