import path from "node:path";
import type { NextConfig } from "next";

const csp = [
  "default-src 'self'",
  // React needs eval() only in development for debugging; production never gets 'unsafe-eval'.
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  // A second local instance (tests) can build into its own directory.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  transpilePackages: ["@workforce/company"],
  turbopack: { root: path.resolve(__dirname) },
  // Never ship local state or secrets in the server bundle.
  // ws (used by the official Gateway client) requires lib files dynamically; ship them whole.
  outputFileTracingIncludes: {
    "*": ["node_modules/.pnpm/ws@*/node_modules/ws/**", "node_modules/.pnpm/@openclaw+gateway-*/node_modules/@openclaw/**", "src/server/db/migrations/**"],
  },
  outputFileTracingExcludes: { "*": [".env", ".env.*", "data/**", "evidence/**", "*.db", "ops/**", "scripts/**", "tests/**", "docs/**"] },
  poweredByHeader: false,
  // Native/Node-only deps stay out of the server bundle.
  serverExternalPackages: ["better-sqlite3", "@openclaw/gateway-client", "@openclaw/gateway-protocol"],
  async headers() {
    return [{ source: "/:path*", headers: [{ key: "Content-Security-Policy", value: csp }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }] }];
  },
};
export default nextConfig;
