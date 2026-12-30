import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "unpdf"],
  outputFileTracingIncludes: { "/**": ["./samples/**/*"] },
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  poweredByHeader: false,
  // The three design directions are static pages in public/designs. Remove both once one is built.
  redirects: async () => [{ source: "/designs", destination: "/designs/index.html", permanent: false }],
  headers: async () => [{ source: "/(.*)", headers: [
    { key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" },
  ] }],
};
export default config;
