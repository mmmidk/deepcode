# Security policy

## Reporting

Open a private security advisory on this repository, or email the address on the
`mmmidk` GitHub profile. Include the version, the Windows build, and the steps to
reproduce. Do not open a public issue for a vulnerability.

Expect an acknowledgement within 72 hours. Confirmed issues get a fix in the next
release; the advisory is published after the fix ships.

## Scope

In scope:

- the Electron main process in `src/main/`
- the preload bridge in `src/preload/`
- the updater: feed parsing, archive verification, the swap script
- the install and shortcut scripts in `build/`

Out of scope:

- the upstream agent binary and the renderer bundle, which are built from
  separate sources and shipped as artifacts
- issues that require an already-compromised machine
- reports produced only by a scanner with no reproduction

## What the app already does

- The updater verifies SHA-256 and byte length before it extracts anything, and
  only accepts asset URLs on allowlisted hosts.
- IPC handlers reject calls that do not come from the app origin.
- New windows and top-level navigation are denied; external links open over
  HTTPS only.
- `userData` is ACL-restricted to the current user.
- No telemetry endpoint exists. The only outbound call that is not agent work is
  the update check.
