import { app, ipcMain } from "electron";
import { execFile, execFileSync } from "node:child_process";
import path from "node:path";

const CLI_IMAGE = process.platform === "win32" ? "opencode-cli.exe" : "opencode-cli";

function isTrustedSender(url) {
  if (!url || !URL.canParse(url)) return false;
  const parsed = new URL(url);
  if (parsed.protocol === "oc:" && parsed.host === "renderer") return true;
  const dev = process.env.ELECTRON_RENDERER_URL;
  if (!dev || !URL.canParse(dev)) return false;
  return parsed.origin === new URL(dev).origin;
}

export function installIpcGate() {
  const handle = ipcMain.handle.bind(ipcMain);
  const on = ipcMain.on.bind(ipcMain);
  const handleOnce = typeof ipcMain.handleOnce === "function" ? ipcMain.handleOnce.bind(ipcMain) : null;
  const once = ipcMain.once.bind(ipcMain);

  const wrap = (fn) => (channel, listener) =>
    fn(channel, (event, ...args) => {
      let trusted = false;
      try {
        trusted = isTrustedSender(event.senderFrame?.url ?? event.sender?.getURL?.() ?? "");
      } catch {
        trusted = false;
      }
      if (!trusted) return undefined;
      return listener(event, ...args);
    });

  ipcMain.handle = wrap(handle);
  ipcMain.on = wrap(on);
  if (handleOnce) ipcMain.handleOnce = wrap(handleOnce);
  ipcMain.once = wrap(once);
}

function cliSweepScript(userData) {
  const cliRoot = path.join(userData, "cli");
  const literal = `'${cliRoot.replace(/'/g, "''")}'`;
  return [
    `$root = ${literal}`,
    `Get-CimInstance Win32_Process -Filter "Name='${CLI_IMAGE}'" -ErrorAction SilentlyContinue |`,
    `  Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) } |`,
    `  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
  ].join("\n");
}

function cliSweepArgs(userData) {
  const encoded = Buffer.from(cliSweepScript(userData), "utf16le").toString("base64");
  return ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-EncodedCommand", encoded];
}

function posixSweep(userData, blocking) {
  const cliRoot = path.join(userData, "cli");
  const signal = "SIGKILL";
  const reap = (pid) => {
    if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return;
    try {
      process.kill(pid, signal);
    } catch {}
  };
  if (!blocking) {
    execFile("pgrep", ["-f", cliRoot], { timeout: 4000 }, (err, stdout) => {
      if (err || !stdout) return;
      for (const line of stdout.split("\n")) reap(Number(line.trim()));
    });
    return;
  }
  try {
    const stdout = execFileSync("pgrep", ["-f", cliRoot], { encoding: "utf8", timeout: 4000, stdio: ["ignore", "pipe", "ignore"] });
    for (const line of stdout.split("\n")) reap(Number(line.trim()));
  } catch {}
}

function killCliByProfileSync(userData) {
  if (process.platform === "win32") {
    try {
      execFileSync("powershell.exe", cliSweepArgs(userData), { windowsHide: true, timeout: 8000, stdio: "ignore" });
    } catch {}
    return;
  }
  posixSweep(userData, true);
}

function killCliByProfile(userData) {
  if (process.platform === "win32") {
    execFile("powershell.exe", cliSweepArgs(userData), { windowsHide: true, timeout: 8000 }, () => {});
    return;
  }
  posixSweep(userData, false);
}

export function installChildHygiene() {
  const userData = app.getPath("userData");
  let syncDone = false;
  app.on("will-quit", () => {
    if (syncDone) return;
    syncDone = true;
    killCliByProfileSync(userData);
  });
  app.on("before-quit", () => killCliByProfile(userData));
  app.whenReady().then(() => setTimeout(() => killCliByProfile(userData), 2500));
}

export function hardenProfileAcl() {
  if (process.platform !== "win32" || !app.isPackaged) return;
  const userData = app.getPath("userData");
  const user = process.env.USERNAME;
  if (!user) return;
  execFile(
    "icacls",
    [userData, "/inheritance:r", "/grant:r", `${user}:(OI)(CI)F`],
    { windowsHide: true, timeout: 15000 },
    () => {},
  );
}

export function installSecurity() {
  installIpcGate();
  installChildHygiene();
  hardenProfileAcl();
}
