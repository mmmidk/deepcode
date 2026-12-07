# deepcode

A desktop coding agent. One window, a local agent process, your project on disk.

![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-0078D4)
![version](https://img.shields.io/badge/version-2.3.6-2ea44f)
![license](https://img.shields.io/badge/license-MIT-blue)

---

## Download

Grab the archive for your machine from the [latest release](https://github.com/mmmidk/deepcode/releases/latest).

| System | File | Download |
|---|---|---|
| Windows 10/11 x64 | `deepcode-2.3.6-win-x64.zip` | **[Download](https://github.com/mmmidk/deepcode/releases/download/v2.3.6/deepcode-2.3.6-win-x64.zip)** |
| macOS Apple Silicon | `deepcode-2.3.6-darwin-arm64.zip` | **[Download](https://github.com/mmmidk/deepcode/releases/download/v2.3.6/deepcode-2.3.6-darwin-arm64.zip)** |
| Linux x64 | `deepcode-2.3.6-linux-x64.zip` | **[Download](https://github.com/mmmidk/deepcode/releases/download/v2.3.6/deepcode-2.3.6-linux-x64.zip)** |

Each archive carries the Electron runtime and the agent binary, so expect 300-450 MB. The "Source code" zip is the repository, not the app.

## Install

Windows, inside the extracted folder:

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

macOS and Linux, no sudo:

```bash
bash install.sh
```

Or let the script fetch and install the current release:

```bash
curl -fsSL https://raw.githubusercontent.com/mmmidk/deepcode/main/build/install.sh | bash
```

Windows shows "Windows protected your PC" on first launch because the binary is not code-signed. More info â†’ Run anyway.

Uninstall with `install.sh --uninstall`. Sessions and settings stay in the per-user data directory.

## Auto-update

Windows checks `releases/latest/download/latest.json` 30 seconds after launch, then every 6 hours. A newer version downloads, verifies SHA-256 and size, stages, and offers a restart that swaps the folder and relaunches.

macOS and Linux show an in-app card when a newer build exists, with a link to the archive. Replace the app with the new one; settings are untouched. The install script does the same thing.

## What it is

An Electron shell around a local agent CLI. You pick a folder and describe the work. The agent reads, writes, runs, and verifies code there. Nothing leaves the machine: no account, no cloud workspace, no project upload.

Sessions live in SQLite under the app data directory. The UI starts in your system language; picking another in Settings overrides it.

## Build

```bash
npm install
node build/fetch-base.mjs
node build/package-platform.mjs --target linux-x64
node build/archive.mjs --target linux-x64
```

Targets: `win32-x64`, `win32-arm64`, `darwin-arm64`, `linux-x64`. Darwin builds run on macOS. The tag workflow builds macOS and Linux archives on GitHub runners; the Windows archive is packaged locally and attached to the same release.

## License

MIT.
