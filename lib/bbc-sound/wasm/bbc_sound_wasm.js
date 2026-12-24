/*
 * bbc_sound_wasm.js — WebAudio / AudioWorklet wrapper for bbcsound.wasm (Java -> Google J2Wasm WasmGC)
 *
 * Drop-in API-compatible replacement for bbc_sound.js, running the entire DSP pipeline
 * inside the Google J2Wasm-compiled WebAssembly GC binary (bbcsound.wasm):
 *   - 500 kHz TI SN76489 sound chip + BBC Service Manual DC restoration
 *   - BBC Model B / Master / Compact Sallen-Key analog board & Master 128 internal speaker EQ
 *   - 201-tap 64-phase Kaiser-windowed sinc polyphase resampler
 *   - Acorn BBC MOS 100 Hz SOUND & ENVELOPE (OSWORD 7 & 8) engine
 *   - Exile Sideways RAM pulse-duration RLE speech decoder
 *   - 4-bit / 2-ch packed / 3-ch high-res summed SN76489 speech DAC
 *
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BBCSound = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VOLUME_TABLE = new Float32Array(16);
  const NORM_VOL = new Float32Array(16);
  {
    let f = 1.0;
    for (let i = 0; i < 15; ++i) {
      VOLUME_TABLE[i] = f / 4.0;
      f *= Math.pow(10, -0.1);
    }
    VOLUME_TABLE[15] = 0;
    for (let i = 0; i < 16; ++i) {
      NORM_VOL[i] = VOLUME_TABLE[i] / VOLUME_TABLE[0];
    }
  }

  // Exact Google J2Wasm-compiled bbcsound.wasm (15260 bytes, WasmGC)
  // Bundled so bbc_sound_wasm.js works both over HTTP and directly on file:// without CORS errors.
  const EMBEDDED_WASM_BASE64 = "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";

  function decodeBase64ToArrayBuffer(b64) {
    if (typeof atob === "function") {
      const bin = atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; ++i) out[i] = bin.charCodeAt(i);
      return out.buffer;
    }
    const buf = Buffer.from(b64, "base64");
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  }

  function linearToSnAttenuation(amp01) {
    if (amp01 <= 0) return 15;
    if (amp01 >= 1) return 0;
    let best = 15;
    let bestErr = Math.abs(NORM_VOL[15] - amp01);
    for (let i = 0; i < 15; ++i) {
      const err = Math.abs(NORM_VOL[i] - amp01);
      if (err < bestErr) {
        bestErr = err;
        best = i;
      }
    }
    return best;
  }

  function mapOutputMode(mode) {
    if (mode === "off" || mode === 0) return 0;
    if (mode === "speaker" || mode === 2) return 2;
    return 1; // "board"
  }

  function mapBoardMode(board) {
    return board === "compact" || board === 1 ? 1 : 0;
  }

  function computeExileDurationSec(sampleBytes, cyclesPerUnit) {
    const unitCycles = cyclesPerUnit > 0 ? cyclesPerUnit : 256;
    let cyc = 32;
    for (let i = 0; i < sampleBytes.length; ++i) {
      const b = sampleBytes[i] & 0xff;
      if (b === 0) break;
      const lo = b & 0x0f;
      if (lo === 0x0f) {
        cyc += b * unitCycles;
      } else {
        const hi = b >>> 4;
        if (hi > 0) cyc += hi * unitCycles;
        if (lo > 0) cyc += lo * unitCycles;
      }
    }
    return cyc / 2000000;
  }

  function makeJ2WasmImports() {
    return {
      imports: {
        "Math.cos": Math.cos,
        "Math.pow": Math.pow,
        "Math.round": Math.round,
        "Math.sin": Math.sin,
        "Math.tan": Math.tan,
      },
    };
  }

  function dispatchWasmCommand(w, msg) {
    switch (msg.cmd) {
      case "poke":
        w.poke(msg.byte & 0xff);
        break;
      case "schedulePoke":
        if (msg.cycle !== undefined) {
          w.schedulePokeCycle(msg.cycle, msg.byte & 0xff);
        } else {
          w.schedulePokeSec(msg.delaySec || 0, msg.byte & 0xff);
        }
        break;
      case "schedulePokeBatch": {
        const pokes = msg.pokes;
        if (!pokes) break;
        if (pokes.cycles && pokes.bytes) {
          const cyc = pokes.cycles;
          const by = pokes.bytes;
          w.ensureEventCapacity(by.length);
          for (let i = 0; i < by.length; ++i) {
            w.schedulePokeCycle(cyc[i], by[i] & 0xff);
          }
        } else if (Array.isArray(pokes)) {
          w.ensureEventCapacity(pokes.length);
          for (let i = 0; i < pokes.length; ++i) {
            const p = pokes[i];
            if (Array.isArray(p)) {
              w.schedulePokeCycle(p[0], p[1] & 0xff);
            } else if (p.cycle !== undefined) {
              w.schedulePokeCycle(p.cycle, p.byte & 0xff);
            } else {
              w.schedulePokeSec(p.delaySec || 0, p.byte & 0xff);
            }
          }
        }
        break;
      }
      case "defineEnvelope":
        w.defineEnvelope(
          msg.n | 0,
          msg.t | 0,
          msg.pi1 | 0,
          msg.pi2 | 0,
          msg.pi3 | 0,
          msg.pn1 | 0,
          msg.pn2 | 0,
          msg.pn3 | 0,
          msg.aa | 0,
          msg.ad | 0,
          msg.as | 0,
          msg.ar | 0,
          msg.ala | 0,
          msg.ald | 0
        );
        break;
      case "sound":
        w.sound(msg.channel | 0, msg.amp | 0, msg.pitch | 0, msg.duration | 0);
        break;
      case "flush":
        w.flush(msg.channel === undefined || msg.channel === null ? -1 : msg.channel | 0);
        break;
      case "playExilePulseSample": {
        const bytes = msg.bytes;
        w.beginBytes(bytes.length);
        for (let i = 0; i < bytes.length; ++i) {
          w.setByte(i, bytes[i] & 0xff);
        }
        w.playExilePulseSample(msg.channel | 0, msg.atten | 0, msg.cyclesPerUnit | 0);
        break;
      }
      case "playSpeech4Bit": {
        const bytes = msg.bytes;
        w.beginBytes(bytes.length);
        for (let i = 0; i < bytes.length; ++i) {
          w.setByte(i, bytes[i] & 0xff);
        }
        w.playSpeech4Bit(
          msg.channelMask | 0,
          msg.sampleRate,
          msg.carrierPeriod | 0,
          msg.packed ? 1 : 0,
          msg.msbFirst ? 1 : 0,
          msg.inverted ? 1 : 0,
          msg.interleaved ? 1 : 0,
          msg.loop ? 1 : 0
        );
        break;
      }
      case "playPcm": {
        const samples = msg.samples;
        w.beginFloats(samples.length);
        for (let i = 0; i < samples.length; ++i) {
          w.setFloat(i, samples[i]);
        }
        w.playPcm(msg.sampleRate, msg.mode | 0);
        break;
      }
      case "stopSpeech":
        w.stopSpeech(msg.channel === undefined || msg.channel === null ? -1 : msg.channel | 0);
        break;
      case "silence":
        w.silence();
        break;
      case "reset":
        w.reset();
        break;
      case "setAudioOutput":
        w.setAudioOutput(msg.outputMode | 0);
        break;
      case "setSpeakerAmount":
        w.setSpeakerAmount(msg.amount);
        break;
      case "setBoard":
        w.setBoard(msg.boardMode | 0);
        break;
      case "setMasterGain":
        w.setMasterGain(msg.gain);
        break;
      case "setEnabled":
        w.setEnabled(msg.enabled ? 1 : 0);
        break;
      case "setChannelMutes": {
        const m = msg.muted;
        for (let i = 0; i < 4; ++i) {
          w.setChannelMuted(i, m && m[i] ? 1 : 0);
        }
        break;
      }
    }
  }

  function buildWorkletProcessorSource() {
    return `"use strict";
const dispatchWasmCommand = ${dispatchWasmCommand.toString()};
const makeJ2WasmImports = ${makeJ2WasmImports.toString()};

class BbcSoundWasmProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.w = null;
    this.pending = [];
    this.failed = false;

    const po = (options && options.processorOptions) || {};
    this.port.onmessage = (e) => {
      const msg = e.data;
      if (!msg) return;
      if (this.w) {
        dispatchWasmCommand(this.w, msg);
      } else if (!this.failed) {
        this.pending.push(msg);
      }
    };

    const wasmBytes = po.wasmBytes;
    if (!wasmBytes) {
      this.failed = true;
      this.port.postMessage({ cmd: "wasmError", error: "Missing wasmBytes in processorOptions" });
      return;
    }

    WebAssembly.instantiate(wasmBytes, makeJ2WasmImports())
      .then((res) => {
        const w = res.instance.exports;
        w.init(sampleRate);
        w.setBoard(po.boardMode | 0);
        w.setAudioOutput(po.outputMode | 0);
        w.setSpeakerAmount(po.speakerAmount !== undefined ? po.speakerAmount : 1.0);
        w.setMasterGain(po.masterGain !== undefined ? po.masterGain : 1.5);
        this.w = w;
        for (let i = 0; i < this.pending.length; ++i) {
          dispatchWasmCommand(w, this.pending[i]);
        }
        this.pending.length = 0;
        this.port.postMessage({ cmd: "wasmReady", ping: w.ping() });
      })
      .catch((err) => {
        this.failed = true;
        this.port.postMessage({ cmd: "wasmError", error: String(err) });
      });
  }

  process(_inputs, outputs) {
    const out = outputs[0] && outputs[0][0];
    if (!out) return true;
    const w = this.w;
    if (!w) {
      out.fill(0);
      return true;
    }
    const len = out.length;
    w.render(len);
    for (let i = 0; i < len; ++i) {
      out[i] = w.getSample(i);
    }
    if (outputs[0].length > 1) {
      for (let ch = 1; ch < outputs[0].length; ++ch) {
        outputs[0][ch].set(out);
      }
    }
    return true;
  }
}

registerProcessor("bbc-sound-wasm-processor", BbcSoundWasmProcessor);
`;
  }

  async function instantiateWasm(wasmUrlOrBytes, sampleRate) {
    let bytes;
    if (!wasmUrlOrBytes) {
      bytes = decodeBase64ToArrayBuffer(EMBEDDED_WASM_BASE64);
    } else if (typeof wasmUrlOrBytes === "string") {
      const resp = await fetch(wasmUrlOrBytes);
      if (!resp.ok) throw new Error("Failed to fetch " + wasmUrlOrBytes + ": HTTP " + resp.status);
      bytes = await resp.arrayBuffer();
    } else {
      bytes = wasmUrlOrBytes;
    }
    const res = await WebAssembly.instantiate(bytes, makeJ2WasmImports());
    const exports = res.instance.exports;
    if (sampleRate) exports.init(sampleRate);
    return { instance: res.instance, exports, byteLength: bytes.byteLength };
  }

  class BBCSoundEngine {
    constructor(options) {
      const o = options || {};
      this.options = {
        wasmUrl: o.wasmUrl || null,
        output: o.output || "board",
        board: o.board || "bbc",
        speakerAmount: o.speakerAmount !== undefined ? o.speakerAmount : 1.0,
        masterGain: o.masterGain !== undefined ? o.masterGain : 1.5,
      };
      this.ctx = o.audioContext || null;
      this.gainNode = null;
      this.workletNode = null;
      this.scriptNode = null;
      this._fallbackWasm = null;
      this._pendingCommands = [];
      this._started = false;
      this._startPromise = null;
      this._speechId = 1;
      this.wasmByteLength = 0;
      this.wasmPing = 0;
      this.backend = "Uninitialized";
    }

    async start() {
      if (this._startPromise) {
        if (this.ctx && this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => {});
        }
        return this._startPromise;
      }
      this._startPromise = this._doStart().catch((err) => {
        this._startPromise = null;
        throw err;
      });
      return this._startPromise;
    }

    async _doStart() {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        await this.ctx.resume();
      }

      let wasmBytes;
      if (this.options.wasmUrl) {
        try {
          const resp = await fetch(this.options.wasmUrl);
          if (!resp.ok) throw new Error("HTTP " + resp.status);
          wasmBytes = await resp.arrayBuffer();
        } catch (_err) {
          wasmBytes = decodeBase64ToArrayBuffer(EMBEDDED_WASM_BASE64);
        }
      } else {
        wasmBytes = decodeBase64ToArrayBuffer(EMBEDDED_WASM_BASE64);
      }
      this.wasmByteLength = wasmBytes.byteLength;

      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = 1.0;
      this.gainNode.connect(this.ctx.destination);

      const boardMode = mapBoardMode(this.options.board);
      const outputMode = mapOutputMode(this.options.output);

      let workletOk = false;
      if (this.ctx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
        try {
          const blob = new Blob([buildWorkletProcessorSource()], { type: "application/javascript" });
          const blobUrl = URL.createObjectURL(blob);
          try {
            await this.ctx.audioWorklet.addModule(blobUrl);
          } finally {
            URL.revokeObjectURL(blobUrl);
          }
          const copyForWorklet = wasmBytes.slice(0);
          const node = new AudioWorkletNode(this.ctx, "bbc-sound-wasm-processor", {
            numberOfInputs: 0,
            numberOfOutputs: 1,
            outputChannelCount: [2],
            processorOptions: {
              wasmBytes: copyForWorklet,
              boardMode,
              outputMode,
              speakerAmount: this.options.speakerAmount,
              masterGain: this.options.masterGain,
            },
          });

          const ping = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error("AudioWorklet WasmGC init timed out")), 8000);
            node.port.onmessage = (e) => {
              const d = e.data;
              if (d && d.cmd === "wasmReady") {
                clearTimeout(timer);
                resolve(d.ping);
              } else if (d && d.cmd === "wasmError") {
                clearTimeout(timer);
                reject(new Error(d.error || "WasmGC init error inside AudioWorklet"));
              }
            };
          });

          this.wasmPing = ping;
          this.workletNode = node;
          node.connect(this.gainNode);
          this.backend = "AudioWorklet + Google J2Wasm (WasmGC)";
          workletOk = true;
        } catch (err) {
          console.warn("[bbc_sound_wasm] AudioWorklet failed, falling back to ScriptProcessorNode:", err);
        }
      }

      if (!workletOk) {
        const { exports } = await instantiateWasm(wasmBytes, this.ctx.sampleRate);
        exports.setBoard(boardMode);
        exports.setAudioOutput(outputMode);
        exports.setSpeakerAmount(this.options.speakerAmount);
        exports.setMasterGain(this.options.masterGain);
        this._fallbackWasm = exports;
        this.wasmPing = exports.ping();

        const node = this.ctx.createScriptProcessor(1024, 0, 2);
        node.onaudioprocess = (ev) => {
          const left = ev.outputBuffer.getChannelData(0);
          const right = ev.outputBuffer.getChannelData(1);
          const len = left.length;
          exports.render(len);
          for (let i = 0; i < len; ++i) {
            const s = exports.getSample(i);
            left[i] = s;
            right[i] = s;
          }
        };
        node.connect(this.gainNode);
        this.scriptNode = node;
        this.backend = "ScriptProcessor + Google J2Wasm (WasmGC)";
      }

      this._started = true;
      for (let i = 0; i < this._pendingCommands.length; ++i) {
        const entry = this._pendingCommands[i];
        this._send(entry.msg, entry.transfer);
      }
      this._pendingCommands.length = 0;
    }

    _send(msg, transfer) {
      if (!this._started) {
        this._pendingCommands.push({ msg, transfer });
        return;
      }
      if (this.workletNode) {
        if (transfer && transfer.length) {
          this.workletNode.port.postMessage(msg, transfer);
        } else {
          this.workletNode.port.postMessage(msg);
        }
      } else if (this._fallbackWasm) {
        dispatchWasmCommand(this._fallbackWasm, msg);
      }
    }

    // ---- Low-level SN76489 register API ----

    poke(byte) {
      this._send({ cmd: "poke", byte: byte & 0xff });
    }

    pokeAt(delaySec, byte) {
      this._send({ cmd: "schedulePoke", delaySec: Math.max(0, delaySec || 0), byte: byte & 0xff });
    }

    pokeAtCycle(cycleOffset, byte) {
      this._send({ cmd: "schedulePoke", cycle: Math.max(0, cycleOffset || 0), byte: byte & 0xff });
    }

    playRegisterStream(pokes) {
      if (pokes && pokes.cycles instanceof Uint32Array && pokes.bytes instanceof Uint8Array) {
        const cycCopy = new Uint32Array(pokes.cycles);
        const byCopy = new Uint8Array(pokes.bytes);
        const transfer = this.workletNode ? [cycCopy.buffer, byCopy.buffer] : undefined;
        this._send({ cmd: "schedulePokeBatch", pokes: { cycles: cycCopy, bytes: byCopy } }, transfer);
      } else {
        this._send({ cmd: "schedulePokeBatch", pokes });
      }
    }

    setTonePeriod(channel, period, delaySec) {
      const ch = channel & 3;
      if (ch === 3) return;
      const p = period & 0x3ff;
      const b1 = 0x80 | (ch << 5) | (p & 0x0f);
      const b2 = (p >> 4) & 0x3f;
      if (delaySec && delaySec > 0) {
        this.pokeAt(delaySec, b1);
        this.pokeAt(delaySec, b2);
      } else {
        this.poke(b1);
        this.poke(b2);
      }
    }

    setFrequency(channel, hz, delaySec) {
      if (!hz || hz <= 0) return;
      let period = Math.round(125000 / hz);
      if (period < 1) period = 1;
      if (period > 1023) period = 1023;
      this.setTonePeriod(channel, period, delaySec);
    }

    setVolume(channel, attenuation, delaySec) {
      const ch = channel & 3;
      const a = Math.max(0, Math.min(15, attenuation | 0));
      const b = 0x90 | (ch << 5) | a;
      if (delaySec && delaySec > 0) this.pokeAt(delaySec, b);
      else this.poke(b);
    }

    setNoise(white, rateMode, delaySec) {
      const b = 0xe0 | (white ? 4 : 0) | (rateMode & 3);
      if (delaySec && delaySec > 0) this.pokeAt(delaySec, b);
      else this.poke(b);
    }

    // ---- Acorn BBC MOS 100 Hz SOUND & ENVELOPE API ----

    defineEnvelope(n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald) {
      this._send({
        cmd: "defineEnvelope",
        n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald,
      });
    }

    sound(channel, amp, pitch, duration) {
      this._send({ cmd: "sound", channel, amp, pitch, duration });
    }

    flush(channel) {
      this._send({ cmd: "flush", channel });
    }

    // ---- Authentic BBC Micro Speech API ----

    playExilePulseSample(sampleBytes, options) {
      const o = options || {};
      const ch = (o.channel !== undefined ? o.channel : 0) & 3;
      const atten = o.attenuation !== undefined ? o.attenuation : 0;
      const cyclesPerUnit = o.cyclesPerUnit || 256;
      const bytes = sampleBytes instanceof Uint8Array ? new Uint8Array(sampleBytes) : Uint8Array.from(sampleBytes);
      const dur = computeExileDurationSec(bytes, cyclesPerUnit);
      const transfer = this.workletNode ? [bytes.buffer] : undefined;
      this._send(
        { cmd: "playExilePulseSample", bytes, channel: ch, atten, cyclesPerUnit },
        transfer
      );
      return dur;
    }

    playSpeech4Bit(nibbles, options) {
      const o = options || {};
      const sampleRate = o.sampleRate || 6000;
      const channels = Array.isArray(o.channels) && o.channels.length > 0
        ? o.channels
        : [o.channel !== undefined ? o.channel : 0];
      let channelMask = 0;
      for (let i = 0; i < channels.length; ++i) {
        channelMask |= 1 << (channels[i] & 3);
      }
      const bytes = nibbles instanceof Uint8Array ? new Uint8Array(nibbles) : Uint8Array.from(nibbles);
      const transfer = this.workletNode ? [bytes.buffer] : undefined;
      this._send(
        {
          cmd: "playSpeech4Bit",
          bytes,
          channelMask,
          sampleRate,
          carrierPeriod: o.carrierPeriod !== undefined ? o.carrierPeriod : 1,
          packed: !!o.packed,
          msbFirst: o.msbFirst !== undefined ? !!o.msbFirst : true,
          inverted: !!o.inverted || o.format === "amplitude",
          interleaved: !!o.interleaved,
          loop: !!o.loop,
        },
        transfer
      );
      return this._speechId++;
    }

    playPCM(samples, options) {
      const o = options || {};
      const sampleRate = o.sampleRate || 8000;
      let floats;
      if (samples instanceof Float32Array) {
        floats = new Float32Array(samples);
      } else {
        floats = new Float32Array(samples.length);
        const isUint8 = samples instanceof Uint8Array;
        for (let i = 0; i < samples.length; ++i) {
          floats[i] = isUint8 ? samples[i] / 127.5 - 1.0 : samples[i];
        }
      }
      let mode = 0;
      if (o.use3Channels) mode = 2;
      else if (Array.isArray(o.channels) && o.channels.length === 2) mode = 1;
      const transfer = this.workletNode ? [floats.buffer] : undefined;
      this._send({ cmd: "playPcm", samples: floats, sampleRate, mode }, transfer);
      return this._speechId++;
    }

    stopSpeech(channel) {
      this._send({ cmd: "stopSpeech", channel });
    }

    // ---- Output Stage, Mixer & Lifecycle Controls ----

    setOutputMode(mode) {
      this.options.output = mode;
      this._send({ cmd: "setAudioOutput", outputMode: mapOutputMode(mode) });
    }

    setSpeakerAmount(amount) {
      this.options.speakerAmount = amount;
      this._send({ cmd: "setSpeakerAmount", amount });
    }

    setBoard(board) {
      this.options.board = board;
      this._send({ cmd: "setBoard", boardMode: mapBoardMode(board) });
    }

    setMasterGain(gain) {
      this.options.masterGain = gain;
      this._send({ cmd: "setMasterGain", gain });
    }

    setChannelMutes(mutedArray) {
      this._send({ cmd: "setChannelMutes", muted: Array.from(mutedArray || []) });
    }

    setMuted(muted) {
      this._send({ cmd: "setEnabled", enabled: !muted });
    }

    silence() {
      this._send({ cmd: "silence" });
    }

    reset() {
      this._send({ cmd: "reset" });
    }

    destroy() {
      this.silence();
      if (this.workletNode) {
        this.workletNode.disconnect();
        this.workletNode = null;
      }
      if (this.scriptNode) {
        this.scriptNode.disconnect();
        this.scriptNode = null;
      }
      if (this.gainNode) {
        this.gainNode.disconnect();
        this.gainNode = null;
      }
      this._started = false;
      this._startPromise = null;
    }
  }

  return {
    BBCSoundEngine,
    linearToSnAttenuation,
    instantiateWasm,
    WASM_BINARY_BASE64: EMBEDDED_WASM_BASE64,
    VOLUME_TABLE,
  };
});
