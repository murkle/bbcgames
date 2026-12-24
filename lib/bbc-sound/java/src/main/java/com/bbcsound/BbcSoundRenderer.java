/*
 * BbcSoundRenderer.java — Full SN76489 + MOS + Speech DAC + Analog Filter + Resampler pipeline
 * Ported from bbc_sound.js for Google J2Wasm (WasmGC).
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
package com.bbcsound;

public final class BbcSoundRenderer {
  private static final float[] NORM_VOL = new float[16];
  private static byte[] tripleDacLut;

  static {
    for (int i = 0; i < 16; ++i) {
      NORM_VOL[i] = SoundChip.VOLUME_TABLE[i] / SoundChip.VOLUME_TABLE[0];
    }
  }

  public static int linearToSnAttenuation(double amp01) {
    if (amp01 <= 0.0) return 15;
    if (amp01 >= 1.0) return 0;
    int best = 15;
    double bestErr = Math.abs(NORM_VOL[15] - amp01);
    for (int i = 0; i < 15; ++i) {
      double err = Math.abs(NORM_VOL[i] - amp01);
      if (err < bestErr) {
        bestErr = err;
        best = i;
      }
    }
    return best;
  }

  private static byte[] getTripleDacLut() {
    if (tripleDacLut != null) {
      return tripleDacLut;
    }
    // 816 unique non-decreasing triples (a <= b <= c)
    int[] ta = new int[816];
    int[] tb = new int[816];
    int[] tc = new int[816];
    double[] tv = new double[816];
    int count = 0;
    for (int a = 0; a < 16; ++a) {
      double va = NORM_VOL[a];
      for (int b = a; b < 16; ++b) {
        double vab = va + NORM_VOL[b];
        for (int c = b; c < 16; ++c) {
          ta[count] = a;
          tb[count] = b;
          tc[count] = c;
          tv[count] = (vab + NORM_VOL[c]) / 3.0;
          count++;
        }
      }
    }
    byte[] lut = new byte[256 * 3];
    for (int level = 0; level < 256; ++level) {
      double target = level / 255.0;
      int bestIdx = 0;
      double bestErr = 1e9;
      for (int k = 0; k < count; ++k) {
        double err = Math.abs(tv[k] - target);
        if (err < bestErr) {
          bestErr = err;
          bestIdx = k;
        }
      }
      lut[level * 3] = (byte) ta[bestIdx];
      lut[level * 3 + 1] = (byte) tb[bestIdx];
      lut[level * 3 + 2] = (byte) tc[bestIdx];
    }
    tripleDacLut = lut;
    return lut;
  }

  private static final class SpeechStream {
    byte[] data; // unpacked attenuation bytes (0..15)
    int[] channels;
    int stride;
    int numFrames;
    int frameIdx;
    double samplesPerFrame;
    double nextTime;
    boolean loop;
  }

  private final double outputSampleRate;
  private final double inputSampleRate;
  private final double sampleRatio;
  private final double samplesPerCycle;

  private final SoundChip chip;
  private final BbcMosEngine mos;
  private final PolyphaseResampler resampler;

  private int boardMode = AudioOutput.BOARD_BBC;
  private int outputMode = AudioOutput.OUTPUT_BOARD;
  private double speakerAmount = 1.0;
  private Biquad[] outputFilters;

  private float masterGain = 1.5f;
  private double phase = 0.0;
  private double chipSampleClock = 0.0;
  private final double mosTickPeriod;
  private double nextMosTick;

  // Primitive-array O(1) scheduled register poke queue (zero per-event GC allocations)
  private double[] evTimes = new double[4096];
  private int[] evBytes = new int[4096];
  private int evHead = 0;
  private int evTail = 0;

  // Up to 4 simultaneous speech streams
  private final SpeechStream[] speechStreams = new SpeechStream[4];
  private int speechCount = 0;

  // Reusable output buffer for audio render calls
  private float[] outBuffer = new float[2048];

  public BbcSoundRenderer(double outputSampleRate) {
    this.outputSampleRate = outputSampleRate;
    this.chip = new SoundChip();
    this.mos = new BbcMosEngine(this.chip);
    this.inputSampleRate = SoundChip.SOUNDCHIP_FREQ;
    this.sampleRatio = this.inputSampleRate / this.outputSampleRate;
    this.samplesPerCycle = SoundChip.SAMPLES_PER_CYCLE;
    this.outputFilters =
        AudioOutput.outputStages(this.inputSampleRate, this.outputMode, this.boardMode, this.speakerAmount);
    this.resampler =
        new PolyphaseResampler(
            this.inputSampleRate,
            AudioOutput.RESAMPLER_CUTOFF_OF_OUTPUT_RATE * this.outputSampleRate,
            AudioOutput.RESAMPLER_TAPS,
            64,
            8.5);
    this.mosTickPeriod = this.inputSampleRate / 100.0; // 5000 samples @ 500 kHz
    this.nextMosTick = this.mosTickPeriod;
  }

  public SoundChip getChip() {
    return chip;
  }

  public BbcMosEngine getMos() {
    return mos;
  }

  public void setAudioOutput(int mode) {
    this.outputMode = mode;
    this.outputFilters =
        AudioOutput.outputStages(this.inputSampleRate, this.outputMode, this.boardMode, this.speakerAmount);
  }

  public void setBoard(int board) {
    this.boardMode = board;
    this.outputFilters =
        AudioOutput.outputStages(this.inputSampleRate, this.outputMode, this.boardMode, this.speakerAmount);
  }

  public void setSpeakerAmount(double amount) {
    this.speakerAmount = amount;
    if (this.outputMode == AudioOutput.OUTPUT_SPEAKER) {
      this.outputFilters =
          AudioOutput.outputStages(this.inputSampleRate, this.outputMode, this.boardMode, this.speakerAmount);
    }
  }

  public void setMasterGain(float gain) {
    this.masterGain = gain;
  }

  public void setEnabled(boolean enabled) {
    this.chip.setEnabled(enabled);
  }

  public void setChannelMuted(int ch, boolean muted) {
    this.chip.setChannelMuted(ch, muted);
  }

  public void silence() {
    evHead = 0;
    evTail = 0;
    speechCount = 0;
    mos.reset();
    chip.silence();
  }

  public void reset() {
    evHead = 0;
    evTail = 0;
    speechCount = 0;
    mos.reset();
    chip.reset(true);
  }

  public void pokeNow(int value) {
    chip.poke(value);
  }

  public void schedulePokeSec(double delaySec, int value) {
    double t = chipSampleClock + (delaySec > 0.0 ? delaySec : 0.0) * inputSampleRate;
    insertEvent(t, value & 0xff);
  }

  public void schedulePokeCycle(double cycleOffset, int value) {
    double t = chipSampleClock + (cycleOffset > 0.0 ? cycleOffset : 0.0) * samplesPerCycle;
    insertEvent(t, value & 0xff);
  }

  public void ensureEventCapacity(int additional) {
    int live = evTail - evHead;
    if (evHead > 0 && evTail + additional > evTimes.length) {
      System.arraycopy(evTimes, evHead, evTimes, 0, live);
      System.arraycopy(evBytes, evHead, evBytes, 0, live);
      evHead = 0;
      evTail = live;
    }
    if (evTail + additional > evTimes.length) {
      int newCap = Math.max(evTimes.length * 2, evTail + additional + 1024);
      double[] nt = new double[newCap];
      int[] nb = new int[newCap];
      System.arraycopy(evTimes, evHead, nt, 0, live);
      System.arraycopy(evBytes, evHead, nb, 0, live);
      evTimes = nt;
      evBytes = nb;
      evHead = 0;
      evTail = live;
    }
  }

  private void insertEvent(double time, int byteVal) {
    if (evTail >= evTimes.length) {
      ensureEventCapacity(1);
    }
    if (evTail == evHead || evTimes[evTail - 1] <= time) {
      evTimes[evTail] = time;
      evBytes[evTail] = byteVal;
      evTail++;
      return;
    }
    int lo = evHead;
    int hi = evTail;
    while (lo < hi) {
      int mid = (lo + hi) >>> 1;
      if (evTimes[mid] <= time) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    int move = evTail - lo;
    System.arraycopy(evTimes, lo, evTimes, lo + 1, move);
    System.arraycopy(evBytes, lo, evBytes, lo + 1, move);
    evTimes[lo] = time;
    evBytes[lo] = byteVal;
    evTail++;
  }

  /**
   * Play an authentic BBC Micro Exile Sideways RAM pulse-duration RLE speech sample
   * (128 us = 256 2-MHz cycles per unit on SN76489 125 kHz carrier).
   * Returns duration in seconds.
   */
  public double playExilePulseSample(byte[] sampleBytes, int channel, int atten, int cyclesPerUnit) {
    int ch = channel & 3;
    int a = Math.max(0, Math.min(14, atten));
    int unitCycles = cyclesPerUnit > 0 ? cyclesPerUnit : 256;
    int volOn = 0x90 | (ch << 5) | a;
    int volOff = 0x90 | (ch << 5) | 0x0f;

    ensureEventCapacity(sampleBytes.length * 2 + 8);
    double base = chipSampleClock;
    double cyc = 0.0;
    insertEvent(base, 0x81 | (ch << 5));
    insertEvent(base + 16.0 * samplesPerCycle, 0x00);
    cyc = 32.0;

    for (int i = 0; i < sampleBytes.length; ++i) {
      int b = sampleBytes[i] & 0xff;
      if (b == 0) break;
      int lo = b & 0x0f;
      if (lo == 0x0f) {
        insertEvent(base + cyc * samplesPerCycle, volOff);
        cyc += b * (double) unitCycles;
      } else {
        int hi = b >>> 4;
        if (hi > 0) {
          insertEvent(base + cyc * samplesPerCycle, volOff);
          cyc += hi * (double) unitCycles;
        }
        if (lo > 0) {
          insertEvent(base + cyc * samplesPerCycle, volOn);
          cyc += lo * (double) unitCycles;
        }
      }
    }
    insertEvent(base + cyc * samplesPerCycle, volOff);
    return cyc / 2000000.0;
  }

  public void startSpeechStream(
      byte[] unpackedAttens, int[] channels, double sampleRate, int carrierPeriod, boolean loop) {
    // Stop overlapping streams
    for (int i = speechCount - 1; i >= 0; --i) {
      SpeechStream ex = speechStreams[i];
      boolean overlap = false;
      for (int a = 0; a < ex.channels.length && !overlap; ++a) {
        for (int b = 0; b < channels.length; ++b) {
          if (ex.channels[a] == channels[b]) {
            overlap = true;
            break;
          }
        }
      }
      if (overlap) {
        removeSpeechAt(i);
      }
    }
    for (int i = 0; i < channels.length; ++i) {
      BbcMosEngine.pokeSnTone(chip, channels[i], carrierPeriod);
    }
    if (speechCount >= speechStreams.length) {
      removeSpeechAt(0);
    }
    SpeechStream s = new SpeechStream();
    s.data = unpackedAttens;
    s.channels = channels;
    s.stride = channels.length;
    s.numFrames = unpackedAttens.length / channels.length;
    s.frameIdx = 0;
    s.samplesPerFrame = inputSampleRate / sampleRate;
    s.nextTime = chipSampleClock;
    s.loop = loop;
    speechStreams[speechCount++] = s;
  }

  public void playSpeech4Bit(
      byte[] rawBytes,
      int rawLen,
      int channelMask,
      double sampleRate,
      int carrierPeriod,
      boolean packed,
      boolean msbFirst,
      boolean inverted,
      boolean interleaved,
      boolean loop) {
    int chCount = 0;
    for (int c = 0; c < 4; ++c) {
      if ((channelMask & (1 << c)) != 0) chCount++;
    }
    int[] channels;
    if (chCount == 0) {
      channels = new int[] {0};
      chCount = 1;
    } else {
      channels = new int[chCount];
      int k = 0;
      for (int c = 0; c < 4; ++c) {
        if ((channelMask & (1 << c)) != 0) channels[k++] = c;
      }
    }
    byte[] unpacked;
    if (packed) {
      unpacked = new byte[rawLen * 2];
      for (int i = 0; i < rawLen; ++i) {
        int b = rawBytes[i] & 0xff;
        if (msbFirst) {
          unpacked[i * 2] = (byte) ((b >>> 4) & 0x0f);
          unpacked[i * 2 + 1] = (byte) (b & 0x0f);
        } else {
          unpacked[i * 2] = (byte) (b & 0x0f);
          unpacked[i * 2 + 1] = (byte) ((b >>> 4) & 0x0f);
        }
      }
    } else {
      unpacked = new byte[rawLen];
      for (int i = 0; i < rawLen; ++i) {
        unpacked[i] = (byte) (rawBytes[i] & 0x0f);
      }
    }
    if (inverted) {
      for (int i = 0; i < unpacked.length; ++i) {
        unpacked[i] = (byte) (15 - (unpacked[i] & 0x0f));
      }
    }
    byte[] finalData;
    if (chCount > 1 && !interleaved) {
      finalData = new byte[unpacked.length * chCount];
      for (int i = 0; i < unpacked.length; ++i) {
        byte v = unpacked[i];
        int base = i * chCount;
        for (int c = 0; c < chCount; ++c) {
          finalData[base + c] = v;
        }
      }
    } else {
      finalData = unpacked;
    }
    startSpeechStream(
        finalData,
        channels,
        sampleRate > 0 ? sampleRate : 8000.0,
        carrierPeriod > 0 ? carrierPeriod : 1,
        loop);
  }

  public void playPcmFloat(float[] samples, int length, double sampleRate, int mode) {
    // mode: 0 = 1ch 4-bit, 1 = 2ch packed-equiv 4-bit, 2 = 3ch high-res summed DAC
    if (mode == 2) {
      byte[] lut = getTripleDacLut();
      byte[] data = new byte[length * 3];
      for (int i = 0; i < length; ++i) {
        float v = samples[i];
        int level = (int) Math.round((v * 0.5f + 0.5f) * 255.0f);
        if (level < 0) level = 0;
        if (level > 255) level = 255;
        int off = level * 3;
        data[i * 3] = lut[off];
        data[i * 3 + 1] = lut[off + 1];
        data[i * 3 + 2] = lut[off + 2];
      }
      startSpeechStream(data, new int[] {0, 1, 2}, sampleRate, 1, false);
    } else if (mode == 1) {
      byte[] data = new byte[length * 2];
      for (int i = 0; i < length; ++i) {
        byte a = (byte) linearToSnAttenuation(samples[i] * 0.5 + 0.5);
        data[i * 2] = a;
        data[i * 2 + 1] = a;
      }
      startSpeechStream(data, new int[] {0, 1}, sampleRate, 1, false);
    } else {
      byte[] data = new byte[length];
      for (int i = 0; i < length; ++i) {
        data[i] = (byte) linearToSnAttenuation(samples[i] * 0.5 + 0.5);
      }
      startSpeechStream(data, new int[] {0}, sampleRate, 1, false);
    }
  }

  public void stopSpeech(int channel) {
    for (int i = speechCount - 1; i >= 0; --i) {
      SpeechStream s = speechStreams[i];
      boolean match = (channel < 0);
      if (!match) {
        for (int c = 0; c < s.channels.length; ++c) {
          if (s.channels[c] == channel) {
            match = true;
            break;
          }
        }
      }
      if (match) {
        for (int c = 0; c < s.channels.length; ++c) {
          BbcMosEngine.pokeSnVolume(chip, s.channels[c], 15);
        }
        removeSpeechAt(i);
      }
    }
  }

  private void removeSpeechAt(int idx) {
    for (int j = idx; j < speechCount - 1; ++j) {
      speechStreams[j] = speechStreams[j + 1];
    }
    speechStreams[--speechCount] = null;
  }

  private double nextBoundary(double limitTime) {
    double t = limitTime;
    if (nextMosTick < t) t = nextMosTick;
    if (evHead < evTail && evTimes[evHead] < t) t = evTimes[evHead];
    for (int i = 0; i < speechCount; ++i) {
      if (speechStreams[i].nextTime < t) t = speechStreams[i].nextTime;
    }
    return t;
  }

  private void processDueEvents() {
    double now = chipSampleClock;
    while (evHead < evTail && evTimes[evHead] <= now + 1e-6) {
      chip.poke(evBytes[evHead++]);
    }
    if (evHead == evTail && evHead > 0) {
      evHead = 0;
      evTail = 0;
    } else if (evHead > 1024 && evHead * 2 >= evTail) {
      int live = evTail - evHead;
      System.arraycopy(evTimes, evHead, evTimes, 0, live);
      System.arraycopy(evBytes, evHead, evBytes, 0, live);
      evHead = 0;
      evTail = live;
    }

    for (int i = speechCount - 1; i >= 0; --i) {
      SpeechStream s = speechStreams[i];
      while (s.nextTime <= now + 1e-6) {
        if (s.frameIdx >= s.numFrames) {
          if (s.loop && s.numFrames > 0) {
            s.frameIdx = 0;
          } else {
            for (int c = 0; c < s.channels.length; ++c) {
              BbcMosEngine.pokeSnVolume(chip, s.channels[c], 15);
            }
            removeSpeechAt(i);
            break;
          }
        }
        int base = s.frameIdx * s.stride;
        for (int c = 0; c < s.stride; ++c) {
          BbcMosEngine.pokeSnVolume(chip, s.channels[c], s.data[base + c] & 0xff);
        }
        s.frameIdx++;
        s.nextTime += s.samplesPerFrame;
      }
    }

    while (nextMosTick <= now + 1e-6) {
      mos.tick100Hz();
      nextMosTick += mosTickPeriod;
    }
  }

  private void renderChipBlock(float[] out, int offset, int length) {
    int remaining = length;
    int off = offset;
    while (remaining > 0) {
      processDueEvents();
      double targetEnd = chipSampleClock + remaining;
      double next = nextBoundary(targetEnd);
      int step = (int) Math.floor(next - chipSampleClock);
      if (step <= 0) step = 1;
      if (step > remaining) step = remaining;
      chip.generate(out, off, step);
      chipSampleClock += step;
      off += step;
      remaining -= step;
    }
  }

  public float[] render(int outLen) {
    if (outBuffer.length < outLen) {
      outBuffer = new float[outLen];
    }
    double end = phase + outLen * sampleRatio;
    int numInputSamples = (int) Math.floor(end);
    resampler.reserve(numInputSamples);
    float[] rbuf = resampler.getBuffer();
    int inOff = resampler.getInputOffset();
    renderChipBlock(rbuf, inOff, numInputSamples);
    Biquad[] filters = this.outputFilters;
    for (int i = 0; i < filters.length; ++i) {
      filters[i].process(rbuf, inOff, numInputSamples);
    }
    resampler.read(outBuffer, outLen, phase, sampleRatio);
    resampler.commit();
    phase = end - numInputSamples;
    float g = this.masterGain;
    if (g != 1.0f) {
      for (int i = 0; i < outLen; ++i) {
        outBuffer[i] *= g;
      }
    }
    return outBuffer;
  }

  public float getSample(int idx) {
    return outBuffer[idx];
  }
}
