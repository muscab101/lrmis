import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import path from "node:path";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const isDev = process.env.NODE_ENV !== "production";

// Strict CSP. Next.js needs 'unsafe-inline' for its inline bootstrap scripts unless nonces
// are wired through middleware (planned with Sentry in Phase 12).
// Map tile hosts: base maps (OSM fallback, Esri imagery, optional MapTiler) and label glyphs.
const MAP_HOSTS = [
  "https://tile.openstreetmap.org",
  "https://server.arcgisonline.com",
  "https://api.maptiler.com",
  "https://demotiles.maplibre.org",
].join(" ");
// Google's satellite map under ours (Maps JavaScript API, with a key limited to our website addresses).
const GOOGLE_MAPS = "https://maps.googleapis.com https://maps.gstatic.com https://*.googleapis.com https://*.gstatic.com";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} ${GOOGLE_MAPS}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  `img-src 'self' data: blob: ${supabaseUrl} ${MAP_HOSTS} ${GOOGLE_MAPS}`,
  "font-src 'self' data: https://fonts.gstatic.com",
  // Videos in staff chat play from private storage.
  `media-src 'self' blob: ${supabaseUrl}`,
  `connect-src 'self' ${supabaseUrl} ${supabaseUrl.replace(/^http/, "ws")} ${MAP_HOSTS} ${GOOGLE_MAPS}`,
  // MapLibre renders in a web worker created from a blob.
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  // Development allows same-site frames so pages can be checked at several widths at once.
  isDev ? "frame-ancestors 'self'" : "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");
// Invoice and receipt sheets are shown inside the app's own "Choose a printer" box (a preview of what is printed):
// only this website may frame them.
const cspSameSiteFrame = csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'");

const nextConfig: NextConfig = {
  // The monorepo root (frontend/): there is a stray lockfile higher up, so Next.js is told where the project is.
  // On Vercel the root must be the Git repository's root (one level above frontend/), or Vercel packages the
  // server from the wrong folder ("Cannot find module next/dist/compiled/next-server/...").
  outputFileTracingRoot: path.join(__dirname, process.env.VERCEL ? "../../.." : "../.."),
  // A separate build folder lets `next build` run while the dev server uses .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  poweredByHeader: false,
  transpilePackages: ["@dhulka/ui", "@dhulka/core"],
  // Report files (PDF/Excel) are built on the server with these; load them from node_modules as-is.
  serverExternalPackages: ["exceljs", "jspdf", "jspdf-autotable"],
  experimental: {
    authInterrupts: true,
    // Document uploads go through server actions (10 MB files + form overhead).
    serverActions: { bodySizeLimit: "11mb" },
  },
  // Browsers ask for /favicon.ico on every page: give them the app's icon.
  async rewrites() {
    return [{ source: "/favicon.ico", destination: "/icon.png" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: isDev ? "SAMEORIGIN" : "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), geolocation=(self), microphone=()" },
        ],
      },
      ...["/:locale/invoices/:id/print", "/:locale/payments/:id/receipt"].map((source) => ({
        source,
        headers: [
          { key: "Content-Security-Policy", value: cspSameSiteFrame },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
        ],
      })),
    ];
  },
};

export default withNextIntl(nextConfig);
