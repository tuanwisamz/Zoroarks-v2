import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

// Only the app's own address is allowed, so the browser itself blocks any
// request that would send data elsewhere.
const contentSecurityPolicy = [
  "default-src 'self'",
  // Next.js writes small inline scripts. Development mode also needs eval.
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws://127.0.0.1:* ws://localhost:*" : ""}`,
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The app is served on this computer, so packing files smaller only wastes time.
  compress: false,
  // Keep Next.js from guessing a parent folder as the project root.
  turbopack: { root: import.meta.dirname },
  // The app is opened at 127.0.0.1, so allow it in development mode.
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  // Do not add output: "export". It ignores these headers.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
          { key: "Content-Security-Policy", value: contentSecurityPolicy },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
