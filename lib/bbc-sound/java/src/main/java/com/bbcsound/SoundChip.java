/*
 * SoundChip.java — Cycle-accurate 500 kHz TI SN76489 sound chip with BBC DC restoration
 * Ported from jsbeeb (https://github.com/mattgodbolt/jsbeeb) / bbc_sound.js.
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
package com.bbcsound;

public final class SoundChip {
  public static final double SOUNDCHIP_FREQ = 4000000.0 / 8.0; // 500 kHz
  public static final double SAMPLE_DECREMENT = 0.5;
  public static final double SAMPLES_PER_CYCLE = SOUNDCHIP_FREQ / 2000000.0; // 0.25
  private static final int TONE_COUNTER_STEPS = 1024;
  private static final double DC_RESTORE_CORNER_HZ = 1.0 / (2.0 * Math.PI * 10e3 * 4.7e-6);

  public static final float[] VOLUME_TABLE = new float[16];

  static {
    double f = 1.0;
    for (int i = 0; i < 15; ++i) {
      VOLUME_TABLE[i] = (float) (f / 4.0);
      f *= Math.pow(10.0, -0.1); // -2 dB per attenuation step
    }
    VOLUME_TABLE[15] = 0.0f;
  }

  private final int[] registers = new int[4];
  private final float[] counter = new float[4];
  private final boolean[] outputBit = new boolean[4];
  private final float[] volume = new float[4];
  private final boolean[] channelMuted = new boolean[4];

  private int lfsr = 1 << 14;
  private boolean whiteNoise = true;
  private boolean enabled = true;
  private int latchedRegister = 0;

  private final double dcAlpha = 1.0 - (2.0 * Math.PI * DC_RESTORE_CORNER_HZ) / SOUNDCHIP_FREQ;
  private double dcPrevIn = 0.0;
  private double dcPrevOut = 0.0;

  public SoundChip() {
    reset(true);
  }

  public void reset(boolean hard) {
    if (!hard) {
      return;
    }
    for (int i = 0; i < 4; ++i) {
      counter[i] = 0.0f;
      registers[i] = 0;
      outputBit[i] = false;
      volume[i] = 0.0f;
    }
    latchedRegister = 0;
    dcPrevIn = 0.0;
    dcPrevOut = 0.0;
    noisePoked();
  }

  public void setEnabled(boolean enabled) {
    this.enabled = enabled;
  }

  public void setChannelMuted(int ch, boolean muted) {
    if (ch >= 0 && ch < 4) {
      channelMuted[ch] = muted;
    }
  }

  public void silence() {
    poke(0x9f);
    poke(0xbf);
    poke(0xdf);
    poke(0xff);
  }

  private int tonePeriod(int channel) {
    int r = registers[channel];
    return r == 0 ? TONE_COUNTER_STEPS : r;
  }

  private void noisePoked() {
    whiteNoise = (registers[3] & 4) != 0;
    lfsr = 1 << 14;
  }

  private int addFor(int channel) {
    switch (registers[channel] & 3) {
      case 0:
        return 0x10;
      case 1:
        return 0x20;
      case 2:
        return 0x40;
      default:
        return tonePeriod(2);
    }
  }

  private void toneChannel(int channel, float[] out, int offset, int length) {
    float reg = tonePeriod(channel);
    float vol = volume[channel];
    float dec = (float) SAMPLE_DECREMENT;
    float cnt = counter[channel];
    boolean bit = outputBit[channel];
    if (vol == 0.0f) {
      for (int i = 0; i < length; ++i) {
        cnt -= dec;
        if (cnt < 0.0f) {
          cnt = (cnt + reg < 0.0f) ? 0.0f : cnt + reg;
          bit = !bit;
        }
      }
    } else {
      for (int i = 0; i < length; ++i) {
        cnt -= dec;
        if (cnt < 0.0f) {
          cnt = (cnt + reg < 0.0f) ? 0.0f : cnt + reg;
          bit = !bit;
        }
        if (bit) {
          out[i + offset] += vol;
        }
      }
    }
    counter[channel] = cnt;
    outputBit[channel] = bit;
  }

  private void noiseChannel(int channel, float[] out, int offset, int length) {
    float add = addFor(channel);
    float vol = volume[channel];
    float dec = (float) SAMPLE_DECREMENT;
    boolean isWhite = whiteNoise;
    float cnt = counter[channel];
    boolean bit = outputBit[channel];
    int l = lfsr;
    for (int i = 0; i < length; ++i) {
      cnt -= dec;
      if (cnt < 0.0f) {
        cnt = (cnt + add < 0.0f) ? 0.0f : cnt + add;
        bit = !bit;
        if (bit) {
          if (isWhite) {
            int fb = (l & 1) ^ ((l & 2) >>> 1);
            l = (l >>> 1) | (fb << 14);
          } else {
            l >>>= 1;
            if (l == 0) {
              l = 1 << 14;
            }
          }
        }
      }
      if (vol != 0.0f && (l & 1) != 0) {
        out[i + offset] += vol;
      }
    }
    counter[channel] = cnt;
    outputBit[channel] = bit;
    lfsr = l;
  }

  public void generate(float[] out, int offset, int length) {
    for (int i = 0; i < length; ++i) {
      out[i + offset] = 0.0f;
    }
    if (enabled) {
      if (!channelMuted[0]) toneChannel(0, out, offset, length);
      if (!channelMuted[1]) toneChannel(1, out, offset, length);
      if (!channelMuted[2]) toneChannel(2, out, offset, length);
      if (!channelMuted[3]) noiseChannel(3, out, offset, length);
    }
    // Unipolar -> bipolar DC restoration (BBC Service Manual §3.8: R8=10k, C2=4.7uF)
    double alpha = dcAlpha;
    double prevIn = dcPrevIn;
    double prevOut = dcPrevOut;
    for (int i = 0; i < length; ++i) {
      double x = out[i + offset];
      prevOut = x - prevIn + alpha * prevOut;
      prevIn = x;
      out[i + offset] = (float) prevOut;
    }
    dcPrevIn = prevIn;
    dcPrevOut = prevOut;
  }

  public void poke(int value) {
    value &= 0xff;
    int command;
    if ((value & 0x80) != 0) {
      latchedRegister = value & 0x70;
      command = value & 0xf0;
    } else {
      command = latchedRegister;
    }
    int channel = (command >> 5) & 0x03;
    if ((command & 0x10) != 0) {
      volume[channel] = VOLUME_TABLE[value & 0x0f];
    } else if (channel == 3) {
      registers[3] = value & 0x0f;
      noisePoked();
    } else {
      int previous = registers[channel];
      if ((command & 0x80) != 0) {
        registers[channel] = (previous & ~0x0f) | (value & 0x0f);
      } else {
        registers[channel] = (previous & 0x0f) | ((value & 0x3f) << 4);
      }
    }
  }

  public int getToneRegister(int ch) {
    return registers[ch & 3];
  }

  public int getAttenuation(int channel) {
    float vol = volume[channel & 3];
    int nearest = 0;
    float bestErr = Math.abs(VOLUME_TABLE[0] - vol);
    for (int i = 1; i < 16; ++i) {
      float err = Math.abs(VOLUME_TABLE[i] - vol);
      if (err < bestErr) {
        bestErr = err;
        nearest = i;
      }
    }
    return nearest;
  }
}
