import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  compress: true,

  // ── Production security + SEO headers ────────────────────────────────────
  async headers() {
    return [
      {
        // Apply to all routes
        source: "/(.*)",
        headers: [
          // Security
          { key: "X-Content-Type-Options",       value: "nosniff" },
          { key: "X-Frame-Options",              value: "DENY" },
          { key: "X-XSS-Protection",             value: "1; mode=block" },
          { key: "Referrer-Policy",              value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy",           value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
          // HSTS — tell browsers to always use HTTPS
          { key: "Strict-Transport-Security",    value: "max-age=63072000; includeSubDomains; preload" },
          // Prevent MIME sniffing on downloaded files
          { key: "Cross-Origin-Resource-Policy", value: "same-site" },
          { key: "Cross-Origin-Opener-Policy",   value: "same-origin" },
        ],
      },
      // NOTE: Cache-Control for /_next/static/* is intentionally omitted here.
      // In development, Next.js/Turbopack manages its own caching and custom
      // Cache-Control headers on static chunks break hot-reload and routing.
      // In production, Vercel and most hosting platforms automatically set
      // immutable cache headers on /_next/static/* — no manual config needed.
    ];
  },

  // ── API proxy rewrite (dev & SSR) ────────────────────────────────────────
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: "http://localhost:3001/api/:path*",
      },
    ];
  },

  // ── Image optimisation ───────────────────────────────────────────────────
  images: {
    // Allow S3 presigned URL domains — add your bucket domain here
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.amazonaws.com",
      },
      {
        protocol: "https",
        hostname: "**.supabase.co",
      },
    ],
    // Serve WebP/AVIF where supported
    formats: ["image/avif", "image/webp"],
  },
};

export default nextConfig;
