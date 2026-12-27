"use strict";
// Where the bundled runtime lives (read-only app resources) and where all mutable
// state goes (userData). Nothing is ever written next to the runtime: in a packaged
// app it sits inside the signed, possibly translocated and read-only bundle.
const path = require("node:path");

/**
 * @param {{ isPackaged: boolean, resourcesPath: string, platform?: NodeJS.Platform }} opts
 */
function runtimePaths({ isPackaged, resourcesPath, platform = process.platform }) {
  const desktopDir = path.resolve(__dirname, "..", "..");
  const root = isPackaged ? path.join(resourcesPath, "runtime") : path.join(desktopDir, "resources", "runtime");
  return {
    root,
    node: platform === "win32" ? path.join(root, "node", "node.exe") : path.join(root, "node", "bin", "node"),
    nodeBinDir: platform === "win32" ? path.join(root, "node") : path.join(root, "node", "bin"),
    // `bin.openclaw` of the npm package (verified at staging time by stage-openclaw.mjs).
    openclawEntry: path.join(root, "openclaw", "node_modules", "openclaw", "openclaw.mjs"),
    workforceDir: path.join(root, "workforce"),
    appLauncher: isPackaged ? path.join(root, "app-launcher.cjs") : path.join(desktopDir, "runtime", "app-launcher.cjs"),
    policyFile: path.join(root, "ops", "policy.json5"),
    delegationFile: path.join(root, "ops", "delegation.initial.json5"),
  };
}

/** Mutable layout under userData. Mirrors compose.yaml's volumes, but on the host. */
function statePaths(userData) {
  const openclaw = path.join(userData, "openclaw");
  const stateDir = path.join(openclaw, "state");
  return {
    userData,
    openclawRoot: openclaw,
    openclawHome: path.join(openclaw, "home"),
    stateDir,
    configPath: path.join(stateDir, "openclaw.json"),
    workspaceDir: path.join(stateDir, "workspace"),
    delegationSeededMarker: path.join(openclaw, "delegation-seeded.json"),
    appDataDir: path.join(userData, "app"),
    identityFile: path.join(userData, "app", "device", "identity.json"),
    setupTokenFile: path.join(userData, "app", "setup-token"),
    secretsDir: path.join(userData, "secrets"),
    gatewayTokenFile: path.join(userData, "secrets", "gateway-token"),
    logsDir: path.join(userData, "logs"),
    runDir: path.join(userData, "run"),
    childrenFile: path.join(userData, "run", "children.json"),
    portsFile: path.join(userData, "run", "ports.json"),
    compileCacheDir: path.join(userData, "cache", "node-compile-cache"),
  };
}

module.exports = { runtimePaths, statePaths };
