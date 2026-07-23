# Bundled binaries — provenance & pin

This folder holds the FFmpeg sidecar shipped with SprocketStats. The binary is
**vendored** (committed to the repo), so builds are reproducible without a
network fetch. This file records exactly where it came from and how to verify or
update it.

## `ffmpeg-x86_64-pc-windows-msvc.exe`

| | |
|---|---|
| Project | [BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds) |
| Pinned release tag | `autobuild-2026-07-12-13-16` |
| Asset | `ffmpeg-N-125551-ga09be9b91e-win64-gpl.zip` |
| FFmpeg version | `N-125551-ga09be9b91e-20260712` (git commit `a09be9b91e`) |
| Variant | win64 **GPL** static build (includes libx264 + libx265) |
| License | GPL v3 — see [`../resources/ffmpeg/`](../resources/ffmpeg/) |
| SHA-256 (of the `.exe`) | `b6e37c0e4bf1c18bd019e8926c5809ecf734249bd48c227efacf019bd6528b92` |

Pinned download URL (stable — does **not** move like `latest`):

```
https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-07-12-13-16/ffmpeg-N-125551-ga09be9b91e-win64-gpl.zip
```

## Verify the vendored binary

```sh
sha256sum ffmpeg-x86_64-pc-windows-msvc.exe
# expected: b6e37c0e4bf1c18bd019e8926c5809ecf734249bd48c227efacf019bd6528b92
```

## Update to a newer build

1. Pick a specific `autobuild-YYYY-MM-DD-HH-MM` release (never `latest`, which rotates).
2. Download its `...win64-gpl.zip` asset, unzip.
3. Copy `bin/ffmpeg.exe` here as `ffmpeg-x86_64-pc-windows-msvc.exe`.
4. Copy `LICENSE.txt` to `../resources/ffmpeg/LICENSE.txt`.
5. Update this file (tag, asset, version/commit, SHA-256) **and** the version/
   commit/URL in `../resources/ffmpeg/SOURCE-OFFER.txt` so the GPL
   corresponding-source offer keeps matching the shipped binary.

## Notes

- Target: **Windows x64 only.** No macOS/Linux sidecars are bundled; the app's
  `bundle.targets` is set to Windows (`nsis`) accordingly.
- Keep the **GPL** variant (has x264/x265), never the `-nonfree` variant (that one
  is not redistributable).
- The binary is invoked as a subprocess (Tauri sidecar), not linked — this is what
  keeps the app's own license independent of FFmpeg's GPL.
