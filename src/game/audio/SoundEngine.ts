import { LureId } from '../types';

/**
 * Zero-dependency Web Audio synthesizer for Angus Angling.
 * Automatically muffles river ambience and effects via a low-pass filter
 * when the camera plunges underwater.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private envFilter: BiquadFilterNode | null = null;
  private riverGain: GainNode | null = null;
  private underwaterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private underwater = false;
  private unlocked = false;
  private birdTimer: number | null = null;
  private lastReelClickAt = 0;
  private lastDragTickAt = 0;
  private lastLureTickAt = 0;

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;

      this.envFilter = this.ctx.createBiquadFilter();
      this.envFilter.type = 'lowpass';
      this.envFilter.frequency.value = this.underwater ? 420 : 18000;
      this.envFilter.Q.value = 0.8;

      this.envFilter.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(3.0);
      this.startAmbience();
      this.scheduleAmbientBird();
      this.unlocked = true;
    } catch {
      // Web Audio blocked or unavailable
    }
  }

  private createNoiseBuffer(durationSec: number): AudioBuffer {
    const ctx = this.ctx!;
    const length = Math.floor(ctx.sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.09) * 0.55;
    }
    return buffer;
  }

  private startAmbience(): void {
    if (!this.ctx || !this.envFilter || !this.noiseBuffer) return;

    // Gentle Saint John river surface lapping
    const riverSrc = this.ctx.createBufferSource();
    riverSrc.buffer = this.noiseBuffer;
    riverSrc.loop = true;

    const riverBand = this.ctx.createBiquadFilter();
    riverBand.type = 'bandpass';
    riverBand.frequency.value = 520;
    riverBand.Q.value = 0.45;

    this.riverGain = this.ctx.createGain();
    this.riverGain.gain.value = this.underwater ? 0.015 : 0.065;

    riverSrc.connect(riverBand);
    riverBand.connect(this.riverGain);
    this.riverGain.connect(this.envFilter);
    riverSrc.start();

    // Deep muffled underwater current bed
    const underSrc = this.ctx.createBufferSource();
    underSrc.buffer = this.noiseBuffer;
    underSrc.loop = true;

    const underLp = this.ctx.createBiquadFilter();
    underLp.type = 'lowpass';
    underLp.frequency.value = 185;

    this.underwaterGain = this.ctx.createGain();
    this.underwaterGain.gain.value = this.underwater ? 0.16 : 0.0;

    underSrc.connect(underLp);
    underLp.connect(this.underwaterGain);
    this.underwaterGain.connect(this.masterGain!);
    underSrc.start();
  }

  private scheduleAmbientBird(): void {
    if (this.birdTimer !== null) {
      window.clearTimeout(this.birdTimer);
    }
    this.birdTimer = window.setTimeout(() => {
      if (this.ctx && !this.muted && !this.underwater && this.ctx.state === 'running') {
        this.playDistantLoonOrOsprey();
      }
      this.scheduleAmbientBird();
    }, 9000 + Math.random() * 14000);
  }

  private playDistantLoonOrOsprey(): void {
    if (!this.ctx || !this.envFilter) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const isLoon = Math.random() > 0.45;
    if (isLoon) {
      osc.frequency.setValueAtTime(640, t);
      osc.frequency.exponentialRampToValueAtTime(840, t + 0.35);
      osc.frequency.exponentialRampToValueAtTime(590, t + 0.95);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.022, t + 0.16);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.05);
      osc.connect(g);
      g.connect(this.envFilter);
      osc.start(t);
      osc.stop(t + 1.1);
    } else {
      osc.frequency.setValueAtTime(2150, t);
      osc.frequency.exponentialRampToValueAtTime(1680, t + 0.24);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.012, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(g);
      g.connect(this.envFilter);
      osc.start(t);
      osc.stop(t + 0.3);
    }
  }

  public setUnderwater(submerged: boolean): void {
    if (this.underwater === submerged) return;
    this.underwater = submerged;
    if (!this.ctx || !this.envFilter || !this.riverGain || !this.underwaterGain) {
      return;
    }
    const t = this.ctx.currentTime;
    this.envFilter.frequency.cancelScheduledValues(t);
    this.envFilter.frequency.setTargetAtTime(submerged ? 420 : 18000, t, 0.12);

    this.riverGain.gain.cancelScheduledValues(t);
    this.riverGain.gain.setTargetAtTime(submerged ? 0.01 : 0.065, t, 0.14);

    this.underwaterGain.gain.cancelScheduledValues(t);
    this.underwaterGain.gain.setTargetAtTime(submerged ? 0.18 : 0.0, t, 0.14);

    if (submerged) {
      this.playSubmergeBubble();
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (!this.ctx || !this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private playSubmergeBubble(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      const f0 = 160 + i * 75;
      osc.frequency.setValueAtTime(f0, t + i * 0.06);
      osc.frequency.exponentialRampToValueAtTime(f0 * 2.1, t + i * 0.06 + 0.09);
      g.gain.setValueAtTime(0.001, t + i * 0.06);
      g.gain.linearRampToValueAtTime(0.055, t + i * 0.06 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + 0.11);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(t + i * 0.06);
      osc.stop(t + i * 0.06 + 0.12);
    }
  }

  public playCast(power: number): void {
    this.unlock();
    if (!this.ctx || !this.envFilter || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2.6;
    bp.frequency.setValueAtTime(280, t);
    bp.frequency.exponentialRampToValueAtTime(1400 + power * 1200, t + 0.14);
    bp.frequency.exponentialRampToValueAtTime(420, t + 0.36);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.18 + power * 0.18, t + 0.11);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.envFilter);
    src.start(t);
    src.stop(t + 0.44);
  }

  public playSplash(intensity = 0.7): void {
    if (!this.ctx || !this.envFilter || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const clamped = Math.max(0.2, Math.min(1.4, intensity));

    // Plop tone
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210 * clamped, t);
    osc.frequency.exponentialRampToValueAtTime(75, t + 0.14);
    og.gain.setValueAtTime(0.001, t);
    og.gain.linearRampToValueAtTime(0.14 * clamped, t + 0.015);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(og);
    og.connect(this.envFilter);
    osc.start(t);
    osc.stop(t + 0.19);

    // Spray burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(950, t);
    bp.frequency.exponentialRampToValueAtTime(340, t + 0.38 * clamped);
    bp.Q.value = 0.9;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.22 * clamped, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.42 * clamped);

    src.connect(bp);
    bp.connect(g);
    g.connect(this.envFilter);
    src.start(t);
    src.stop(t + 0.45 * clamped);
  }

  public playBreachSplash(): void {
    this.playSplash(1.25);
  }

  public playRockKnock(intensity = 0.7): void {
    if (!this.ctx || !this.envFilter || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;
    const amp = Math.max(0.2, Math.min(1.2, intensity));

    // Quick muffled woody/stony triangle clack (240 -> 115 Hz over 85ms)
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = 225 + Math.random() * 45;
    osc.frequency.setValueAtTime(baseFreq, t);
    osc.frequency.exponentialRampToValueAtTime(110 + Math.random() * 18, t + 0.085);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.linearRampToValueAtTime(0.11 * amp, t + 0.005);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(og);
    og.connect(this.envFilter);
    osc.start(t);
    osc.stop(t + 0.095);

    // Short gravelly scrape bandpass noise burst (360-680 Hz)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(380 + Math.random() * 280, t);
    bp.Q.value = 2.8;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.linearRampToValueAtTime(0.075 * amp, t + 0.008);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.078);
    src.connect(bp);
    bp.connect(ng);
    ng.connect(this.envFilter);
    src.start(t);
    src.stop(t + 0.085);
  }

  public playLureTick(lureId: LureId, speed: number): void {
    if (!this.ctx || !this.masterGain || this.muted || speed < 0.12) return;
    const now = performance.now();
    const interval =
      lureId === 'crankbait' ? 120 / (0.6 + speed) : lureId === 'bucktail' ? 95 / (0.5 + speed) : 260;
    if (now - this.lastLureTickAt < interval) return;
    this.lastLureTickAt = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();

    if (lureId === 'crankbait') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(165 + Math.random() * 28, t);
      g.gain.setValueAtTime(0.018 * speed, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
    } else if (lureId === 'bucktail') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(240 + Math.random() * 30, t);
      g.gain.setValueAtTime(0.014 * speed, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04);
    } else if (lureId === 'bottom-rig') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(92 + Math.random() * 35, t);
      g.gain.setValueAtTime(0.016, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.055);
    } else {
      return;
    }

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  public playTwitch(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(320, t + 0.05);
    osc.frequency.exponentialRampToValueAtTime(90, t + 0.14);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.075, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.17);
  }

  public playStrike(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;

    // Deep underwater thump
    const bass = this.ctx.createOscillator();
    const bg = this.ctx.createGain();
    bass.type = 'sine';
    bass.frequency.setValueAtTime(145, t);
    bass.frequency.exponentialRampToValueAtTime(48, t + 0.24);
    bg.gain.setValueAtTime(0.32, t);
    bg.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    bass.connect(bg);
    bg.connect(this.masterGain);
    bass.start(t);
    bass.stop(t + 0.3);

    // Crisp alert ping
    const ping = this.ctx.createOscillator();
    const pg = this.ctx.createGain();
    ping.type = 'triangle';
    ping.frequency.setValueAtTime(520, t);
    ping.frequency.exponentialRampToValueAtTime(880, t + 0.09);
    pg.gain.setValueAtTime(0.09, t);
    pg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    ping.connect(pg);
    pg.connect(this.masterGain);
    ping.start(t);
    ping.stop(t + 0.24);
  }

  public playReelClick(speed = 0.6): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = performance.now();
    const minInterval = Math.max(48, 125 - speed * 65);
    if (now - this.lastReelClickAt < minInterval) return;
    this.lastReelClickAt = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(1180 + speed * 320, t);
    g.gain.setValueAtTime(0.014, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.02);
  }

  public playDragScream(tension: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = performance.now();
    const interval = Math.max(22, 62 - tension * 36);
    if (now - this.lastDragTickAt < interval) return;
    this.lastDragTickAt = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1500 + tension * 950, t);
    g.gain.setValueAtTime(0.025 + tension * 0.025, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.019);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.022);
  }

  private lastDialClickAt = 0;

  public playDragDialClick(dragSetting: number): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = performance.now();
    if (now - this.lastDialClickAt < 32) return;
    this.lastDialClickAt = now;

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    const freq = 680 + Math.max(0, Math.min(1, dragSetting)) * 620;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.65, t + 0.016);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.048, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.022);
  }

  public playLineSnap(): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const t = this.ctx.currentTime;

    // Sharp whip-crack transient
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(1600, t);
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.001, t);
    ng.gain.linearRampToValueAtTime(0.28, t + 0.004);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    src.connect(hp);
    hp.connect(ng);
    ng.connect(this.masterGain);
    src.start(t);
    src.stop(t + 0.16);

    // Descending slack recoil thump
    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(420, t);
    osc.frequency.exponentialRampToValueAtTime(62, t + 0.22);
    og.gain.setValueAtTime(0.16, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(og);
    og.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  public playCatchFanfare(isTripleCrown: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const t = this.ctx.currentTime;
    const notes = isTripleCrown
      ? [392.0, 493.88, 587.33, 783.99, 987.77]
      : [392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, idx) => {
      const start = t + idx * 0.11;
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(isTripleCrown ? 0.14 : 0.1, start + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.65);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(start);
      osc.stop(start + 0.68);
    });
  }

  public dispose(): void {
    if (this.birdTimer !== null) {
      window.clearTimeout(this.birdTimer);
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
