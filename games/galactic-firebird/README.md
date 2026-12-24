# Galactic Firebird V2 (BBC Micro, 1983)

Reconstructed 6502 assembly source and playable JavaScript port of Mike Chalk / Kansas City Systems' 1983 BBC Micro MODE 2 arcade shooter **Galactic Firebird V2**.

## Files
- [`index.html`](index.html) — Playable bug-fixed JavaScript port powered by the shared Google J2Wasm SN76489 sound engine (`../../lib/bbc-sound/wasm/bbc_sound_wasm.js`), plus an optional 29.9 KB pixel-only ML AI pilot (`A`) and Vision HUD (`V`).
- [`GalacticFirebirdV2.asm`](GalacticFirebirdV2.asm) — Reconstructed 6502 source for the [BBC 6502 Web Assembler](https://tobybuk.github.io/BBCMicro_6502WebCompiler/BBC_6502_Web_Assembler.html) (v2.0+) from `DiscA08-GalacticFirebirdV2.ssd`, with controls remapped from Left/Right/TAB to classic BBC `Z` / `X` / `RETURN` (and joystick support).
