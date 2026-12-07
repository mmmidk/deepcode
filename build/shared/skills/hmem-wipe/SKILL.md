---
name: hmem-wipe
description: "In-memory wipe: heaps, string buffers, crash dumps, pagefile, hibernation image."
category: trace-wiping
---

# In-Memory Artifact Wipe

Disk cleanup is the easy half. The interesting half is what the OS keeps in RAM and on the pagefile.

## 1. What survives in memory

- process heap and private commit: plaintext keys, decrypted configs, tokens, paths
- freed-but-unzeroed allocations inside a live process
- crash dumps written to disk on fault
- pagefile / swap: every page the working set evicted
- hiberfil.sys: full physical memory snapshot
- kernel pool: network buffers, registry hive pages, cached file data
- GPU memory: window surfaces, decoded frames

## 2. In-process wipe

Zero before free. A free without a zero leaves the data in the allocator's freelist.

```c
/* the compiler may elide a plain memset on a dead buffer */
static void secure_zero(void *p, size_t n) {
    volatile unsigned char *v = (volatile unsigned char *)p;
    while (n--) *v++ = 0;
}
```

On Windows also use `RtlSecureZeroMemory`; on Linux `explicit_bzero`. Both are compiler barriers.

Rules:
- wipe the buffer, then the length variable, then the pointer
- wipe stack copies too: the key was passed by value somewhere
- wipe after the last use, not at scope exit, if the scope is long
- do not wipe a buffer another thread still reads; join first

```powershell
# confirm a secret is gone from a live process working set
# (run against your own test process, not a production one)
Get-Process -Id $pid | Select-Object -ExpandProperty WorkingSet64
```

## 3. Dumps

Disable automatic dump creation before doing anything sensitive, then remove existing dumps.

```powershell
# stop the OS from writing a dump on crash
Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl' -Name CrashDumpEnabled -Value 0
# remove dumps already on disk
Remove-Item "$env:LOCALAPPDATA\CrashDumps\*" -Force -ErrorAction SilentlyContinue
Remove-Item "C:\Windows\Minidump\*" -Force -ErrorAction SilentlyContinue
Remove-Item "C:\Windows\MEMORY.DMP" -Force -ErrorAction SilentlyContinue
```

```bash
# linux
ulimit -c 0
rm -rf /var/crash/* /var/lib/systemd/coredump/* 2>/dev/null
sysctl -w kernel.core_pattern='|/bin/false'
```

## 4. Pagefile and hibernation

```powershell
# disable hibernation: removes hiberfil.sys and its memory image
powercfg -h off
# pagefile: clear on shutdown, or move to a volume you will wipe
Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Memory Management' -Name ClearPageFileAtShutdown -Value 1
```

Clear-on-shutdown only helps at the next clean shutdown. For immediate effect, disable the pagefile
entirely on the sensitive volume, reboot, then re-enable with a fixed size.

## 5. Kernel and driver buffers

User-mode wipes cannot reach pool allocations owned by a driver. For those:

- close the handle and let the driver free; most zero on free, many do not
- for network buffers, flush the socket and wait for the receive queue to drain
- for cached file data, clear the standby list with a cache-clear call or a reboot

```powershell
# drop standby cached pages for a specific file (requires admin + RAMMap-style API)
# simplest reliable path: reboot after the sensitive window closes
```

## 6. Verification

Do not assume. Read the memory back.

1. allocate a canary string, run the wipe path, scan the process working set for the canary
2. repeat with a heap spray after the wipe to force reuse
3. check the pagefile for the canary after forcing eviction
4. check for a dump file with a fresh timestamp

If the canary is still findable, the wipe is incomplete. Find the copy that survived: stack, static
buffer, cached string, or allocator freelist.

## Failure modes

- **memset elided.** Optimiser removes a dead-store. Use a volatile loop or the platform call.
- **Wipe before last use.** A logging or telemetry path still holds the buffer.
- **Wipe one copy.** Keys get copied into TLS, into a closure, into a formatted message.
- **Forgetting the pagefile.** The plaintext was evicted to disk before the wipe ran.
