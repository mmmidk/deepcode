import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { app } from "electron";

const MAX_LOG_BYTES = 1048576;

function fallbackBase() {
  const home = homedir();
  if (process.platform === "win32") {
    return path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "dev.deepcode.desktop");
  }
  if (process.platform === "darwin") {
    return path.join(home, "Library", "Application Support", "dev.deepcode.desktop");
  }
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, ".config"), "dev.deepcode.desktop");
}

function logPath() {
  let base;
  try {
    base = app.getPath("userData");
  } catch {
    base = fallbackBase();
  }
  return path.join(base, "main-errors.log");
}

function rotate(file) {
  try {
    if (statSync(file).size > MAX_LOG_BYTES) renameSync(file, file + ".1");
  } catch {}
}

function describe(reason) {
  if (reason instanceof Error) return reason.stack || reason.message;
  if (typeof reason === "string") return reason;
  try {
    return JSON.stringify(reason);
  } catch {
    return String(reason);
  }
}

function record(kind, reason) {
  const file = logPath();
  try {
    mkdirSync(path.dirname(file), { recursive: true });
    rotate(file);
    appendFileSync(file, `${new Date().toISOString()} ${kind}\n${describe(reason)}\n\n`);
  } catch {}
}

process.on("uncaughtException", (error) => {
  record("uncaughtException", error);
});

process.on("unhandledRejection", (reason) => {
  record("unhandledRejection", reason);
});
