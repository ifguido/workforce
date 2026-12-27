import path from "node:path";

// Server-only configuration. Nothing here may be prefixed NEXT_PUBLIC_.
export function serverConfig() {
  const dataDir = path.resolve(/*turbopackIgnore: true*/ process.env.WORKFORCE_DATA_DIR ?? "data/app");
  return {
    gatewayUrl: process.env.OPENCLAW_GATEWAY_URL ?? "ws://127.0.0.1:28789",
    gatewayToken: process.env.OPENCLAW_GATEWAY_TOKEN ?? "",
    dataDir,
    allowedHosts: (process.env.WORKFORCE_ALLOWED_HOSTS ?? "127.0.0.1:3000,localhost:3000")
      .split(",").map((h) => h.trim().toLowerCase()).filter(Boolean),
    version: "0.2.0",
    clientPackageVersion: "2026.12.21",
    limits: { maxEmployees: 25, maxActiveJobs: 25, minJobIntervalMs: 15 * 60_000 },
  };
}
