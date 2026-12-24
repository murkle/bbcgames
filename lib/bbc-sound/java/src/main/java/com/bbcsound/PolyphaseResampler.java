/*
 * PolyphaseResampler.java — Kaiser-windowed polyphase sinc resampler
 * Ported from jsbeeb (https://github.com/mattgodbolt/jsbeeb) / bbc_sound.js.
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
package com.bbcsound;

public final class PolyphaseResampler {
  private final int taps;
  private final int phases;
  private final float[] table;
  private float[] buffer;
  private int newSamples;

  public PolyphaseResampler(double inputRate, double cutoffHz, int taps, int phases, double beta) {
    this.taps = taps;
    this.phases = phases;
    double half = (taps - 1) * 0.5;
    this.table = new float[(phases + 1) * taps];
    double scale = (2.0 * cutoffHz) / inputRate;
    double norm = besselI0(beta);
    for (int p = 0; p <= phases; ++p) {
      int row = p * taps;
      double sum = 0.0;
      for (int k = 0; k < taps; ++k) {
        double t = k - half - (double) p / phases;
        double x = Math.PI * scale * t;
        double sinc = x == 0.0 ? 1.0 : Math.sin(x) / x;
        double u = t / (half + 1.0);
        double win = (u <= -1.0 || u >= 1.0) ? 0.0 : besselI0(beta * Math.sqrt(1.0 - u * u)) / norm;
        double coeff = scale * sinc * win;
        this.table[row + k] = (float) coeff;
        sum += coeff;
      }
      float invSum = (float) (1.0 / sum);
      for (int k = 0; k < taps; ++k) {
        this.table[row + k] *= invSum;
      }
    }
    this.buffer = new float[taps];
    this.newSamples = 0;
  }

  private static double besselI0(double x) {
    double sum = 1.0;
    double term = 1.0;
    for (int k = 1; k < 50; ++k) {
      double t = x / (2.0 * k);
      term *= t * t;
      sum += term;
      if (term < sum * 1e-12) {
        break;
      }
    }
    return sum;
  }

  public void reserve(int count) {
    int needed = this.taps + count + 1;
    if (this.buffer.length < needed) {
      float[] grown = new float[needed * 2];
      System.arraycopy(this.buffer, 0, grown, 0, this.taps);
      this.buffer = grown;
    }
    this.newSamples = count;
  }

  public float[] getBuffer() {
    return this.buffer;
  }

  public int getInputOffset() {
    return this.taps;
  }

  public void read(float[] out, int outLen, double phase, double ratio) {
    float[] buf = this.buffer;
    float[] tbl = this.table;
    int t = this.taps;
    int ph = this.phases;
    for (int i = 0; i < outLen; ++i) {
      double pos = phase + i * ratio;
      int loc = (int) Math.floor(pos);
      double fracPhase = (pos - loc) * ph;
      int p = (int) Math.floor(fracPhase);
      if (p >= ph) {
        p = ph - 1;
      } else if (p < 0) {
        p = 0;
      }
      float mix = (float) (fracPhase - p);
      int rowA = p * t;
      int rowB = rowA + t;
      float a = 0.0f;
      float b = 0.0f;
      for (int k = 0; k < t; ++k) {
        float x = buf[loc + k];
        a += tbl[rowA + k] * x;
        b += tbl[rowB + k] * x;
      }
      out[i] = a + (b - a) * mix;
    }
  }

  public void commit() {
    System.arraycopy(this.buffer, this.newSamples, this.buffer, 0, this.taps);
  }
}
