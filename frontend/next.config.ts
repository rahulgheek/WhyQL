import type { NextConfig } from "next";

/**
 * Next.js blocks cross-origin requests to dev-only assets by default. Reuse
 * the frontend CORS allowlist so a LAN/tunnel origin that can call the app in
 * production also works against `next dev`. Entries are hostnames only.
 */
function allowedDevOrigins(): string[] {
  const raw = process.env.FRONTEND_CORS_ALLOWED_ORIGINS ?? "";
  const hosts = new Set<string>();

  for (const value of raw.split(",")) {
    const origin = value.trim();
    if (!origin || origin === "*") continue;
    try {
      hosts.add(new URL(origin).hostname);
    } catch {
      // Already a bare hostname/pattern (e.g. *.example.com).
      const host = origin
        .replace(/^https?:\/\//i, "")
        .replace(/:\d+$/, "");
      if (host) hosts.add(host);
    }
  }

  return [...hosts];
}

const nextConfig: NextConfig = {
  allowedDevOrigins: allowedDevOrigins(),
  experimental: {
    agentUpgrade: "security",
  },
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
