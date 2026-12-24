/*
 * AudioOutput.java — Authentic BBC Micro analog board & Master 128 internal speaker EQ stages
 * Ported from jsbeeb (https://github.com/mattgodbolt/jsbeeb) / bbc_sound.js.
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
package com.bbcsound;

public final class AudioOutput {
  public static final int BOARD_BBC = 0;
  public static final int BOARD_COMPACT = 1;

  public static final int OUTPUT_OFF = 0;
  public static final int OUTPUT_BOARD = 1;
  public static final int OUTPUT_SPEAKER = 2;

  public static final double RESAMPLER_CUTOFF_OF_OUTPUT_RATE = 0.4;
  public static final int RESAMPLER_TAPS = 201;

  private static final double FLAT_Q = Math.sqrt(0.5);
  private static final double FLAT_HIGH_PASS_HZ = 20.0;
  private static final double FLAT_LOW_PASS_HZ = 20000.0;

  private static final double[] GAIN_PROBE_HZ = new double[400];

  static {
    for (int i = 0; i < GAIN_PROBE_HZ.length; ++i) {
      GAIN_PROBE_HZ[i] = 20.0 * Math.pow(2.0, i / 40.0);
    }
  }

  private AudioOutput() {}

  private static double lerp(double from, double to, double t) {
    return from + (to - from) * t;
  }

  private static double lerpLog(double from, double to, double t) {
    return from * Math.pow(to / from, t);
  }

  private static double chainMagnitude(Biquad[] stages, int count, double sampleRate, double hz) {
    double gain = 1.0;
    for (int i = 0; i < count; ++i) {
      gain *= stages[i].magnitudeAt(sampleRate, hz);
    }
    return gain;
  }

  private static Biquad[] speakerStages(double sampleRate, double amount) {
    Biquad[] stages = new Biquad[6];
    stages[0] =
        Biquad.highPass(
            sampleRate, lerpLog(FLAT_HIGH_PASS_HZ, 550.0, amount), lerp(FLAT_Q, 1.56, amount));
    stages[1] = Biquad.peaking(sampleRate, 460.0, 3.5, 16.5 * amount);
    stages[2] = Biquad.peaking(sampleRate, 2750.0, 0.5, 13.9 * amount);
    stages[3] = Biquad.highShelf(sampleRate, 5600.0, 1.3, -16.7 * amount);
    stages[4] =
        Biquad.lowPass(
            sampleRate, lerpLog(FLAT_LOW_PASS_HZ, 11700.0, amount), lerp(FLAT_Q, 1.7, amount));

    double peak = 0.0;
    for (int i = 0; i < GAIN_PROBE_HZ.length; ++i) {
      double m = chainMagnitude(stages, 5, sampleRate, GAIN_PROBE_HZ[i]);
      if (m > peak) {
        peak = m;
      }
    }
    stages[5] = Biquad.gain(1.0 / peak);
    return stages;
  }

  public static Biquad[] outputStages(
      double sampleRate, int outputMode, int boardMode, double speakerAmount) {
    if (outputMode == OUTPUT_OFF) {
      return new Biquad[0];
    }
    double lpHz = (boardMode == BOARD_COMPACT) ? 8286.0 : 7234.0;
    double lpQ = (boardMode == BOARD_COMPACT) ? 0.491 : 0.696;
    double[] hpHz =
        (boardMode == BOARD_COMPACT)
            ? new double[] {32.0, 212.0}
            : new double[] {32.0, 85.0, 423.0};

    int boardCount = 1 + hpHz.length;
    if (outputMode == OUTPUT_BOARD) {
      Biquad[] stages = new Biquad[boardCount];
      stages[0] = Biquad.lowPass(sampleRate, lpHz, lpQ);
      for (int i = 0; i < hpHz.length; ++i) {
        stages[1 + i] = Biquad.firstOrderHighPass(sampleRate, hpHz[i]);
      }
      return stages;
    }

    double clampedAmount = Math.min(Math.max(speakerAmount, 0.0), 1.0);
    Biquad[] spk = speakerStages(sampleRate, clampedAmount);
    Biquad[] stages = new Biquad[boardCount + spk.length];
    stages[0] = Biquad.lowPass(sampleRate, lpHz, lpQ);
    for (int i = 0; i < hpHz.length; ++i) {
      stages[1 + i] = Biquad.firstOrderHighPass(sampleRate, hpHz[i]);
    }
    System.arraycopy(spk, 0, stages, boardCount, spk.length);
    return stages;
  }
}
