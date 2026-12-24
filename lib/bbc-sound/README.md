# bbc-sound — BBC Micro SN76489 + MOS + Speech Library (JS & Google J2Wasm)

Drop-in BBC Micro audio engine providing:
- Cycle-accurate **500 kHz TI SN76489** (3 tone channels + 15-bit white/periodic LFSR noise + BBC Service Manual DC restoration)
- Authentic **BBC Model B / Master / Compact Sallen-Key board filter** and **Master 128 internal speaker EQ**
- **201-tap, 64-phase Kaiser-windowed sinc polyphase resampler**
- **Acorn BBC MOS 100 Hz `SOUND` & `ENVELOPE`** engine (OSWORD 7 & 8)
- Authentic BBC Micro speech playback: **Exile** pulse-duration RLE, **4-bit / packed-nibble** speech, **3-channel summed SN76489 DAC**, and cycle-stamped register streams (Superior Software `SPEECH!` ROM, *Repton 2*, *Citadel*)

## Two Drop-In Implementations (Identical `BBCSound.BBCSoundEngine` API)
- **Google J2Wasm (WasmGC):** `wasm/bbc_sound_wasm.js` + `wasm/bbcsound.wasm` (14.9 KB binary, runs inside an `AudioWorkletProcessor`; embeds the `.wasm` bytes so it works over both HTTP and `file://`, or accepts `{ wasmUrl: "path/to/bbcsound.wasm" }`).
- **Pure JavaScript:** `js/bbc_sound.js` (single self-contained file with inline `AudioWorkletProcessor`).

## Quick Usage
```html
<script src="../../lib/bbc-sound/wasm/bbc_sound_wasm.js"></script>
<script>
  const bbc = new BBCSound.BBCSoundEngine({ output: "board", board: "bbc", masterGain: 1.5 });
  await bbc.start();
  bbc.defineEnvelope(1, 1, 14, 0, 0, 19, 0, 0, 0, 0, 0, -127, 90, 80);
  bbc.sound(0x11, 1, 79, 3);
  bbc.sound(0x10, -15, 3, 3);
</script>
```

## Rebuilding `bbcsound.wasm` with Google J2Wasm
Requires **JDK 21** and **Bazelisk** (`bazelisk` / `bazel` 8.9.0):

```bash
cd lib/bbc-sound/java
bazelisk build //src/main/java/com/bbcsound:bbcsound
cp bazel-bin/src/main/java/com/bbcsound/bbcsound.wasm ../wasm/bbcsound.wasm
chmod 644 ../wasm/bbcsound.wasm
```

After updating `../wasm/bbcsound.wasm`, refresh the embedded base64 payload inside `../wasm/bbc_sound_wasm.js`:

```bash
python3 -c '
import base64, re
b64 = base64.b64encode(open("../wasm/bbcsound.wasm", "rb").read()).decode("ascii")
p = "../wasm/bbc_sound_wasm.js"
s = open(p, "r", encoding="utf-8").read()
s = re.sub(r"const EMBEDDED_WASM_BASE64 = \"[^\"]*\";", f"const EMBEDDED_WASM_BASE64 = \"{b64}\";", s, count=1)
open(p, "w", encoding="utf-8").write(s)
'
```
