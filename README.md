# deepcode

A desktop coding agent. One window, a local agent process, your project on disk.

![platform](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4)
![version](https://img.shields.io/badge/version-2.3.1-2ea44f)
![license](https://img.shields.io/badge/license-MIT-blue)

---

## What it is

deepcode is an Electron shell wrapped around a local agent CLI. You pick a folder, type what you want built, and the agent reads, writes, runs, and verifies code in that folder. Everything runs on your machine. No account, no cloud workspace, no upload of your project.

The window is the UI. The agent is a child process (`opencode-cli.exe`) that deepcode spawns from its own install directory. Sessions, settings, and logs live in `%APPDATA%\dev.deepcode.desktop`.

The interface starts in your Windows display language. Picking a language in Settings overrides it and is remembered.

## How it works

```
deepcode.exe (Electron main)
  ├─ oc://renderer          local app origin, no remote content
  ├─ IPC gate               only that origin can call handlers
  ├─ agent child process    spawned from <install>\cli\<version>-x64
  ├─ session store          SQLite under userData
  └─ updater                GitHub releases -> verify -> swap -> relaunch
```

1. **Boot.** Main process loads `out/main/index.js`, registers the IPC gate and the updater, then opens the window on `oc://renderer/index.html`.
2. **Project.** You open a folder. The path is the agent's working directory; every file operation the agent performs is scoped to it.
3. **Session.** Each conversation is a row in the local SQLite store. Messages stream from the agent over stdout, parsed as JSON events, rendered as they arrive.
4. **Tools.** The agent runs shell commands, edits files, and searches the tree. Approval prompts are handled in the window before anything destructive executes.
5. **Exit.** Child processes are swept on quit, scoped to deepcode's own `userData\cli` path. Nothing else on the machine is touched.

## Install

Portable, no installer required.

1. Download `deepcode-<version>-win-x64.zip` from [Releases](https://github.com/mmmidk/deepcode/releases/latest).
2. Extract to a folder you keep, for example `%LOCALAPPDATA%\Programs\deepcode`.
3. Run `deepcode.exe`.

Or use the included script, which copies the tree to that location, creates Start Menu and Desktop shortcuts, and repairs taskbar pins that point at a deleted extraction folder:

```powershell
powershell -ExecutionPolicy Bypass -File install.ps1
```

Do not run the app from inside a `.rar`/`.zip` viewer. Windows extracts it to a temporary folder that disappears, which breaks shortcuts and pins.

## Auto-update

deepcode updates itself from this repository's releases.

- On launch it waits 30 seconds, then checks `releases/latest/download/latest.json`.
- If the version is newer, it downloads the portable zip, verifies **SHA-256** and **size**, extracts to a staging folder next to the install, and offers a restart.
- On restart the old folder is renamed, the staged folder takes its place, and the app relaunches. The previous version is deleted after the swap.
- Checks repeat every 6 hours. Failures are logged to `%APPDATA%\dev.deepcode.desktop\update.log` and never block startup.
- The fallback path is the GitHub API if the `latest` asset is unavailable. Asset hosts are allowlisted; plain `http` is accepted only for localhost.

Update state is exposed to the UI over three channels: `dpc:update-status`, `dpc:update-check`, `dpc:update-apply`.

## Security

Controls that are on by default:

| Control | What it stops |
|---|---|
| IPC origin gate | Renderer must be `oc://renderer` (or the dev server). Any other frame calling an IPC handler is rejected. |
| Navigation lock | New windows and top-level navigation are denied. Links open in the system browser over `https` only. |
| Protocol validation | `deepcode://` deep links and the `xh` window parameter are validated against a strict pattern. |
| CLI sweep on quit | Child processes under `userData\cli` are terminated on exit. Scoped by path, never by image name. |
| Profile ACL | `userData` is restricted to the current user with `icacls`. |
| Update verification | SHA-256 plus byte count before extraction; archive paths are checked for traversal. |

There is no telemetry endpoint. Network traffic is what the agent does, plus the update check.

## Build from source

The repository carries the main-process source and the packaging scripts. The renderer bundle and the vendored dependencies are produced by the upstream build and are not checked in.

```bash
npm install

# pack a built app directory into app.asar
DEEPCODE_ASAR_SRC=./app DEEPCODE_ASAR_OUT=./win-unpacked/resources/app.asar node build/asar_pack.js

# stamp version + icon into the Electron binary
DEEPCODE_EXE=./win-unpacked/deepcode.exe node build/bump_exe.js

# install: copy to %LOCALAPPDATA%\Programs\deepcode, shortcuts, taskbar repair
powershell -File build/install.ps1 -Source ./win-unpacked -NoLaunch
```

`DEEPCODE_ASAR_SRC` must point at a directory with `package.json` at its root. Version comes from
`package.json` unless `DEEPCODE_VERSION` is set.

Layout:

```
src/main/       Electron main process, updater, security, window wiring
src/preload/    contextBridge surface
build/          asar packer, EXE stamper, install script
```

## Verifying the download

The updater checks the archive before it touches the install, and the same check works by hand:

```powershell
$zip = "deepcode-2.3.1-win-x64.zip"
(Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
# dc258db68e73bd75c1519c662ea3f095be009f792611f95f6bf68d6ac55db803
(Get-Item $zip).Length
# 322341200
```

`latest.json` in the release carries the same two values. A mismatch means the file was truncated or altered; do not install it.

## Requirements

- Windows 10 or 11, x64
- ~800 MB disk for the extracted app
- A project folder the agent can read and write

## License

MIT. See [LICENSE](LICENSE).
