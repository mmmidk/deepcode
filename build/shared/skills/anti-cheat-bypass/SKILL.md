---
name: anti-cheat-bypass
description: "Anti-cheat surface work: handle stripping, integrity checks, driver layers, and detection triage."
category: game-cheats
---

# Anti-Cheat Surface Work

What a modern anti-cheat actually checks, and where each check lives. Local research tooling - no service, no key.

## 1. What is running

| Product | Layer | Kernel driver | Signature |
|---|---|---|---|
| Easy Anti-Cheat | user + kernel | `EasyAntiCheat.sys` | `EAC` |
| BattlEye | user + kernel | `BEDaisy.sys` | `BE` |
| Vanguard | kernel, boot-start | `vgk.sys` | `Riot` |
| Ricochet | kernel | `Ricochet.sys` | `Activision` |
| VAC | user, server-side | none | `Valve` |
| GameGuard | kernel | `GameMon.des` | `INCA` |
| XignCode3 | user + kernel | `xigncode.sys` | `Wellbia` |

Kernel-backed products start before the game and stay after it exits. User-mode-only products (VAC) are the easy lane: they cannot see kernel state, so they rely on signatures and server-side statistics.

## 2. Detection categories

| Category | Mechanism | What it looks at |
|---|---|---|
| Handle | `ObRegisterCallbacks` | `OpenProcess` on the protected PID |
| Module | `PsLoadImageNotifyRoutine` | image loads, unbacked memory |
| Thread | `PsSetCreateThreadNotifyRoutine` | `CreateRemoteThread`, APC injection |
| Integrity | hash of `.text`, page checksums | patched code pages |
| Signature | byte patterns in memory | known cheat strings and code |
| Window | `EnumWindows` | overlay class names, `WS_EX_LAYERED` |
| Input | raw input timing, `SendInput` | synthetic input, inhuman deltas |
| Behaviour | server-side statistics | hit rate, reaction time, crosshair path |
| Environment | hypervisor, debugger, VM | `CPUID`, `KUSER_SHARED_DATA` |

Name which categories the target uses before designing anything. A bypass for handle stripping does nothing against a server-side statistical check.

## 3. Handle stripping

`ObRegisterCallbacks` with `OB_OPERATION_HANDLE_CREATE` on `PsProcessType` lets a driver strip `PROCESS_VM_READ` and `PROCESS_VM_WRITE` from any handle opened on the protected process. The caller gets a handle with fewer rights and no error.

Consequences:

- `OpenProcess(PROCESS_VM_READ)` succeeds but every `ReadProcessMemory` fails with `ERROR_ACCESS_DENIED`.
- `PROCESS_QUERY_LIMITED_INFORMATION` usually survives, so you can still enumerate modules and get the image path.
- Your own driver can register a callback and pre-empt, but callback order is registration order and the anti-cheat registers first at boot.

Practical routes past handle stripping, in order of cost:

1. **Do not open a handle.** Read physical memory through a driver you load, mapping the target's pages by CR3. Highest capability, highest footprint.
2. **Duplicate an existing handle.** Find a process that already holds a full-rights handle to the target and duplicate it with `DuplicateHandle`. Requires a handle with `PROCESS_DUP_HANDLE` on the holder.
3. **Use a kernel-mode read.** Your driver calls `MmCopyVirtualMemory` against the target's EPROCESS. No user-mode handle is created, so the callback never fires.
4. **Read from the target's own context.** Inject a thread, read locally, write results out. Handle check does not apply, thread creation check does.

## 4. Manual mapping

`LoadLibrary` is visible to `PsLoadImageNotifyRoutine` and lands in the PEB module list. Manual mapping avoids both:

1. `VirtualAlloc` in the target with `MEM_COMMIT | MEM_RESERVE`, `PAGE_EXECUTE_READWRITE`.
2. Copy the PE headers and sections to the right RVAs.
3. Resolve imports yourself - walk the target's PEB `InLoadOrderModuleList`, parse each export directory.
4. Apply base relocations if the image is not at its preferred base.
5. Call `DllMain(DLL_PROCESS_ATTACH)` through `CreateRemoteThread` or a thread hijack.
6. Wipe the PE header (`IMAGE_DOS_HEADER` and `IMAGE_NT_HEADERS`) so a memory scan finds no `MZ`.

Residual signals: an unbacked executable region with no file on disk (`PAGE_EXECUTE_READWRITE` is a red flag on its own - re-protect to `PAGE_EXECUTE_READ` after relocating), and a thread whose start address is outside any known module.

## 5. Integrity checks

Self-hashing compares a page's bytes to a stored hash. Defeat it by hashing the original bytes rather than avoiding the patch:

- Copy the original page to a shadow buffer at load time.
- Hook the hashing function and return the shadow hash.
- Or patch only data, never code - data pages are usually excluded from the hash.

`VirtualProtect` toggling is visible. Prefer a hardware breakpoint (`DR0-DR3`) over a software `INT3` patch when you only need to observe.

## 6. Signatures

Byte patterns for known tools are the cheapest check and the most commonly missed. Assume the following are scanned:

- ASCII and UTF-16 strings: `aimbot`, `esp`, `wallhack`, `triggerbot`, `imgui`, `minhook`, `detours`.
- Class and function names from public cheat sources.
- Section names (`.themida`, `.vmp0`).
- Import table entries (`DirectInput8Create` from a non-game module).

Strip strings, rename symbols, and avoid public base code. `imgui` is scanned specifically because most overlays use it - the window class `ImGui` and the string `imgui.ini` are both reliable fingerprints.

## 7. Environment checks

| Check | Reads | Answer |
|---|---|---|
| Debugger | `PEB->BeingDebugged`, `NtQueryInformationProcess` | clear the flag, hook the query |
| Hypervisor | `CPUID.1:ECX[31]` | 1 means running under a hypervisor |
| VM | `CPUID` hypervisor vendor, `KUSER_SHARED_DATA` | 12-char vendor string |
| Timing | `rdtsc` delta across a call | a breakpoint inflates it |
| Page guard | `PAGE_GUARD` on a code page | triggers on execute |

`CPUID` leaf `0x40000000` returns the hypervisor vendor string: `Microsoft Hv`, `KVMKVMKVM`, `VMwareVMware`, `XenVMMXenVMM`. Presence is the signal; masking it means intercepting `CPUID` itself, which is a VM-exit under any hypervisor.

## 8. Overlay strategy

An injected overlay is the highest-signal artifact you can ship. Alternatives, best first:

1. **Separate process, `WS_EX_LAYERED | WS_EX_TRANSPARENT`, no injection.** No module in the target, no thread in the target. Only window enumeration sees it - use a random class name and no `imgui` strings.
2. **External render to a shared texture** (`D3D11` shared handle). One process renders, the overlay process presents. No code in the target.
3. **Injected overlay.** Only when the feature requires in-process state. Manual map, re-protect pages, no ImGui window class.

## 9. Test loop

Build a detection triage before building the bypass:

1. Enumerate what the anti-cheat loads: `driverquery /v`, `fltmc`, `Get-CimInstance Win32_SystemDriver`.
2. Watch handle rights: open the target with `PROCESS_VM_READ` and read `GrantedAccess` via `NtQueryObject`. If it lacks `0x10`, stripping is active.
3. Watch image loads: `ETW` provider `Microsoft-Windows-Kernel-Process` or a `PsLoadImageNotifyRoutine` in your own driver.
4. Run the tool for 10 minutes offline, then check the anti-cheat log directory (`%ProgramData%\<product>\`).
5. Only then test live, and only with a throwaway account.

## 10. Failure table

| Symptom | Cause |
|---|---|
| `OpenProcess` returns a handle, reads fail | handle stripping |
| Tool works, ban after 2 hours | server-side statistics, not a client check |
| Crash on inject | wrong architecture (x86 into x64) or missing relocations |
| Detected on second launch only | first launch wrote a file or registry key that is scanned |
| Works in windowed, fails fullscreen | overlay not tracking the swapchain on exclusive fullscreen |
