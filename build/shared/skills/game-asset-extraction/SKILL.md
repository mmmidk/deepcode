---
name: game-asset-extraction
description: "Asset and save extraction: archive formats, texture and audio codecs, and save-file decoding."
category: game-cheats
---

# Asset and Save Extraction

Getting files out of a game, and getting state out of a save. Offline tooling - local files, local scripts.

## 1. Identify the engine first

| Marker | Engine | Archive |
|---|---|---|
| `UnityPlayer.dll`, `*_Data/` | Unity | `resources.assets`, `*.bundle`, `globalgamemanagers` |
| `Engine/Binaries`, `*.pak` | Unreal | `.pak`, `.utoc`/`.ucas` (IoStore) |
| `Godot` in binary, `*.pck` | Godot | `.pck` |
| `data/`, `*.arc`, `*.bin` | custom | per title |
| `libGDX`, `*.atlas` | libGDX | `*.pack` + PNG |
| `RPG_RT.ini` | RPG Maker | `*.rgssad`, `*.rpgmvp` |

The engine determines the toolchain. Guessing costs more time than confirming with `strings` on the executable and a directory listing.

## 2. Unity

Files: `Game_Data/resources.assets`, `Game_Data/StreamingAssets/`, `*.bundle`.

```bash
# enumerate
AssetStudioModCLI "Game_Data" -o out --types Texture2D,TextAsset,AudioClip,Mesh
# one asset by name
AssetStudioModCLI "Game_Data" -o out --filter-by-name "player" --types Texture2D
```

`resources.assets` is a serialized file: a header, a type tree, then objects at offsets. Textures are usually DXT1/DXT5 or ASTC; `AssetStudio` converts to PNG. Audio is `AudioClip` with either raw PCM or FMOD (`FSB5`) payload.

Bundles (`.bundle`, `*.ab`) are compressed with LZ4 or LZMA. `AssetStudio` handles both; `UnityPy` is the scripted path:

```python
import UnityPy
env = UnityPy.load("Game_Data/resources.assets")
for obj in env.objects:
    if obj.type.name == "Texture2D":
        obj.read().image.save(f"out/{obj.path_id}.png")
```

Encrypted bundles: Unity supports a custom `AssetBundle` decryptor set at build time. The key is in the executable; find the function passed to `AssetBundle.SetAssetBundleDecryptKey` or the `ArchiveStorage` override.

## 3. Unreal

Legacy `.pak`:

```bash
# list
repak list game.pak
# extract
repak unpack game.pak -o out
```

Encrypted `.pak` (AES-256): the key is 32 bytes in the executable, usually near the `0x` string constant or in `DefaultCrypto.ini`. `repak` takes `--aes-key`.

IoStore (`.utoc` + `.ucas`, UE5): `retoc` or `FModel` with a `.usmap` mapping file for the version. Without a matching `.usmap`, property names are unreadable but the raw objects still extract.

Textures: `.uasset` with a `Texture2D` export, BC1/BC3/BC7 or ASTC. `FModel` exports PNG directly. Meshes: `.uasset` with `StaticMesh`, exported as glTF.

## 4. Godot

`.pck` is a flat archive: magic `GDPC`, version, then a file table of `(offset, size, md5, path)`.

```bash
# Godot 4
godotpcktool -a game.pck -o out
# Godot 3
godotpcktool --extract game.pck out
```

Scripts inside a `.pck` are `.gdc` (bytecode) or `.gd` (source). Godot 4 bytecode is not trivially decompilable; `.gd` source ships in many exports.

## 5. Custom archives

Work from the header:

1. Open in a hex editor. Look for a magic, a count, then repeating `(offset, size)` pairs.
2. If offsets are absolute, the table is at the top; if relative, they are from the file start.
3. If entries look compressed, try zlib (`78 9C`), LZ4 (`04 22 4D 18`), Zstandard (`28 B5 2F FD`), Oodle (no magic, entropy-coded).
4. Oodle: use `oo2core` from the shipped DLL, or `UnrealPak` with the matching Oodle version. Version mismatch produces garbage, not an error.

Validate the table before writing an extractor: `offset + size <= filesize` for every entry, and offsets monotonically increasing. A table that fails either check is not the table you think it is.

## 6. Textures

| Format | Magic | Convert |
|---|---|---|
| DDS | `DDS ` | `texconv`, ImageMagick |
| KTX2 | `AB 4B 54 58` | `toktx`, `basisu` |
| ASTC | `13 AB A1 5C` | `astcenc` |
| PVR | `PVR\x03` | `PVRTexTool` |
| BC7 | inside DDS | `texconv -f BC7_UNORM` |

`texconv -f R8G8B8A8_UNORM -ft png -o out in.dds` is the universal escape hatch: decode to RGBA8, then PNG.

## 7. Audio

| Container | Tool |
|---|---|
| FSB5 (FMOD) | `fsbext`, `vgmstream` |
| Wwise `.bnk` + `.wem` | `ww2ogg` + `revorb`, or `vgmstream` |
| Ogg Vorbis | direct |
| ADPCM (WAV) | `sox` |
| Unity `AudioClip` | `UnityPy` `samples` |

`vgmstream-cli` handles FSB5, Wwise, and most console formats in one binary. Convert to WAV, then to whatever you need.

## 8. Save files

Ordered by ease:

| Type | Signature | Approach |
|---|---|---|
| JSON / XML | `{`, `<?xml` | open directly |
| MessagePack | `0x80-0x8F` first byte | `msgpack` decoder |
| Protobuf | field headers | `protoc --decode_raw` |
| Custom binary | none | diff two saves |
| Encrypted | high entropy, no structure | key in the binary |
| Compressed | zlib/LZ4 magic | decompress first |

The diff method is the fastest route for a custom format: make one change in game, save, save again after a second change, diff the bytes. Fields that move together are one record. A single changed byte is a flag; a 4-byte change is a counter or an id.

```python
a = open('save1.bin','rb').read()
b = open('save2.bin','rb').read()
for i,(x,y) in enumerate(zip(a,b)):
    if x != y:
        print(f"{i:#06x}: {x:#04x} -> {y:#04x}")
```

Checksums: most saves end with a CRC32 or a hash over the payload. Recompute after editing or the game rejects the save. Find it by changing one byte in the payload and seeing which trailing bytes change on the next in-game save.

Steam Cloud and platform sync will overwrite a hand-edited save. Disable sync before editing, or edit while the game and the client are closed.

## 9. Repacking

Only repack what the game reads back. A texture swap is low risk; a modified archive with a wrong table is a crash on load.

1. Extract, modify, rebuild with the same tool and the same flags.
2. Keep the original archive; never overwrite in place.
3. Verify the rebuilt archive's size and entry count against the original.
4. Load the game and confirm the asset appears before changing anything else.

## 10. Failure table

| Symptom | Cause |
|---|---|
| Extracted texture is noise | wrong codec or missing mip offset |
| Mesh has no skeleton | exported without the `SkeletalMesh` companion |
| Game crashes on load after repack | table offsets not recomputed |
| Save rejected | checksum not recomputed |
| Save reverts | cloud sync overwrote it |
| Oodle output is garbage | Oodle version mismatch |
