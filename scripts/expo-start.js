#!/usr/bin/env node

/**
 * Starts Expo with a phone-reachable LAN hostname (never 127.0.0.1).
 * Priority: .env.local REACT_NATIVE_PACKAGER_HOSTNAME → Wi-Fi IPv4 → lan-network.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

require("./patch-logbox-stack");
require("./patch-css-interop-safe-area");
require("./preload-fs-retry");

// Metro transforms hundreds of files at once. macOS often leaves the soft
// open-file limit at 256, which surfaces as EMFILE while reading package.json.
if (process.env.JEVAH_FILE_LIMIT_RAISED !== "1") {
  let openFiles = 0;
  try {
    openFiles = Number(
      require("child_process")
        .execFileSync("/bin/sh", ["-c", "ulimit -n"], { encoding: "utf8" })
        .trim()
    );
  } catch {
    openFiles = 0;
  }
  if (openFiles > 0 && openFiles < 10240) {
    const relaunch = spawn(
      "/bin/sh",
      [
        "-c",
        'ulimit -n 10240 && exec "$0" "$@"',
        process.execPath,
        ...process.argv.slice(1),
      ],
      {
        stdio: "inherit",
        env: { ...process.env, JEVAH_FILE_LIMIT_RAISED: "1" },
      }
    );
    relaunch.on("exit", (code) => process.exit(code ?? 0));
    relaunch.on("error", () => process.exit(1));
    return;
  }
}

function applyEnvFile(envPath, { override } = { override: false }) {
  if (!fs.existsSync(envPath)) return;
  const text = fs.readFileSync(envPath, "utf8");
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (override || process.env[key] == null || process.env[key] === "") {
      process.env[key] = value;
    }
  }
}

function loadEnvFile() {
  const root = path.join(__dirname, "..");
  applyEnvFile(path.join(root, ".env"));
  applyEnvFile(path.join(root, ".env.local"), { override: true });
}

function persistLanHostname(hostname) {
  const envPath = path.join(__dirname, "..", ".env.local");
  let text = fs.existsSync(envPath) ? fs.readFileSync(envPath, "utf8") : "";
  const line = `REACT_NATIVE_PACKAGER_HOSTNAME=${hostname}`;
  if (/^REACT_NATIVE_PACKAGER_HOSTNAME=/m.test(text)) {
    text = text.replace(/^REACT_NATIVE_PACKAGER_HOSTNAME=.*/m, line);
  } else {
    text = `${line}\n${text}`;
  }
  fs.writeFileSync(envPath, text);
}

function isUsableLanIp(address) {
  if (!address || typeof address !== "string") return false;
  if (address === "127.0.0.1" || address.startsWith("127.")) return false;
  // Link-local / APIPA
  if (address.startsWith("169.254.")) return false;
  // Common VPN / tunnel ranges (HotspotShield, CGNAT tunnels, etc.)
  if (address.startsWith("100.")) return false;
  if (address.startsWith("10.255.")) return false;
  return true;
}

function isPreferredInterface(name) {
  const n = String(name || "").toLowerCase();
  if (!n) return false;
  if (/hotspotshield|wintun|vpn|virtual|vmware|vbox|hyper-v|loopback|docker|vethernet|tailscale|zerotier/.test(n)) {
    return false;
  }
  return /wi-?fi|wlan|wireless|ethernet|eth/.test(n);
}

function fromOsInterfaces() {
  const preferred = [];
  const other = [];
  const ifaces = os.networkInterfaces();
  for (const [name, entries] of Object.entries(ifaces)) {
    for (const entry of entries || []) {
      const family = entry.family;
      const isV4 = family === "IPv4" || family === 4;
      if (!isV4 || entry.internal) continue;
      if (!isUsableLanIp(entry.address)) continue;
      const row = { name, address: entry.address };
      if (isPreferredInterface(name)) preferred.push(row);
      else other.push(row);
    }
  }
  return preferred[0]?.address || other[0]?.address || null;
}

function fromLanNetworkPackage() {
  try {
    const { lanNetworkSync } = require("lan-network");
    const network = lanNetworkSync();
    if (network?.address && isUsableLanIp(network.address)) {
      return network.address;
    }
  } catch {
    // optional dependency / detection failure
  }
  return null;
}

function localIpv4Set() {
  const set = new Set();
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    for (const entry of entries || []) {
      const isV4 = entry.family === "IPv4" || entry.family === 4;
      if (isV4 && !entry.internal) set.add(entry.address);
    }
  }
  return set;
}

function resolveLanHostname() {
  const live = fromOsInterfaces() || fromLanNetworkPackage();
  const fromEnv = (process.env.REACT_NATIVE_PACKAGER_HOSTNAME || "").trim();

  // Prefer a live Wi-Fi/Ethernet IP when .env is missing, unusable, or stale
  // (common after router/DHCP change — stale IP → "site can't be reached").
  if (live) {
    if (!isUsableLanIp(fromEnv)) return live;
    const local = localIpv4Set();
    if (!local.has(fromEnv)) {
      console.warn(
        `REACT_NATIVE_PACKAGER_HOSTNAME=${fromEnv} is not on this machine.\n` +
          `Using live LAN IP instead: ${live} (update .env.local to match).`
      );
      return live;
    }
    return fromEnv;
  }

  if (isUsableLanIp(fromEnv)) return fromEnv;
  return null;
}

loadEnvFile();

// Must be on the Expo/Metro process, not only metro.config.js (that file
// loads after the CLI has already opened thousands of handles).
const gracefulPreload = "--require ./scripts/preload-graceful-fs.js";
if (!String(process.env.NODE_OPTIONS || "").includes("preload-graceful-fs")) {
  process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, gracefulPreload]
    .filter(Boolean)
    .join(" ");
}

const hostname = resolveLanHostname();
if (!hostname) {
  console.warn(
    "Could not resolve a LAN IP. Phone/Expo Go will not reach Metro via 127.0.0.1.\n" +
      "Set REACT_NATIVE_PACKAGER_HOSTNAME in .env.local to your Wi-Fi IPv4 (ipconfig)."
  );
} else {
  process.env.REACT_NATIVE_PACKAGER_HOSTNAME = hostname;
  // Ensure Metro/Expo advertise this host in the QR / deep link.
  process.env.EXPO_PACKAGER_PROXY_URL = `http://${hostname}:8081`;
  persistLanHostname(hostname);
  console.log(`Using LAN IP: ${hostname}`);
  console.log(`Metro will advertise: exp://${hostname}:8081`);
}

const forwarded = process.argv.slice(2).filter((arg) => {
  // Prevent accidental --localhost from winning
  if (arg === "--localhost" || arg === "--tunnel") return false;
  if (arg === "--lan" || arg === "--host" || arg.startsWith("--host=")) return false;
  return true;
});

const expoArgs = [
  "expo",
  "start",
  "--dev-client",
  "--host",
  "lan",
  "--port",
  "8081",
  ...forwarded,
];

process.env.BROWSER = "none";
process.env.RCT_METRO_PORT = "8081";
// Android dev keeps route screens out of the first download. Forcing a
// single bundle inlines every screen (~23MB) and the phone sits on refresh.
const preload = path.join(__dirname, "preload-fs-retry.js").replace(/\\/g, "/");
const preloadFlag = `-r ${preload}`;
const baseNodeOptions = process.env.NODE_OPTIONS || "--max-old-space-size=8192";
process.env.NODE_OPTIONS = baseNodeOptions.includes("preload-fs-retry")
  ? baseNodeOptions
  : `${baseNodeOptions} ${preloadFlag}`.trim();

const child = spawn("npx", expoArgs, {
  stdio: "inherit",
  shell: true,
  env: process.env,
});

// Metro often takes >60s to bind after a cold start. Delay so prewarm
// does not give up before :8081 is listening.
setTimeout(() => {
  const prewarm = spawn(
    process.execPath,
    [path.join(__dirname, "prewarm-ios-bundle.js")],
    {
      stdio: "inherit",
      env: process.env,
    }
  );
  prewarm.on("error", () => {});
}, 8000);

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
