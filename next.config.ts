import type { NextConfig } from "next";
const config: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg", "unpdf"],
  outputFileTracingIncludes: { "/**": ["./samples/**/*"] },
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  poweredByHeader: false,
  // The clickable version is one static page, public/prototype.html. Remove it once the app has this design.
  redirects: async () => ["/prototype", "/designs", "/designs/:path*"].map((source) => ({ source, destination: "/prototype.html", permanent: false })),
  headers: async () => [{ source: "/(.*)", headers: [
    { key: "X-Frame-Options", value: "DENY" }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Referrer-Policy", value: "same-origin" },
  ] }],
};
export default config;
