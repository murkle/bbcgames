# BBC Micro Games & SN76489 Sound Library

Playable BBC Micro game conversions in JavaScript and a reusable, cycle-accurate BBC Micro **TI SN76489 + MOS `SOUND`/`ENVELOPE` + Speech DAC** sound library available in both **pure JavaScript** and **Java compiled to WebAssembly GC via Google J2Wasm**.

**Live site:** <https://murkle.github.io/bbcgames/>

## Live Pages
| Page | URL | Source &amp; Docs |
| --- | --- | --- |
| Games & Demos Launcher | <https://murkle.github.io/bbcgames/> | [`index.html`](index.html) |
| **Knight Lore** (BBC/Spectrum Modes + J2Wasm Audio) | <https://murkle.github.io/bbcgames/games/knight-lore/> | [`KnightLore_BBC.asm`](games/knight-lore/KnightLore_BBC.asm) &middot; [BBC vs Spectrum &amp; Fixes](games/knight-lore/README.md) |
| **Acornsoft Tetrapod** (Bug-Fixed 1984 Port + MODE 7/1 + J2Wasm Audio) | <https://murkle.github.io/bbcgames/games/tetrapod/> | [6502 Disassembly](https://github.com/murkle/AcornsoftTetrapod) &middot; [Fixes](games/tetrapod/README.md) |
| **Galactic Firebird V2** (Bug-Fixed 1983 Port + MODE 7/2 + Pixel ML + J2Wasm Audio) | <https://murkle.github.io/bbcgames/games/galactic-firebird/> | [`GalacticFirebirdV2.asm`](games/galactic-firebird/GalacticFirebirdV2.asm) &middot; [Notes](games/galactic-firebird/README.md) |
| **BBC MODE 7 (SAA5050) & Bitmap Video Demo** | <https://murkle.github.io/bbcgames/demos/bbc-video/> | [`bbc_mode7.js`](lib/bbc-mode7/bbc_mode7.js) &middot; [`bbc_video.js`](lib/bbc-video/bbc_video.js) |
| **BBC Sound & Speech Demo (Google J2Wasm)** | <https://murkle.github.io/bbcgames/demos/bbc-sound/wasm.html> | [Sound Library Docs](lib/bbc-sound/README.md) |
| **BBC Sound & Speech Demo (Pure JS)** | <https://murkle.github.io/bbcgames/demos/bbc-sound/> | [`bbc_sound.js`](lib/bbc-sound/js/bbc_sound.js) |

All three games are independently installable **Progressive Web Apps (PWAs)** (each with its own unique manifest `id`, non-overlapping `scope`, and custom icon) backed by a shared offline-first Service Worker so they launch and play **100% offline** on desktop, iOS, and Android. They also support clean **F11 fullscreen** (and touch double-tap fullscreen), swappable left/right-handed mobile touch controls, and both plug-and-play **Gamepad API** and direct **WebHID** USB/Bluetooth controllers (**Sony DualShock 4**, **TTS Scratch Controller**, **Logitech Attack 3**, and **Microsoft Xbox 360/One**).

## Repository Layout
```text
bbcgames/
├── .github/workflows/
│   ├── deploy-pages.yml          # Auto-deploys static site to GitHub Pages on push to main
│   └── build-wasm.yml            # Builds & verifies bbcsound.wasm from Java via Google J2Wasm
├── index.html                    # Root launcher page (cached offline)
├── sw.js                         # Offline-first Service Worker pre-caching all games & libs
├── icons/                        # Crisp retro PNG app icons (180, 192, 512, maskable 512)
├── games/
│   ├── knight-lore/
│   │   ├── index.html            # Knight Lore (BBC/Spectrum modes + J2Wasm audio + touch + gamepad + PWA)
│   │   ├── manifest.webmanifest  # Standalone Knight Lore PWA manifest
│   │   ├── KnightLore_BBC.asm    # Full decrypted BBC Micro 6502 disassembly (BBC 6502 Web Assembler v2.0+)
│   │   └── README.md             # BBC Micro vs ZX Spectrum differences & full bug-fix list
│   ├── tetrapod/
│   │   ├── index.html            # Acornsoft Tetrapod (9 fixes + MODE 7/1 + J2Wasm + gamepad + PWA)
│   │   ├── manifest.webmanifest  # Standalone Tetrapod PWA manifest
│   │   └── README.md             # Bug-fix notes & link to 6502 disassembly
│   └── galactic-firebird/
│       ├── index.html            # Galactic Firebird V2 (MODE 7/2 + Pixel ML + J2Wasm + gamepad + PWA)
│       ├── manifest.webmanifest  # Standalone Galactic Firebird PWA manifest
│       ├── GalacticFirebirdV2.asm # Reconstructed 6502 source (BBC 6502 Web Assembler v2.0+)
│       └── README.md             # Source & port notes
├── demos/
│   ├── bbc-video/
│   │   └── index.html            # Interactive MODE 7 (SAA5050) & MODE 0/1/2/4/5 Video Demo
│   └── bbc-sound/
│       ├── index.html            # Sound & Speech Demo (Pure JS)
│       └── wasm.html             # Sound & Speech Demo (Google J2Wasm WasmGC)
├── lib/
│   ├── bbc-input/
│   │   └── bbc_gamepad.js        # Standalone Gamepad API & WebHID helper (DualShock 4, Scratch, Attack 3, Xbox)
│   ├── bbc-mode7/
│   │   └── bbc_mode7.js          # Standalone SAA5050 MODE 7 Teletext renderer (from jsbeeb)
│   ├── bbc-pwa/
│   │   └── bbc_pwa.js            # Shared PWA Service Worker registration & Install App helper
│   ├── bbc-video/
│   │   └── bbc_video.js          # Standalone MODE 0/1/2/4/5 VRAM, ULA palette/flash & F11 fullscreen
│   └── bbc-sound/
│       ├── js/bbc_sound.js       # Standalone single-file JS SN76489 + MOS + Speech library
│       ├── wasm/
│       │   ├── bbc_sound_wasm.js # Drop-in WebAudio/AudioWorklet wrapper (embeds bbcsound.wasm)
│       │   └── bbcsound.wasm     # Prebuilt 14.9 KB Google J2Wasm (WasmGC) binary
│       └── java/                 # Java DSP sources + Bazel/J2Wasm build config
├── LICENSE                       # GPL-3.0
└── README.md
```

## Adding a New Game
1. Create `games/<game-name>/index.html`.
2. Load the shared sound engine using a relative path:
   ```html
   <script src="../../lib/bbc-sound/wasm/bbc_sound_wasm.js"></script>
   <!-- or pure JS: <script src="../../lib/bbc-sound/js/bbc_sound.js"></script> -->
   ```
3. Add a card linking to `games/<game-name>/` in the root `index.html`.
4. Push to `main` — GitHub Actions automatically deploys it to `https://murkle.github.io/bbcgames/games/<game-name>/`.

## Rebuilding `bbcsound.wasm` from Java (Google J2Wasm)
See [`lib/bbc-sound/README.md`](lib/bbc-sound/README.md) for Bazel/J2Wasm build and verification commands.

## Credits & License
- SN76489 chip timing, BBC Sallen-Key board filter, Master 128 internal speaker EQ, and 201-tap Kaiser polyphase resampler adapted from [jsbeeb](https://github.com/mattgodbolt/jsbeeb).
- Licensed under the **GNU General Public License v3.0** (`LICENSE`).
