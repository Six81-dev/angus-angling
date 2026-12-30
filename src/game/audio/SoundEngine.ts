import { FishFightPhase, GamePhase, LureId, SpotId, WeatherPreset } from '../types';
import { LURES } from '../data/lures';
import { SPOT_AMBIENCE, WEATHER_AMBIENCE } from './ambience';
import { CLIPS, ClipId, ClipSpec, LOOP_PAD, SoundBank } from './SoundBank';

export interface SoundFrame {
  phase: GamePhase;
  lureId: LureId;
  isReeling: boolean;
  retrieveSpeed: number;
  tension: number;
  lineStrain: number;
  dragSlipping: boolean;
  fightPhase: FishFightPhase | null;
}

export interface SoundSettings {
  muted: boolean;
  effects: number;
  ambience: number;
}

interface PlayOptions {
  gain?: number;
  rate?: number;
  pan?: number;
  delay?: number;
}

interface Loop {
  gain: GainNode;
  source: AudioBufferSourceNode;
}

/** Where a sound comes from decides how it changes when the camera crosses the surface. */
type Bus = 'air' | 'water' | 'gear' | 'ui' | 'ambience' | 'depths';

const STORAGE_KEY = 'angus-angling-sound';
const MASTER = 0.85;
const TAU = Math.PI * 2;

/** How fast line leaves the spool in each part of a fight, 0 to 1. */
const DRAG_BY_PHASE: Partial<Record<FishFightPhase, number>> = {
  'power-run': 1,
  'boatside-surge': 0.95,
  'deep-dive': 0.75,
  'surface-surge': 0.7,
  breach: 0.4,
  headshake: 0.25,
  'station-hold': 0.12,
};

/**
 * All game audio. Recorded clips come from SoundBank. Reel, drag and line are synthesized so
 * they follow the player exactly, and every clip has a synthesized stand-in until it loads.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private effects: GainNode | null = null;
  private ambience: GainNode | null = null;
  private airFilter: BiquadFilterNode | null = null;
  private gearFilter: BiquadFilterNode | null = null;
  private waterFilter: BiquadFilterNode | null = null;
  private ambienceFilter: BiquadFilterNode | null = null;
  private readonly bus = new Map<Bus, GainNode>();
  private bank: SoundBank | null = null;
  private readonly loops = new Map<ClipId, Loop>();
  private noise: AudioBuffer | null = null;
  private reelClick: AudioBuffer | null = null;
  private dragClick: AudioBuffer | null = null;
  private fallbackRiver: GainNode | null = null;
  private fallbackUnder: GainNode | null = null;
  private strainOsc: OscillatorNode | null = null;
  private strainGain: GainNode | null = null;

  private settings: SoundSettings = { muted: false, effects: 0.9, ambience: 0.8 };
  private underwater = false;
  private spotId: SpotId = 'walking-bridge';
  private weather: WeatherPreset = 'dawn';
  private callTimer: number | null = null;
  private nextReelAt = 0;
  private nextDragAt = 0;
  private dragLevel = 0;
  private reelLevel = 0;
  private lastFightPhase: FishFightPhase | null = null;
  private readonly lastPlayed = new Map<string, number>();

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SoundSettings> | null;
      if (saved) {
        if (typeof saved.muted === 'boolean') this.settings.muted = saved.muted;
        for (const key of ['effects', 'ambience'] as const) {
          const v = saved[key];
          if (typeof v === 'number' && v >= 0 && v <= 1) this.settings[key] = v;
        }
      }
    } catch {
      // Keep the defaults
    }
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  // ---------------------------------------------------------------------------
  // Set-up
  // ---------------------------------------------------------------------------

  /** Must run inside a tap or key press, or the browser keeps audio locked. */
  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state !== 'running' && !document.hidden) void this.ctx.resume().catch(() => undefined);
      return;
    }
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      const ctx = new Ctor();
      this.ctx = ctx;

      // The limiter stops stacked splashes from clipping
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -10;
      limiter.knee.value = 8;
      limiter.ratio.value = 8;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.18;
      this.master = ctx.createGain();
      this.master.gain.value = this.settings.muted ? 0 : MASTER;
      this.master.connect(limiter);
      limiter.connect(ctx.destination);

      this.effects = this.makeGain(this.settings.effects, this.master);
      this.ambience = this.makeGain(this.settings.ambience, this.master);

      const lowpass = (out: AudioNode): BiquadFilterNode => {
        const f = ctx.createBiquadFilter();
        f.type = 'lowpass';
        f.Q.value = 0.5;
        f.connect(out);
        return f;
      };
      this.airFilter = lowpass(this.effects);
      this.gearFilter = lowpass(this.effects);
      this.waterFilter = lowpass(this.effects);
      const ambienceFilter = lowpass(this.ambience);
      this.ambienceFilter = ambienceFilter;
      this.bus.set('air', this.makeGain(1, this.airFilter));
      this.bus.set('water', this.makeGain(1, this.waterFilter));
      this.bus.set('gear', this.makeGain(1, this.gearFilter));
      this.bus.set('ui', this.makeGain(1, this.effects));
      this.bus.set('ambience', this.makeGain(1, ambienceFilter));
      this.bus.set('depths', this.makeGain(1, this.ambience));

      this.bank = new SoundBank(ctx, (id) => {
        if (id.startsWith('amb_')) this.refreshAmbience(1.2);
      });
      this.noise = this.makeNoise(3);
      this.reelClick = this.makeClick([2100, 3400, 5200], 0.014, 0.35);
      this.dragClick = this.makeClick([1750, 2650, 4300], 0.022, 0.5);
      this.startFallbackAmbience();
      this.startStrainTone();
      this.applySurface(0);
      this.loadPlace();
      this.bank.loadEffects();
      this.refreshAmbience(0.05);
      this.scheduleCall();
    } catch {
      this.ctx = null; // Web Audio blocked or unavailable
    }
  }

  private handleVisibility = (): void => {
    if (!this.ctx) return;
    if (document.hidden) void this.ctx.suspend().catch(() => undefined);
    else void this.ctx.resume().catch(() => undefined);
  };

  private makeGain(value: number, out: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = value;
    g.connect(out);
    return g;
  }

  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.09) * 0.55;
    }
    return buffer;
  }

  /** A pawl striking a gear tooth: a noise tick exciting a few metallic resonances. */
  private makeClick(freqs: number[], decay: number, noiseMix: number): AudioBuffer {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * decay * 5), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const t = i / ctx.sampleRate;
      let v = (Math.random() * 2 - 1) * Math.exp(-t / (decay * 0.12)) * noiseMix;
      freqs.forEach((f, n) => {
        v += (Math.sin(TAU * f * t) * Math.exp((-t * (1 + n * 0.6)) / (decay * 0.6))) / (n + 2);
      });
      data[i] = v * Math.min(1, i / 12) * 0.6;
    }
    return buffer;
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------

  public getSettings(): Readonly<SoundSettings> {
    return this.settings;
  }

  public isMuted(): boolean {
    return this.settings.muted;
  }

  public setMuted(muted: boolean): void {
    this.settings.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : MASTER, this.ctx.currentTime, 0.04);
    this.saveSettings();
  }

  public setVolume(channel: 'effects' | 'ambience', value: number): void {
    const v = Math.max(0, Math.min(1, value));
    this.settings[channel] = v;
    const node = channel === 'effects' ? this.effects : this.ambience;
    if (this.ctx && node) node.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03);
    this.saveSettings();
  }

  private saveSettings(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // Private browsing or full storage
    }
  }

  // ---------------------------------------------------------------------------
  // Playback helpers
  // ---------------------------------------------------------------------------

  private get live(): boolean {
    return this.ctx !== null && !this.settings.muted && !document.hidden;
  }

  /** True at most once per `ms` for each key. */
  private every(key: string, ms: number): boolean {
    const now = performance.now();
    if (now - (this.lastPlayed.get(key) ?? -1e9) < ms) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private play(id: ClipId, bus: Bus, o: PlayOptions = {}): boolean {
    const out = this.bus.get(bus);
    if (!this.live || !this.ctx || !out) return false;
    const buffer = this.bank?.pick(id);
    if (!buffer) return false;
    this.playBuffer(buffer, out, { ...o, rate: (o.rate ?? 1) * (0.96 + Math.random() * 0.08) }, this.ctx.currentTime);
    return true;
  }

  private playBuffer(buffer: AudioBuffer, out: AudioNode, o: PlayOptions, at: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = o.rate ?? 1;
    const g = ctx.createGain();
    g.gain.value = o.gain ?? 1;
    src.connect(g);
    if (o.pan && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.85, Math.min(0.85, o.pan));
      g.connect(p);
      p.connect(out);
    } else {
      g.connect(out);
    }
    src.start(at + (o.delay ?? 0));
  }

  private tone(bus: Bus, type: OscillatorType, f0: number, f1: number, dur: number, gain: number, delay = 0): void {
    const out = this.bus.get(bus);
    if (!this.live || !this.ctx || !out) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur * 0.8);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g);
    g.connect(out);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private hiss(bus: Bus, f0: number, f1: number, q: number, dur: number, gain: number): void {
    const out = this.bus.get(bus);
    if (!this.live || !this.ctx || !out || !this.noise) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.8);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.06, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(out);
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.02);
  }

  /** Fades a loop to `gain`, starting it on first use. Returns false while the clip is missing. */
  private setLoop(id: ClipId, bus: Bus, gain: number, fade: number, rate = 1): boolean {
    const ctx = this.ctx;
    const out = this.bus.get(bus);
    if (!ctx || !out) return false;
    let loop = this.loops.get(id);
    if (!loop) {
      if (gain <= 0) return false;
      const buffer = this.bank?.pick(id);
      const length = (CLIPS[id] as ClipSpec).loop;
      if (!buffer || !length) return false;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = LOOP_PAD;
      source.loopEnd = LOOP_PAD + length;
      const g = this.makeGain(0, out);
      source.connect(g);
      source.start(0, LOOP_PAD + Math.random() * length);
      loop = { gain: g, source };
      this.loops.set(id, loop);
    }
    loop.gain.gain.setTargetAtTime(gain, ctx.currentTime, fade);
    loop.source.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.1);
    return true;
  }

  // ---------------------------------------------------------------------------
  // Place and weather
  // ---------------------------------------------------------------------------

  public setScene(spotId: SpotId, weather: WeatherPreset): void {
    this.spotId = spotId;
    this.weather = weather;
    this.loadPlace();
    this.applySurface(0.5);
    this.refreshAmbience(0.9);
  }

  private loadPlace(): void {
    this.bank?.load(['amb_under', ...(Object.keys(SPOT_AMBIENCE[this.spotId].loops) as ClipId[])]);
  }

  private refreshAmbience(fade: number): void {
    if (!this.ctx) return;
    const mix = SPOT_AMBIENCE[this.spotId].loops;
    const w = WEATHER_AMBIENCE[this.weather];
    const scale: Partial<Record<ClipId, number>> = { amb_wind: w.wind, amb_crickets: w.crickets, amb_town: w.town };
    let water = false;
    for (const id of ['amb_river', 'amb_shallows', 'amb_dam', 'amb_town', 'amb_wind', 'amb_crickets'] as const) {
      const gain = (mix[id] ?? 0) * (scale[id] ?? 1);
      const ok = this.setLoop(id, 'ambience', gain, fade);
      if (ok && gain > 0 && (id === 'amb_river' || id === 'amb_shallows' || id === 'amb_dam')) water = true;
    }
    const deep = this.setLoop('amb_under', 'depths', this.underwater ? 0.6 : 0, this.underwater ? 0.14 : 0.08);
    const t = this.ctx.currentTime;
    this.fallbackRiver?.gain.setTargetAtTime(water ? 0 : 0.065, t, fade);
    this.fallbackUnder?.gain.setTargetAtTime(!deep && this.underwater ? 0.18 : 0, t, 0.14);
  }

  private startFallbackAmbience(): void {
    const ctx = this.ctx!;
    const make = (type: BiquadFilterType, freq: number, q: number, bus: Bus): GainNode => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = this.makeGain(0, this.bus.get(bus)!);
      src.connect(f);
      f.connect(g);
      src.start();
      return g;
    };
    this.fallbackRiver = make('bandpass', 520, 0.45, 'ambience');
    this.fallbackUnder = make('lowpass', 185, 0.7, 'depths');
  }

  private scheduleCall(): void {
    if (this.callTimer !== null) window.clearTimeout(this.callTimer);
    const gap = WEATHER_AMBIENCE[this.weather].callGap * 1000;
    this.callTimer = window.setTimeout(() => {
      if (this.live && !this.underwater) this.playCall();
      this.scheduleCall();
    }, gap * (0.55 + Math.random() * 0.9));
  }

  private playCall(): void {
    const odds = Object.entries(SPOT_AMBIENCE[this.spotId].calls) as [ClipId, number][];
    let pick = Math.random() * odds.reduce((sum, [, n]) => sum + n, 0);
    const id = (odds.find(([, n]) => (pick -= n) <= 0) ?? odds[0])[0];
    // The town, church and farm stay put on the far bank; birds can be anywhere
    const fixed = id === 'church_bell' || id === 'cow';
    const pan = fixed ? 0.25 : (Math.random() - 0.5) * 1.5;
    if (this.play(id, 'ambience', { gain: 0.3 + Math.random() * 0.2, pan })) return;
    if (id === 'loon' || id === 'osprey') {
      if (id === 'loon') this.tone('ambience', 'sine', 640, 860, 1.05, 0.022);
      else this.tone('ambience', 'sine', 2150, 1680, 0.28, 0.012);
    }
  }

  public setUnderwater(submerged: boolean): void {
    if (this.underwater === submerged) return;
    this.underwater = submerged;
    this.applySurface(0.12);
    this.refreshAmbience(0.3);
    if (submerged && this.every('submerge', 1500) && !this.play('submerge', 'ui', { gain: 0.45 })) {
      for (let i = 0; i < 3; i++) this.tone('ui', 'sine', 160 + i * 75, 340 + i * 150, 0.11, 0.055, i * 0.06);
    }
  }

  /** Water blocks sound both ways: air is muffled from below, and the depths from above. */
  private applySurface(time: number): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (p: AudioParam | undefined, v: number): void => {
      if (!p) return;
      p.cancelScheduledValues(t);
      if (time > 0) p.setTargetAtTime(v, t, time);
      else p.setValueAtTime(v, t);
    };
    const air = WEATHER_AMBIENCE[this.weather].airCutoff;
    const u = this.underwater;
    set(this.airFilter?.frequency, u ? 620 : 18000);
    // The rod and reel are in the player's hands, so they stay clear even with the camera below
    set(this.gearFilter?.frequency, u ? 4200 : 18000);
    set(this.ambienceFilter?.frequency, u ? 380 : air);
    set(this.waterFilter?.frequency, u ? 9000 : 520);
    set(this.bus.get('gear')?.gain, u ? 0.8 : 1);
    set(this.bus.get('ambience')?.gain, u ? 0.4 : 1.5);
    set(this.bus.get('water')?.gain, u ? 1 : 0.35);
  }

  // ---------------------------------------------------------------------------
  // Continuous sounds, driven once per frame
  // ---------------------------------------------------------------------------

  public update(f: SoundFrame): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const fighting = f.phase === 'fighting';
    const retrieving = f.phase === 'retrieving';

    // Reel: clicks per second follow the handle, and slow under load
    const reeling = f.isReeling && (retrieving || fighting);
    const reelRate = fighting ? 17 - f.tension * 9 : 8 + f.retrieveSpeed * 16;
    this.reelLevel += ((reeling ? 1 : 0) - this.reelLevel) * 0.25;
    this.nextReelAt = this.ratchet(this.reelClick, this.nextReelAt, reeling ? reelRate : 0, fighting ? 0.1 : 0.075, 0.9 + f.tension * 0.2);

    // Drag: line torn off the spool, faster the harder the fish pulls
    const slipping = fighting && (f.dragSlipping || f.tension >= 0.82);
    const surge = (f.fightPhase && DRAG_BY_PHASE[f.fightPhase]) ?? 0.35;
    // A real run comes in pulses as the tail beats
    const beat = 0.86 + 0.14 * Math.sin(ctx.currentTime * 7.3) * Math.sin(ctx.currentTime * 2.1);
    const target = slipping ? surge * beat : 0;
    this.dragLevel += (target - this.dragLevel) * (target > this.dragLevel ? 0.2 : 0.07);
    const dragRate = this.dragLevel > 0.06 ? 6 + this.dragLevel * 68 : 0;
    this.nextDragAt = this.ratchet(this.dragClick, this.nextDragAt, dragRate, 0.09 + this.dragLevel * 0.13, 0.82 + this.dragLevel * 0.34);

    // Line under strain sings, rising until it parts
    const strain = fighting ? Math.max(0, Math.max(f.lineStrain, (f.tension - 0.78) * 1.6)) : 0;
    const t = ctx.currentTime;
    this.strainGain?.gain.setTargetAtTime(Math.min(1, strain) ** 1.5 * 0.055, t, 0.08);
    this.strainOsc?.frequency.setTargetAtTime(310 + strain * 520, t, 0.12);

    this.updateLure(f, retrieving);
    this.updateFight(f, fighting);
  }

  /** Books clicks slightly ahead on the audio clock, so their rhythm doesn't depend on frame rate. */
  private ratchet(buffer: AudioBuffer | null, next: number, rate: number, gain: number, pitch: number): number {
    const ctx = this.ctx!;
    const out = this.bus.get('gear');
    if (!buffer || !out || rate <= 0 || !this.live) return 0;
    const now = ctx.currentTime;
    let at = next < now ? now + 0.005 : next;
    while (at < now + 0.09) {
      this.playBuffer(buffer, out, { gain: gain * (0.75 + Math.random() * 0.4), rate: pitch * (0.93 + Math.random() * 0.14) }, at);
      at += (1 / rate) * (0.94 + Math.random() * 0.12);
    }
    return at;
  }

  private startStrainTone(): void {
    const ctx = this.ctx!;
    this.strainGain = this.makeGain(0, this.bus.get('gear')!);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 1.4;
    filter.connect(this.strainGain);
    this.strainOsc = ctx.createOscillator();
    this.strainOsc.type = 'sawtooth';
    this.strainOsc.frequency.value = 310;
    const wobble = ctx.createOscillator();
    wobble.frequency.value = 11;
    const depth = ctx.createGain();
    depth.gain.value = 14;
    wobble.connect(depth);
    depth.connect(this.strainOsc.frequency);
    this.strainOsc.connect(filter);
    this.strainOsc.start();
    wobble.start();
  }

  private updateLure(f: SoundFrame, retrieving: boolean): void {
    const family = LURES[f.lureId].family;
    const moving = retrieving && f.isReeling ? 0.35 + f.retrieveSpeed * 0.65 : 0;
    const rate = 0.75 + f.retrieveSpeed * 0.55;
    const small = f.lureId === 'inline-spinner';
    const rattle = this.setLoop('lure_rattle', 'water', family === 'crankbait' ? moving * 0.3 : 0, 0.07, rate);
    const blade = this.setLoop('lure_blade', 'water', family === 'bucktail' ? moving * (small ? 0.22 : 0.34) : 0, 0.07, small ? rate * 1.45 : rate);
    this.setLoop('lure_tail', 'water', family === 'swimbait' ? moving * 0.32 : 0, 0.07, rate);
    if (!moving) return;
    if (family === 'crankbait' && !rattle && this.every('tick', 120 / (0.6 + f.retrieveSpeed))) {
      this.tone('water', 'triangle', 165 + Math.random() * 28, 150, 0.045, 0.018);
    } else if (family === 'bucktail' && !blade && this.every('tick', 95 / (0.5 + f.retrieveSpeed))) {
      this.tone('water', 'sine', 240 + Math.random() * 30, 220, 0.04, 0.014);
    } else if (family === 'bottom-rig' && this.every('tick', 420 + Math.random() * 380)) {
      if (!this.play('sinker_tick', 'water', { gain: 0.22 })) this.tone('water', 'triangle', 110, 80, 0.055, 0.016);
    }
  }

  private updateFight(f: SoundFrame, fighting: boolean): void {
    const phase = fighting ? f.fightPhase : null;
    if (phase === 'headshake' && this.every('headshake', 340 + Math.random() * 90)) {
      if (!this.play('headshake', 'water', { gain: 0.45 })) this.tone('water', 'sine', 110, 55, 0.16, 0.16);
      // The rod tip carries each shake up to the hands
      this.tone('gear', 'triangle', 190, 90, 0.09, 0.035);
    }
    if (phase !== this.lastFightPhase) {
      if (phase === 'power-run' || phase === 'deep-dive' || phase === 'boatside-surge') this.play('run_under', 'water', { gain: 0.6 });
      this.lastFightPhase = phase;
    }
  }

  // ---------------------------------------------------------------------------
  // One-off events
  // ---------------------------------------------------------------------------

  public playCast(power: number): void {
    this.unlock();
    if (!this.play('cast', 'gear', { gain: 0.45 + power * 0.35, rate: 0.92 + power * 0.16 })) {
      this.hiss('gear', 280, 1400 + power * 1200, 2.6, 0.42, 0.18 + power * 0.18);
    }
  }

  public playLureSplash(lureId: LureId, power: number, pan = 0): void {
    const inches = LURES[lureId].lengthIn;
    const light = inches < 3;
    const gain = 0.35 + power * 0.25 + (light ? 0 : inches * 0.03);
    if (!this.play(light ? 'plop_light' : 'plop_heavy', 'air', { gain, rate: light ? 1 : 1.25 - inches * 0.05, pan })) {
      this.synthSplash(light ? 0.4 : 0.6 + power * 0.4);
    }
  }

  /** A fish breaking the surface. `amp` is the visual splash size, so sound and spray agree. */
  public playFishSplash(weightLb: number, amp: number, pan = 0): void {
    if (!this.every('fish-splash', 130)) return;
    const id: ClipId = weightLb < 3 ? 'splash_small' : weightLb < 16 ? 'splash_big' : 'splash_huge';
    const gain = Math.min(1, 0.35 + amp * 0.35);
    // Within a size class, heavier fish sound lower
    const rate = id === 'splash_small' ? 1.12 - weightLb * 0.06 : id === 'splash_big' ? 1.14 - weightLb * 0.012 : 1.03 - Math.min(0.14, (weightLb - 16) * 0.003);
    if (!this.play(id, 'air', { gain, rate, pan })) this.synthSplash(Math.min(1.3, 0.4 + weightLb * 0.03 + amp * 0.3));
  }

  public playThrash(intensity: number, pan = 0): void {
    if (intensity < 0.55 || !this.every('thrash', 1700)) return;
    this.play('thrash', 'air', { gain: 0.2 + intensity * 0.3, pan });
  }

  public playSurfaceRoll(pan = 0): void {
    this.play('surface_roll', 'air', { gain: 0.65, pan });
  }

  private synthSplash(size: number): void {
    this.tone('air', 'sine', 210 * size, 75, 0.18, 0.14 * size);
    this.hiss('air', 950, 340, 0.9, 0.44 * size, 0.22 * size);
  }

  public playRockKnock(intensity = 0.7): void {
    if (this.play('rock_knock', 'water', { gain: 0.35 + intensity * 0.35 })) return;
    this.tone('water', 'triangle', 225 + Math.random() * 45, 118, 0.09, 0.11 * intensity);
    this.hiss('water', 520, 480, 2.8, 0.08, 0.075 * intensity);
  }

  public playTwitch(lureId: LureId): void {
    const family = LURES[lureId].family;
    if (family === 'bottom-rig' && this.play('sinker_tick', 'water', { gain: 0.5 })) return;
    if (this.play('lure_dart', 'water', { gain: 0.45, rate: lureId === 'marabou-jig' ? 1.25 : 1 })) return;
    this.tone('water', 'sine', 160, 90, 0.16, 0.075);
  }

  public playStrike(): void {
    this.play('strike_under', 'water', { gain: 0.95 });
    // A low thump and a short rise stay audible on any speaker: this is the cue to set the hook
    this.tone('ui', 'sine', 145, 48, 0.28, 0.24);
    this.tone('ui', 'triangle', 520, 880, 0.22, 0.06);
  }

  public playHookset(): void {
    if (!this.play('hookset', 'gear', { gain: 0.8 })) this.hiss('gear', 500, 2200, 2.2, 0.2, 0.25);
  }

  public playLineSnap(): void {
    if (this.play('line_snap', 'ui', { gain: 0.9 })) return;
    this.hiss('ui', 2600, 1800, 0.7, 0.15, 0.4);
    this.tone('ui', 'sawtooth', 420, 62, 0.24, 0.14);
  }

  public playDragDialClick(dragSetting: number): void {
    if (!this.every('dial', 32) || !this.dragClick || !this.live) return;
    this.playBuffer(this.dragClick, this.bus.get('ui')!, { gain: 0.16, rate: 0.7 + dragSetting * 0.5 }, this.ctx!.currentTime);
  }

  public playTackle(): void {
    if (!this.play('ui_tackle', 'ui', { gain: 0.45 })) this.tone('ui', 'triangle', 900, 500, 0.04, 0.05);
  }

  public playLanded(trophy: boolean): void {
    this.play('land_fish', 'air', { gain: 0.6 });
    if (this.play(trophy ? 'sting_trophy' : 'sting_catch', 'ui', { gain: 0.5, delay: 0.35 })) return;
    const notes = trophy ? [392, 493.88, 587.33, 783.99, 987.77] : [392, 493.88, 587.33, 783.99];
    notes.forEach((n, i) => this.tone('ui', 'triangle', n, n, 0.65, trophy ? 0.14 : 0.1, i * 0.11));
  }

  public playRelease(weightLb: number): void {
    if (!this.play('release', 'air', { gain: 0.65, rate: 1.12 - Math.min(0.24, weightLb * 0.008) })) this.synthSplash(0.6);
  }

  public dispose(): void {
    if (this.callTimer !== null) window.clearTimeout(this.callTimer);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.loops.clear();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }
}
