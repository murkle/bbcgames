/*
 * BbcMosEngine.java — Acorn BBC MOS 100 Hz SOUND & ENVELOPE engine (OSWORD 7 & 8)
 * Matches MOS channel mapping: 0=noise(SN3), 1=tone(SN2), 2=tone(SN1), 3=tone(SN0).
 * Includes authentic AA==0 / AD==0 silent-envelope handling for BBC Knight Lore ENV 1.
 * Licensed under GNU General Public License v3.0 (GPL-3.0).
 */
package com.bbcsound;

public final class BbcMosEngine {
  public static final int[] MOS_TO_SN_CHANNEL = {3, 2, 1, 0};

  private static final class Envelope {
    int stepLen;
    boolean autoRepeat;
    final int[] pi = new int[3];
    final int[] pn = new int[3];
    int aa, ad, as, ar, ala, ald;
  }

  private static final class QueueItem {
    int amp;
    int pitch;
    int durTicks; // -1 = infinite hold
    boolean hold;
  }

  private static final class ActiveNote {
    Envelope env; // null for direct volume
    int basePitch;
    int curPitch;
    int ticksLeft; // -1 = infinite
    int stepCounter;
    int pitchPhase;
    int pitchStepsLeft;
    int ampPhase; // 0=attack, 1=decay, 2=sustain, 3=release
    int ampVal;
    int atten;
  }

  private static final class ChannelState {
    final int mosCh;
    final int snCh;
    final QueueItem[] queue = new QueueItem[32];
    int qHead;
    int qCount;
    ActiveNote active;

    ChannelState(int mosCh) {
      this.mosCh = mosCh;
      this.snCh = MOS_TO_SN_CHANNEL[mosCh];
      for (int i = 0; i < queue.length; ++i) {
        queue[i] = new QueueItem();
      }
    }
  }

  private final SoundChip chip;
  private final Envelope[] envelopes = new Envelope[17]; // 1..16
  private final ChannelState[] channels = new ChannelState[4];

  public BbcMosEngine(SoundChip chip) {
    this.chip = chip;
    for (int i = 0; i < 4; ++i) {
      channels[i] = new ChannelState(i);
    }
  }

  public static int mosPitchToSnPeriod(int pitch) {
    int clamped = pitch < 0 ? 0 : (pitch > 255 ? 255 : pitch);
    double hz = 261.6255653005986 * Math.pow(2.0, (clamped - 53) / 48.0);
    int period = (int) Math.round(125000.0 / hz);
    if (period < 1) period = 1;
    if (period > 1023) period = 1023;
    return period;
  }

  public static void pokeSnTone(SoundChip chip, int snCh, int period) {
    int p = period & 0x3ff;
    chip.poke(0x80 | (snCh << 5) | (p & 0x0f));
    chip.poke((p >> 4) & 0x3f);
  }

  public static void pokeSnVolume(SoundChip chip, int snCh, int atten) {
    int a = atten < 0 ? 0 : (atten > 15 ? 15 : atten);
    chip.poke(0x90 | (snCh << 5) | a);
  }

  public static void pokeSnNoise(SoundChip chip, int noiseBits) {
    chip.poke(0xe0 | (noiseBits & 0x07));
  }

  public void reset() {
    for (int i = 0; i < 4; ++i) {
      channels[i].qHead = 0;
      channels[i].qCount = 0;
      channels[i].active = null;
    }
  }

  public void defineEnvelope(
      int n, int t, int pi1, int pi2, int pi3, int pn1, int pn2, int pn3,
      int aa, int ad, int as, int ar, int ala, int ald) {
    if (n < 1 || n > 16) {
      return;
    }
    Envelope env = envelopes[n];
    if (env == null) {
      env = new Envelope();
      envelopes[n] = env;
    }
    int tByte = t & 0xff;
    env.stepLen = Math.max(1, tByte & 0x7f);
    env.autoRepeat = (tByte & 0x80) == 0;
    env.pi[0] = pi1;
    env.pi[1] = pi2;
    env.pi[2] = pi3;
    env.pn[0] = Math.max(0, pn1);
    env.pn[1] = Math.max(0, pn2);
    env.pn[2] = Math.max(0, pn3);
    env.aa = aa;
    env.ad = ad;
    env.as = as;
    env.ar = ar;
    env.ala = Math.max(0, Math.min(126, ala));
    env.ald = Math.max(0, Math.min(126, ald));
  }

  public void flushAll() {
    for (int i = 0; i < 4; ++i) {
      flush(i);
    }
  }

  public void flush(int mosChannel) {
    if (mosChannel < 0) {
      flushAll();
      return;
    }
    ChannelState ch = channels[mosChannel & 3];
    ch.qHead = 0;
    ch.qCount = 0;
    ch.active = null;
    pokeSnVolume(chip, ch.snCh, 15);
  }

  public void sound(int channelWord, int amplitudeOrEnv, int pitch, int duration) {
    int chIdx = channelWord & 0x03;
    boolean flushFlag = (channelWord & 0x10) != 0;
    boolean holdFlag = (channelWord & 0x04) != 0;
    ChannelState ch = channels[chIdx];
    if (flushFlag) {
      ch.qHead = 0;
      ch.qCount = 0;
      ch.active = null;
    }
    int durTicks = duration < 0 ? -1 : Math.max(1, duration * 5);
    int p = pitch & 0xff;
    if (ch.active == null) {
      startNote(ch, amplitudeOrEnv, p, durTicks);
    } else if (holdFlag && ch.qCount == 0) {
      ch.active.basePitch = p;
      ch.active.curPitch = p;
      ch.active.ticksLeft = durTicks;
      writePitch(ch, p);
    } else if (ch.qCount < ch.queue.length) {
      int tail = (ch.qHead + ch.qCount) & 31;
      QueueItem item = ch.queue[tail];
      item.amp = amplitudeOrEnv;
      item.pitch = p;
      item.durTicks = durTicks;
      item.hold = holdFlag;
      ch.qCount++;
    }
  }

  private void startNote(ChannelState ch, int amp, int pitch, int durTicks) {
    Envelope env = (amp >= 1 && amp <= 16) ? envelopes[amp] : null;
    ActiveNote st = new ActiveNote();
    st.basePitch = pitch;
    st.curPitch = pitch;
    st.ticksLeft = durTicks;
    if (env != null) {
      st.env = env;
      st.stepCounter = env.stepLen;
      st.pitchPhase = 0;
      st.pitchStepsLeft = env.pn[0];
      st.ampPhase = 0;
      st.ampVal = 0;
      ch.active = st;
      writePitch(ch, st.curPitch);
      stepEnvelope(ch, st, true);
    } else {
      int vol = Math.max(0, Math.min(15, -amp));
      int atten = 15 - vol;
      st.env = null;
      st.atten = atten;
      ch.active = st;
      writePitch(ch, pitch);
      pokeSnVolume(chip, ch.snCh, atten);
    }
  }

  private void writePitch(ChannelState ch, int pitch) {
    int p = pitch & 0xff;
    if (ch.mosCh == 0) {
      pokeSnNoise(chip, p & 0x07);
    } else {
      pokeSnTone(chip, ch.snCh, mosPitchToSnPeriod(p));
    }
  }

  private boolean stepEnvelope(ChannelState ch, ActiveNote st, boolean isInitial) {
    Envelope env = st.env;
    if (st.ampPhase == 0) {
      st.ampVal += env.aa;
      if ((env.aa > 0 && st.ampVal >= env.ala) || (env.aa < 0 && st.ampVal <= env.ala)) {
        st.ampVal = env.ala;
        st.ampPhase = 1;
      }
    } else if (st.ampPhase == 1) {
      st.ampVal += env.ad;
      if ((env.ad > 0 && st.ampVal >= env.ald) || (env.ad < 0 && st.ampVal <= env.ald)) {
        st.ampVal = env.ald;
        st.ampPhase = 2;
      }
    } else if (st.ampPhase == 2) {
      st.ampVal += env.as;
    } else if (st.ampPhase == 3) {
      st.ampVal += env.ar;
    }

    if (st.ampVal > 126) st.ampVal = 126;
    if (st.ampVal <= 0) {
      st.ampVal = 0;
      if (st.ampPhase == 3 || (st.ampPhase == 2 && env.as <= 0)) {
        pokeSnVolume(chip, ch.snCh, 15);
        return false;
      }
    }
    int atten = 15 - (st.ampVal >> 3);
    pokeSnVolume(chip, ch.snCh, atten);

    if (!isInitial && st.pitchPhase < 3) {
      int guard = 0;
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
        writePitch(ch, st.curPitch);
      }
    }
    return true;
  }

  private void startNextOrSilence(ChannelState ch) {
    if (ch.qCount > 0) {
      QueueItem next = ch.queue[ch.qHead];
      ch.qHead = (ch.qHead + 1) & 31;
      ch.qCount--;
      startNote(ch, next.amp, next.pitch, next.durTicks);
    } else {
      ch.active = null;
      pokeSnVolume(chip, ch.snCh, 15);
    }
  }

  public void tick100Hz() {
    for (int i = 0; i < 4; ++i) {
      ChannelState ch = channels[i];
      ActiveNote st = ch.active;
      if (st == null) continue;

      if (st.ticksLeft > 0) {
        st.ticksLeft--;
      }

      if (st.env == null) {
        if (st.ticksLeft == 0) {
          startNextOrSilence(ch);
        }
        continue;
      }

      if (st.ticksLeft == 0 && st.ampPhase < 3) {
        st.ampPhase = 3;
      }
      st.stepCounter--;
      if (st.stepCounter <= 0) {
        st.stepCounter = st.env.stepLen;
        boolean alive = stepEnvelope(ch, st, false);
        if (!alive) {
          startNextOrSilence(ch);
        }
      }
    }
  }
}
