# Acornsoft Tetrapod (BBC Micro, 1984) — Bug-Fixed JS Port

Faithful 1:1 JavaScript port of Nick Reeves' 1984 BBC Micro classic **Acornsoft Tetrapod**, based on the commented 6502 disassembly and bug-fix series at [`murkle/AcornsoftTetrapod`](https://github.com/murkle/AcornsoftTetrapod), powered by the shared Google J2Wasm SN76489 + MOS sound engine (`../../lib/bbc-sound/wasm/bbc_sound_wasm.js`).

## Bug Fixes Included (from `murkle/AcornsoftTetrapod`)
1. **7th simultaneous bullet slot overflow (`&18`):** Fixed 24-byte vs 25-slot zero-page array overflow on max-bullet waves.
2. **Downward Y-sorted collision scan:** Fixed swapped branch targets that caused early exits or full-list scans.
3. **Poison Orb false-enrage:** Masked bit 0 (`AND #1`) so enemy bullet spawns no longer falsely enrage Poison Orbs.
4. **Uninitialized fire cooldown:** Cleared player fire cooldown on wave start.
5. **Red Devil & Poison Orb PRNG:** Restored full random byte read after `StepPRNG`.
6. **Zero-distance `atan` guard:** Guarded `(dx=0, dy=0)` division to avoid out-of-bounds table reads.
7. **100,000-point HUD score rollover:** Clears stale `9999` digits cleanly after wrapping past `99990`.
8. **Multi-Lizard target handover:** When a Lizard reverts to a Pod, hands target ownership to another active Lizard chasing the same enemy before falling back to the player.
9. **Anti-stuck `LizardDeflect`:** Deflects Lizards 90° sideways with a 20-frame turn lock when bouncing straight into immovable boulders or colliding with another Lizard at the screen edge.
