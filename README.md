# deepcode

A desktop coding agent. One window, a local agent process, your project on disk.

![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-0078D4)
![version](https://img.shields.io/badge/version-2.3.2-2ea44f)
![license](https://img.shields.io/badge/license-MIT-blue)

---

## Download

**[Open the latest release](https://github.com/mmmidk/deepcode/releases/latest)** and pick the file for your machine.

| System | File | Notes |
|---|---|---|
| Windows 10/11 x64 | `deepcode-<version>-win-x64.zip` | portable, no installer needed |
| macOS Apple Silicon | `deepcode-<version>-darwin-arm64.zip` | M1/M2/M3/M4 |
| macOS Intel | `deepcode-<version>-darwin-x64.zip` | |
| Linux x64 | `deepcode-<version>-linux-x64.zip` | glibc, most distros |
| Linux ARM64 | `deepcode-<version>-linux-arm64.zip` | Raspberry Pi 4/5, ARM servers |

**Do not download the "Source code" zip or use Code → Download ZIP.** That is the repository source, about 3 MB, and it contains no application. The files above are 300-450 MB because they carry the Electron runtime and the agent binary.

Each archive contains the app plus its own installer. If you already extracted one, run the installer in that folder and it uses the archive next to it.

## Install in one line

macOS and Linux, no sudo, puts the app in `~/Applications` or `~/.local/share`, adds a launcher and an icon:

```bash
curl -fsSL https://raw.githubusercontent.com/mmmidk/deepcode/main/build/install.sh | bash
```

Already have the zip? Extract it and run:

```bash
bash install.sh
```

Windows PowerShell, run inside the extracted folder. It copies the app to `%LOCALAPPDATA%\Programs\deepcode` and creates Start Menu and Desktop shortcuts:

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

Remove it later with `install.sh --uninstall` on macOS/Linux. Sessions and settings survive in `~/Library/Application Support/deepcode` and `~/.config/deepcode`.

Windows shows "Windows protected your PC" on first launch because the binary carries no paid code-signing certificate. More info → Run anyway.

## What it is

deepcode is an Electron shell wrapped around a local agent CLI. You pick a folder, type what you want built, and the agent reads, writes, runs, and verifies code in that folder. Everything runs on your machine. No account, no cloud workspace, no upload of your project.

The window is the UI. The agent is a child process (`opencode-cli.exe` on Windows, `opencode-cli` elsewhere) that deepcode spawns from its own install directory. Sessions, settings, and logs live in the per-user application data directory.

The interface starts in your system display language. Picking a language in Settings overrides it and is remembered.

## How it works

```
deepcode (Electron main)
  ├─ oc://renderer          local app origin, no remote content
  ├─ IPC gate               only that origin can call handlers
  ├─ agent child process    spawned from the app resources directory
  ├─ session store          SQLite under userData
  └─ updater                GitHub releases -> verify -> swap -> relaunch
```

1. **Boot.** Main process loads `out/main/index.js`, registers the IPC gate and the updater, then opens the window on `oc://renderer/index.html`.
2. **Project.** You open a folder. The path is the agent's working directory; every file operation the agent performs is scoped to it.
3. **Session.** Each conversation is a row in the local SQLite store. Messages stream from the agent over stdout, parsed as JSON events, rendered as they arrive.
4. **Tools.** The agent runs shell commands, edits files, and searches the tree. Approval prompts are handled in the window before anything destructive executes.
5. **Exit.** Child processes are swept on quit, scoped to deepcode's own `userData/cli` path. Nothing else on the machine is touched.

## Auto-update

On Windows, deepcode updates itself from this repository's releases.

- On launch it waits 30 seconds, then checks `releases/latest/download/latest.json`.
- If the version is newer, it downloads the portable zip, verifies **SHA-256** and **size**, extracts to a staging folder next to the install, and offers a restart.
- On restart the old folder is renamed, the staged folder takes its place, and the app relaunches. The previous version is deleted after the swap.
- Checks repeat every 6 hours. Failures are logged and never block startup.
- The fallback path is the GitHub API if the `latest` asset is unavailable. Asset hosts are allowlisted; plain `http` is accepted only for localhost.

macOS and Linux builds ship as archives. Update by running the install script again; it replaces the app in place and leaves your settings alone.

## Run from a release folder

Do not run the app from inside a `.zip`/`.rar` viewer. Windows extracts it to a temporary folder that disappears, which breaks shortcuts and pins. Extract first, then run.

## Build

The published archives are assembled by `build/package-platform.mjs` from a base `app.asar` plus the per-platform pieces: the Electron runtime, the matching `@lydell/node-pty` package, and the matching `opencode-cli` binary.

```bash
npm install
node build/fetch-base.mjs
node build/package-platform.mjs --target linux-x64
node build/archive.mjs --target linux-x64
```

Targets: `win32-x64`, `win32-arm64`, `darwin-arm64`, `darwin-x64`, `linux-x64`, `linux-arm64`. Darwin targets must be built on macOS. The tag workflow builds the four macOS and Linux archives on GitHub runners; the Windows x64 archive is packaged locally and attached to the same release.

## License

MIT.
