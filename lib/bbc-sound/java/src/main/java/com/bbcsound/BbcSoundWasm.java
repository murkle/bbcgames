/*
 * BbcSoundWasm.java — J2Wasm (WasmGC) entry points for BBC Micro SN76489 + MOS Sound Engine
 *
 * Compiled to WebAssembly GC (bbcsound.wasm) using Google's J2CL / J2Wasm toolchain.
 * Exposes pure-primitive static methods so JavaScript (AudioWorklet, ScriptProcessor, or Node.js)
 * can drive the full 500 kHz SN76489 chip, BBC analog board & Master 128 speaker EQ filters,
 * 201-tap polyphase Kaiser-windowed sinc resampler, Acorn MOS 100 Hz SOUND/ENVELOPE engine,
 * Exile pulse-RLE speech decoder, and 4-bit/3-channel speech DAC directly inside WasmGC.
 *
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
package com.bbcsound;

public final class BbcSoundWasm {
  private static BbcSoundRenderer renderer;
  private static byte[] byteScratch = new byte[4096];
  private static int byteScratchLen = 0;
  private static float[] floatScratch = new float[4096];
  private static int floatScratchLen = 0;

  private BbcSoundWasm() {}

  private static BbcSoundRenderer ensureRenderer() {
    if (renderer == null) {
      renderer = new BbcSoundRenderer(44100.0);
    }
    return renderer;
  }

  public static int ping() {
    return 76489;
  }

  public static void init(double sampleRate) {
    renderer = new BbcSoundRenderer(sampleRate > 0.0 ? sampleRate : 44100.0);
  }

  public static void setAudioOutput(int mode) {
    ensureRenderer().setAudioOutput(mode);
  }

  public static void setBoard(int board) {
    ensureRenderer().setBoard(board);
  }

  public static void setSpeakerAmount(double amount) {
    ensureRenderer().setSpeakerAmount(amount);
  }

  public static void setMasterGain(float gain) {
    ensureRenderer().setMasterGain(gain);
  }

  public static void setEnabled(int enabled) {
    ensureRenderer().setEnabled(enabled != 0);
  }

  public static void setChannelMuted(int ch, int muted) {
    ensureRenderer().setChannelMuted(ch, muted != 0);
  }

  public static void silence() {
    ensureRenderer().silence();
  }

  public static void reset() {
    ensureRenderer().reset();
  }

  public static void poke(int value) {
    ensureRenderer().pokeNow(value);
  }

  public static void schedulePokeSec(double delaySec, int value) {
    ensureRenderer().schedulePokeSec(delaySec, value);
  }

  public static void schedulePokeCycle(double cycleOffset, int value) {
    ensureRenderer().schedulePokeCycle(cycleOffset, value);
  }

  public static void ensureEventCapacity(int additional) {
    ensureRenderer().ensureEventCapacity(additional);
  }

  public static void setTonePeriod(int snCh, int period) {
    BbcMosEngine.pokeSnTone(ensureRenderer().getChip(), snCh & 3, period);
  }

  public static void setVolume(int snCh, int atten) {
    BbcMosEngine.pokeSnVolume(ensureRenderer().getChip(), snCh & 3, atten);
  }

  public static void setNoise(int noiseBits) {
    BbcMosEngine.pokeSnNoise(ensureRenderer().getChip(), noiseBits);
  }

  public static void defineEnvelope(
      int n, int t, int pi1, int pi2, int pi3, int pn1, int pn2, int pn3,
      int aa, int ad, int as, int ar, int ala, int ald) {
    ensureRenderer()
        .getMos()
        .defineEnvelope(n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald);
  }

  public static void sound(int channelWord, int ampOrEnv, int pitch, int duration) {
    ensureRenderer().getMos().sound(channelWord, ampOrEnv, pitch, duration);
  }

  public static void flush(int mosChannel) {
    ensureRenderer().getMos().flush(mosChannel);
  }

  // ---- Byte transfer staging for Exile pulse-RLE & 4-bit speech streams ----

  public static void beginBytes(int length) {
    if (length < 0) length = 0;
    if (byteScratch.length < length) {
      byteScratch = new byte[length];
    }
    byteScratchLen = length;
  }

  public static void setByte(int index, int value) {
    if (index >= 0 && index < byteScratchLen) {
      byteScratch[index] = (byte) value;
    }
  }

  public static double playExilePulseSample(int channel, int atten, int cyclesPerUnit) {
    byte[] copy = new byte[byteScratchLen];
    System.arraycopy(byteScratch, 0, copy, 0, byteScratchLen);
    return ensureRenderer().playExilePulseSample(copy, channel, atten, cyclesPerUnit);
  }

  public static void playSpeech4Bit(
      int channelMask,
      double sampleRate,
      int carrierPeriod,
      int packed,
      int msbFirst,
      int inverted,
      int interleaved,
      int loop) {
    ensureRenderer()
        .playSpeech4Bit(
            byteScratch,
            byteScratchLen,
            channelMask,
            sampleRate,
            carrierPeriod,
            packed != 0,
            msbFirst != 0,
            inverted != 0,
            interleaved != 0,
            loop != 0);
  }

  // ---- Float transfer staging for PCM speech / WAV auditioning ----

  public static void beginFloats(int length) {
    if (length < 0) length = 0;
    if (floatScratch.length < length) {
      floatScratch = new float[length];
    }
    floatScratchLen = length;
  }

  public static void setFloat(int index, float value) {
    if (index >= 0 && index < floatScratchLen) {
      floatScratch[index] = value;
    }
  }

  public static void playPcm(double sampleRate, int mode) {
    ensureRenderer().playPcmFloat(floatScratch, floatScratchLen, sampleRate, mode);
  }

  public static void stopSpeech(int channel) {
    ensureRenderer().stopSpeech(channel);
  }

  // ---- Main audio rendering loop ----

  public static void render(int outLen) {
    ensureRenderer().render(outLen);
  }

  public static float getSample(int index) {
    return ensureRenderer().getSample(index);
  }

  // ---- Utility & inspection helpers ----

  public static int linearToSnAttenuation(double amp01) {
    return BbcSoundRenderer.linearToSnAttenuation(amp01);
  }

  public static int mosPitchToSnPeriod(int pitch) {
    return BbcMosEngine.mosPitchToSnPeriod(pitch);
  }

  public static int inspectAttenuation(int snCh) {
    return ensureRenderer().getChip().getAttenuation(snCh);
  }

  public static int inspectToneRegister(int snCh) {
    return ensureRenderer().getChip().getToneRegister(snCh);
  }
}
