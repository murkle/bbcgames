# Knight Lore (1984) — BBC Micro 6502 vs ZX Spectrum Z80 Analysis & Bug-Fixed JS Port

Playable bug-fixed JavaScript port and full decrypted 6502 disassembly of Ultimate Play the Game's 1984 isometric classic **Knight Lore** (ZX Spectrum Z80 by Tim & Chris Stamper; BBC Micro 6502 port by Paul Proctor), powered by the shared Google J2Wasm TI SN76489 + MOS sound engine (`../../lib/bbc-sound/wasm/bbc_sound_wasm.js`).

## Files
- [`index.html`](index.html) — Playable JavaScript port with clash-free multi-colour & 1984 sprites, fixed 16 Hz simulation, BBC Micro SN76489 audio, touch controls (swappable left/right), USB/Bluetooth gamepads, F11 fullscreen, offline PWA support, and a live **"BBC Micro behaviour"** checkbox (on by default) switching between BBC Micro 6502 and ZX Spectrum Z80 rules while fixing all original engine bugs in both modes.
- [`KnightLore_BBC.asm`](KnightLore_BBC.asm) — Full decrypted, symbolically labelled 6502 disassembly extracted from `Disc012-KnightLore (1).ssd`, verified **100% byte-for-byte identical** to the original decrypted BBC Micro RAM (`&0734..&5469`, pre-drawn MODE 4 HUD `&6400..&6AFF`, and zero-page sprite blitter `&0000..&0043`). Packed as a single contiguous `ORG &0734` segment so it builds and boots cleanly in the [BBC 6502 Web Assembler](https://tobybuk.github.io/BBCMicro_6502WebCompiler/BBC_6502_Web_Assembler.html) (`Save boot disk...` / `Feeling Lucky`).
- [`manifest.webmanifest`](manifest.webmanifest) — Standalone offline PWA manifest.

---

## BBC Micro (6502) vs ZX Spectrum (Z80) Differences

Both versions share the exact same 128-room castle map (mapped 1-to-1 by `bbcRoomId = specRoomId ^ 0xF0`, e.g. Cauldron room `0x88` = BBC `&78`, riding-block room `0xA3` = BBC `&53`), the same 32 special object rooms, 5 starting lives, 40-day limit, 14 charms required, player walk speed (`3`/tick), jump height (`28` units full jump, `16` units short hop), turn delay (`2` ticks), guard speed (`2`/tick) and back-and-forth guard rooms (`0x01`, `0x6D`, `0x8C`), dropping-block sink rate (`1`/tick), and pickup/drop controls.

The table below summarizes all **14 gameplay & engine differences** verified from [`KnightLore_BBC.asm`](KnightLore_BBC.asm) and the ZX Spectrum Z80 disassembly (`knight lore.s`), all of which are switched by the **"BBC Micro behaviour"** checkbox in [`index.html`](index.html):

| # | Mechanic | BBC Micro 6502 (`KnightLore_BBC.asm`) | ZX Spectrum Z80 (`knight lore.s`) |
| --- | --- | --- | --- |
| 1 | **Riding block (`62` / `&59`) on spheres & shuttling blocks** | `MoveObjectXY` (`&2923`) records each object's **actual moved step** in `&03C8,Y` (`0` when blocked); `HandleLandingSupport` (`&2D26`) copies `&03C8,X` and `MoveObjectZ` (`&2CBA`) clears horizontal carry while falling. Tracks spheres tightly until scraped by an overhead obstacle. | `B5FF` restores the sphere's stored `(dx, dy)` even when blocked (`B613`) and `CC75` copies that stored velocity to the riding block, causing it to slide off on its own. *(Fixed in JS port in both modes.)* |
| 2 | **Chasing / fleeing bouncing spheres (`182`/`183` / `&13`)** | `ChaseOrFleeAI` (`&23F1..&2445`) moves **diagonally along both X and Y** (`±2, ±2` away from human, toward werewolf); rises at `+2`/tick to random peak `curZ + 12..36`. | Moves along **one axis at a time** (randomly picks X *or* Y at `±2`); bounce impulse `dz = 4` in even rooms or `4..7` in odd rooms. |
| 3 | **Vertical-only bouncing spheres (`178`/`179` / `&08B6`)** | Same 10 rooms (`0x1F, 0x21, 0x43, 0x68, 0x79, 0x84, 0x8D, 0xD6, 0xE3, 0xFE`); bounces higher to `startZ + 48` (clamped to lowest sphere in room `&A6`, `&1F1F`). | Bounces to `startZ + 32`. |
| 4 | **Hanging spiked balls (`63` / `&0C`) drop trigger** | `UpdateGatesAndSpikeBalls` (`&2687`) drops immediately on entry **only in 4 rooms**: `0x12`, `0x34`, `0x6C`, `0x8A` (`&E2, &C4, &9C, &7A`). In all other 13 spike-ball rooms they stay suspended until Sabreman picks up a charm or extra life. | Drops immediately in **all 10 even-numbered rooms** (`roomId & 1 === 0`), waiting for a pickup only in odd rooms. |
| 5 | **Moving fires (`86`/`87` EW, `180`/`181` NS / `&1D`)** | Speed **`3`** units/tick (`&1F80`). | Speed **`2`** units/tick. |
| 6 | **Ghosts (`80..83` / `&15`/`&17`)** | Strictly moves on the **4 pure diagonals** `(±4, ±4)` at constant speed **`4`** (`&248E` / `&07AC`), picking a new random diagonal on impact. | Picks independent random X and Y speeds from `deltaTbl` (`±2` or `±4`, allowing mixed speeds and non-45° angles). |
| 7 | **Portcullis gates (`8`/`9` / `&12`/`&41`)** | Rises to **`+24`** (`&18` at `&2C2F`) above floor, enforces a **6-frame cooldown** (`&92 = 6`) on room entry and after rising (`&26B1`), and drops randomly. | Rises to **`+32`** above floor; first 4 drops trigger immediately when up with no post-rise pause. |
| 8 | **Shuttling blocks (`54`/`55` / `&57`/`&58`)** | Self-contained 16-unit bounce (`&1FDD` / `&28F7..&2956`) that reverses at endpoints and pauses cleanly if blocked. | Locked to global `frameCount` triangle wave (`0..15..0`); skips phase if blocked. |
| 9 | **Collapsing blocks (`143` / `&55`)** | Straddling two collapsing blocks crumbles **at most one per landing frame** (`&2CFA..&2D0C`, flag `&4B`). | Straddling two collapsing blocks crumbles **both** on the same frame. |
| 10 | **Chain pushing & sliding chests (`84`/`85` / `&0E`/`&0F`)** | Immediately recursively updates pushed blocks in the **same frame** (`&27FA..&282F`); a sliding chest (`&0F`) pushing another sliding chest retains its momentum (`&2818..&2825`). | Pushed blocks move on their next slot update; hitting another chest stops the first chest. |
| 11 | **Cauldron / Wizard Melkhior (`room 0x88` / `&78`)** | Randomly picks each of the 14 wanted charms (`PickNextWantedCharm` `&15F1`); dropping at `z ≥ 24` above floor triggers **instant capture** (`&1A05`) and a longer colour cycle. | Fixed 14-charm sequence (`[0,1,2,3,4,5,6,3,5,0,6,1,2,4]`, rotated per game); dropped charm visibly flies to `(128, 128)` before sinking in; 16-tick colour cycle. |
| 12 | **Repel spell (`164..167` / `&53`)** | Always chases at full speed **`4`** (`&2440`), even when Sabreman is inside a doorway arch. | Slows to speed **`1`** while Sabreman is inside a doorway arch (in non-cauldron rooms). |
| 13 | **Day / Night cycle & HUD transform warning** | **332 ticks** first half-day (`&014C`), **319 ticks** thereafter (`&013F`, ~19% faster), and **alternates the Sun/Moon icon in the HUD during the final 32 ticks** (`&14DB` / `&1872`) before transformation. | **392 ticks** per half-day (`49 × 8`), no pre-transformation HUD warning flash. |
| 14 | **Starting rooms & doorway walk** | **5 starting rooms** (`&07B4`: adds **`0x47`** / BBC `&B7` to `0x2F, 0x44, 0x8F, 0xB3`); **4-frame** doorway entry walk (`&147D`). | **4 starting rooms** (`0x2F, 0x44, 0x8F, 0xB3`); **3-frame** doorway entry walk. |

### Minor Room-Data & Cosmetic Differences
- Only **4 of the 128 rooms** differ by 1–2 static/hazard objects between the BBC Micro and ZX Spectrum maps:
  - `0x8D` (BBC `&7D`): 1 fewer static block on BBC.
  - `0x46` (BBC `&B6`): 1 fewer hanging spiked ball and 2 more static blocks on BBC.
  - `0x22` (BBC `&D2`): 2 more floor spikes on BBC.
  - `0x0F` (BBC `&FF`): 1 fewer static block on BBC.
- The original BBC Micro release ran in 2-colour MODE 4 (per-room palette tint, zero colour clash) with TI SN76489 3-channel + noise audio, and omitted the Spectrum's `%` exploration counter and finale rising-blocks animation.

---

## Bugs, Unintended Side Effects & Grey Areas in Both Originals

Every genuine bug, unintended side effect, and grey-area glitch listed below has been **fixed in both BBC Micro and ZX Spectrum modes** in [`index.html`](index.html).

### Original BBC Micro (6502) — `KnightLore_BBC.asm`

| Category | Location | Description | JS Port Status |
| --- | --- | --- | --- |
| **Coding bug (soft-lock)** | `PickNextWantedCharm` (`&15F1..&1608`) | Draws each of the 14 wanted charms independently at random with replacement from 7 types (`0..6`), even though only **4 copies** of each charm exist in the 32-item castle. In **26.55%** of runs (`180,037,985,449 / 678,223,072,849`), Melkhior demands the same charm 5+ times, making the game mathematically unwinnable. | **Fixed** — BBC random draws are capped at `≤ 4` per charm type (0% soft-lock). |
| **Coding bug (register typo)** | `MoveObjectXY` (`&2B93`) | The `+X` (east) movement loop adds `&1F` (`&2B36`) and shortens `&1F` on object hits (`&2B5A`), but on east wall/arch boundary hits (`&2B93`) decrements **`&1E`** (the Y step counter) instead of **`&1F`**. Pure east movement stops 1–2 units short of the wall; diagonal south-east hits where `&1E` is already `0` wrap `0 → 255` and stall in a 255-iteration loop. | **Fixed** — independent X/Y shortening in `adjForOutOfBounds`. |
| **Coding bug / grey area** | `HandleHorizontalHit` (`&260E..&2649`) & `HandleLandingSupport` (`&2D1D..&2D73`) | Clears the deadly flag (`&7F = 0` or `&4C > 0`) if **any** simultaneously colliding object is non-deadly. Horizontally, this grants invulnerability when brushing a monster while touching a wall/block/arch; vertically, it lets Sabreman survive standing half-on floor spikes and half-on a safe block. | **Fixed** — `exchangeHarm` evaluates harm per colliding object. |
| **Coding bug** | `MainLoop` (`&14D2`) → `DrawTwoDigitNumber` (`&1A76`) | Draws lives (`&8A`) using a single-digit ASCII glyph lookup (`ADC #&10`), so `lives ≥ 10` renders `:`, `;`, `<` from the MOS font instead of two decimal digits. | **Fixed** — proper 2-digit decimal lives rendering. |
| **Coding bug** | `ChaseOrFleeAI` (`&2435`) | Missing `CLC` after `CMP #&13` (which sets Carry when equal), so `ADC #&0C` always adds `13` instead of `12` to bouncing-sphere peak height. | **Fixed** — exact `+12` offset. |
| **Side effect (soft-lock risk)** | `DropCharm` (`&1A05..&1A1F`) & `CheckCauldronDrop` (`&158E`) | Dropping a **wrong** charm at the cauldron permanently destroys it (`&56`) and leaves `&91` non-zero (re-running `CheckCauldronDrop` every frame until leaving room `&78`). | **Fixed** — wrong charms are rejected with a thud and safely returned under Sabreman's feet. |
| **Dead / duplicate code** | `&1E43..&1E4A`, `&196F`, `&2B1A..&2B1C` | Duplicate `LDA #&50 / STA &0351,X` in `BuildRoom`; dead `LDA #&01` in `PickupCharm`; unreachable `LDA #&00 / RTS` in `MoveObjectXY`. | N/A (not present in JS). |

### Original ZX Spectrum (Z80) — `knight lore.s`

| Category | Location | Description | JS Port Status |
| --- | --- | --- | --- |
| **Coding bug (dead code)** | `B8C8`, `B92F`, `B94E..B95E` | The cauldron bubble template at `B8C8` hardcodes `room = 0xB4` instead of `0x88`. Because `B92F` and `B94E` test `CP 88h`, hostile cauldron sparkles mistakenly slow down in arches and **never vanish** when Sabreman dies or transforms (`B955..B95E` is unreachable dead code in the original ROM). | **Fixed** — cauldron bubbles use `room = 0x88`. |
| **Unintended side effect (exploit)** | `B8DD..B8E1` (`160..163`, `168..175`) | Cauldron bubbles live in slot 3 (`5C68`) and self-delete whenever slot 2 (`5C48`) is non-empty — intended to hide bubbles while a charm flies into the cauldron, but accidentally triggered by dropping **any** charm on the floor in room `0x88`, completely disarming Melkhior's werewolf-killing sparkles. | **Fixed** — bubbles only hide while `objDroppingIntoCauldron` is true. |
| **Coding bug (soft-lock / freeze)** | `104..110` cauldron charm flight | The flying charm (`0x68..0x6E`) spawns solid (`flags7` bit 1 clear) at Sabreman's position and only sets ignore-collisions after reaching `(128, 128)`. If it collides with Sabreman or stacked blocks mid-flight, it stalls permanently while player input remains locked (`objDroppingIntoCauldron = true`). | **Fixed** — ignore-collisions (`flags7 \|= 2`) is active throughout the entire flight. |
| **Side effect (soft-lock risk)** | `104..110` cauldron charm entry | Dropping a **wrong** charm into the cauldron permanently clears its `special_objs_tbl` entry and deletes it from the castle. | **Fixed** — wrong charms are rejected with a thud and safely returned under Sabreman's feet. |
| **Unintended side effect / grey area** | `B5FF` (`B613`) & `CC75` | Bouncing sphere (`182`) unconditionally restores intended `(dx, dy)` even when blocked by a wall or spike, and riding block (`62`) copies stored `(dx, dy)`, causing the block to slide off the sphere on its own. | **Fixed** — riding objects always inherit actual moved step (`movedDX`/`movedDY`) and clear horizontal carry while falling. |
| **Coding bug (charm loss)** | Depth-sort coincidence (`rel === 2`) | When two bounding boxes coincide in the depth sorter, the Z80 code sets any collectable charm (`96..102`) to type `187`, permanently deleting it from `special_objs_tbl`. | **Fixed** — removed destructive coincidence deletion. |
| **Coding bug (buffer overflow)** | Depth-sort cycle stack (`$D01A`) | Only 7 bytes allocated for cycle detection during topological depth sorting; dense rooms can overflow the buffer and cause sprite flicker or corruption. | **Fixed** — unbounded `Set` cycle detection (0 cycles across all 128 rooms). |
| **Coding bug (ROM write)** | `upd_b9_bb` (`185` / `187`) | Collapsing/vanishing non-special objects have `special_objs_tbl` pointer `0x0000`, attempting to write `0` into ROM address `$0000`. | **Fixed** — guarded with `specIdx >= 0`. |
| **Coding bug** | Lives HUD (`lives ≥ 10`) | Single-digit `+ '0'` ASCII rendering prints `:`, `;`, `<` once lives reach `10`. | **Fixed** — 2-digit decimal lives display. |
| **Coding bug** | Second-game restart & `updateSpecialObjs` | Starting a second game left stale fields in saved player records and wanted-charm rotation; exiting a room mid-vanish could save transient sparkle types (`1`, `111`, `187`) back to `special_objs_tbl`. | **Fixed** — full state reset on new game and transient-type guard on room exit. |
| **Performance issue** | Uncapped main loop | Frame rate varied dramatically with room object count (fast in empty rooms, sluggish in busy rooms), directly skewing the 40-day timer. | **Fixed** — constant 16 Hz fixed-timestep simulation. |
