import type { NextConfig } from "next";

// Fully static: the builder runs in the browser and nothing is sent to a server.
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  transpilePackages: ["@workforce/company"],
  poweredByHeader: false,
};
export default nextConfig;
