---
name: game-hacking-memory
description: "Live game process work: handles, pointer chains, entity walks, bone ESP, and overlay rendering."
category: game-cheats
---

# Game Memory Work

Runtime inspection and modification of a local game process. Everything here is offline tooling - no service, no key, no account.

## 1. External vs internal

| | External | Internal |
|---|---|---|
| Access | `OpenProcess` + `ReadProcessMemory` | DLL loaded into the target |
| Cost per read | 1-5 µs, batchable | direct deref |
| Render | separate overlay window | hook `Present` / swapchain |
| Visible to anti-cheat | handle + cross-process reads | module list, thread start |
| Good for | ESP, radar, read-only scans | aim assist, function hooks, patches |

Default to external. Go internal only when the feature needs to call or hook a function.

## 2. Handle and privilege

```cpp
HANDLE openGame(DWORD pid) {
    HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_VM_READ |
                           PROCESS_VM_WRITE | PROCESS_VM_OPERATION, FALSE, pid);
    if (!h) {
        // 5 = access denied: enable SeDebugPrivilege, then retry
        enablePrivilege(SE_DEBUG_NAME);
        h = OpenProcess(PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION, FALSE, pid);
    }
    return h;
}
```

`PROCESS_QUERY_LIMITED_INFORMATION` survives protected-process ACLs where `PROCESS_QUERY_INFORMATION` fails. Elevation is required for a game running elevated; a non-elevated reader cannot open an elevated writer.

## 3. Module base

```cpp
uintptr_t moduleBase(DWORD pid, const wchar_t* name) {
    HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid);
    if (snap == INVALID_HANDLE_VALUE) return 0;
    MODULEENTRY32W me{ sizeof(me) };
    uintptr_t base = 0;
    if (Module32FirstW(snap, &me)) {
        do {
            if (_wcsicmp(me.szModule, name) == 0) { base = (uintptr_t)me.modBaseAddr; break; }
        } while (Module32NextW(snap, &me));
    }
    CloseHandle(snap);
    return base;
}
```

`CreateToolhelp32Snapshot` misses modules in some protected targets. Fallback: `EnumProcessModulesEx(h, ..., LIST_MODULES_ALL)` and `GetModuleBaseNameW`.

ASLR means never hardcode a module base. Hardcode only the RVA, resolve base at runtime.

## 4. Pointer chains

A static offset is a module RVA that holds a pointer to a pointer to the value. Resolve level by level:

```cpp
uintptr_t resolve(HANDLE h, uintptr_t base, std::initializer_list<uintptr_t> chain) {
    uintptr_t addr = base;
    for (uintptr_t off : chain) {
        if (!addr) return 0;
        if (!ReadProcessMemory(h, (LPCVOID)(addr + off), &addr, sizeof(addr), nullptr)) return 0;
    }
    return addr;
}
```

Rules that save hours:

- A failed read returns 0, not stale data. Check every level.
- Chain depth beyond 4 usually means you scanned the wrong structure.
- Cheat Engine pointer scan output is a *candidate list*; re-verify across two restarts before shipping.
- Prefer a signature scan over a static offset when the offset moves per patch. Signatures are 8-20 bytes of unique code around the access site.

## 5. Engine layouts

| Engine | Entity list | Notes |
|---|---|---|
| Source 2 | chunked list, 0x200 entries per chunk | `dwEntityList`, `dwLocalPlayerPawn`, `dwViewMatrix` |
| Source 1 | flat array, fixed stride | `dwEntityList` + `m_iHealth`, `m_iTeamNum` |
| Unreal | `GWorld -> PersistentLevel -> Actors` (TArray) | `GNames`, `GObjects` for reflection |
| Unity mono | class statics via `mono_class_get_field_from_name` | `mono-2.0-bdwgc.dll` |
| Unity il2cpp | `GameAssembly.dll` + `global-metadata.dat` | static fields off the class, not the object |
| Custom | Cheat Engine scan | ship stride + base as config, not constants |

Keep every offset in one named block or a JSON file with the build id that produced it. Scattered offsets are the main cause of "worked yesterday".

## 6. View matrix and world-to-screen

Source-style row-major 4x4:

```cpp
bool w2s(const float m[16], const float p[3], float out[2], int w, int h) {
    float cw = m[12] * p[0] + m[13] * p[1] + m[14] * p[2] + m[15];
    if (cw < 0.001f) return false;                 // behind camera
    float cx = m[0] * p[0] + m[1] * p[1] + m[2]  * p[2] + m[3];
    float cy = m[4] * p[0] + m[5] * p[1] + m[6]  * p[2] + m[7];
    out[0] = (w * 0.5f) * (1.0f + cx / cw);
    out[1] = (h * 0.5f) * (1.0f - cy / cw);        // screen Y is flipped
    return true;
}
```

Unreal: build the matrix from camera rotation + FOV instead of reading a matrix, or read `PlayerCameraManager` POV. Unity: `view * proj`, origin bottom-left, invert Y.

## 7. Bones

Bone arrays are either a fixed stride of `float3` or a transform hierarchy. For hierarchy-based engines (Unity, Unreal) you must compose parent transforms; reading a bone position directly gives a local coordinate.

Common indices: head 8-10, neck 5-7, spine 3-5, pelvis 0-2, feet 75-85. Indices differ per rig - dump the array and eyeball the skeleton in the overlay before trusting a number.

## 8. Aim math

```cpp
float angleTo(const float from[3], const float to[3], float out[2]) {
    float d[3] = { to[0]-from[0], to[1]-from[1], to[2]-from[2] };
    float hyp = sqrtf(d[0]*d[0] + d[1]*d[1]);
    out[0] = atan2f(-d[2], hyp) * (180.0f / 3.14159265f);  // pitch
    out[1] = atan2f(d[1], d[0]) * (180.0f / 3.14159265f);  // yaw
    return sqrtf(hyp*hyp + d[2]*d[2]);
}
```

Smoothing: divide the delta by a factor, never clamp per-frame without accounting for frame time. FOV gate in degrees, not pixels - pixels change with resolution and FOV.

## 9. Overlay

`WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOPMOST | WS_EX_TOOLWINDOW` on a borderless window sized to the game's client rect. D3D11 swapchain with `DXGI_SWAP_EFFECT_DISCARD`, `AlphaMode = DXGI_ALPHA_MODE_PREMULTIPLIED`, clear to `0,0,0,0`.

Re-poll the game window rect every frame; alt-tab and borderless-fullscreen change it without a resize message reaching you.

## 10. Detection surface

| Vector | Mitigation cost |
|---|---|
| Handle enumeration | ObRegisterCallbacks strip (kernel) |
| Module list | manual map / unbacked memory |
| Thread creation | thread hijack, no `CreateRemoteThread` |
| RPM pattern | fewer, larger reads; avoid page-by-page polling |
| Overlay window | separate process, no injected module |
| Signature of your code | mutate constants, no fixed strings |

Name the protection layer before designing. If the target ships a kernel driver with handle stripping, an external read tool loses; plan for manual mapping or a different vector.

## 11. Tooling

- Cheat Engine: value scan, pointer scan, structure dissect, Lua for scripting scans.
- ReClass.NET: node graph over a live process, export C struct.
- x64dbg: hardware breakpoints on the value's address to find the writing instruction.
- IDA / Ghidra / Binary Ninja: static map of the function that reads the structure.
- ImGui + D3D11: overlay UI.

## 12. Failure table

| Symptom | Cause |
|---|---|
| Read returns 0 | stale pointer, process exited, or wrong module base |
| Value correct then zero | structure reallocated; re-resolve the chain each frame |
| ESP drifts from models | stale view matrix, or a prediction offset |
| Crash on write | writing a code page; use `VirtualProtectEx` first |
| Works on one machine | hardcoded base or offset from a different build |
