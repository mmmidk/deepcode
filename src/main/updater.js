// deepcode portable auto-updater.
// Feed: GitHub release asset latest.json -> { version, asset, sha256, size }.
// Flow: download zip -> SHA-256 + size verify -> extract to sibling staging dir ->
//       spawn detached swap script -> quit -> swap on process exit -> relaunch.
import { app, BrowserWindow, Notification, ipcMain } from "electron";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { execFile, spawn } from "node:child_process";
import path from "node:path";

const REPO = "mmmidk/deepcode";
const FEED_PRIMARY = `https://github.com/${REPO}/releases/latest/download/latest.json`;
const FEED_FALLBACK = `https://api.github.com/repos/${REPO}/releases/latest`;
const ASSET_HOSTS = new Set([
  "github.com",
  "api.github.com",
  "objects.githubusercontent.com",
  "github-releases.githubusercontent.com",
  "raw.githubusercontent.com",
]);
const MAX_ARCHIVE_BYTES = 1_500_000_000;
const MAX_FEED_BYTES = 256 * 1024;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 30 * 1000;

const state = {
  status: "idle",
  version: null,
  current: null,
  progress: 0,
  error: null,
  checkedAt: null,
  ready: false,
};

let timer = null;
let running = false;

const logPath = () => path.join(app.getPath("userData"), "update.log");
async function log(line) {
  try {
    await fs.appendFile(logPath(), `${new Date().toISOString()} ${line}\n`);
  } catch {}
}

function parseVersion(v) {
  return String(v)
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10) || 0);
}

function isNewer(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x > y) return true;
    if (x < y) return false;
  }
  return false;
}

function isLocalHost(host) {
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

function assertFeedUrl(raw) {
  if (!URL.canParse(raw)) throw new Error("update feed is not a URL");
  const url = new URL(raw);
  if (url.protocol === "https:") return url;
  if (url.protocol === "http:" && isLocalHost(url.hostname)) return url;
  throw new Error("update feed must be https");
}

function assertAssetUrl(raw) {
  if (!URL.canParse(raw)) throw new Error("update asset is not a URL");
  const url = new URL(raw);
  const local = url.protocol === "http:" && isLocalHost(url.hostname);
  if (!local && url.protocol !== "https:") throw new Error("update asset must be https");
  if (!local && !ASSET_HOSTS.has(url.hostname)) throw new Error("update asset host is not allowed");
  return url;
}

async function fetchJson(url) {
  const controller = new AbortController();
  const abort = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { Accept: "application/json", "User-Agent": `deepcode/${app.getVersion()}` },
    });
    if (!res.ok) throw new Error(`feed HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_FEED_BYTES) throw new Error("feed is too large");
    return JSON.parse(text);
  } finally {
    clearTimeout(abort);
  }
}

function normalizeFeed(raw, sourceUrl) {
  if (raw && typeof raw.version === "string" && raw.asset) {
    return {
      version: raw.version.replace(/^v/i, ""),
      assetName: String(raw.asset),
      assetUrl: raw.url ? String(raw.url) : new URL(`./${raw.asset}`, sourceUrl).toString(),
      sha256: String(raw.sha256 || "").toLowerCase(),
      size: Number(raw.size || 0),
      notes: typeof raw.notes === "string" ? raw.notes : "",
    };
  }
  if (raw && typeof raw.tag_name === "string") {
    const version = raw.tag_name.replace(/^v/i, "");
    const assets = Array.isArray(raw.assets) ? raw.assets : [];
    const zip = assets.find((a) => new RegExp(`^deepcode-${version.replace(/\./g, "\\.")}-win-x64\\.zip$`, "i").test(a.name));
    if (!zip) throw new Error("release has no portable zip asset");
    const manifest = assets.find((a) => a.name === "latest.json");
    return {
      version,
      assetName: zip.name,
      assetUrl: zip.browser_download_url,
      sha256: "",
      size: Number(zip.size || 0),
      manifestUrl: manifest?.browser_download_url ?? null,
      notes: typeof raw.body === "string" ? raw.body : "",
    };
  }
  throw new Error("feed shape is not recognised");
}

async function resolveFeed() {
  const override = process.env.DEEPCODE_UPDATE_FEED;
  if (override) {
    const url = assertFeedUrl(override);
    const raw = await fetchJson(url);
    return normalizeFeed(raw, url.toString());
  }
  try {
    const url = assertFeedUrl(FEED_PRIMARY);
    const raw = await fetchJson(url);
    return normalizeFeed(raw, url.toString());
  } catch (error) {
    await log(`primary feed failed: ${error?.message || error}`);
    const url = assertFeedUrl(FEED_FALLBACK);
    const raw = await fetchJson(url);
    const feed = normalizeFeed(raw, url.toString());
    if (!feed.sha256 && feed.manifestUrl) {
      const manifest = await fetchJson(assertAssetUrl(feed.manifestUrl));
      feed.sha256 = String(manifest.sha256 || "").toLowerCase();
      feed.size = Number(manifest.size || feed.size || 0);
    }
    return feed;
  }
}

async function hashFile(file) {
  const handle = await fs.open(file, "r");
  try {
    const hash = createHash("sha256");
    const buffer = Buffer.allocUnsafe(4 * 1024 * 1024);
    let position = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
    return hash.digest("hex");
  } finally {
    await handle.close();
  }
}

async function download(assetUrl, target) {
  const url = assertAssetUrl(assetUrl);
  const controller = new AbortController();
  const abort = setTimeout(() => controller.abort(), 30 * 60 * 1000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { Accept: "application/octet-stream", "User-Agent": `deepcode/${app.getVersion()}` },
    });
    if (!res.ok || !res.body) throw new Error(`asset HTTP ${res.status}`);
    const total = Number(res.headers.get("content-length") || 0);
    if (total > MAX_ARCHIVE_BYTES) throw new Error("asset exceeds size cap");
    let written = 0;
    const source = Readable.fromWeb(res.body);
    source.on("data", (chunk) => {
      written += chunk.length;
      if (total > 0) state.progress = Math.min(99, Math.round((written / total) * 100));
    });
    await pipeline(source, createWriteStream(target));
    return written;
  } finally {
    clearTimeout(abort);
  }
}

async function listArchive(file) {
  const entries = await new Promise((resolve, reject) => {
    execFile(
      "tar.exe",
      ["-tf", file],
      { windowsHide: true, timeout: 120000, maxBuffer: 32 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(stderr?.trim() || error.message));
        else resolve(stdout.split(/\r?\n/).filter(Boolean));
      },
    );
  });
  for (const entry of entries) {
    const normalized = entry.replace(/\\/g, "/");
    if (normalized.startsWith("/") || normalized.includes("../") || /^[a-zA-Z]:/.test(normalized)) {
      throw new Error("archive contains an unsafe path");
    }
  }
  return entries;
}

async function extract(file, dir) {
  await listArchive(file);
  await new Promise((resolve, reject) => {
    execFile(
      "tar.exe",
      ["-xf", file, "-C", dir],
      { windowsHide: true, timeout: 10 * 60 * 1000 },
      (error, _stdout, stderr) => (error ? reject(new Error(stderr?.trim() || error.message)) : resolve()),
    );
  });
}

function installRoot() {
  return path.dirname(process.execPath);
}

async function stagedBinary(stageDir) {
  const exe = path.join(stageDir, path.basename(process.execPath));
  const stat = await fs.stat(exe).catch(() => null);
  return stat?.isFile() ? exe : null;
}

async function swapScript() {
  return `param([int]$TargetPid,[string]$Install,[string]$Stage,[string]$Exe,[string]$LogPath)
$ErrorActionPreference = 'Stop'
function Note([string]$m) { try { Add-Content -LiteralPath $LogPath -Value ("{0} {1}" -f (Get-Date).ToString('o'), $m) } catch {} }
try {
  for ($i = 0; $i -lt 240; $i++) {
    if (-not (Get-Process -Id $TargetPid -ErrorAction SilentlyContinue)) { break }
    Start-Sleep -Milliseconds 250
  }
  Start-Sleep -Milliseconds 800
  $parent = Split-Path -Parent $Install
  $old = Join-Path $parent ('.deepcode-old-' + (Get-Date -Format 'yyyyMMddHHmmss'))
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue }
  Rename-Item -LiteralPath $Install -NewName (Split-Path -Leaf $old)
  Note "old install parked at $old"
  Rename-Item -LiteralPath $Stage -NewName (Split-Path -Leaf $Install)
  Note "staging promoted"
  # The staged path is gone after the rename; relaunch from the install path.
  $Exe = Join-Path $Install (Split-Path -Leaf $Exe)
  Start-Process -FilePath $Exe -WorkingDirectory $Install
  Note "relaunched"
  Start-Sleep -Milliseconds 1500
  for ($i = 0; $i -lt 12; $i++) {
    Remove-Item -LiteralPath $old -Recurse -Force -ErrorAction SilentlyContinue
    if (-not (Test-Path -LiteralPath $old)) { break }
    Start-Sleep -Milliseconds 500
  }
  if (Test-Path -LiteralPath $old) { cmd.exe /d /c rmdir /s /q "$old" }
  if (Test-Path -LiteralPath $old) { Note "old install retained: $old" } else { Note "old install removed" }
  Get-ChildItem -LiteralPath $parent -Filter '.deepcode-staging-*' -Directory -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
  Get-ChildItem -LiteralPath $parent -Filter '.deepcode-old-*' -Directory -ErrorAction SilentlyContinue | Where-Object { $_.FullName -ne $old } | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
} catch {
  Note ("swap failed: " + $_.Exception.Message)
  try { Start-Process -FilePath $Exe -WorkingDirectory $Install } catch {}
}
`;
}

async function apply(feed) {
  if (state.ready) return pendingApply;
  const install = installRoot();
  const parent = path.dirname(install);
  const stage = path.join(parent, `.deepcode-staging-${feed.version}`);
  const archive = path.join(app.getPath("userData"), `deepcode-${feed.version}.zip`);
  const logFile = logPath();

  state.status = "downloading";
  state.progress = 0;
  await log(`downloading ${feed.assetUrl}`);
  const written = await download(feed.assetUrl, archive);

  if (feed.size > 0 && written !== feed.size) {
    throw new Error(`size mismatch: got ${written}, expected ${feed.size}`);
  }
  if (written < 1_000_000) throw new Error("archive is too small");

  state.status = "verifying";
  if (!/^[a-f0-9]{64}$/.test(feed.sha256)) throw new Error("feed has no sha256");
  const digest = await hashFile(archive);
  if (digest !== feed.sha256) throw new Error("sha256 mismatch");
  await log(`sha256 ok ${digest}`);

  state.status = "extracting";
  await fs.rm(stage, { recursive: true, force: true });
  await fs.mkdir(stage, { recursive: true });
  await extract(archive, stage);
  const exe = await stagedBinary(stage);
  if (!exe) throw new Error("archive has no executable");

  const script = path.join(app.getPath("userData"), "apply-update.ps1");
  await fs.writeFile(script, await swapScript(), "utf8");

  state.status = "ready";
  state.ready = true;
  state.version = feed.version;
  pendingApply = { stage, script, exe, install, archive };
  await log(`staged ${feed.version} at ${stage}`);
  notifyReady(feed.version);
  return pendingApply;
}

function notifyReady(version) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("dpc:update-available", { version, ready: true });
  }
  try {
    if (!Notification.isSupported()) return;
    const note = new Notification({
      title: "deepcode update ready",
      body: `Version ${version} installs on restart. Click to restart now.`,
      silent: true,
    });
    note.on("click", () => {
      applyAndQuit().catch(() => {});
    });
    note.show();
  } catch {}
}

async function applyAndQuit() {
  const pending = pendingApply;
  if (!pending) return false;
  const script = pending.script;
  const args = [
    "-NoProfile",
    "-NonInteractive",
    "-ExecutionPolicy",
    "Bypass",
    "-WindowStyle",
    "Hidden",
    "-File",
    script,
    "-TargetPid",
    String(process.pid),
    "-Install",
    pending.install,
    "-Stage",
    pending.stage,
    "-Exe",
    pending.exe,
    "-LogPath",
    logPath(),
  ];
  // A detached powershell.exe has no console and exits before running the script.
  // cmd /c start gives it its own console and a lifetime independent of this process.
  const cmdPath = path.join(app.getPath("userData"), "apply-update.cmd");
  const quote = (value) => `"${String(value).replace(/"/g, '""')}"`;
  const command = ["powershell.exe"].concat(args.map(quote)).join(" ");
  await fs.writeFile(cmdPath, `@echo off\r\n${command}\r\n`, "utf8");
  const child = spawn("cmd.exe", ["/d", "/c", "start", "", "/min", cmdPath], {
    detached: true,
    stdio: "ignore",
    windowsHide: true,
  });
  child.unref();
  await log(`swap script spawned via cmd, quitting (pid ${child.pid})`);
  setTimeout(() => app.quit(), 300);
  return true;
}

let pendingApply = null;

async function check() {
  if (running || !app.isPackaged) return null;
  if (process.env.DEEPCODE_UPDATE_DISABLE === "1") return null;
  running = true;
  try {
    state.status = "checking";
    state.current = app.getVersion();
    const feed = await resolveFeed();
    state.checkedAt = Date.now();
    if (!isNewer(feed.version, app.getVersion())) {
      state.status = "current";
      state.version = feed.version;
      await log(`current ${app.getVersion()}, feed ${feed.version}`);
      return null;
    }
    state.version = feed.version;
    pendingApply = await apply(feed);
    return feed.version;
  } catch (error) {
    state.status = "error";
    state.error = String(error?.message || error);
    await log(`check failed: ${state.error}`);
    return null;
  } finally {
    running = false;
  }
}

function broadcastStatus() {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send("dpc:update-status", { ...state, pending: !!pendingApply });
  }
}

function registerIpc() {
  ipcMain.handle("dpc:update-status", () => ({ ...state, pending: !!pendingApply }));
  ipcMain.handle("dpc:update-check", async () => {
    const version = await check();
    return { ...state, pending: !!pendingApply, updated: !!version };
  });
  ipcMain.handle("dpc:update-apply", async () => applyAndQuit());
}

export function startUpdater() {
  state.current = app.getVersion();
  registerIpc();
  app.on("before-quit", () => {
    if (timer) clearInterval(timer);
    timer = null;
  });
  setTimeout(() => check().then(broadcastStatus).catch(() => {}), FIRST_CHECK_MS);
  timer = setInterval(() => check().then(broadcastStatus).catch(() => {}), CHECK_INTERVAL_MS);
  if (timer.unref) timer.unref();
  log(`updater armed, version ${app.getVersion()}`);
}
