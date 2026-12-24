/*
 * Biquad.java — RBJ Audio EQ Cookbook second-order IIR filter
 * Ported from jsbeeb (https://github.com/mattgodbolt/jsbeeb) / bbc_sound.js.
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
package com.bbcsound;

public final class Biquad {
  private final double b0;
  private final double b1;
  private final double b2;
  private final double a1;
  private final double a2;

  private double x1;
  private double x2;
  private double y1;
  private double y2;

  public Biquad(double b0, double b1, double b2, double a1, double a2) {
    this.b0 = b0;
    this.b1 = b1;
    this.b2 = b2;
    this.a1 = a1;
    this.a2 = a2;
  }

  private static Biquad fromUnnormalised(
      double b0, double b1, double b2, double a0, double a1, double a2) {
    return new Biquad(b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0);
  }

  public static Biquad lowPass(double sampleRate, double frequency, double q) {
    double w0 = (2.0 * Math.PI * frequency) / sampleRate;
    double alpha = Math.sin(w0) / (2.0 * q);
    double cosW0 = Math.cos(w0);
    return fromUnnormalised(
        (1.0 - cosW0) * 0.5,
        1.0 - cosW0,
        (1.0 - cosW0) * 0.5,
        1.0 + alpha,
        -2.0 * cosW0,
        1.0 - alpha);
  }

  public static Biquad highPass(double sampleRate, double frequency, double q) {
    double w0 = (2.0 * Math.PI * frequency) / sampleRate;
    double alpha = Math.sin(w0) / (2.0 * q);
    double cosW0 = Math.cos(w0);
    return fromUnnormalised(
        (1.0 + cosW0) * 0.5,
        -(1.0 + cosW0),
        (1.0 + cosW0) * 0.5,
        1.0 + alpha,
        -2.0 * cosW0,
        1.0 - alpha);
  }

  public static Biquad firstOrderHighPass(double sampleRate, double frequency) {
    double k = Math.tan((Math.PI * frequency) / sampleRate);
    return fromUnnormalised(1.0, -1.0, 0.0, 1.0 + k, k - 1.0, 0.0);
  }

  public static Biquad peaking(double sampleRate, double frequency, double q, double gainDb) {
    double a = Math.pow(10.0, gainDb / 40.0);
    double w0 = (2.0 * Math.PI * frequency) / sampleRate;
    double alpha = Math.sin(w0) / (2.0 * q);
    double cosW0 = Math.cos(w0);
    return fromUnnormalised(
        1.0 + alpha * a,
        -2.0 * cosW0,
        1.0 - alpha * a,
        1.0 + alpha / a,
        -2.0 * cosW0,
        1.0 - alpha / a);
  }

  public static Biquad highShelf(double sampleRate, double frequency, double q, double gainDb) {
    double a = Math.pow(10.0, gainDb / 40.0);
    double w0 = (2.0 * Math.PI * frequency) / sampleRate;
    double alpha = Math.sin(w0) / (2.0 * q);
    double cosW0 = Math.cos(w0);
    double root = 2.0 * Math.sqrt(a) * alpha;
    return fromUnnormalised(
        a * (a + 1.0 + (a - 1.0) * cosW0 + root),
        -2.0 * a * (a - 1.0 + (a + 1.0) * cosW0),
        a * (a + 1.0 + (a - 1.0) * cosW0 - root),
        a + 1.0 - (a - 1.0) * cosW0 + root,
        2.0 * (a - 1.0 - (a + 1.0) * cosW0),
        a + 1.0 - (a - 1.0) * cosW0 - root);
  }

  public static Biquad gain(double factor) {
    return new Biquad(factor, 0.0, 0.0, 0.0, 0.0);
  }

  public double magnitudeAt(double sampleRate, double frequency) {
    double w = (2.0 * Math.PI * frequency) / sampleRate;
    double cos1 = Math.cos(w);
    double sin1 = Math.sin(w);
    double cos2 = Math.cos(2.0 * w);
    double sin2 = Math.sin(2.0 * w);
    double numRe = b0 + b1 * cos1 + b2 * cos2;
    double numIm = b1 * sin1 + b2 * sin2;
    double denRe = 1.0 + a1 * cos1 + a2 * cos2;
    double denIm = a1 * sin1 + a2 * sin2;
    return Math.sqrt(numRe * numRe + numIm * numIm)
        / Math.sqrt(denRe * denRe + denIm * denIm);
  }

  public void process(float[] buffer, int offset, int length) {
    double lb0 = this.b0;
    double lb1 = this.b1;
    double lb2 = this.b2;
    double la1 = this.a1;
    double la2 = this.a2;
    double lx1 = this.x1;
    double lx2 = this.x2;
    double ly1 = this.y1;
    double ly2 = this.y2;
    int end = offset + length;
    for (int i = offset; i < end; ++i) {
      double x = buffer[i];
      double y = lb0 * x + lb1 * lx1 + lb2 * lx2 - la1 * ly1 - la2 * ly2;
      lx2 = lx1;
      lx1 = x;
      ly2 = ly1;
      ly1 = y;
      buffer[i] = (float) y;
    }
    this.x1 = lx1;
    this.x2 = lx2;
    this.y1 = ly1;
    this.y2 = ly2;
  }
}
