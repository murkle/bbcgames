/*!
 * bbc_sound.js — Standalone BBC Micro SN76489 Sound, MOS SOUND/ENVELOPE & Speech Library
 *
 * DSP core (SoundChip, Biquad, PolyphaseResampler, AudioBoards/AudioOutputs) ported from
 * jsbeeb (https://github.com/mattgodbolt/jsbeeb) by Matt Godbolt & contributors.
 *
 * Licensed under the GNU General Public License v3.0 (GPL-3.0).
 * See https://www.gnu.org/licenses/gpl-3.0.txt for full license terms.
 *
 * Features for BBC Micro game conversions:
 *  - Cycle-accurate 500 kHz TI SN76489 (3 tone channels + 15-bit white/periodic LFSR noise)
 *  - Unipolar generators + BBC Service Manual §3.8 DC restoration filter (3.39 Hz)
 *  - Authentic BBC analog output filter (7234 Hz Sallen-Key + coupling high-passes + optional Master speaker EQ)
 *  - Kaiser-windowed polyphase sinc resampler (prevents 31-125 kHz speech carrier aliasing)
 *  - Full BBC MOS 100 Hz SOUND & ENVELOPE engine (channels 0-3, envelopes 1-16, flush/hold)
 *  - Sampled speech / 4-bit SN76489 DAC player for Exile, Repton 2, Citadel & PCM clips
 *    (1-channel and 3-channel 125 kHz carrier volume modulation + raw cycle-stamped register streams)
 *  - Inline Blob AudioWorklet renderer with automatic ScriptProcessorNode fallback & Node.js headless rendering
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BBCSound = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this), function () {
  "use strict";

  // =========================================================================
  // SELF-CONTAINED DSP FACTORY
  // Runs identically in:
  //  1) AudioWorkletGlobalScope (serialized via Function.prototype.toString)
  //  2) Browser main thread (ScriptProcessorNode fallback)
  //  3) Node.js headless / offline WAV rendering & unit tests
  // Must NOT close over any external symbols.
  // =========================================================================
  function createBBCSoundDSP() {
    // -----------------------------------------------------------------------
    // 1. Biquad Filter (RBJ Audio EQ Cookbook, from jsbeeb/src/biquad.js)
    // -----------------------------------------------------------------------
    class Biquad {
      constructor(b0, b1, b2, a1, a2) {
        this.b0 = b0;
        this.b1 = b1;
        this.b2 = b2;
        this.a1 = a1;
        this.a2 = a2;
        this.x1 = 0;
        this.x2 = 0;
        this.y1 = 0;
        this.y2 = 0;
      }

      static _fromUnnormalised(b0, b1, b2, a0, a1, a2) {
        return new Biquad(b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
      }

      static _prototype(sampleRate, frequency, q) {
        const w0 = (2 * Math.PI * frequency) / sampleRate;
        return { alpha: Math.sin(w0) / (2 * q), cosW0: Math.cos(w0) };
      }

      static lowPass(sampleRate, frequency, q) {
        const { alpha, cosW0 } = Biquad._prototype(sampleRate, frequency, q);
        return Biquad._fromUnnormalised(
          (1 - cosW0) / 2,
          1 - cosW0,
          (1 - cosW0) / 2,
          1 + alpha,
          -2 * cosW0,
          1 - alpha
        );
      }

      static highPass(sampleRate, frequency, q) {
        const { alpha, cosW0 } = Biquad._prototype(sampleRate, frequency, q);
        return Biquad._fromUnnormalised(
          (1 + cosW0) / 2,
          -(1 + cosW0),
          (1 + cosW0) / 2,
          1 + alpha,
          -2 * cosW0,
          1 - alpha
        );
      }

      static firstOrderHighPass(sampleRate, frequency) {
        const k = Math.tan((Math.PI * frequency) / sampleRate);
        return Biquad._fromUnnormalised(1, -1, 0, 1 + k, k - 1, 0);
      }

      static peaking(sampleRate, frequency, q, gainDb) {
        const a = Math.pow(10, gainDb / 40);
        const { alpha, cosW0 } = Biquad._prototype(sampleRate, frequency, q);
        return Biquad._fromUnnormalised(
          1 + alpha * a,
          -2 * cosW0,
          1 - alpha * a,
          1 + alpha / a,
          -2 * cosW0,
          1 - alpha / a
        );
      }

      static highShelf(sampleRate, frequency, q, gainDb) {
        const a = Math.pow(10, gainDb / 40);
        const { alpha, cosW0 } = Biquad._prototype(sampleRate, frequency, q);
        const root = 2 * Math.sqrt(a) * alpha;
        return Biquad._fromUnnormalised(
          a * (a + 1 + (a - 1) * cosW0 + root),
          -2 * a * (a - 1 + (a + 1) * cosW0),
          a * (a + 1 + (a - 1) * cosW0 - root),
          a + 1 - (a - 1) * cosW0 + root,
          2 * (a - 1 - (a + 1) * cosW0),
          a + 1 - (a - 1) * cosW0 - root
        );
      }

      static gain(factor) {
        return new Biquad(factor, 0, 0, 0, 0);
      }

      magnitudeAt(sampleRate, frequency) {
        const w = (2 * Math.PI * frequency) / sampleRate;
        const { b0, b1, b2, a1, a2 } = this;
        const cos1 = Math.cos(w);
        const sin1 = Math.sin(w);
        const cos2 = Math.cos(2 * w);
        const sin2 = Math.sin(2 * w);
        const numerator = Math.hypot(b0 + b1 * cos1 + b2 * cos2, b1 * sin1 + b2 * sin2);
        const denominator = Math.hypot(1 + a1 * cos1 + a2 * cos2, a1 * sin1 + a2 * sin2);
        return numerator / denominator;
      }

      process(buffer, offset, length) {
        const { b0, b1, b2, a1, a2 } = this;
        let { x1, x2, y1, y2 } = this;
        const end = offset + length;
        for (let i = offset; i < end; ++i) {
          const x = buffer[i];
          const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
          x2 = x1;
          x1 = x;
          y2 = y1;
          y1 = y;
          buffer[i] = y;
        }
        this.x1 = x1;
        this.x2 = x2;
        this.y1 = y1;
        this.y2 = y2;
      }
    }

    // -----------------------------------------------------------------------
    // 2. Kaiser-Windowed Polyphase Sinc Resampler (from jsbeeb/src/resampler.js)
    // -----------------------------------------------------------------------
    function besselI0(x) {
      let sum = 1;
      let term = 1;
      for (let k = 1; k < 50; ++k) {
        const t = x / (2 * k);
        term *= t * t;
        sum += term;
        if (term < sum * 1e-12) break;
      }
      return sum;
    }

    class PolyphaseResampler {
      constructor(inputRate, cutoffHz, opts) {
        const o = opts || {};
        const taps = o.taps !== undefined ? o.taps : 201;
        const phases = o.phases !== undefined ? o.phases : 64;
        const beta = o.beta !== undefined ? o.beta : 8.5;
        this.taps = taps;
        this.phases = phases;
        this.half = (taps - 1) / 2;
        this.table = new Float32Array((phases + 1) * taps);
        const scale = (2 * cutoffHz) / inputRate;
        const norm = besselI0(beta);
        for (let p = 0; p <= phases; ++p) {
          const row = p * taps;
          let sum = 0;
          for (let k = 0; k < taps; ++k) {
            const t = k - this.half - p / phases;
            const x = Math.PI * scale * t;
            const sinc = x === 0 ? 1 : Math.sin(x) / x;
            const u = t / (this.half + 1);
            const win = u <= -1 || u >= 1 ? 0 : besselI0(beta * Math.sqrt(1 - u * u)) / norm;
            this.table[row + k] = scale * sinc * win;
            sum += this.table[row + k];
          }
          for (let k = 0; k < taps; ++k) this.table[row + k] /= sum;
        }
        this.buffer = new Float32Array(taps);
        this.newSamples = 0;
      }

      reserve(count) {
        const needed = this.taps + count + 1;
        if (this.buffer.length < needed) {
          const grown = new Float32Array(needed * 2);
          grown.set(this.buffer.subarray(0, this.taps));
          this.buffer = grown;
        }
        this.newSamples = count;
      }

      get inputOffset() {
        return this.taps;
      }

      read(out, phase, ratio) {
        const { buffer, table, taps, phases } = this;
        const outLen = out.length;
        for (let i = 0; i < outLen; ++i) {
          const pos = phase + i * ratio;
          const loc = Math.floor(pos);
          const fracPhase = (pos - loc) * phases;
          const p = Math.min(Math.floor(fracPhase), phases - 1);
          const mix = fracPhase - p;
          const rowA = p * taps;
          const rowB = rowA + taps;
          let a = 0;
          let b = 0;
          for (let k = 0; k < taps; ++k) {
            const x = buffer[loc + k];
            a += table[rowA + k] * x;
            b += table[rowB + k] * x;
          }
          out[i] = a + (b - a) * mix;
        }
      }

      commit() {
        this.buffer.copyWithin(0, this.newSamples, this.newSamples + this.taps);
      }
    }

    // -----------------------------------------------------------------------
    // 3. BBC Analog Output Stages (from jsbeeb/src/audio-output.js)
    // -----------------------------------------------------------------------
    const AudioBoards = Object.freeze({
      bbc: Object.freeze({ lowPassHz: 7234, lowPassQ: 0.696, highPassHz: [32, 85, 423] }),
      compact: Object.freeze({ lowPassHz: 8286, lowPassQ: 0.491, highPassHz: [32, 212] }),
    });
    const DefaultAudioBoard = "bbc";

    const SpeakerStages = [
      { type: "highPass", frequency: 550, q: 1.56 },
      { type: "peaking", frequency: 460, q: 3.5, gainDb: 16.5 },
      { type: "peaking", frequency: 2750, q: 0.5, gainDb: 13.9 },
      { type: "highShelf", frequency: 5600, q: 1.3, gainDb: -16.7 },
      { type: "lowPass", frequency: 11700, q: 1.7 },
    ];

    const ResamplerCutoffOfOutputRate = 0.4;
    const ResamplerTaps = 201;

    const AudioOutputs = Object.freeze({
      speaker: "speaker",
      board: "board",
      off: "off",
    });

    const stageFactories = {
      lowPass: (rate, s) => Biquad.lowPass(rate, s.frequency, s.q),
      highPass: (rate, s) => Biquad.highPass(rate, s.frequency, s.q),
      peaking: (rate, s) => Biquad.peaking(rate, s.frequency, s.q, s.gainDb),
      highShelf: (rate, s) => Biquad.highShelf(rate, s.frequency, s.q, s.gainDb),
    };

    const GainProbeHz = [];
    for (let i = 0; i < 400; ++i) GainProbeHz.push(20 * Math.pow(2, i / 40));

    function chainMagnitude(stages, sampleRate, hz) {
      let gain = 1;
      for (let i = 0; i < stages.length; ++i) gain *= stages[i].magnitudeAt(sampleRate, hz);
      return gain;
    }

    const FlatQ = Math.SQRT1_2;
    const FlatHighPassHz = 20;
    const FlatLowPassHz = 20000;
    const lerp = (from, to, t) => from + (to - from) * t;
    const lerpLog = (from, to, t) => from * Math.pow(to / from, t);

    function scaledStage(stage, amount) {
      switch (stage.type) {
        case "peaking":
        case "highShelf":
          return { type: stage.type, frequency: stage.frequency, q: stage.q, gainDb: stage.gainDb * amount };
        case "highPass":
          return {
            type: stage.type,
            frequency: lerpLog(FlatHighPassHz, stage.frequency, amount),
            q: lerp(FlatQ, stage.q, amount),
          };
        case "lowPass":
          return {
            type: stage.type,
            frequency: lerpLog(FlatLowPassHz, stage.frequency, amount),
            q: lerp(FlatQ, stage.q, amount),
          };
        default:
          throw new Error("Unknown stage type " + stage.type);
      }
    }

    function speakerStages(sampleRate, amount) {
      const stages = SpeakerStages.map((s) => stageFactories[s.type](sampleRate, scaledStage(s, amount)));
      let peak = 0;
      for (let i = 0; i < GainProbeHz.length; ++i) {
        const m = chainMagnitude(stages, sampleRate, GainProbeHz[i]);
        if (m > peak) peak = m;
      }
      stages.push(Biquad.gain(1 / peak));
      return stages;
    }

    function boardLowPass(sampleRate, circuit, frequency, q) {
      const f = frequency !== undefined ? frequency : circuit.lowPassHz;
      const qv = q !== undefined ? q : circuit.lowPassQ;
      const usable = Number.isFinite(f) && Number.isFinite(qv) && f > 0 && f < sampleRate / 2 && qv > 0;
      if (!usable) return Biquad.lowPass(sampleRate, circuit.lowPassHz, circuit.lowPassQ);
      return Biquad.lowPass(sampleRate, f, qv);
    }

    function outputStages(sampleRate, output, opts) {
      const o = opts || {};
      const board = o.board || DefaultAudioBoard;
      const circuit = AudioBoards[board];
      if (!circuit) throw new Error('Unknown audio board "' + board + '"');
      if (output === AudioOutputs.off || o.filterHz <= 0) return [];
      const stages = [boardLowPass(sampleRate, circuit, o.filterHz, o.filterQ)];
      for (let i = 0; i < circuit.highPassHz.length; ++i) {
        stages.push(Biquad.firstOrderHighPass(sampleRate, circuit.highPassHz[i]));
      }
      if (output === AudioOutputs.board) return stages;
      const amount = Number.isFinite(o.speakerAmount) ? Math.min(Math.max(o.speakerAmount, 0), 1) : 1;
      return stages.concat(speakerStages(sampleRate, amount));
    }

    // -----------------------------------------------------------------------
    // 4. TI SN76489 SoundChip (from jsbeeb/src/soundchip.js)
    // -----------------------------------------------------------------------
    const DcRestoreCornerHz = 1 / (2 * Math.PI * 10e3 * 4.7e-6); // ~3.386 Hz (R8 10k, C2 4.7uF)
    const ToneCounterSteps = 1024;
    const Channels = 4;
    const NoiseRegister = 3;
    const LatchedRegisterShift = 4;

    const volumeTable = new Float32Array(16);
    (() => {
      let f = 1.0;
      for (let i = 0; i < 15; ++i) {
        volumeTable[i] = f / 4; // 1.0 / 4 channels max
        f *= Math.pow(10, -0.1); // -2 dB per attenuation step
      }
      volumeTable[15] = 0;
    })();

    class SoundChip {
      constructor() {
        // 4 MHz input clock / 8 = 500 kHz internal chip sample rate
        this.soundchipFreq = 4000000.0 / 8;
        this.waveDecrementPerSecond = this.soundchipFreq / 2;
        this.sampleDecrement = this.waveDecrementPerSecond / this.soundchipFreq; // 0.5
        this.samplesPerCycle = this.soundchipFreq / 2000000; // 0.25 samples per 2 MHz BBC CPU cycle

        this.registers = new Uint16Array(4);
        this.counter = new Float32Array(4);
        this.outputBit = [false, false, false, false];
        this.volume = new Float32Array(4);
        this.channelMuted = [false, false, false, false];

        this.lfsr = 1 << 14;
        this.whiteNoise = true;
        this.enabled = true;
        this.latchedRegister = 0;

        this.dcAlpha = 1 - (2 * Math.PI * DcRestoreCornerHz) / this.soundchipFreq;
        this.dcPrevIn = 0;
        this.dcPrevOut = 0;

        this.reset(true);
      }

      reset(hard) {
        if (!hard) return;
        for (let i = 0; i < 4; ++i) {
          this.counter[i] = 0;
          this.registers[i] = 0;
          this.outputBit[i] = false;
          this.volume[i] = 0; // Start silent (unlike power-on beep)
        }
        this.latchedRegister = 0;
        this.dcPrevIn = 0;
        this.dcPrevOut = 0;
        this.noisePoked();
      }

      silence() {
        this.poke(0x9f);
        this.poke(0xbf);
        this.poke(0xdf);
        this.poke(0xff);
      }

      tonePeriod(channel) {
        return this.registers[channel] === 0 ? ToneCounterSteps : this.registers[channel];
      }

      _doChannelStep(channel, addAmount, decrement) {
        const newValue = this.counter[channel] - decrement;
        if (newValue < 0) {
          this.counter[channel] = newValue + addAmount < 0 ? 0 : newValue + addAmount;
          this.outputBit[channel] = !this.outputBit[channel];
          return this.outputBit[channel];
        }
        this.counter[channel] = newValue;
        return false;
      }

      toneChannel(channel, out, offset, length) {
        const reg = this.tonePeriod(channel);
        const vol = this.volume[channel];
        if (vol === 0) {
          // Still advance counter so phase stays accurate if unmuted mid-wave
          const dec = this.sampleDecrement;
          let cnt = this.counter[channel];
          let bit = this.outputBit[channel];
          for (let i = 0; i < length; ++i) {
            cnt -= dec;
            if (cnt < 0) {
              cnt = cnt + reg < 0 ? 0 : cnt + reg;
              bit = !bit;
            }
          }
          this.counter[channel] = cnt;
          this.outputBit[channel] = bit;
          return;
        }
        const dec = this.sampleDecrement;
        let cnt = this.counter[channel];
        let bit = this.outputBit[channel];
        for (let i = 0; i < length; ++i) {
          cnt -= dec;
          if (cnt < 0) {
            cnt = cnt + reg < 0 ? 0 : cnt + reg;
            bit = !bit;
          }
          if (bit) out[i + offset] += vol;
        }
        this.counter[channel] = cnt;
        this.outputBit[channel] = bit;
      }

      noisePoked() {
        this.whiteNoise = (this.registers[3] & 4) !== 0;
        this.lfsr = 1 << 14;
      }

      addFor(channel) {
        switch (this.registers[channel] & 3) {
          case 0: return 0x10;
          case 1: return 0x20;
          case 2: return 0x40;
          case 3: return this.tonePeriod(2);
        }
      }

      noiseChannel(channel, out, offset, length) {
        const add = this.addFor(channel);
        const vol = this.volume[channel];
        const dec = this.sampleDecrement;
        const isWhite = this.whiteNoise;
        let cnt = this.counter[channel];
        let bit = this.outputBit[channel];
        let lfsr = this.lfsr;
        for (let i = 0; i < length; ++i) {
          cnt -= dec;
          if (cnt < 0) {
            cnt = cnt + add < 0 ? 0 : cnt + add;
            bit = !bit;
            if (bit) {
              if (isWhite) {
                const fb = (lfsr & 1) ^ ((lfsr & 2) >>> 1);
                lfsr = (lfsr >>> 1) | (fb << 14);
              } else {
                lfsr >>= 1;
                if (lfsr === 0) lfsr = 1 << 14;
              }
            }
          }
          if (vol !== 0 && (lfsr & 1)) out[i + offset] += vol;
        }
        this.counter[channel] = cnt;
        this.outputBit[channel] = bit;
        this.lfsr = lfsr;
      }

      generate(out, offset, length) {
        offset = offset | 0;
        length = length | 0;
        for (let i = 0; i < length; ++i) out[i + offset] = 0.0;
        if (this.enabled) {
          if (!this.channelMuted[0]) this.toneChannel(0, out, offset, length);
          if (!this.channelMuted[1]) this.toneChannel(1, out, offset, length);
          if (!this.channelMuted[2]) this.toneChannel(2, out, offset, length);
          if (!this.channelMuted[3]) this.noiseChannel(3, out, offset, length);
        }
        // Unipolar -> bipolar DC restoration (Service Manual §3.8: R8=10k, C2=4.7uF)
        const alpha = this.dcAlpha;
        let prevIn = this.dcPrevIn;
        let prevOut = this.dcPrevOut;
        for (let i = 0; i < length; ++i) {
          const x = out[i + offset];
          prevOut = x - prevIn + alpha * prevOut;
          prevIn = x;
          out[i + offset] = prevOut;
        }
        this.dcPrevIn = prevIn;
        this.dcPrevOut = prevOut;
      }

      poke(value) {
        value = value & 0xff;
        let command;
        if (value & 0x80) {
          this.latchedRegister = value & 0x70;
          command = value & 0xf0;
        } else {
          command = this.latchedRegister;
        }
        const channel = (command >> 5) & 0x03;

        if (command & 0x10) {
          this.volume[channel] = volumeTable[value & 0x0f];
        } else if (channel === 3) {
          this.registers[3] = value & 0x0f;
          this.noisePoked();
        } else {
          const previous = this.registers[channel];
          if (command & 0x80) {
            this.registers[channel] = (previous & ~0x0f) | (value & 0x0f);
          } else {
            this.registers[channel] = (previous & 0x0f) | ((value & 0x3f) << 4);
          }
        }
      }

      attenuation(channel) {
        const vol = this.volume[channel];
        let nearest = 0;
        for (let i = 1; i < 16; ++i) {
          if (Math.abs(volumeTable[i] - vol) < Math.abs(volumeTable[nearest] - vol)) nearest = i;
        }
        return nearest;
      }

      inspect() {
        return {
          tone: [this.registers[0], this.registers[1], this.registers[2]],
          noise: this.registers[3],
          attenuation: [
            this.attenuation(0),
            this.attenuation(1),
            this.attenuation(2),
            this.attenuation(3),
          ],
          latched: this.latchedRegister >>> LatchedRegisterShift,
        };
      }
    }

    // -----------------------------------------------------------------------
    // 5. BBC MOS 100 Hz SOUND & ENVELOPE Engine
    //    Matches Acorn MOS OSWORD 7 (SOUND) & OSWORD 8 (ENVELOPE):
    //      MOS channel 0 -> SN76489 noise (channel 3)
    //      MOS channel 1 -> SN76489 tone 2 (so noise pitch 3/7 tracks MOS ch 1!)
    //      MOS channel 2 -> SN76489 tone 1
    //      MOS channel 3 -> SN76489 tone 0
    // -----------------------------------------------------------------------
    const MOS_TO_SN_CHANNEL = [3, 2, 1, 0];

    function mosPitchToSnPeriod(pitch) {
      // BBC MOS pitch: 0..255 in quarter-semitones; pitch 53 = Middle C (261.6256 Hz),
      // pitch 89 = A4 (440 Hz), pitch 1 = B2 (123.4708 Hz, period 1012).
      const clamped = pitch < 0 ? 0 : (pitch > 255 ? 255 : pitch);
      const hz = 261.6255653005986 * Math.pow(2, (clamped - 53) / 48);
      let period = Math.round(125000 / hz);
      if (period < 1) period = 1;
      if (period > 1023) period = 1023;
      return period;
    }

    function pokeSnTone(chip, snCh, period) {
      const p = period & 0x3ff;
      chip.poke(0x80 | (snCh << 5) | (p & 0x0f));
      chip.poke((p >> 4) & 0x3f);
    }

    function pokeSnVolume(chip, snCh, atten) {
      const a = atten < 0 ? 0 : (atten > 15 ? 15 : (atten | 0));
      chip.poke(0x90 | (snCh << 5) | a);
    }

    function pokeSnNoise(chip, noiseBits) {
      chip.poke(0xe0 | (noiseBits & 0x07));
    }

    class BBCMosEngine {
      constructor(chip) {
        this.chip = chip;
        this.envelopes = new Array(17).fill(null); // 1..16
        this.channels = [];
        for (let i = 0; i < 4; ++i) {
          this.channels.push({
            mosCh: i,
            snCh: MOS_TO_SN_CHANNEL[i],
            queue: [],
            active: null,
          });
        }
      }

      reset() {
        for (let i = 0; i < 4; ++i) {
          this.channels[i].queue.length = 0;
          this.channels[i].active = null;
        }
      }

      defineEnvelope(n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald) {
        const idx = n | 0;
        if (idx < 1 || idx > 16) return;
        const tByte = t & 0xff;
        this.envelopes[idx] = {
          stepLen: Math.max(1, tByte & 0x7f),
          autoRepeat: (tByte & 0x80) === 0,
          pi: [pi1 | 0, pi2 | 0, pi3 | 0],
          pn: [Math.max(0, pn1 | 0), Math.max(0, pn2 | 0), Math.max(0, pn3 | 0)],
          aa: aa | 0,
          ad: ad | 0,
          as: as | 0,
          ar: ar | 0,
          ala: Math.max(0, Math.min(126, ala | 0)),
          ald: Math.max(0, Math.min(126, ald | 0)),
        };
      }

      flush(mosChannel) {
        if (mosChannel === undefined || mosChannel === null) {
          for (let i = 0; i < 4; ++i) this.flush(i);
          return;
        }
        const ch = this.channels[mosChannel & 3];
        ch.queue.length = 0;
        ch.active = null;
        pokeSnVolume(this.chip, ch.snCh, 15);
      }

      sound(channelWord, amplitudeOrEnv, pitch, duration) {
        const chIdx = channelWord & 0x03;
        const flushFlag = (channelWord & 0x10) !== 0;
        const holdFlag = (channelWord & 0x04) !== 0;
        const ch = this.channels[chIdx];
        if (flushFlag) {
          ch.queue.length = 0;
          ch.active = null;
        }
        const durTicks = duration < 0 ? Infinity : Math.max(1, Math.round(duration * 5)); // 20ths -> 100ths
        const item = {
          amp: amplitudeOrEnv | 0,
          pitch: pitch & 0xff,
          durTicks,
          hold: holdFlag,
        };
        if (!ch.active) {
          this._startNote(ch, item);
        } else if (holdFlag && ch.queue.length === 0) {
          ch.active.basePitch = item.pitch;
          ch.active.curPitch = item.pitch;
          ch.active.ticksLeft = item.durTicks;
          this._writePitch(ch, ch.active.curPitch);
        } else {
          if (ch.queue.length < 32) ch.queue.push(item);
        }
      }

      _startNote(ch, item) {
        const env = item.amp >= 1 && item.amp <= 16 ? this.envelopes[item.amp] : null;
        if (env) {
          const state = {
            env,
            basePitch: item.pitch,
            curPitch: item.pitch,
            ticksLeft: item.durTicks,
            stepCounter: env.stepLen,
            pitchPhase: 0, // 0,1,2 or 3=done
            pitchStepsLeft: env.pn[0],
            ampPhase: 0, // 0=attack, 1=decay, 2=sustain, 3=release
            ampVal: 0,
          };
          // Advance first envelope step immediately like MOS
          ch.active = state;
          this._writePitch(ch, state.curPitch);
          this._stepEnvelope(ch, state, true);
        } else {
          // Direct volume: -15 (loudest) .. 0 (silent)
          const vol = Math.max(0, Math.min(15, -item.amp));
          const atten = 15 - vol;
          ch.active = {
            env: null,
            basePitch: item.pitch,
            curPitch: item.pitch,
            ticksLeft: item.durTicks,
            atten,
          };
          this._writePitch(ch, item.pitch);
          pokeSnVolume(this.chip, ch.snCh, atten);
        }
      }

      _writePitch(ch, pitch) {
        const p = ((pitch % 256) + 256) % 256;
        if (ch.mosCh === 0) {
          pokeSnNoise(this.chip, p & 0x07);
        } else {
          pokeSnTone(this.chip, ch.snCh, mosPitchToSnPeriod(p));
        }
      }

      _stepEnvelope(ch, st, isInitial) {
        const env = st.env;
        // 1) Amplitude phase
        if (st.ampPhase === 0) {
          st.ampVal += env.aa;
          if ((env.aa > 0 && st.ampVal >= env.ala) || (env.aa < 0 && st.ampVal <= env.ala)) {
            st.ampVal = env.ala;
            st.ampPhase = 1;
          }
        } else if (st.ampPhase === 1) {
          st.ampVal += env.ad;
          if ((env.ad > 0 && st.ampVal >= env.ald) || (env.ad < 0 && st.ampVal <= env.ald)) {
            st.ampVal = env.ald;
            st.ampPhase = 2;
          }
        } else if (st.ampPhase === 2) {
          st.ampVal += env.as;
        } else if (st.ampPhase === 3) {
          st.ampVal += env.ar;
        }

        if (st.ampVal > 126) st.ampVal = 126;
        if (st.ampVal <= 0) {
          st.ampVal = 0;
          if (st.ampPhase === 3 || (st.ampPhase === 2 && env.as <= 0)) {
            pokeSnVolume(this.chip, ch.snCh, 15);
            return false; // finished
          }
        }
        const atten = 15 - (st.ampVal >> 3);
        pokeSnVolume(this.chip, ch.snCh, atten);

        // 2) Pitch phase (skip pitch increment on initial trigger tick)
        if (!isInitial && st.pitchPhase < 3) {
          let guard = 0;
          while (st.pitchPhase < 3 && st.pitchStepsLeft <= 0 && guard++ < 4) {
            st.pitchPhase++;
            if (st.pitchPhase >= 3) {
              if (env.autoRepeat) {
                st.pitchPhase = 0;
                st.curPitch = st.basePitch;
                st.pitchStepsLeft = env.pn[0];
              } else {
                break;
              }
            } else {
              st.pitchStepsLeft = env.pn[st.pitchPhase];
            }
          }
          if (st.pitchPhase < 3 && st.pitchStepsLeft > 0) {
            st.curPitch = (st.curPitch + env.pi[st.pitchPhase]) & 0xff;
            st.pitchStepsLeft--;
            this._writePitch(ch, st.curPitch);
          }
        }
        return true;
      }

      tick100Hz() {
        for (let i = 0; i < 4; ++i) {
          const ch = this.channels[i];
          const st = ch.active;
          if (!st) continue;

          if (st.ticksLeft !== Infinity && st.ticksLeft > 0) {
            st.ticksLeft--;
          }

          if (!st.env) {
            if (st.ticksLeft <= 0) {
              if (ch.queue.length > 0) {
                this._startNote(ch, ch.queue.shift());
              } else {
                ch.active = null;
                pokeSnVolume(this.chip, ch.snCh, 15);
              }
            }
            continue;
          }

          // Envelope-driven note
          if (st.ticksLeft <= 0 && st.ampPhase < 3) {
            st.ampPhase = 3; // enter release
          }
          st.stepCounter--;
          if (st.stepCounter <= 0) {
            st.stepCounter = st.env.stepLen;
            const alive = this._stepEnvelope(ch, st, false);
            if (!alive) {
              if (ch.queue.length > 0) {
                this._startNote(ch, ch.queue.shift());
              } else {
                ch.active = null;
                pokeSnVolume(this.chip, ch.snCh, 15);
              }
            }
          }
        }
      }
    }

    // -----------------------------------------------------------------------
    // 6. Sample-Accurate Renderer (Chip + Event Queue + MOS 100Hz + 4-bit Speech DAC
    //    + BBC Analog Output Filters + Polyphase Resampler)
    // -----------------------------------------------------------------------
    class BBCSoundRenderer {
      constructor(outputSampleRate, options) {
        const o = options || {};
        this.outputSampleRate = outputSampleRate;
        this.chip = new SoundChip();
        this.mos = new BBCMosEngine(this.chip);
        this.inputSampleRate = this.chip.soundchipFreq; // 500,000 Hz
        this.samplesPerCycle = this.chip.samplesPerCycle; // 0.25 (2 MHz CPU)
        this.sampleRatio = this.inputSampleRate / this.outputSampleRate;

        this.boardOpts = {
          board: o.board || DefaultAudioBoard,
          filterHz: o.filterHz,
          filterQ: o.filterQ,
          speakerAmount: o.speakerAmount !== undefined ? o.speakerAmount : 1.0,
        };
        this.audioOutput = o.output || AudioOutputs.board;
        this.outputFilters = outputStages(this.inputSampleRate, this.audioOutput, this.boardOpts);
        this.resampler = new PolyphaseResampler(
          this.inputSampleRate,
          ResamplerCutoffOfOutputRate * this.outputSampleRate,
          { taps: o.resamplerTaps !== undefined ? o.resamplerTaps : ResamplerTaps }
        );

        this.masterGain = o.masterGain !== undefined ? o.masterGain : 1.0;
        this._phase = 0;
        this.chipSampleClock = 0; // Total 500 kHz chip samples rendered

        // Scheduled raw SN76489 pokes: sorted by sampleTime (in 500 kHz samples)
        this.events = [];
        this.eventHead = 0;
        // 100 Hz MOS timer (every 5000 samples at 500 kHz)
        this.mosTickPeriod = this.inputSampleRate / 100; // 5000
        this.nextMosTick = this.mosTickPeriod;

        // Active 4-bit / multi-channel SN76489 speech playback streams
        // Each stream writes 4-bit volume attenuations onto ultrasonic carrier channel(s)
        this.speechStreams = [];
      }

      setAudioOutput(output) {
        this.audioOutput = output;
        this.outputFilters = outputStages(this.inputSampleRate, output, this.boardOpts);
      }

      setSpeakerAmount(amount) {
        this.boardOpts.speakerAmount = amount;
        if (this.audioOutput === AudioOutputs.speaker) {
          this.outputFilters = outputStages(this.inputSampleRate, this.audioOutput, this.boardOpts);
        }
      }

      setBoard(board) {
        this.boardOpts.board = board;
        this.outputFilters = outputStages(this.inputSampleRate, this.audioOutput, this.boardOpts);
      }

      setMasterGain(g) {
        this.masterGain = g;
      }

      setEnabled(e) {
        this.chip.enabled = !!e;
      }

      setChannelMutes(muted) {
        for (let i = 0; i < 4; ++i) this.chip.channelMuted[i] = !!muted[i];
      }

      silence() {
        this.events.length = 0;
        this.eventHead = 0;
        this.speechStreams.length = 0;
        this.mos.reset();
        this.chip.silence();
      }

      reset() {
        this.events.length = 0;
        this.eventHead = 0;
        this.speechStreams.length = 0;
        this.mos.reset();
        this.chip.reset(true);
      }

      pokeNow(byte) {
        this.chip.poke(byte);
      }

      schedulePoke(delaySec, byte) {
        const t = this.chipSampleClock + Math.max(0, delaySec) * this.inputSampleRate;
        this._insertEvent({ time: t, byte: byte & 0xff });
      }

      schedulePokeBatch(pokes) {
        const base = this.chipSampleClock;
        if (pokes && pokes.cycles && pokes.bytes) {
          const cyc = pokes.cycles;
          const by = pokes.bytes;
          const spc = this.samplesPerCycle;
          for (let i = 0; i < by.length; ++i) {
            this._insertEvent({ time: base + cyc[i] * spc, byte: by[i] & 0xff });
          }
          return;
        }
        for (let i = 0; i < pokes.length; ++i) {
          const p = pokes[i];
          if (Array.isArray(p)) {
            this._insertEvent({ time: base + p[0] * this.samplesPerCycle, byte: p[1] & 0xff });
          } else {
            const offset = p.cycle !== undefined
              ? p.cycle * this.samplesPerCycle
              : Math.max(0, p.delaySec || 0) * this.inputSampleRate;
            this._insertEvent({ time: base + offset, byte: p.byte & 0xff });
          }
        }
      }

      _insertEvent(ev) {
        const arr = this.events;
        const head = this.eventHead;
        if (arr.length === head || arr[arr.length - 1].time <= ev.time) {
          arr.push(ev);
          return;
        }
        // Binary search insertion to keep queue ordered
        let lo = head;
        let hi = arr.length;
        while (lo < hi) {
          const mid = (lo + hi) >>> 1;
          if (arr[mid].time <= ev.time) lo = mid + 1;
          else hi = mid;
        }
        arr.splice(lo, 0, ev);
      }

      startSpeech(stream) {
        // stream: { data: Uint8Array, channels: number[], samplesPerFrame: number,
        //           carrierPeriod: number, stride: number, loop: boolean, id: number }
        // Stop any existing stream overlapping the same SN76489 channels
        const chSet = stream.channels;
        for (let i = this.speechStreams.length - 1; i >= 0; --i) {
          const existing = this.speechStreams[i];
          if (existing.channels.some((c) => chSet.indexOf(c) !== -1)) {
            this.speechStreams.splice(i, 1);
          }
        }
        // Configure ultrasonic carrier period (default 1 = 125 kHz) on each speech channel
        const period = stream.carrierPeriod !== undefined ? stream.carrierPeriod : 1;
        for (let i = 0; i < chSet.length; ++i) {
          pokeSnTone(this.chip, chSet[i], period);
        }
        this.speechStreams.push({
          id: stream.id || 0,
          data: stream.data, // unpacked attenuation bytes (0..15), length = numFrames * channels.length
          channels: chSet,
          stride: chSet.length,
          numFrames: Math.floor(stream.data.length / chSet.length),
          frameIdx: 0,
          samplesPerFrame: this.inputSampleRate / stream.sampleRate,
          nextTime: this.chipSampleClock,
          loop: !!stream.loop,
        });
      }

      stopSpeech(channel) {
        for (let i = this.speechStreams.length - 1; i >= 0; --i) {
          const s = this.speechStreams[i];
          if (channel === undefined || channel === null || s.channels.indexOf(channel) !== -1) {
            for (let j = 0; j < s.channels.length; ++j) {
              pokeSnVolume(this.chip, s.channels[j], 15);
            }
            this.speechStreams.splice(i, 1);
          }
        }
      }

      _nextBoundary(limitTime) {
        let t = limitTime;
        if (this.nextMosTick < t) t = this.nextMosTick;
        if (this.eventHead < this.events.length && this.events[this.eventHead].time < t) {
          t = this.events[this.eventHead].time;
        }
        for (let i = 0; i < this.speechStreams.length; ++i) {
          if (this.speechStreams[i].nextTime < t) t = this.speechStreams[i].nextTime;
        }
        return t;
      }

      _processDueEvents() {
        const now = this.chipSampleClock;
        // 1) Scheduled pokes (O(1) head pointer)
        while (this.eventHead < this.events.length && this.events[this.eventHead].time <= now + 1e-6) {
          this.chip.poke(this.events[this.eventHead++].byte);
        }
        if (this.eventHead > 1024 && this.eventHead * 2 >= this.events.length) {
          this.events = this.events.slice(this.eventHead);
          this.eventHead = 0;
        } else if (this.eventHead === this.events.length && this.eventHead > 0) {
          this.events.length = 0;
          this.eventHead = 0;
        }
        // 2) Speech streams
        for (let i = this.speechStreams.length - 1; i >= 0; --i) {
          const s = this.speechStreams[i];
          while (s.nextTime <= now + 1e-6) {
            if (s.frameIdx >= s.numFrames) {
              if (s.loop && s.numFrames > 0) {
                s.frameIdx = 0;
              } else {
                for (let c = 0; c < s.channels.length; ++c) {
                  pokeSnVolume(this.chip, s.channels[c], 15);
                }
                this.speechStreams.splice(i, 1);
                break;
              }
            }
            const base = s.frameIdx * s.stride;
            for (let c = 0; c < s.stride; ++c) {
              pokeSnVolume(this.chip, s.channels[c], s.data[base + c]);
            }
            s.frameIdx++;
            s.nextTime += s.samplesPerFrame;
          }
        }
        // 3) 100 Hz BBC MOS SOUND/ENVELOPE tick
        while (this.nextMosTick <= now + 1e-6) {
          this.mos.tick100Hz();
          this.nextMosTick += this.mosTickPeriod;
        }
      }

      _renderChipBlock(out, offset, length) {
        let remaining = length;
        let off = offset;
        while (remaining > 0) {
          this._processDueEvents();
          const targetEnd = this.chipSampleClock + remaining;
          const next = this._nextBoundary(targetEnd);
          let step = Math.floor(next - this.chipSampleClock);
          if (step <= 0) step = 1;
          if (step > remaining) step = remaining;
          this.chip.generate(out, off, step);
          this.chipSampleClock += step;
          off += step;
          remaining -= step;
        }
      }

      /** Render `out.length` output samples at `outputSampleRate`. */
      render(out) {
        const end = this._phase + out.length * this.sampleRatio;
        const numInputSamples = Math.floor(end);
        const resampler = this.resampler;
        resampler.reserve(numInputSamples);
        this._renderChipBlock(resampler.buffer, resampler.inputOffset, numInputSamples);
        const filters = this.outputFilters;
        for (let i = 0; i < filters.length; ++i) {
          filters[i].process(resampler.buffer, resampler.inputOffset, numInputSamples);
        }
        resampler.read(out, this._phase, this.sampleRatio);
        resampler.commit();
        this._phase = end - numInputSamples;
        const g = this.masterGain;
        if (g !== 1.0) {
          for (let i = 0; i < out.length; ++i) out[i] *= g;
        }
      }

      applyCommand(msg) {
        switch (msg.cmd) {
          case "poke":
            this.pokeNow(msg.byte);
            break;
          case "schedulePoke":
            this.schedulePoke(msg.delaySec, msg.byte);
            break;
          case "schedulePokeBatch":
            this.schedulePokeBatch(msg.pokes);
            break;
          case "defineEnvelope":
            this.mos.defineEnvelope(
              msg.n, msg.t, msg.pi1, msg.pi2, msg.pi3,
              msg.pn1, msg.pn2, msg.pn3,
              msg.aa, msg.ad, msg.as, msg.ar, msg.ala, msg.ald
            );
            break;
          case "sound":
            this.mos.sound(msg.channel, msg.amp, msg.pitch, msg.duration);
            break;
          case "flush":
            this.mos.flush(msg.channel);
            break;
          case "startSpeech":
            this.startSpeech(msg.stream);
            break;
          case "stopSpeech":
            this.stopSpeech(msg.channel);
            break;
          case "silence":
            this.silence();
            break;
          case "reset":
            this.reset();
            break;
          case "setAudioOutput":
            this.setAudioOutput(msg.output);
            break;
          case "setSpeakerAmount":
            this.setSpeakerAmount(msg.amount);
            break;
          case "setBoard":
            this.setBoard(msg.board);
            break;
          case "setMasterGain":
            this.setMasterGain(msg.gain);
            break;
          case "setEnabled":
            this.setEnabled(msg.enabled);
            break;
          case "setChannelMutes":
            this.setChannelMutes(msg.muted);
            break;
        }
      }
    }

    return {
      Biquad,
      PolyphaseResampler,
      AudioBoards,
      AudioOutputs,
      DefaultAudioBoard,
      ResamplerCutoffOfOutputRate,
      ResamplerTaps,
      outputStages,
      volumeTable,
      SoundChip,
      BBCMosEngine,
      BBCSoundRenderer,
      mosPitchToSnPeriod,
      MOS_TO_SN_CHANNEL,
    };
  }

  // Instantiate DSP classes in the current scope
  const DSP = createBBCSoundDSP();

  // =========================================================================
  // QUANTIZATION HELPERS FOR 4-BIT & 3-CHANNEL SN76489 SAMPLED SPEECH
  // =========================================================================

  // Precompute normalized 1-channel volume levels (0..1) from jsbeeb volumeTable
  const NORM_VOL = new Float32Array(16);
  for (let i = 0; i < 16; ++i) NORM_VOL[i] = DSP.volumeTable[i] / DSP.volumeTable[0];

  // Quantize normalized linear amplitude [0..1] to nearest SN76489 attenuation (0=loudest, 15=silent)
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

  // Precompute optimal 3-channel summed attenuation lookup table (256 levels -> 3x 4-bit attens)
  // Used by high-precision 3-channel BBC speech / PCM playback (e.g., Superior / Master demos).
  let TRIPLE_DAC_LUT = null;
  function getTripleDacLut() {
    if (TRIPLE_DAC_LUT) return TRIPLE_DAC_LUT;
    const lut = new Uint8Array(256 * 3);
    // Enumerate unique non-decreasing triples (a <= b <= c) for fast 256-level lookup
    const triples = [];
    for (let a = 0; a < 16; ++a) {
      const va = NORM_VOL[a];
      for (let b = a; b < 16; ++b) {
        const vab = va + NORM_VOL[b];
        for (let c = b; c < 16; ++c) {
          triples.push([a, b, c, (vab + NORM_VOL[c]) / 3]);
        }
      }
    }
    for (let level = 0; level < 256; ++level) {
      const target = level / 255;
      let bestIdx = 0;
      let bestErr = Infinity;
      for (let k = 0; k < triples.length; ++k) {
        const err = Math.abs(triples[k][3] - target);
        if (err < bestErr) {
          bestErr = err;
          bestIdx = k;
        }
      }
      lut[level * 3] = triples[bestIdx][0];
      lut[level * 3 + 1] = triples[bestIdx][1];
      lut[level * 3 + 2] = triples[bestIdx][2];
    }
    TRIPLE_DAC_LUT = lut;
    return lut;
  }

  function unpackSpeech4Bit(input, opts) {
    const o = opts || {};
    const packed = !!o.packed;
    const msbFirst = o.msbFirst !== undefined ? !!o.msbFirst : true;
    const inverted = !!o.inverted || o.format === "amplitude";
    const channels = Array.isArray(o.channels) && o.channels.length > 0
      ? o.channels.map((c) => c & 3)
      : [(o.channel !== undefined ? o.channel : 0) & 3];

    let raw;
    if (packed) {
      raw = new Uint8Array(input.length * 2);
      for (let i = 0; i < input.length; ++i) {
        const b = input[i] & 0xff;
        const hi = (b >> 4) & 0x0f;
        const lo = b & 0x0f;
        if (msbFirst) {
          raw[i * 2] = hi;
          raw[i * 2 + 1] = lo;
        } else {
          raw[i * 2] = lo;
          raw[i * 2 + 1] = hi;
        }
      }
    } else {
      raw = new Uint8Array(input.length);
      for (let i = 0; i < input.length; ++i) raw[i] = input[i] & 0x0f;
    }

    if (inverted) {
      for (let i = 0; i < raw.length; ++i) raw[i] = 15 - raw[i];
    }

    // If multi-channel broadcast (e.g., Exile / Repton 2 driving 2 or 3 channels with identical
    // nibbles for louder speech), expand each sample across all target channels unless caller
    // already supplied interleaved per-channel frames (`interleaved: true`).
    if (channels.length > 1 && !o.interleaved) {
      const expanded = new Uint8Array(raw.length * channels.length);
      for (let i = 0; i < raw.length; ++i) {
        const v = raw[i];
        const base = i * channels.length;
        for (let c = 0; c < channels.length; ++c) expanded[base + c] = v;
      }
      return { data: expanded, channels };
    }
    return { data: raw, channels };
  }

  function encodePCMToSnSpeech(samples, opts) {
    const o = opts || {};
    const use3Channels = !!o.use3Channels;
    const isUint8 = samples instanceof Uint8Array;
    const n = samples.length;

    if (use3Channels) {
      const lut = getTripleDacLut();
      const out = new Uint8Array(n * 3);
      for (let i = 0; i < n; ++i) {
        let u = isUint8 ? samples[i] / 255 : (samples[i] * 0.5 + 0.5);
        if (u < 0) u = 0;
        else if (u > 1) u = 1;
        const idx = Math.round(u * 255) * 3;
        out[i * 3] = lut[idx];
        out[i * 3 + 1] = lut[idx + 1];
        out[i * 3 + 2] = lut[idx + 2];
      }
      return { data: out, channels: [0, 1, 2] };
    }

    const channels = Array.isArray(o.channels) && o.channels.length > 0
      ? o.channels.map((c) => c & 3)
      : [(o.channel !== undefined ? o.channel : 0) & 3];
    const out = new Uint8Array(n * channels.length);
    for (let i = 0; i < n; ++i) {
      let u = isUint8 ? samples[i] / 255 : (samples[i] * 0.5 + 0.5);
      if (u < 0) u = 0;
      else if (u > 1) u = 1;
      const atten = linearToSnAttenuation(u);
      const base = i * channels.length;
      for (let c = 0; c < channels.length; ++c) out[base + c] = atten;
    }
    return { data: out, channels };
  }

  // =========================================================================
  // INLINE BLOB AUDIOWORKLET SOURCE BUILDER
  // =========================================================================
  function buildWorkletBlobUrl() {
    const workletCode =
      "const createBBCSoundDSP = " +
      createBBCSoundDSP.toString() +
      ";\n" +
      "const DSP = createBBCSoundDSP();\n" +
      "class BBCSoundWorkletProcessor extends AudioWorkletProcessor {\n" +
      "  constructor(options) {\n" +
      "    super(options);\n" +
      "    const opts = (options && options.processorOptions) || {};\n" +
      "    this.renderer = new DSP.BBCSoundRenderer(sampleRate, opts);\n" +
      "    this.stopped = false;\n" +
      "    this.port.onmessage = (e) => {\n" +
      "      const d = e.data;\n" +
      "      if (!d) return;\n" +
      "      if (d.cmd === 'stop') { this.stopped = true; return; }\n" +
      "      this.renderer.applyCommand(d);\n" +
      "    };\n" +
      "  }\n" +
      "  process(inputs, outputs) {\n" +
      "    if (this.stopped) return false;\n" +
      "    const out = outputs[0] && outputs[0][0];\n" +
      "    if (!out) return true;\n" +
      "    this.renderer.render(out);\n" +
      "    // Mirror mono output to all additional output channels (e.g., stereo R)\n" +
      "    for (let ch = 1; ch < outputs[0].length; ++ch) {\n" +
      "      outputs[0][ch].set(out);\n" +
      "    }\n" +
      "    return true;\n" +
      "  }\n" +
      "}\n" +
      "registerProcessor('bbc-sound-worklet', BBCSoundWorkletProcessor);\n";

    const blob = new Blob([workletCode], { type: "application/javascript" });
    return URL.createObjectURL(blob);
  }

  // =========================================================================
  // HIGH-LEVEL ENGINE: BBCSoundEngine
  // =========================================================================
  class BBCSoundEngine {
    /**
     * @param {object} [options]
     * @param {"board"|"speaker"|"off"} [options.output="board"] BBC analog filter stage
     * @param {"bbc"|"compact"} [options.board="bbc"] BBC circuit model
     * @param {number} [options.speakerAmount=1] 0..1 speaker EQ blend (when output==="speaker")
     * @param {number} [options.masterGain=1.6] Output gain multiplier
     * @param {number} [options.sampleRate=44100] Sample rate for headless rendering
     * @param {boolean} [options.headless=false] Skip WebAudio setup (for Node.js / offline render)
     * @param {AudioContext} [options.audioContext] Optional existing WebAudio AudioContext
     * @param {number} [options.resamplerTaps=201] Kaiser sinc filter length
     */
    constructor(options) {
      const o = options || {};
      this.options = {
        output: o.output || DSP.AudioOutputs.board,
        board: o.board || DSP.DefaultAudioBoard,
        speakerAmount: o.speakerAmount !== undefined ? o.speakerAmount : 1.0,
        masterGain: o.masterGain !== undefined ? o.masterGain : 1.6,
        resamplerTaps: o.resamplerTaps !== undefined ? o.resamplerTaps : DSP.ResamplerTaps,
        filterHz: o.filterHz,
        filterQ: o.filterQ,
      };
      this.headless = !!o.headless || (typeof window === "undefined");
      this.ctx = o.audioContext || null;
      this.gainNode = null;
      this.workletNode = null;
      this.scriptNode = null;
      this.localRenderer = null;
      this._pending = [];
      this._initPromise = null;
      this._ready = false;
      this._blobUrl = null;
      this._muted = false;
      this._speechId = 1;

      if (this.headless) {
        const sr = o.sampleRate || 44100;
        this.localRenderer = new DSP.BBCSoundRenderer(sr, this.options);
        this._ready = true;
      }
    }

    /** Initialize or resume WebAudio (call from a user gesture in browsers). */
    start() {
      if (this.headless) return Promise.resolve();
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return Promise.resolve();
        this.ctx = new AC();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      if (this._initPromise) return this._initPromise;

      this.gainNode = this.ctx.createGain();
      this.gainNode.gain.value = this._muted ? 0 : 1;
      this.gainNode.connect(this.ctx.destination);

      const canWorklet =
        typeof AudioWorkletNode !== "undefined" &&
        this.ctx.audioWorklet &&
        typeof URL !== "undefined" &&
        typeof URL.createObjectURL === "function";

      if (canWorklet) {
        this._initPromise = (async () => {
          try {
            this._blobUrl = buildWorkletBlobUrl();
            await this.ctx.audioWorklet.addModule(this._blobUrl);
            this.workletNode = new AudioWorkletNode(this.ctx, "bbc-sound-worklet", {
              numberOfInputs: 0,
              numberOfOutputs: 1,
              outputChannelCount: [2],
              processorOptions: this.options,
            });
            this.workletNode.connect(this.gainNode);
            this._ready = true;
            this._flushPending();
          } catch (_err) {
            // Fall back seamlessly (e.g. strict file:// CSP or older Safari)
            this._setupScriptProcessorFallback();
          }
        })();
      } else {
        this._setupScriptProcessorFallback();
        this._initPromise = Promise.resolve();
      }
      return this._initPromise;
    }

    _setupScriptProcessorFallback() {
      if (!this.ctx || this.scriptNode) return;
      if (typeof this.ctx.createScriptProcessor !== "function") return;
      this.localRenderer = new DSP.BBCSoundRenderer(this.ctx.sampleRate, this.options);
      const bufSize = 1024;
      const node = this.ctx.createScriptProcessor(bufSize, 0, 2);
      node.onaudioprocess = (e) => {
        const outL = e.outputBuffer.getChannelData(0);
        this.localRenderer.render(outL);
        if (e.outputBuffer.numberOfChannels > 1) {
          e.outputBuffer.getChannelData(1).set(outL);
        }
      };
      node.connect(this.gainNode);
      this.scriptNode = node;
      this._ready = true;
      this._flushPending();
    }

    _send(msg, transfer) {
      if (this.workletNode) {
        if (transfer) this.workletNode.port.postMessage(msg, transfer);
        else this.workletNode.port.postMessage(msg);
      } else if (this.localRenderer) {
        this.localRenderer.applyCommand(msg);
      } else {
        this._pending.push({ msg, transfer });
        if (this._pending.length > 4096) this._pending.shift();
      }
    }

    _flushPending() {
      const q = this._pending;
      this._pending = [];
      for (let i = 0; i < q.length; ++i) {
        this._send(q[i].msg, q[i].transfer);
      }
    }

    /** Render `numSamples` offline/headlessly (Node.js or fallback mode). */
    renderSamples(numSamples) {
      if (!this.localRenderer) {
        throw new Error("renderSamples() requires headless mode (new BBCSoundEngine({ headless: true }))");
      }
      const out = new Float32Array(numSamples);
      this.localRenderer.render(out);
      return out;
    }

    // -----------------------------------------------------------------------
    // Low-Level SN76489 Register API
    // -----------------------------------------------------------------------

    /** Write a raw SN76489 command/data byte immediately. */
    poke(byte) {
      this._send({ cmd: "poke", byte: byte & 0xff });
    }

    /** Schedule a raw SN76489 write `delaySec` seconds from now (sample-accurate). */
    pokeAt(delaySec, byte) {
      this._send({ cmd: "schedulePoke", delaySec, byte: byte & 0xff });
    }

    /**
     * Replay a batch of cycle-stamped or time-stamped SN76489 register writes.
     * Ideal for replaying 6502 VIA-IRQ streams captured from real BBC games.
     * Accepts either `{ cycles: Uint32Array, bytes: Uint8Array }`, `Array<[cycle, byte]>`,
     * or `Array<{cycle?: number, delaySec?: number, byte: number}>`.
     * @param {object|Array} pokes
     */
    playRegisterStream(pokes) {
      if (pokes && pokes.cycles instanceof Uint32Array && pokes.bytes instanceof Uint8Array) {
        const transfer = this.workletNode ? [pokes.cycles.buffer, pokes.bytes.buffer] : undefined;
        this._send({ cmd: "schedulePokeBatch", pokes }, transfer);
      } else {
        this._send({ cmd: "schedulePokeBatch", pokes });
      }
    }

    /** Set 10-bit tone period (0..1023) on SN76489 tone channel 0, 1, or 2. */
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

    /** Set tone frequency in Hz (~122 Hz .. 125 kHz) on SN76489 tone channel 0..2. */
    setFrequency(channel, hz, delaySec) {
      if (!hz || hz <= 0) return;
      let period = Math.round(125000 / hz);
      if (period < 1) period = 1;
      if (period > 1023) period = 1023;
      this.setTonePeriod(channel, period, delaySec);
    }

    /** Set 4-bit attenuation (0 = loudest, 15 = silent) on SN76489 channel 0..3. */
    setVolume(channel, attenuation, delaySec) {
      const ch = channel & 3;
      const a = Math.max(0, Math.min(15, attenuation | 0));
      const b = 0x90 | (ch << 5) | a;
      if (delaySec && delaySec > 0) this.pokeAt(delaySec, b);
      else this.poke(b);
    }

    /**
     * Configure SN76489 noise channel (channel 3).
     * @param {boolean} white true = white noise, false = periodic (metallic/bass) noise
     * @param {number} rate 0 = ~15.6kHz, 1 = ~7.8kHz, 2 = ~3.9kHz, 3 = clocked by Tone Channel 2
     */
    setNoise(white, rate, delaySec) {
      const b = 0xe0 | (white ? 4 : 0) | (rate & 3);
      if (delaySec && delaySec > 0) this.pokeAt(delaySec, b);
      else this.poke(b);
    }

    // -----------------------------------------------------------------------
    // BBC MOS SOUND & ENVELOPE API (100 Hz)
    // -----------------------------------------------------------------------

    /**
     * Define a BBC MOS envelope (1..16), exact 14-parameter BBC BASIC ENVELOPE syntax:
     * ENVELOPE N, T, PI1, PI2, PI3, PN1, PN2, PN3, AA, AD, AS, AR, ALA, ALD
     */
    defineEnvelope(n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald) {
      this._send({
        cmd: "defineEnvelope",
        n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald,
      });
    }

    /**
     * Queue or trigger a BBC MOS SOUND command:
     *   channel: 0=noise, 1..3=tones (+ 0x10 flush, + 0x04 hold)
     *   amp: -15..0 (direct volume) or 1..16 (envelope number)
     *   pitch: 0..255 (53 = Middle C, 4 steps per semitone; for noise, 0..7)
     *   duration: in 20ths of a second (50 ms units; -1 for infinite hold)
     */
    sound(channel, amp, pitch, duration) {
      this._send({ cmd: "sound", channel, amp, pitch, duration });
    }

    /** Flush one BBC MOS channel (0..3), or all channels if omitted. */
    flush(channel) {
      this._send({ cmd: "flush", channel });
    }

    // -----------------------------------------------------------------------
    // Sampled Speech / 4-bit SN76489 DAC API (Exile, Repton 2, Citadel, etc.)
    // -----------------------------------------------------------------------

    /**
     * Play 4-bit SN76489 sampled speech using ultrasonic carrier volume modulation
     * (the exact hardware technique used by Exile, Repton 2, Citadel, and Superior Software).
     *
     * @param {Uint8Array|number[]} nibbles Raw 4-bit values (0..15) or nibble-packed bytes
     * @param {object} [options]
     * @param {number} [options.sampleRate=6000] Sample rate in Hz (typically 4000-10000 Hz)
     * @param {number} [options.channel=0] SN76489 tone channel (0, 1, or 2)
     * @param {number[]} [options.channels] Optional array of tone channels (e.g. [0,1,2] for louder speech)
     * @param {boolean} [options.packed=false] True if 2 nibbles are packed per byte
     * @param {boolean} [options.msbFirst=true] When packed, true = high nibble first (Exile), false = low first
     * @param {boolean} [options.inverted=false] True if 0=silent..15=loudest (false = SN76489 attenuation 0=loud..15=silent)
     * @param {boolean} [options.interleaved=false] True if `nibbles` is already interleaved per channel
     * @param {number} [options.carrierPeriod=1] Carrier period (1 = 125 kHz, authentic BBC hardware)
     * @param {boolean} [options.loop=false] Loop playback
     */
    playSpeech4Bit(nibbles, options) {
      const o = options || {};
      const sampleRate = o.sampleRate || 6000;
      const { data, channels } = unpackSpeech4Bit(nibbles, o);
      const id = this._speechId++;
      this._send(
        {
          cmd: "startSpeech",
          stream: {
            id,
            data,
            channels,
            sampleRate,
            carrierPeriod: o.carrierPeriod !== undefined ? o.carrierPeriod : 1,
            loop: !!o.loop,
          },
        },
        this.workletNode ? [data.buffer] : undefined
      );
      return id;
    }

    /**
     * Play standard 8-bit unsigned (Uint8Array 0..255) or Float32 (-1..1) PCM audio
     * quantized authentically through the SN76489 logarithmic volume table on a 125 kHz carrier.
     * Set `use3Channels: true` for high-resolution 3-channel summed SN76489 speech!
     *
     * @param {Uint8Array|Float32Array} samples
     * @param {object} [options]
     * @param {number} [options.sampleRate=8000]
     * @param {number} [options.channel=0]
     * @param {number[]} [options.channels]
     * @param {boolean} [options.use3Channels=false]
     * @param {number} [options.carrierPeriod=1]
     * @param {boolean} [options.loop=false]
     */
    playPCM(samples, options) {
      const o = options || {};
      const sampleRate = o.sampleRate || 8000;
      const { data, channels } = encodePCMToSnSpeech(samples, o);
      const id = this._speechId++;
      this._send(
        {
          cmd: "startSpeech",
          stream: {
            id,
            data,
            channels,
            sampleRate,
            carrierPeriod: o.carrierPeriod !== undefined ? o.carrierPeriod : 1,
            loop: !!o.loop,
          },
        },
        this.workletNode ? [data.buffer] : undefined
      );
      return id;
    }

    /**
     * Play an authentic BBC Micro Exile Sideways RAM pulse-duration RLE speech sample.
     * Matches Exile's User VIA T1 IRQ driver (128 us = 256 2-MHz cycles per unit on
     * SN76489 channel 0 ultrasonic 125 kHz carrier, period 1):
     *   - byte === 0: end of sample
     *   - (byte & 0x0F) === 0x0F: silence for `byte` units (15..255 * 128 us)
     *   - otherwise: silence for `(byte >> 4)` units, then carrier pulse for `(byte & 0x0F)` units
     *
     * @param {Uint8Array|number[]} sampleBytes Raw RLE bytes from Exile's Sideways RAM table
     * @param {object} [options]
     * @param {number} [options.channel=0] SN76489 tone channel (0..2)
     * @param {number} [options.attenuation=0] Active pulse attenuation (0 = loudest .. 14)
     * @param {number} [options.cyclesPerUnit=256] 2-MHz CPU cycles per sample unit (256 = 7812.5 Hz)
     */
    playExilePulseSample(sampleBytes, options) {
      const o = options || {};
      const ch = (o.channel !== undefined ? o.channel : 0) & 3;
      const atten = Math.max(0, Math.min(14, o.attenuation !== undefined ? (o.attenuation | 0) : 0));
      const unitCycles = o.cyclesPerUnit || 256;
      const volOn = 0x90 | (ch << 5) | atten;
      const volOff = 0x90 | (ch << 5) | 0x0f;

      const cyclesList = [];
      const bytesList = [];
      let cyc = 0;

      // Latch carrier period = 1 (125 kHz constant +1 output)
      cyclesList.push(0, 16);
      bytesList.push(0x81 | (ch << 5), 0x00);
      cyc = 32;

      for (let i = 0; i < sampleBytes.length; ++i) {
        const b = sampleBytes[i] & 0xff;
        if (b === 0) break;
        const lo = b & 0x0f;
        if (lo === 0x0f) {
          cyclesList.push(cyc);
          bytesList.push(volOff);
          cyc += b * unitCycles;
        } else {
          const hi = b >>> 4;
          if (hi > 0) {
            cyclesList.push(cyc);
            bytesList.push(volOff);
            cyc += hi * unitCycles;
          }
          if (lo > 0) {
            cyclesList.push(cyc);
            bytesList.push(volOn);
            cyc += lo * unitCycles;
          }
        }
      }
      cyclesList.push(cyc);
      bytesList.push(volOff);

      const cycles = new Uint32Array(cyclesList);
      const bytes = new Uint8Array(bytesList);
      this.playRegisterStream({ cycles, bytes });
      return cyc / 2000000;
    }

    /** Stop active speech playback (optionally on a single SN76489 channel). */
    stopSpeech(channel) {
      this._send({ cmd: "stopSpeech", channel });
    }

    // -----------------------------------------------------------------------
    // Output Stage, Mute & Lifecycle Controls
    // -----------------------------------------------------------------------

    /** Switch analog filter stage: "board" (clean BBC), "speaker" (Master 128), or "off". */
    setOutputMode(mode) {
      this.options.output = mode;
      this._send({ cmd: "setAudioOutput", output: mode });
    }

    /** Adjust Master 128 internal speaker EQ amount (0 = flat, 1 = authentic speaker). */
    setSpeakerAmount(amount) {
      this.options.speakerAmount = amount;
      this._send({ cmd: "setSpeakerAmount", amount });
    }

    /** Select BBC hardware board filter: "bbc" (Model B/Master) or "compact". */
    setBoard(board) {
      this.options.board = board;
      this._send({ cmd: "setBoard", board });
    }

    /** Set overall output gain (default 1.6). */
    setMasterGain(gain) {
      this.options.masterGain = gain;
      this._send({ cmd: "setMasterGain", gain });
    }

    /** Mute or unmute individual SN76489 channels [tone0, tone1, tone2, noise]. */
    setChannelMutes(mutedArray) {
      this._send({ cmd: "setChannelMutes", muted: mutedArray });
    }

    /** Mute/unmute overall output without losing chip state. */
    setMuted(muted) {
      this._muted = !!muted;
      if (this.gainNode && this.ctx) {
        this.gainNode.gain.setTargetAtTime(this._muted ? 0 : 1, this.ctx.currentTime, 0.005);
      }
      this._send({ cmd: "setEnabled", enabled: !this._muted });
    }

    /** Immediately silence all 4 channels and cancel scheduled pokes, envelopes & speech. */
    silence() {
      this._send({ cmd: "silence" });
    }

    /** Hard-reset chip, MOS queues, and speech streams. */
    reset() {
      this._send({ cmd: "reset" });
    }

    /** Release AudioWorklet / ScriptProcessor resources. */
    destroy() {
      if (this.workletNode) {
        this.workletNode.port.postMessage({ cmd: "stop" });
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
      if (this._blobUrl) {
        URL.revokeObjectURL(this._blobUrl);
        this._blobUrl = null;
      }
      this._ready = false;
    }
  }

  return {
    BBCSoundEngine,
    BBCSoundRenderer: DSP.BBCSoundRenderer,
    SoundChip: DSP.SoundChip,
    BBCMosEngine: DSP.BBCMosEngine,
    Biquad: DSP.Biquad,
    PolyphaseResampler: DSP.PolyphaseResampler,
    AudioBoards: DSP.AudioBoards,
    AudioOutputs: DSP.AudioOutputs,
    outputStages: DSP.outputStages,
    volumeTable: DSP.volumeTable,
    mosPitchToSnPeriod: DSP.mosPitchToSnPeriod,
    linearToSnAttenuation,
    MOS_TO_SN_CHANNEL: DSP.MOS_TO_SN_CHANNEL,
  };
});
