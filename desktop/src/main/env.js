"use strict";
// Child-process environments are built from an allowlist, never by inheriting the
// desktop process environment wholesale: a user's shell may carry provider API keys
// (OpenClaw auto-detects them), NODE_OPTIONS, ELECTRON_RUN_AS_NODE, or OPENCLAW_*
// variables that point at a personal install. None of that may reach the children.
const path = require("node:path");

const PASSTHROUGH = [
  "LANG", "LC_ALL", "LC_CTYPE", "TZ", "TMPDIR", "TEMP", "TMP",
  // Windows essentials for Node, crypto and child processes.
  "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "COMSPEC", "PATHEXT", "SystemDrive", "NUMBER_OF_PROCESSORS", "PROCESSOR_ARCHITECTURE",
];

const SYSTEM_PATH = {
  darwin: ["/usr/bin", "/bin", "/usr/sbin", "/sbin"],
  linux: ["/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"],
};

function basePath(nodeBinDir, platform, parentEnv) {
  if (platform === "win32") {
    const sys = parentEnv.SystemRoot || parentEnv.SYSTEMROOT || "C:\\Windows";
    return [nodeBinDir, path.win32.join(sys, "System32"), sys, path.win32.join(sys, "System32", "Wbem")].join(";");
  }
  return [nodeBinDir, ...(SYSTEM_PATH[platform] ?? SYSTEM_PATH.linux)].join(":");
}

function baseEnv({ nodeBinDir, platform = process.platform, parentEnv = process.env }) {
  const env = {};
  for (const k of PASSTHROUGH) if (parentEnv[k] !== undefined) env[k] = parentEnv[k];
  env.PATH = basePath(nodeBinDir, platform, parentEnv);
  if (platform === "win32") env.Path = env.PATH;
  env.NO_COLOR = "1";
  return env;
}

/**
 * Environment for every OpenClaw invocation (gateway and CLI). All state, config,
 * workspace and HOME point into userData, so the bundled runtime can never see or
 * touch ~/.openclaw or other tools' logins under the real home directory.
 */
function openclawEnv({ runtime, state, gatewayPort, gatewayToken, platform = process.platform, parentEnv = process.env }) {
  const env = baseEnv({ nodeBinDir: runtime.nodeBinDir, platform, parentEnv });
  Object.assign(env, {
    HOME: state.openclawHome,
    OPENCLAW_HOME: state.openclawHome,
    OPENCLAW_STATE_DIR: state.stateDir,
    OPENCLAW_CONFIG_DIR: state.stateDir,
    OPENCLAW_CONFIG_PATH: state.configPath,
    OPENCLAW_WORKSPACE_DIR: state.workspaceDir,
    // Env wins over gateway.port in config (resolveGatewayPort), so every CLI call
    // targets OUR gateway, never the default 18789 of a personal install.
    OPENCLAW_GATEWAY_PORT: String(gatewayPort),
    OPENCLAW_GATEWAY_TOKEN: gatewayToken,
    // Embedding preset (docs/gateway/embedding.md of the pinned release).
    OPENCLAW_DISABLE_BONJOUR: "1",
    OPENCLAW_NO_RESPAWN: "1",
    OPENCLAW_EXEC_SHELL_SNAPSHOT: "0",
    OPENCLAW_SKIP_CHANNELS: "1",
    // This app owns the lifecycle: no native service install, no self-update into the
    // read-only bundle (docs/cli/gateway/restart-and-supervision.md).
    OPENCLAW_SUPERVISOR_MODE: "external",
    OPENCLAW_SERVICE_REPAIR_POLICY: "external",
    NODE_COMPILE_CACHE: state.compileCacheDir,
  });
  if (platform === "win32") env.USERPROFILE = state.openclawHome;
  return env;
}

/** Environment for the Workforce Next.js standalone server. */
function workforceEnv({ runtime, state, appPort, gatewayPort, gatewayToken, platform = process.platform, parentEnv = process.env }) {
  const env = baseEnv({ nodeBinDir: runtime.nodeBinDir, platform, parentEnv });
  Object.assign(env, {
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    PORT: String(appPort),
    HOSTNAME: "127.0.0.1",
    OPENCLAW_GATEWAY_URL: `ws://127.0.0.1:${gatewayPort}`,
    OPENCLAW_GATEWAY_TOKEN: gatewayToken,
    WORKFORCE_DATA_DIR: state.appDataDir,
    WORKFORCE_ALLOWED_HOSTS: `127.0.0.1:${appPort},localhost:${appPort}`,
  });
  return env;
}

module.exports = { baseEnv, openclawEnv, workforceEnv };
