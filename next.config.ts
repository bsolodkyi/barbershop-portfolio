import type { NextConfig } from "next";
import { privatePaths } from "./src/features/public-site/seo";

const workersBuild = process.env.CABINET_CLOUDFLARE_WORKERS === "1";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    deviceSizes: [640, 750, 828, 1080, 1200, 1320, 1920, 2048, 3840],
  },
  // Resolve canonical and robots metadata in the initial HTML head.
  htmlLimitedBots: /.*/,
  experimental: { inlineCss: true },
  turbopack: {
    resolveAlias: {
      "../build/polyfills/polyfill-module": "./src/lib/browser-polyfills.ts",
      ...(workersBuild && {
        "@js-temporal/polyfill": "./src/lib/worker-temporal.ts",
      }),
    },
  },
  ...(workersBuild && {
    env: {
      CABINET_CLOUDFLARE_WORKERS: "1",
      CABINET_CLOUDFLARE_PREVIEW:
        process.env.CABINET_CLOUDFLARE_PREVIEW === "1" ? "1" : "0",
    },
    outputFileTracingExcludes: {
      "/**": [
        "node_modules/@electric-sql/**",
        "node_modules/@prisma/dev/**",
        "node_modules/@prisma/studio-core/**",
        "node_modules/@prisma/schema-engine-wasm/**",
        "node_modules/@prisma/prisma-schema-wasm/**",
        "node_modules/**/query_compiler_*_bg.{mysql,sqlserver,sqlite,cockroachdb}.wasm",
      ],
    },
  }),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Content-Security-Policy",
            value:
              "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
          },
        ],
      },
      ...privatePaths.map((path) => ({
        source: `${path.replace(/\/$/, "")}/:path*`,
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      })),
    ];
  },
};

export default nextConfig;
