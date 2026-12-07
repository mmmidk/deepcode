---
name: romhacking-gearsystem
description: "ROM hacking on Gearsystem-class emulators: mappers, banks, Z80 memory maps, and patched builds."
category: game-cheats
---

# ROM Hacking - Gearsystem and Sega 8-bit

Gearsystem emulates Master System, Game Gear, SG-1000 and ColecoVision on a Z80. This covers reading, modifying and rebuilding a ROM, plus the emulator hooks that make the loop fast. Local only - no key, no signup.

## 1. Platform facts

| Platform | CPU | VRAM | Screen | ROM header |
|---|---|---|---|---|
| Master System | Z80 @ 3.58 MHz | 16 KB | 256x192 | `TMR SEGA` at `0x7FF0` |
| Game Gear | Z80 @ 3.58 MHz | 16 KB | 160x144 | `TMR SEGA` at `0x7FF0` |
| SG-1000 | Z80 @ 3.58 MHz | 16 KB | 256x192 | none |
| ColecoVision | Z80 @ 3.58 MHz | 16 KB | 256x192 | none |

ROM size is a power of two: 32 KB, 64 KB, 128 KB, 256 KB, 512 KB. Anything else is padded or truncated and some mappers will misbehave.

## 2. Memory map (Master System / Game Gear)

```
0x0000-0x3FFF  slot 0   (first 16 KB of ROM on boot; bankable via mapper)
0x4000-0x7FFF  slot 1   (bankable)
0x8000-0xBFFF  slot 2   (bankable on 512 KB mappers, otherwise RAM mirror)
0xC000-0xDFFF  cartridge RAM (8 KB, battery-backed on some carts)
0xE000-0xFFFF  work RAM (8 KB, mirrored)
```

I/O:

```
0x3E  port 0x3E  memory control (slot 2 enable, card enable, BIOS enable)
0x3F  port 0x3F  I/O control (controller port direction)
0xBF  port 0xBF  VDP data
0xBE  port 0xBE  VDP register select
0x7E  port 0x7E  PSG
0xDC  port 0xDC  controller 1
0xDD  port 0xDD  controller 2
0x00  port 0x00  bank select for slot 0 (Sega mapper)
0x01  port 0x01  bank select for slot 1
0x02  port 0x02  bank select for slot 2
```

## 3. Mappers

| Mapper | Size | Bank register | Notes |
|---|---|---|---|
| Sega | <= 512 KB | `0xFFFD` (slot 0), `0xFFFE` (slot 1), `0xFFFF` (slot 2) | most first-party carts |
| Codemasters | <= 512 KB | writes to `0x0000`, `0x4000`, `0x8000` | no RAM |
| SG-1000 | <= 48 KB | none | flat |
| Korean | varies | `0xA000` | rare |

Sega mapper bank registers live at the top of work RAM (`0xFFFD-0xFFFF`). Writing a bank number there remaps the slot on the next fetch. Bank granularity is 16 KB.

To read the current bank from a save state: `state.ram[0x1FFD]`, `state.ram[0x1FFE]`, `state.ram[0x1FFF]` (work RAM offset `0xC000` subtracted).

## 4. Header

```
0x7FF0  8 bytes  "TMR SEGA"
0x7FF8  2 bytes  checksum (little endian, sum of bytes with carry)
0x7FFA  2 bytes  product code (BCD) + version nibble
0x7FFC  1 byte   region / system
0x7FFD  1 byte   ROM size code
0x7FFE  2 bytes  0x0000 padding
```

Region byte: `0x3` SMS export, `0x4` SMS Japan, `0x5` GG export, `0x6` GG Japan, `0x7` GG export (some revisions). Gearsystem uses this to pick the system; a wrong byte boots the wrong video mode.

Size code: `0x0A` = 32 KB, `0x0B` = 64 KB, `0x0C` = 128 KB, `0x0D` = 256 KB, `0x0E` = 512 KB.

Fix the checksum after any edit or some emulators refuse the ROM:

```python
def fix_header(rom):
    rom = bytearray(rom)
    total = sum(rom) & 0xFFFF
    rom[0x7FF8:0x7FFA] = total.to_bytes(2, 'little')
    return bytes(rom)
```

## 5. Emulator hooks

Gearsystem exposes the pieces needed for a fast loop:

| Need | Hook |
|---|---|
| Step one instruction | `CPU::Step()` |
| Read work RAM | `Memory::Read(0xC000 + off)` |
| Watch a value | breakpoint on the write, not a poll |
| Save state | `SaveState` / `LoadState` buffer |
| Trace execution | log `PC` + opcode per step, cap at 5M steps |
| Rewind | ring buffer of save states, 1 per frame |

Polling a RAM address every frame is the slow path. Set a write breakpoint on the address, run, and log the `PC` of the writing instruction. That gives you the function that owns the value in one pass.

## 6. Static analysis

- `z80dasm -a -l -t rom.bin -o rom.asm` - flat disassembly.
- Ghidra: import as raw binary, base `0x0000`, processor `Zilog Z80`.
- Banked ROMs: split into 16 KB banks first, disassemble each, then resolve cross-bank calls by hand.
- Look for the VDP write pattern: `LD A,n` / `OUT (0xBF),A` with `0xBE` register select above it. Sprite attribute table writes identify the render loop.

## 7. Graphics

Tiles are 4 bits per pixel, 8x8, 32 bytes each, planar: 4 bytes per row (bitplane 0 then bitplane 1 interleaved per row).

```
row n: byte[n*4+0] = plane0 low, byte[n*4+1] = plane1 low,
       byte[n*4+2] = plane0 high, byte[n*4+3] = plane1 high
```

Palette is 6-bit RGB, 2 bits per channel, 16 entries at VDP registers. `0x00` is transparent for sprites, not for background.

To find a tile: read VRAM at `0x0000-0x3FFF` in a save state, dump as raw, open at 8 bytes wide with the planar decoder. Editing a tile in the ROM means finding the same 32 bytes in the ROM image - they are stored uncompressed on most first-party carts and LZ-compressed on later ones.

## 8. Patch formats

| Format | Use |
|---|---|
| IPS | <= 16 MB, no checksum, no metadata |
| BPS | any size, includes source and target checksums |
| xdelta3 | large ROMs, best compression |

Ship BPS. It refuses to apply to the wrong source ROM, which is the failure that produces "your hack is broken" reports.

```bash
# apply
flips --apply patch.bps original.sms hacked.sms
# create
flips --create original.sms hacked.sms patch.bps
```

## 9. Working loop

1. Copy the ROM to `work/base.sms`. Never edit the original.
2. `sha1sum` it and write the hash into the project README. Every patch is against that hash.
3. Load in Gearsystem, save state at the point you care about.
4. Breakpoint the value, step to the writer, read the instruction.
5. Patch the instruction or the data table in a copy.
6. Rebuild the header checksum.
7. Run the state again; confirm the change and confirm nothing else moved.
8. Produce a BPS against the original.

## 10. Failure table

| Symptom | Cause |
|---|---|
| Black screen after edit | checksum wrong, or region byte changed |
| Boots as Game Gear | region byte `0x5`/`0x6`/`0x7` |
| Garbage graphics | bank remap shifted; a pointer now lands in another bank |
| Emulator refuses ROM | size not a power of two, or header stripped |
| Patch applies but nothing changes | patched a copy that was never loaded |
