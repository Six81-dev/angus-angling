import {
  ActionCallout,
  AfterActionDebrief,
  FightMode,
  HUDState,
  LureId,
  RenderDiagnostics,
  SkipperAction,
  SkipperArt,
  SkipperTip,
  SpotId,
  WeatherPreset,
} from '../game/types';
import { smallestTaker } from '../game/data/biteSize';
import { SPOTS, SPOT_LIST } from '../game/data/spots';
import { LURES, LURE_LIST } from '../game/data/lures';
import { SPECIES, TRIPLE_CROWN_SPECIES } from '../game/data/species';
import { TackleBoxPreview } from './TackleBoxPreview';

export interface HUDCallbacks {
  onLaunch: () => void;
  onSelectSpot: (id: SpotId) => void;
  onSelectWeather: (w: WeatherPreset) => void;
  onCycleWeather: () => void;
  onSelectLure: (id: LureId) => void;
  onToggleCamera: () => void;
  onToggleMute: () => void;
  onSetVolume: (channel: 'effects' | 'ambience', value: number) => void;
  onSetFightMode: (mode: FightMode) => void;
  onToggleFightMode: () => void;
  onResolveCatch: (keep: boolean) => void;
  onReelHold: (held: boolean) => void;
  onTwitch: () => void;
  onRodStick: (x: number, y: number, active: boolean) => void;
  onSpeedDelta: (delta: number) => void;
  onAskSkipper: () => void;
  onDismissSkipperTip: () => void;
  onSkipperAction: (action: SkipperAction) => void;
  onGetRenderDiag: () => RenderDiagnostics;
  onToggleDirectGl: () => boolean;
  onSetDrag: (val: number) => void;
  onDismissDebrief: () => void;
}

const SKIPPER_ART_SRC: Record<SkipperArt, string> = {
  portrait: './textures/skipper_josh_caricature.png',
  handoff: './textures/skipper_josh_handoff.png',
  fight: './textures/skipper_josh_fight.png',
  helm: './textures/skipper_josh_helm.png',
};

type DrawerMode = 'none' | 'tackle' | 'spots' | 'livewell' | 'controls';

const REEL_CIRCUMFERENCE = 2 * Math.PI * 49; // r=49 in 112x112 viewBox

const CORNER_SVG = `
  <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <path d="M5 56V18C5 10.8 10.8 5 18 5H56" stroke="#0a1113" stroke-width="8" stroke-linecap="round"/>
    <path d="M5 56V18C5 10.8 10.8 5 18 5H56" stroke="#b9935b" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="6 4"/>
    <path d="M12 46V20C12 15.6 15.6 12 20 12H46" stroke="#c8943a" stroke-width="1.6" stroke-linecap="round" opacity="0.8"/>
    <circle cx="14" cy="14" r="5" fill="#c8943a" stroke="#0a1113" stroke-width="2"/>
    <circle cx="14" cy="14" r="2" fill="#f5ebd4"/>
  </svg>
`;

const WEATHER_ICON: Record<WeatherPreset, string> = {
  dawn: '◐',
  noon: '☀',
  sunset: '◑',
  mist: '≈',
};

export class HUD {
  private readonly root: HTMLElement;
  private readonly lensEl: HTMLElement;
  private readonly flashEl: HTMLElement;
  private readonly callbacks: HUDCallbacks;

  private drawer: DrawerMode = 'none';
  private sonarCollapsed = false;
  private lastState: HUDState | null = null;
  private sonarCanvas: HTMLCanvasElement | null = null;
  private lastKeySig = '';
  private lastSkipperTipId = '';
  private lastCalloutId = 0;
  private lastCenterMode = '';
  private lastDebriefId = '';
  private tacklePreview: TackleBoxPreview | null = null;

  // Persistent control interaction state (never disrupted by 20Hz ticks)
  private reelPointerId: number | null = null;
  private reelHeld = false;
  private reelSpinAngle = 0;
  private lastSpinTs = performance.now();

  private stickPointerId: number | null = null;
  private stickX = 0;
  private stickY = 0;

  private dragPointerId: number | null = null;

  // One-shot AAA splash screen intro state
  private hasPlayedTitleIntro = false;
  private introActive = false;
  private introTimers: number[] = [];

  constructor(root: HTMLElement, callbacks: HUDCallbacks) {
    this.root = root;
    this.lensEl = document.getElementById('underwater-lens')!;
    this.flashEl = document.getElementById('splash-flash')!;
    this.callbacks = callbacks;

    this.root.addEventListener('click', this.handleDelegatedClick);
    this.root.addEventListener('input', this.handleVolumeInput);
    this.root.addEventListener('pointerdown', this.handlePointerDown);
    this.root.addEventListener('pointermove', this.handlePointerMove);
    this.root.addEventListener('pointerup', this.handlePointerUpOrCancel);
    this.root.addEventListener('pointercancel', this.handlePointerUpOrCancel);
    window.addEventListener('keydown', this.handleHotkey);

    // Preload all Skipper Josh illustrated medallions so handoff/fight/helm cards appear instantaneously
    for (const src of Object.values(SKIPPER_ART_SRC)) {
      const img = new Image();
      img.src = src;
    }
  }

  private diagModalEl: HTMLElement | null = null;
  private diagTestTimer: number | null = null;

  private handleVolumeInput = (e: Event): void => {
    const el = e.target as HTMLInputElement;
    const channel = el.dataset?.volume;
    if (channel === 'effects' || channel === 'ambience') this.callbacks.onSetVolume(channel, Number(el.value) / 100);
  };

  private handleDelegatedClick = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    if (target.closest('#btn-render-diag')) {
      e.stopPropagation();
      this.openRenderDiagModal();
      return;
    }
    if (target.closest('#btn-launch-boat')) {
      this.clearIntroTimers();
      this.introActive = false;
      this.callbacks.onLaunch();
      return;
    }
    if (this.introActive && target.closest('#title-splash-curtain, #title-overlay')) {
      this.finishTitleSplashIntro(true);
      return;
    }
    if (target.closest('#btn-weather-cycle')) {
      this.callbacks.onCycleWeather();
      return;
    }
    const weatherBtn = target.closest('[data-weather]') as HTMLElement | null;
    if (weatherBtn) {
      this.callbacks.onSelectWeather(weatherBtn.dataset.weather as WeatherPreset);
      return;
    }
    if (target.closest('#btn-cam-toggle')) {
      this.callbacks.onToggleCamera();
      return;
    }
    if (target.closest('#btn-skipper-ask')) {
      this.callbacks.onAskSkipper();
      return;
    }
    if (target.closest('#btn-skipper-dismiss') || target.closest('#btn-skipper-later')) {
      this.callbacks.onDismissSkipperTip();
      return;
    }
    const skipperActionBtn = target.closest('[data-skipper-action]') as HTMLElement | null;
    if (skipperActionBtn) {
      const kind = skipperActionBtn.dataset.skipperAction as SkipperAction['kind'];
      const value = skipperActionBtn.dataset.skipperValue || undefined;
      if (kind === 'open-tackle') {
        this.drawer = 'tackle';
        this.callbacks.onDismissSkipperTip();
        if (this.lastState) this.render(this.lastState, true);
      } else if (kind === 'open-spots') {
        this.drawer = 'spots';
        this.callbacks.onDismissSkipperTip();
        if (this.lastState) this.render(this.lastState, true);
      } else {
        this.callbacks.onSkipperAction({ label: skipperActionBtn.textContent || '', kind, value });
      }
      return;
    }
    const fightModeBtn = target.closest('[data-fight-mode]') as HTMLElement | null;
    if (fightModeBtn) {
      this.hasPlayedTitleIntro = true;
      this.introActive = false;
      this.callbacks.onSetFightMode(fightModeBtn.dataset.fightMode as FightMode);
      return;
    }
    if (target.closest('#btn-fight-mode')) {
      this.callbacks.onToggleFightMode();
      return;
    }
    if (target.closest('#btn-mute')) {
      this.callbacks.onToggleMute();
      return;
    }
    if (target.closest('#btn-help')) {
      this.drawer = this.drawer === 'controls' ? 'none' : 'controls';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-tackle') || target.closest('#btn-tackle-chip')) {
      this.drawer = this.drawer === 'tackle' ? 'none' : 'tackle';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-spots')) {
      this.drawer = this.drawer === 'spots' ? 'none' : 'spots';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-livewell') || target.closest('#btn-captain-log')) {
      this.drawer = this.drawer === 'livewell' ? 'none' : 'livewell';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-sonar-toggle')) {
      this.sonarCollapsed = !this.sonarCollapsed;
      const scope = this.root.querySelector('#sonar-scope');
      scope?.classList.toggle('collapsed', this.sonarCollapsed);
      const tog = this.root.querySelector('#btn-sonar-toggle');
      if (tog) tog.textContent = this.sonarCollapsed ? '▲' : '▼';
      return;
    }
    if (target.closest('#btn-twitch-btn')) {
      this.callbacks.onTwitch();
      return;
    }
    if (target.closest('#btn-speed-minus')) {
      this.callbacks.onSpeedDelta(-0.1);
      return;
    }
    if (target.closest('#btn-speed-plus')) {
      this.callbacks.onSpeedDelta(0.1);
      return;
    }
    if (target.closest('#btn-drag-loosen')) {
      this.callbacks.onSpeedDelta(-0.1);
      return;
    }
    if (target.closest('#btn-drag-tighten')) {
      this.callbacks.onSpeedDelta(0.1);
      return;
    }
    if (target.closest('#btn-debrief-dismiss')) {
      this.callbacks.onDismissDebrief();
      return;
    }
    const debriefActionBtn = target.closest('[data-debrief-action]') as HTMLElement | null;
    if (debriefActionBtn) {
      const kind = debriefActionBtn.dataset.debriefAction as SkipperAction['kind'];
      const value = debriefActionBtn.dataset.debriefValue || undefined;
      this.callbacks.onDismissDebrief();
      if (kind === 'open-tackle') {
        this.drawer = 'tackle';
        if (this.lastState) this.render(this.lastState, true);
      } else if (kind === 'open-spots') {
        this.drawer = 'spots';
        if (this.lastState) this.render(this.lastState, true);
      } else {
        this.callbacks.onSkipperAction({ label: debriefActionBtn.textContent || '', kind, value });
      }
      return;
    }
    if (target.closest('#btn-close-drawer') || target.closest('#btn-equip-lure') || target.id === 'drawer-backdrop') {
      this.drawer = 'none';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    const lureBtn = target.closest('[data-lure]') as HTMLElement | null;
    if (lureBtn) {
      const picked = lureBtn.dataset.lure as LureId;
      if (this.lastState?.lureId === picked) {
        this.drawer = 'none';
        if (this.lastState) this.render(this.lastState, true);
      } else {
        this.callbacks.onSelectLure(picked);
      }
      return;
    }
    const spotBtn = target.closest('[data-spot]') as HTMLElement | null;
    if (spotBtn) {
      this.callbacks.onSelectSpot(spotBtn.dataset.spot as SpotId);
      this.drawer = 'none';
      if (this.lastState) this.render(this.lastState, true);
      return;
    }
    if (target.closest('#btn-release')) {
      this.callbacks.onResolveCatch(false);
      return;
    }
    if (target.closest('#btn-keep')) {
      this.callbacks.onResolveCatch(true);
      return;
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const reelBtn = target.closest('#btn-reel-hold') as HTMLElement | null;
    if (reelBtn) {
      e.preventDefault();
      e.stopPropagation();
      this.reelPointerId = e.pointerId;
      this.reelHeld = true;
      try {
        reelBtn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }
      reelBtn.classList.add('held');
      this.callbacks.onReelHold(true);
      return;
    }

    const dragTrack = target.closest('#drag-slider-track') as HTMLElement | null;
    if (dragTrack) {
      e.preventDefault();
      e.stopPropagation();
      this.dragPointerId = e.pointerId;
      try {
        dragTrack.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }
      this.updateDragFromPointer(dragTrack, e.clientX);
      return;
    }

    const stickEl = target.closest('#rod-thumbstick') as HTMLElement | null;
    if (stickEl) {
      e.preventDefault();
      e.stopPropagation();
      this.stickPointerId = e.pointerId;
      try {
        stickEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if unsupported
      }
      this.updateStickFromPointer(stickEl, e.clientX, e.clientY);
      return;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.dragPointerId !== null && e.pointerId === this.dragPointerId) {
      const dragTrack = this.root.querySelector('#drag-slider-track') as HTMLElement | null;
      if (dragTrack) {
        e.preventDefault();
        this.updateDragFromPointer(dragTrack, e.clientX);
      }
      return;
    }
    if (this.stickPointerId === null || e.pointerId !== this.stickPointerId) return;
    const stickEl = this.root.querySelector('#rod-thumbstick') as HTMLElement | null;
    if (!stickEl) return;
    e.preventDefault();
    this.updateStickFromPointer(stickEl, e.clientX, e.clientY);
  };

  private handlePointerUpOrCancel = (e: PointerEvent): void => {
    if (this.dragPointerId !== null && e.pointerId === this.dragPointerId) {
      this.dragPointerId = null;
    }
    if (this.reelPointerId !== null && e.pointerId === this.reelPointerId) {
      this.reelPointerId = null;
      this.reelHeld = false;
      const reelBtn = this.root.querySelector('#btn-reel-hold');
      reelBtn?.classList.remove('held');
      this.callbacks.onReelHold(false);
    }
    if (this.stickPointerId !== null && e.pointerId === this.stickPointerId) {
      this.stickPointerId = null;
      this.stickX = 0;
      this.stickY = 0;
      this.callbacks.onRodStick(0, 0, false);
      const knob = this.root.querySelector('#rod-stick-knob') as HTMLElement | null;
      if (knob) {
        knob.style.transform = 'translate(0px, 0px)';
        knob.classList.remove('great');
      }
    }
  };

  private updateDragFromPointer(trackEl: HTMLElement, clientX: number): void {
    const rect = trackEl.getBoundingClientRect();
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const val = 0.1 + frac * 0.85;
    this.callbacks.onSetDrag(val);
  }

  private updateStickFromPointer(stickEl: HTMLElement, clientX: number, clientY: number): void {
    const rect = stickEl.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxRadius = Math.max(24, rect.width * 0.31);

    let dx = (clientX - cx) / maxRadius;
    let dy = (cy - clientY) / maxRadius; // +1 = UP (lift rod high), -1 = DOWN (bow tip)
    const mag = Math.hypot(dx, dy);
    if (mag > 1) {
      dx /= mag;
      dy /= mag;
    }

    this.stickX = dx;
    this.stickY = dy;
    this.callbacks.onRodStick(dx, dy, true);

    const knob = this.root.querySelector('#rod-stick-knob') as HTMLElement | null;
    if (knob) {
      knob.style.transform = `translate(${(dx * maxRadius).toFixed(1)}px, ${(-dy * maxRadius).toFixed(1)}px)`;
    }
  }

  private handleHotkey = (e: KeyboardEvent): void => {
    if (!this.lastState || this.lastState.phase === 'title') return;
    if (e.code === 'KeyT') {
      this.drawer = this.drawer === 'tackle' ? 'none' : 'tackle';
      this.render(this.lastState, true);
    } else if (e.code === 'KeyM') {
      this.drawer = this.drawer === 'spots' ? 'none' : 'spots';
      this.render(this.lastState, true);
    } else if (e.code === 'KeyL') {
      this.drawer = this.drawer === 'livewell' ? 'none' : 'livewell';
      this.render(this.lastState, true);
    } else if (e.code === 'KeyG') {
      this.callbacks.onAskSkipper();
    } else if (e.code === 'KeyH') {
      this.drawer = this.drawer === 'controls' ? 'none' : 'controls';
      this.render(this.lastState, true);
    } else if (e.code === 'Escape' && this.drawer !== 'none') {
      this.drawer = 'none';
      this.render(this.lastState, true);
    }
  };

  public triggerUnderwaterTransition(submerged: boolean): void {
    this.lensEl.classList.toggle('active', submerged);
    this.flashEl.classList.remove('pulse', 'emerge', 'dive');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('pulse', submerged ? 'dive' : 'emerge');
  }

  public render(state: HUDState, force = false): void {
    this.lastState = state;
    this.lensEl.classList.toggle('active', state.isUnderwater);

    // Full chrome rebuild ONLY on discrete UI changes so REEL, THUMB STICK & TIP ANIMATIONS never disrupt!
    const chromeSig = [
      state.phase === 'title' ? 'title' : 'game',
      state.phase === 'landed' ? (state.currentCatch?.id ?? 'landed') : 'noland',
      state.spotId,
      state.weather,
      state.lureId,
      state.muted ? 1 : 0,
      this.drawer,
      state.tripleCrownCaught.join(','),
      state.catchLog.length,
    ].join('|');

    if (chromeSig !== this.lastKeySig || force) {
      this.lastKeySig = chromeSig;
      this.lastSkipperTipId = '';
      this.lastCalloutId = 0;
      this.rebuildDom(state);
      this.syncTacklePreview(state);
    }

    this.syncFightModeUi(state.fightMode);

    if (state.phase !== 'title') {
      this.updateDynamicTelemetry(state);
      if (!this.sonarCollapsed) {
        this.drawSonar(state);
      }
    }
  }

  private syncFightModeUi(mode: FightMode): void {
    const modeButtons = this.root.querySelectorAll<HTMLButtonElement>('[data-fight-mode]');
    modeButtons.forEach((btn) => {
      const active = btn.dataset.fightMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    const descEl = this.root.querySelector<HTMLElement>('.fight-mode-desc');
    if (descEl) {
      const text =
        mode === 'realistic'
          ? 'Authentic species tactics — real jumping, bottom holds & surges'
          : 'High-flying action — every fish leaps & tail-walks';
      if (descEl.textContent !== text) {
        descEl.textContent = text;
      }
    }

    const hudBtn = this.root.querySelector<HTMLButtonElement>('#btn-fight-mode');
    if (hudBtn) {
      hudBtn.classList.toggle('mode-realistic', mode === 'realistic');
      const fullLabel = hudBtn.querySelector<HTMLElement>('.mode-label-full');
      const shortLabel = hudBtn.querySelector<HTMLElement>('.mode-label-short');
      const nextFull = mode === 'realistic' ? 'Realistic' : 'Arcade';
      const nextShort = mode === 'realistic' ? 'Real' : 'Arc';
      if (fullLabel && fullLabel.textContent !== nextFull) fullLabel.textContent = nextFull;
      if (shortLabel && shortLabel.textContent !== nextShort) shortLabel.textContent = nextShort;
    }

    const diagBtn = this.root.querySelector<HTMLButtonElement>('#btn-render-diag');
    if (diagBtn && this.lastState) {
      const diag = this.lastState.renderDiagTag ? ` · ${this.lastState.renderDiagTag}` : '';
      const diagText = `r8${diag}`;
      if (diagBtn.textContent !== diagText) diagBtn.textContent = diagText;
    }
  }

  private syncTacklePreview(state: HUDState): void {
    if (this.drawer !== 'tackle' || state.phase === 'title' || state.phase === 'landed') {
      this.tacklePreview?.pause();
      return;
    }
    if (!this.tacklePreview) {
      this.tacklePreview = new TackleBoxPreview();
    }
    const thumbs = this.tacklePreview.getThumbnails();
    const imgEls = this.root.querySelectorAll<HTMLImageElement>('[data-lure-thumb]');
    imgEls.forEach((img) => {
      const id = img.dataset.lureThumb as LureId | undefined;
      if (id && thumbs[id]) {
        img.src = thumbs[id];
      }
    });
    const stage = this.root.querySelector('#tackle-3d-stage') as HTMLElement | null;
    if (stage) {
      this.tacklePreview.mount(stage, state.lureId);
    }
  }

  private clearIntroTimers(): void {
    for (const id of this.introTimers) {
      window.cancelAnimationFrame(id);
    }
    this.introTimers = [];
  }

  private startTitleSplashIntro(): void {
    const overlay = this.root.querySelector('#title-overlay') as HTMLElement | null;
    const curtain = this.root.querySelector('#title-splash-curtain') as HTMLElement | null;
    const corners = this.root.querySelector('.gui-frame-corners') as HTMLElement | null;
    const portrait = overlay?.querySelector('.title-angus-portrait') as HTMLImageElement | null;
    const wordmark = overlay?.querySelector('.title-wordmark') as HTMLElement | null;
    if (!overlay || !curtain || !portrait || !wordmark) return;

    this.hasPlayedTitleIntro = true;
    this.introActive = true;

    // Measure exact resting rects ("Last" in FLIP) BEFORE applying intro offsets
    const pRect = portrait.getBoundingClientRect();
    const wRect = wordmark.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const isShort = vh < 540;

    const pScale = Math.max(
      1.15,
      isShort
        ? Math.min(1.38, (vh * 0.34) / Math.max(60, pRect.height))
        : Math.min(2.05, Math.min(vw * 0.5, vh * 0.28) / Math.max(60, pRect.height))
    );
    const pTargetX = vw * 0.5;
    const pTargetY = vh * (isShort ? 0.33 : 0.36);

    const wScale = Math.max(
      1.0,
      Math.min(1.24, isShort ? 1.08 : (vw * 0.84) / Math.max(120, wRect.width))
    );
    const wTargetX = vw * 0.5;
    const wTargetY =
      pTargetY +
      pRect.height * pScale * 0.5 +
      wRect.height * wScale * 0.5 +
      (isShort ? 14 : 24);

    const pDx = pTargetX - (pRect.left + pRect.width * 0.5);
    const pDy = pTargetY - (pRect.top + pRect.height * 0.5);
    const wDx = wTargetX - (wRect.left + wRect.width * 0.5);
    const wDy = wTargetY - (wRect.top + wRect.height * 0.5);

    overlay.style.setProperty('--p-dx', `${pDx.toFixed(1)}px`);
    overlay.style.setProperty('--p-dy', `${pDy.toFixed(1)}px`);
    overlay.style.setProperty('--p-scale', pScale.toFixed(3));
    overlay.style.setProperty('--w-dx', `${wDx.toFixed(1)}px`);
    overlay.style.setProperty('--w-dy', `${wDy.toFixed(1)}px`);
    overlay.style.setProperty('--w-scale', wScale.toFixed(3));
    curtain.style.setProperty('--p-target-y', `${pTargetY.toFixed(1)}px`);

    overlay.classList.add('intro-active', 'intro-stage-dark');
    corners?.classList.add('intro-corners-hidden');
    overlay.style.visibility = 'visible';

    // Commit dark starting transform before triggering transitions
    void overlay.offsetWidth;

    const joshImg = curtain.querySelector('.splash-josh-crest') as HTMLImageElement | null;

    // Use clamped rAF delta time (max 180ms/frame) + hard wall-clock ceiling so slow mobile WebGL never hangs on darkness
    const introStartWallMs = performance.now();
    let elapsedMs = 0;
    let lastTs = 0;
    let warmupFrames = 2;
    let stage = 0;
    const myOverlay = overlay;

    const tick = (now: number): void => {
      if (!this.introActive || !myOverlay.isConnected) return;
      if (now - introStartWallMs > 8500) {
        this.finishTitleSplashIntro(false);
        return;
      }
      if (warmupFrames > 0) {
        const joshReady = !joshImg || (joshImg.complete && joshImg.naturalWidth > 0);
        const portraitReady = portrait.complete && portrait.naturalWidth > 0;
        // Wait for both emblem PNGs to decode (or 900ms safety fallback) before kicking off Act 1
        if (joshReady && portraitReady) {
          warmupFrames--;
          if (warmupFrames === 0) lastTs = now;
        } else if (lastTs === 0) {
          lastTs = now;
        } else if (now - lastTs > 900) {
          warmupFrames = 0;
          lastTs = now;
        }
        const rafId = window.requestAnimationFrame(tick);
        this.introTimers = [rafId];
        return;
      }

      if (lastTs === 0) lastTs = now;
      elapsedMs += Math.min(180, Math.max(0, now - lastTs));
      lastTs = now;

      // Act 1 — Stage 1: Skipper Josh emblem emerges out of darkness (+60ms)
      if (stage < 1 && elapsedMs >= 60) {
        stage = 1;
        curtain.classList.add('josh-in');
      }
      // Act 1 — Stage 2: Gold shimmer sweep across "SKIPPER JOSH" (+950ms)
      if (stage < 2 && elapsedMs >= 950) {
        stage = 2;
        curtain.classList.add('josh-gleam');
      }
      // Act 1 — Stage 3: Fade Skipper Josh presenter card back into darkness (+2050ms)
      if (stage < 3 && elapsedMs >= 2050) {
        stage = 3;
        curtain.classList.add('josh-out');
      }
      // Act 2 — Stage 4: Captain Angus & ANGUS ANGLING emerge into hero center stage (+2650ms)
      if (stage < 4 && elapsedMs >= 2650) {
        stage = 4;
        overlay.classList.remove('intro-stage-dark');
        overlay.classList.add('intro-stage-emerge');
        curtain.classList.add('emerge');
      }
      // Act 2 — Stage 5: Hero golden gleam sweep & crest pulse (+3750ms)
      if (stage < 5 && elapsedMs >= 3750) {
        stage = 5;
        overlay.classList.add('intro-stage-gleam');
        curtain.classList.add('gleam');
      }
      // Act 2 — Stage 6: FLIP-glide back into exact resting layout & dissolve darkness (+4900ms)
      if (stage < 6 && elapsedMs >= 4900) {
        stage = 6;
        overlay.classList.remove('intro-stage-emerge', 'intro-stage-gleam');
        overlay.classList.add('intro-stage-settle');
        curtain.classList.add('settling');
      }
      // Act 2 — Stage 7: Cascade rope rule, subtitle, corners, and LAUNCH BOAT button (+5600ms)
      if (stage < 7 && elapsedMs >= 5600) {
        stage = 7;
        overlay.classList.add('intro-stage-cascade');
        corners?.classList.remove('intro-corners-hidden');
      }
      // Act 2 — Stage 8: Finalize & remove curtain so DOM matches resting main screen exactly (+6650ms)
      if (elapsedMs >= 6650) {
        this.finishTitleSplashIntro(false);
        return;
      }

      const rafId = window.requestAnimationFrame(tick);
      this.introTimers = [rafId];
    };

    const rafId = window.requestAnimationFrame(tick);
    this.introTimers = [rafId];
  }

  private finishTitleSplashIntro(immediate: boolean): void {
    this.clearIntroTimers();
    this.introActive = false;

    const overlay = this.root.querySelector('#title-overlay') as HTMLElement | null;
    const curtain = this.root.querySelector('#title-splash-curtain') as HTMLElement | null;
    const corners = this.root.querySelector('.gui-frame-corners') as HTMLElement | null;

    corners?.classList.remove('intro-corners-hidden');
    if (overlay) {
      overlay.style.visibility = '';
      overlay.classList.remove(
        'intro-active',
        'intro-stage-dark',
        'intro-stage-emerge',
        'intro-stage-gleam',
        'intro-stage-settle',
        'intro-stage-cascade'
      );
      overlay.style.removeProperty('--p-dx');
      overlay.style.removeProperty('--p-dy');
      overlay.style.removeProperty('--p-scale');
      overlay.style.removeProperty('--w-dx');
      overlay.style.removeProperty('--w-dy');
      overlay.style.removeProperty('--w-scale');
    }

    if (curtain) {
      if (immediate) {
        curtain.classList.add('skip-fade');
        window.setTimeout(() => curtain.remove(), 300);
      } else {
        curtain.remove();
      }
    }
  }

  private rebuildDom(s: HUDState): void {
    this.clearIntroTimers();
    this.lastCenterMode = '';
    this.lastDebriefId = '';
    if (s.phase !== 'title') {
      this.introActive = false;
    }

    if (s.phase === 'title') {
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      const shouldPlayIntro = !this.hasPlayedTitleIntro && !reducedMotion;

      this.root.innerHTML = `
        <div class="gui-frame-corners ${shouldPlayIntro ? 'intro-corners-hidden' : ''}" aria-hidden="true">
          <div class="gui-corner tl">${CORNER_SVG}</div>
          <div class="gui-corner tr">${CORNER_SVG}</div>
          <div class="gui-corner bl">${CORNER_SVG}</div>
          <div class="gui-corner br">${CORNER_SVG}</div>
        </div>
        ${
          shouldPlayIntro
            ? `<div id="title-splash-curtain" class="splash-curtain" aria-hidden="true">
                 <div class="splash-aura"></div>
                 <div class="splash-rays"></div>
                 <div class="splash-ring"></div>
                 <div id="splash-presenter" class="splash-presenter">
                   <div class="splash-josh-aura"></div>
                   <div class="splash-josh-ring"></div>
                   <img src="./textures/skipper_josh_caricature.png" alt="Skipper Josh emblem" class="splash-josh-crest" />
                   <div class="splash-presenter-lockup">
                     <div class="splash-presenter-name">SKIPPER JOSH</div>
                     <div class="splash-presenter-rule"></div>
                     <div class="splash-presenter-sub">PRESENTS</div>
                   </div>
                 </div>
               </div>`
            : ''
        }
        <div id="title-overlay" class="title-overlay" ${shouldPlayIntro ? 'style="visibility:hidden;"' : ''}>
          <div class="title-brand">
            <div class="title-portrait-row">
              <img src="./textures/angus_caricature.png" alt="Captain Angus caricature portrait" class="title-angus-portrait" />
              <div class="title-wordmark">
                <div class="title-eyebrow">Wolastoq · Fredericton, NB</div>
                <h1 class="title-heading">ANGUS<br/>ANGLING</h1>
              </div>
            </div>
            <div class="title-rope-rule"></div>
            <p class="title-sub">
              Cast from a red Lowe 165 Stinger beneath the Bill Thorpe Walking Bridge.
              Dive below the surface to watch every lure wobble, flash, and draw the strike.
            </p>
          </div>
          <div class="title-actions">
            <div class="fight-mode-block hud-interactive" role="group" aria-label="Fight Behavior Mode">
              <div class="fight-mode-toggle">
                <button class="fight-mode-btn ${s.fightMode === 'arcade' ? 'active' : ''}" data-fight-mode="arcade" aria-pressed="${s.fightMode === 'arcade'}">Arcade</button>
                <button class="fight-mode-btn ${s.fightMode === 'realistic' ? 'active' : ''}" data-fight-mode="realistic" aria-pressed="${s.fightMode === 'realistic'}">Realistic</button>
              </div>
              <div class="fight-mode-desc">${s.fightMode === 'realistic' ? 'Authentic species tactics — real jumping, bottom holds & surges' : 'High-flying action — every fish leaps & tail-walks'}</div>
            </div>
            <button id="btn-launch-boat" class="btn-launch hud-interactive">Launch Boat</button>
            <div class="title-meta">Triple Crown · Muskie · Striped Bass · Shortnose Sturgeon · <button type="button" id="btn-render-diag" class="title-diag-btn hud-interactive">r9${s.renderDiagTag ? ` · ${escapeHtml(s.renderDiagTag)}` : ''}</button></div>
          </div>
        </div>
      `;

      if (shouldPlayIntro) {
        this.startTitleSplashIntro();
      }
      return;
    }

    const spot = SPOTS[s.spotId];
    const lure = LURES[s.lureId];

    const crownStars = TRIPLE_CROWN_SPECIES.map((id) => {
      const caught = s.tripleCrownCaught.includes(id);
      const title = id === 'striped-bass' ? 'Striped Bass' : id === 'sturgeon' ? 'Shortnose Sturgeon' : 'Muskellunge';
      return `<span class="crown-star ${caught ? 'caught' : ''}" title="Triple Crown: ${title}">★</span>`;
    }).join('');

    const isLanded = s.phase === 'landed' && Boolean(s.currentCatch);
    const drawerHtml = isLanded
      ? this.renderTrophyModal(s)
      : this.drawer !== 'none'
        ? this.renderDrawer(s)
        : '';

    const bottomDocksHtml = isLanded
      ? ''
      : `
      <!-- Bottom-Left: Integrated Baitcaster REEL Button Dock + Collapsible Brass Sonar -->
      <div class="left-control-dock hud-interactive">
        <div class="reel-dock">
          <div class="reel-btn-wrap">
            <svg class="reel-gauge-svg" viewBox="0 0 112 112" aria-hidden="true">
              <circle class="reel-gauge-bg" cx="56" cy="56" r="49" />
              <circle
                id="reel-gauge-arc"
                class="reel-gauge-arc"
                cx="56"
                cy="56"
                r="49"
                stroke-dasharray="${REEL_CIRCUMFERENCE.toFixed(2)}"
                stroke-dashoffset="${REEL_CIRCUMFERENCE.toFixed(2)}"
              />
            </svg>
            <button id="btn-reel-hold" class="reel-action-btn ${this.reelHeld ? 'held' : ''}" aria-label="Cast and Reel">
              <svg id="reel-crank-svg" class="reel-crank-svg" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
                <circle cx="32" cy="32" r="24" stroke="#c8943a" stroke-width="3" fill="rgba(12,20,22,0.45)"/>
                <circle cx="32" cy="32" r="17" stroke="#0a1113" stroke-width="2" fill="none" stroke-dasharray="4 3"/>
                <rect x="28" y="8" width="8" height="48" rx="4" fill="#c8943a" stroke="#0a1113" stroke-width="2.2"/>
                <circle cx="32" cy="11" r="5" fill="#d9c096" stroke="#0a1113" stroke-width="2"/>
                <circle cx="32" cy="53" r="5" fill="#d9c096" stroke="#0a1113" stroke-width="2"/>
                <circle cx="32" cy="32" r="7" fill="#ecc46e" stroke="#0a1113" stroke-width="2"/>
                <circle cx="32" cy="32" r="2.6" fill="#0a1113"/>
              </svg>
              <span id="reel-btn-label" class="reel-btn-label">Cast</span>
            </button>
          </div>
          <div class="reel-sub-controls">
            <button id="btn-speed-minus" class="brass-mini-btn" title="Slower / Lower Drag (Q)">−</button>
            <button id="btn-twitch-btn" class="brass-mini-btn twitch" title="Twitch / Set Hook (Right-Click / Space)">Jig</button>
            <button id="btn-speed-plus" class="brass-mini-btn" title="Faster / Higher Drag (E)">+</button>
          </div>
        </div>

        <div id="sonar-scope" class="maritime-panel sonar-scope ${this.sonarCollapsed ? 'collapsed' : ''}">
          <div class="sonar-header">
            <button id="btn-sonar-toggle" class="sonar-toggle-btn" title="Toggle Sonar">${this.sonarCollapsed ? '▲' : '▼'}</button>
            <span>Sonar</span>
            <span class="sonar-depth-val" id="sonar-depth-val">${s.bottomDepthFt} ft</span>
          </div>
          <canvas id="sonar-canvas" width="160" height="80"></canvas>
        </div>
      </div>

      <!-- Bottom-Center: Minimal Contextual Telemetry Ribbon -->
      <div class="hud-center-bottom" id="hud-center-slot"></div>

      <!-- Bottom-Right: Active Lure Chip + Integrated ROD ANGLE Thumb Stick -->
      <div class="right-stick-dock hud-interactive">
        <button id="btn-tackle-chip" class="maritime-panel lure-chip-btn" title="Swap Lure (1–7 / T)">
          <span class="lure-swatch" style="background:${lure.primaryColor};"></span>
          <span class="lure-chip-name">${lure.name.split(' ').slice(-2).join(' ')}</span>
        </button>
        <div class="stick-dock">
          <div id="rod-thumbstick" class="rod-thumbstick" role="slider" aria-label="Rod Angle Thumb Stick">
            <svg class="stick-compass-svg" viewBox="0 0 118 118" aria-hidden="true">
              <circle cx="59" cy="59" r="50" stroke="rgba(236,196,110,0.2)" stroke-width="1.2" fill="none" stroke-dasharray="3 5"/>
              <line x1="59" y1="15" x2="59" y2="103" stroke="rgba(236,196,110,0.14)" stroke-width="1"/>
              <line x1="15" y1="59" x2="103" y2="59" stroke="rgba(236,196,110,0.14)" stroke-width="1"/>
              <path id="stick-guide-left" class="stick-guide-arc" d="M 28 32 A 42 42 0 0 0 28 86" />
              <path id="stick-guide-right" class="stick-guide-arc" d="M 90 32 A 42 42 0 0 1 90 86" />
            </svg>
            <span class="stick-cardinal n">LIFT</span>
            <span class="stick-cardinal s">BOW</span>
            <span class="stick-cardinal w">L</span>
            <span class="stick-cardinal e">R</span>
            <div id="rod-stick-knob" class="rod-stick-knob"></div>
          </div>
          <span class="stick-label">Rod Angle</span>
        </div>
      </div>`;

    this.root.innerHTML = `
      <!-- Subtle Illustrated Maritime Corner Wrapper -->
      <div class="gui-frame-corners" aria-hidden="true">
        <div class="gui-corner tl">${CORNER_SVG}</div>
        <div class="gui-corner tr">${CORNER_SVG}</div>
        <div class="gui-corner bl">${CORNER_SVG}</div>
        <div class="gui-corner br">${CORNER_SVG}</div>
      </div>

      <!-- Top-Left: Single Integrated Captain & Spot Crest -->
      <div class="hud-top-left hud-interactive">
        <div class="maritime-panel captain-crest-wrap">
          <button id="btn-captain-log" class="captain-medallion-btn" title="Captain Angus's Log (L)" aria-label="Open Angus Livewell">
            <img src="./textures/angus_caricature.png" alt="Capt. Angus" class="captain-medallion-img" />
          </button>
          <button id="btn-spots" class="spot-plate-btn" title="Change River Spot (M)">
            <span class="spot-name">${spot.name}</span>
            <span class="spot-meta-row">
              <span>${spot.depthRangeFt[0]}–${spot.depthRangeFt[1]} ft</span>
              <span>·</span>
              <span class="crown-stars">${crownStars}</span>
            </span>
          </button>
        </div>
      </div>

      <!-- Top-Right: Single Integrated Brass Utility Strip -->
      <div class="maritime-panel hud-top-right hud-interactive">
        <button id="btn-skipper-ask" class="util-btn skipper-util-btn" title="Ask Skipper Josh for a Tip (G)" aria-label="Ask Skipper Josh">
          <img src="./textures/skipper_josh_caricature.png" alt="" class="util-skipper-icon" />
          <span>Skipper</span>
          <span id="skipper-dot" class="skipper-dot"></span>
        </button>
        <span class="util-sep"></span>
        <button id="btn-weather-cycle" class="util-btn" title="Cycle Time / Weather">${WEATHER_ICON[s.weather]} ${s.weather}</button>
        <span class="util-sep"></span>
        <button id="btn-cam-toggle" class="util-btn ${s.isUnderwater ? 'active' : ''}" title="Toggle Surface / Underwater (V)">${s.isUnderwater ? 'Dive' : 'Deck'}<span class="key-hint"> · V</span></button>
        <span class="util-sep"></span>
        <button id="btn-fight-mode" class="util-btn ${s.fightMode === 'realistic' ? 'mode-realistic' : ''}" title="Toggle Arcade / Realistic Fight Mode (F)"><span class="mode-label-full">${s.fightMode === 'realistic' ? 'Realistic' : 'Arcade'}</span><span class="mode-label-short">${s.fightMode === 'realistic' ? 'Real' : 'Arc'}</span><span class="key-hint"> · F</span></button>
        <span class="util-sep"></span>
        <button id="btn-tackle" class="util-btn" title="Open Tackle Box (T)">Tackle</button>
        <span class="util-sep"></span>
        <button id="btn-mute" class="util-btn" title="${s.muted ? 'Turn Sound On' : 'Turn Sound Off'}" aria-pressed="${s.muted}">${s.muted ? 'Muted' : 'Sound'}</button>
        <button id="btn-help" class="util-btn" title="Controls (H)">?</button>
      </div>

      <div id="skipper-tip-slot" class="skipper-tip-slot"></div>
      <div id="after-action-slot" class="after-action-slot"></div>
      <div id="callout-stage" class="callout-stage" aria-live="polite"></div>
      <div id="hud-toast-slot"></div>

      ${bottomDocksHtml}

      ${drawerHtml}
    `;

    this.sonarCanvas = this.root.querySelector('#sonar-canvas');
    // Re-sync knob position if chrome rebuilt mid-drag
    if (this.stickPointerId !== null) {
      const knob = this.root.querySelector('#rod-stick-knob') as HTMLElement | null;
      const stickEl = this.root.querySelector('#rod-thumbstick') as HTMLElement | null;
      if (knob && stickEl) {
        const maxR = Math.max(24, stickEl.getBoundingClientRect().width * 0.31);
        knob.style.transform = `translate(${(this.stickX * maxR).toFixed(1)}px, ${(-this.stickY * maxR).toFixed(1)}px)`;
      }
    }
  }

  private updateDynamicTelemetry(s: HUDState): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastSpinTs) / 1000);
    this.lastSpinTs = now;

    // Update persistent Left REEL button crank animation, label, and circular SVG gauge arc
    const reelBtn = this.root.querySelector('#btn-reel-hold');
    const reelLabel = this.root.querySelector('#reel-btn-label');
    const crankSvg = this.root.querySelector('#reel-crank-svg') as HTMLElement | null;
    const gaugeArc = this.root.querySelector('#reel-gauge-arc') as SVGCircleElement | null;

    if (reelBtn) {
      reelBtn.classList.toggle('strike-ready', s.phase === 'strike');
    }
    if (reelLabel) {
      const nextLabel =
        s.phase === 'ready'
          ? 'Cast'
          : s.phase === 'charging'
            ? `${Math.round(s.castPower * 100)}%`
            : s.phase === 'strike'
              ? 'Hook!'
              : s.phase === 'fighting'
                ? 'Reel!'
                : 'Reel';
      if (reelLabel.textContent !== nextLabel) reelLabel.textContent = nextLabel;
    }
    if (crankSvg && (s.isReeling || this.reelHeld)) {
      this.reelSpinAngle = (this.reelSpinAngle + dt * (s.phase === 'fighting' ? 420 : 280)) % 360;
      crankSvg.style.transform = `rotate(${this.reelSpinAngle.toFixed(1)}deg)`;
    }
    if (gaugeArc) {
      let pct = s.retrieveSpeed;
      let stroke = '#57c7bb';
      if (s.phase === 'charging') {
        pct = s.castPower;
        stroke = pct > 0.78 ? '#dc2f2f' : '#ecc46e';
      } else if (s.phase === 'fighting') {
        pct = s.tension;
        stroke = pct > 0.8 ? '#ef4444' : pct > 0.62 ? '#ecc46e' : '#57c7bb';
      } else if (s.phase === 'strike') {
        pct = s.strikeWindowPct;
        stroke = '#dc2f2f';
      } else if (s.phase === 'ready') {
        pct = 0.08;
        stroke = '#c8943a';
      }
      const offset = REEL_CIRCUMFERENCE * (1 - Math.max(0, Math.min(1, pct)));
      gaugeArc.setAttribute('stroke-dashoffset', offset.toFixed(1));
      gaugeArc.setAttribute('stroke', stroke);
    }

    // Update persistent Right Thumb Stick counter-pull guide arcs & glow feedback
    const leftArc = this.root.querySelector('#stick-guide-left');
    const rightArc = this.root.querySelector('#stick-guide-right');
    const knob = this.root.querySelector('#rod-stick-knob');
    if (leftArc && rightArc) {
      // fish.runDir > 0 swims toward +X (screen LEFT) -> guide player to pull RIGHT
      rightArc.classList.toggle('active', s.phase === 'fighting' && s.fishRunDir > 0);
      leftArc.classList.toggle('active', s.phase === 'fighting' && s.fishRunDir < 0);
    }
    if (knob) {
      knob.classList.toggle('great', s.phase === 'fighting' && s.rodAngleQuality !== 'neutral');
    }

    // Sonar depth text
    const depthEl = this.root.querySelector('#sonar-depth-val');
    if (depthEl) {
      const txt = `${s.bottomDepthFt} ft`;
      if (depthEl.textContent !== txt) depthEl.textContent = txt;
    }

    // Sync camera Dive/Deck button without rebuilding the persistent HUD chrome
    const camBtn = this.root.querySelector('#btn-cam-toggle');
    if (camBtn) {
      camBtn.classList.toggle('active', s.isUnderwater);
      const nextCamHtml = `${s.isUnderwater ? 'Dive' : 'Deck'}<span class="key-hint"> · V</span>`;
      if (camBtn.innerHTML !== nextCamHtml) camBtn.innerHTML = nextCamHtml;
    }

    // Pulse dot on Skipper button when fresh advice is ready
    const skipperDot = this.root.querySelector('#skipper-dot');
    if (skipperDot) {
      skipperDot.classList.toggle('live', s.skipperHasFreshTip);
    }

    // Update Skipper Josh tip card incrementally by tip.id so entrance animation runs cleanly ONCE
    // Suppress while landed so the gleaming 3D trophy fish stays 100% unobstructed
    const tipSlot = this.root.querySelector('#skipper-tip-slot');
    if (tipSlot) {
      const effectiveTip = s.phase === 'landed' ? null : s.skipperTip;
      const hasChoice = Boolean(effectiveTip && (effectiveTip.action || effectiveTip.art === 'handoff'));
      tipSlot.classList.toggle('has-choice', hasChoice);
      const nextId = effectiveTip?.id ?? '';
      if (nextId !== this.lastSkipperTipId) {
        this.lastSkipperTipId = nextId;
        tipSlot.innerHTML = effectiveTip ? this.renderSkipperTip(effectiveTip) : '';
      }
    }

    // Update kinetic animated callout stage incrementally by callout.id
    // Suppress while landed so fighting prompts never appear over the trophy fish
    const calloutStage = this.root.querySelector('#callout-stage');
    if (calloutStage) {
      const effectiveCallout = s.phase === 'landed' ? null : s.actionCallout;
      const nextCid = effectiveCallout?.id ?? 0;
      if (nextCid !== this.lastCalloutId) {
        this.lastCalloutId = nextCid;
        calloutStage.innerHTML = effectiveCallout ? this.renderActionCallout(effectiveCallout) : '';
      }
    }

    // Toast slot (suppress duplicate toast on narrow mobile when an urgent Skipper card is showing)
    const toastSlot = this.root.querySelector('#hud-toast-slot');
    if (toastSlot) {
      const suppressToast = Boolean(s.skipperTip?.urgent) && window.innerWidth <= 760;
      const desiredToast =
        s.toastMessage && !suppressToast
          ? `<div class="hud-toast">${escapeHtml(s.toastMessage)}</div>`
          : '';
      if (toastSlot.innerHTML !== desiredToast) toastSlot.innerHTML = desiredToast;
    }

    // After-action debrief card (shown cleanly ONLY when ready after a snapped line)
    const debriefSlot = this.root.querySelector('#after-action-slot');
    if (debriefSlot) {
      const showDebrief =
        s.phase === 'ready' && s.afterActionDebrief && s.afterActionDebrief.outcome === 'snapped'
          ? s.afterActionDebrief
          : null;
      const nextDebriefId = showDebrief?.id ?? '';
      if (nextDebriefId !== this.lastDebriefId) {
        this.lastDebriefId = nextDebriefId;
        debriefSlot.innerHTML = showDebrief ? this.renderAfterActionCard(showDebrief) : '';
      }
    }

    // Minimal Bottom-Center Contextual Ribbon (persistent DOM during 'fighting' so drag slider keeps pointer capture!)
    const centerSlot = this.root.querySelector('#hud-center-slot');
    if (!centerSlot) return;

    if (s.phase === 'fighting') {
      if (this.lastCenterMode !== 'fighting') {
        this.lastCenterMode = 'fighting';
        centerSlot.innerHTML = `
          <div id="fight-panel" class="maritime-panel fight-ribbon star-drag-panel hud-interactive">
            <div class="bar-label-row">
              <span id="fight-head-left"></span>
              <span id="fight-head-badge"></span>
            </div>
            <div class="bar-track" style="margin-bottom:4px;">
              <div id="fight-stamina-fill" class="bar-fill stamina" style="width:100%"></div>
            </div>
            <div class="tension-strain-row">
              <div class="mini-meter">
                <span class="mini-meter-label">Tension</span>
                <div class="bar-track"><div id="fight-tension-fill" class="bar-fill tension" style="width:40%"></div></div>
              </div>
              <div class="mini-meter">
                <span class="mini-meter-label">Strain</span>
                <div class="bar-track"><div id="fight-strain-fill" class="bar-fill strain" style="width:0%"></div></div>
              </div>
            </div>
            <div class="drag-control-wrap">
              <button type="button" id="btn-drag-loosen" class="drag-step-btn" title="Loosen Drag (A / Q / ←)" aria-label="Loosen Drag">−</button>
              <div class="drag-slider-col">
                <div class="drag-label-row">
                  <span class="drag-title">STAR DRAG <strong id="drag-pct-val">50%</strong></span>
                  <span id="drag-status-pill" class="drag-status-pill">SWEET</span>
                </div>
                <div id="drag-slider-track" class="drag-slider-track" role="slider" aria-label="Star Drag" aria-valuemin="10" aria-valuemax="95" aria-valuenow="50">
                  <div id="drag-sweet-zone" class="drag-sweet-zone"></div>
                  <div id="drag-fill" class="drag-fill"></div>
                  <div id="drag-thumb" class="drag-thumb"></div>
                </div>
              </div>
              <button type="button" id="btn-drag-tighten" class="drag-step-btn" title="Tighten Drag (D / E / →)" aria-label="Tighten Drag">+</button>
            </div>
          </div>
        `;
      }

      const phaseTag = s.fishBreaching
        ? 'AIRBORNE'
        : s.fishFightPhase === 'station-hold'
          ? 'BOTTOM HOLD'
          : s.fishFightPhase === 'surface-roll'
            ? 'ROLLING'
            : s.fishFightPhase === 'boatside-surge'
              ? 'BOAT SURGE!'
              : s.fishFightPhase === 'deep-dive'
                ? 'DIVING'
                : s.fishFightPhase === 'power-run'
                  ? 'RUNNING'
                  : s.fishFightPhase === 'surface-surge'
                    ? 'SURGING!'
                    : s.fishFightPhase === 'headshake'
                      ? 'SHAKING'
                      : 'FIGHTING';
      const badge =
        s.rodAngleQuality === 'counter'
          ? 'COUNTER ANGLE!'
          : s.rodAngleQuality === 'lift'
            ? 'PUMPING!'
            : s.rodAngleQuality === 'bow'
              ? 'BOWED TO JUMP!'
              : s.dragPrompt === 'loosen'
                ? 'LOOSEN DRAG!'
                : s.dragSlipping
                  ? 'DRAG SLIPPING'
                  : s.lineWarning === 'slack'
                    ? 'KEEP TAUT'
                    : phaseTag;
      const badgeColor =
        s.dragPrompt === 'loosen' || s.lineWarning === 'critical'
          ? '#ff6b6b'
          : s.dragSlipping
            ? '#7ce8ff'
            : s.rodAngleQuality !== 'neutral'
              ? '#ecc46e'
              : '#57c7bb';

      const panel = centerSlot.querySelector('#fight-panel');
      if (panel) {
        panel.classList.toggle('drag-urgent-loosen', s.dragPrompt === 'loosen');
        panel.classList.toggle('drag-hint-tighten', s.dragPrompt === 'tighten');
      }
      const headLeft = centerSlot.querySelector('#fight-head-left');
      if (headLeft) {
        const next = `${s.hookedSpeciesName ?? 'Fish'} · ${s.fishDistanceFt} ft · ${phaseTag}`;
        if (headLeft.textContent !== next) headLeft.textContent = next;
      }
      const headBadge = centerSlot.querySelector<HTMLElement>('#fight-head-badge');
      if (headBadge) {
        if (headBadge.textContent !== badge) headBadge.textContent = badge;
        headBadge.style.color = badgeColor;
      }
      const stamFill = centerSlot.querySelector<HTMLElement>('#fight-stamina-fill');
      if (stamFill) stamFill.style.width = `${Math.round(s.fishStamina * 100)}%`;

      const tensFill = centerSlot.querySelector<HTMLElement>('#fight-tension-fill');
      if (tensFill) {
        tensFill.style.width = `${Math.round(s.tension * 100)}%`;
        tensFill.style.background =
          s.tension > 0.84
            ? 'linear-gradient(90deg,#f59e0b,#ef4444)'
            : s.tension > 0.68
              ? 'linear-gradient(90deg,#ecc46e,#f59e0b)'
              : 'linear-gradient(90deg,#2fa095,#57c7bb)';
      }

      const strainFill = centerSlot.querySelector<HTMLElement>('#fight-strain-fill');
      if (strainFill) {
        strainFill.style.width = `${Math.round(s.lineStrain * 100)}%`;
      }

      const toPct = (v: number): number => Math.max(0, Math.min(100, ((v - 0.1) / 0.85) * 100));
      const sweetLeft = toPct(s.idealDragMin);
      const sweetWidth = Math.max(6, toPct(s.idealDragMax) - sweetLeft);
      const dragPct = toPct(s.dragSetting);

      const sweetEl = centerSlot.querySelector<HTMLElement>('#drag-sweet-zone');
      if (sweetEl) {
        sweetEl.style.left = `${sweetLeft.toFixed(1)}%`;
        sweetEl.style.width = `${sweetWidth.toFixed(1)}%`;
      }
      const dragFill = centerSlot.querySelector<HTMLElement>('#drag-fill');
      if (dragFill) dragFill.style.width = `${dragPct.toFixed(1)}%`;
      const dragThumb = centerSlot.querySelector<HTMLElement>('#drag-thumb');
      if (dragThumb) dragThumb.style.left = `${dragPct.toFixed(1)}%`;
      const track = centerSlot.querySelector<HTMLElement>('#drag-slider-track');
      if (track) track.setAttribute('aria-valuenow', String(Math.round(s.dragSetting * 100)));

      const pctVal = centerSlot.querySelector('#drag-pct-val');
      if (pctVal) {
        const next = `${Math.round(s.dragSetting * 100)}%`;
        if (pctVal.textContent !== next) pctVal.textContent = next;
      }

      const statusPill = centerSlot.querySelector<HTMLElement>('#drag-status-pill');
      if (statusPill) {
        const nextPill =
          s.dragPrompt === 'loosen'
            ? '◀ LOOSEN'
            : s.dragPrompt === 'tighten'
              ? 'TIGHTEN ▶'
              : s.dragSlipping
                ? 'SLIPPING ✓'
                : 'SWEET ✓';
        if (statusPill.textContent !== nextPill) statusPill.textContent = nextPill;
        statusPill.className = `drag-status-pill ${
          s.dragPrompt === 'loosen' ? 'loosen' : s.dragPrompt === 'tighten' ? 'tighten' : 'ok'
        }`;
      }
      return;
    }

    this.lastCenterMode = s.phase;
    let centerHtml = '';
    if (s.phase === 'charging') {
      centerHtml = `
        <div class="maritime-panel fight-ribbon">
          <div class="bar-label-row">
            <span>Cast Power</span>
            <span style="color:var(--brass-bright)">${Math.round(10 + s.castPower * 28)}m · ${Math.round(s.castPower * 100)}%</span>
          </div>
          <div class="bar-track"><div class="bar-fill power" style="width:${Math.round(s.castPower * 100)}%"></div></div>
        </div>
      `;
    } else if (s.phase === 'strike') {
      centerHtml = `<div class="strike-pill">STRIKE · ${s.strikeSpeciesName ?? 'FISH ON'}!</div>`;
    } else if (s.phase === 'retrieving') {
      centerHtml = `
        ${s.followingCount > 0 ? `<div class="follow-pill">● ${s.followingSpecies ?? 'Fish'} Tracking!</div>` : ''}
        <div class="maritime-panel telemetry-ribbon">
          <div class="ribbon-item"><span class="ribbon-label">Depth</span><span class="ribbon-val teal">${s.lureDepthFt.toFixed(1)} ft</span></div>
          <span class="ribbon-sep"></span>
          <div class="ribbon-item"><span class="ribbon-label">Dist</span><span class="ribbon-val">${s.lureDistanceFt} ft</span></div>
          <span class="ribbon-sep"></span>
          <div class="ribbon-item"><span class="ribbon-val amber" style="font-size:12px;">${s.lureActionLabel}</span></div>
        </div>
      `;
    } else if (s.phase === 'ready') {
      centerHtml = `
        <div class="maritime-panel telemetry-ribbon">
          <div class="ribbon-item"><span class="ribbon-label">Range</span><span class="ribbon-val">${s.aimDistanceFt} ft</span></div>
          <span class="ribbon-sep"></span>
          <div class="ribbon-item"><span class="ribbon-label">Depth</span><span class="ribbon-val teal">${s.aimDepthFt} ft</span></div>
          <span class="ribbon-sep"></span>
          <div class="ribbon-item"><span class="ribbon-label">Spd</span><span class="ribbon-val amber">${Math.round(s.retrieveSpeed * 100)}%</span></div>
        </div>
      `;
    }

    if (centerSlot.innerHTML !== centerHtml) {
      centerSlot.innerHTML = centerHtml;
    }
  }

  private renderSkipperTip(tip: SkipperTip): string {
    const src = SKIPPER_ART_SRC[tip.art];
    const catLabel = tip.category.toUpperCase();
    const isChoice = Boolean(tip.action || tip.art === 'handoff');
    const actionHtml = tip.action
      ? `<button class="skipper-action-btn" data-skipper-action="${tip.action.kind}" ${tip.action.value ? `data-skipper-value="${escapeHtml(tip.action.value)}"` : ''}>${escapeHtml(tip.action.label)}</button>
         <button id="btn-skipper-later" class="skipper-later-btn">Not Now</button>`
      : '';
    return `
      <aside class="maritime-panel skipper-tip-card hud-interactive ${tip.urgent ? 'urgent' : ''} ${isChoice ? 'has-choice' : ''}" role="status" aria-live="polite">
        <button id="btn-skipper-dismiss" class="skipper-dismiss-btn" aria-label="Dismiss tip" title="Dismiss">×</button>
        <img src="${src}" alt="Skipper Josh" class="skipper-tip-medallion" />
        <div class="skipper-tip-content">
          <div class="skipper-tip-header">
            <span class="skipper-tip-tag">SKIPPER JOSH · ${catLabel}</span>
          </div>
          <div class="skipper-tip-title">${escapeHtml(tip.title)}</div>
          <div class="skipper-tip-body">${escapeHtml(tip.body)}</div>
          ${actionHtml ? `<div class="skipper-tip-actions">${actionHtml}</div>` : ''}
        </div>
      </aside>
    `;
  }

  private renderAfterActionCard(d: AfterActionDebrief): string {
    const src = SKIPPER_ART_SRC[d.art];
    const tipsHtml = d.tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('');
    const actionHtml = d.action
      ? `<button type="button" class="skipper-later-btn" data-debrief-action="${d.action.kind}" ${d.action.value ? `data-debrief-value="${escapeHtml(d.action.value)}"` : ''}>${escapeHtml(d.action.label)}</button>`
      : '';
    return `
      <aside class="maritime-panel after-action-card hud-interactive" role="dialog" aria-label="Skipper Josh After-Action Debrief">
        <img src="${src}" alt="Skipper Josh" class="after-action-portrait" />
        <div class="after-action-body">
          <div class="after-action-eyebrow">SKIPPER JOSH · AFTER-ACTION DEBRIEF</div>
          <div class="after-action-headline">${escapeHtml(d.headline)}</div>
          <ul class="after-action-tips">${tipsHtml}</ul>
          <div class="after-action-actions">
            ${actionHtml}
            <button type="button" id="btn-debrief-dismiss" class="skipper-action-btn">Cast Again</button>
          </div>
        </div>
      </aside>
    `;
  }

  private renderActionCallout(c: ActionCallout): string {
    const badgeHtml = c.art
      ? `<img src="${SKIPPER_ART_SRC[c.art]}" alt="" class="callout-art-badge" />`
      : '';
    return `
      <div class="action-callout theme-${c.theme}">
        <div class="callout-ring"></div>
        <div class="callout-slash"></div>
        <div class="callout-inner">
          ${badgeHtml}
          <div class="callout-text-wrap">
            <div class="callout-text">${escapeHtml(c.text)}</div>
            ${c.subtext ? `<div class="callout-subtext">${escapeHtml(c.subtext)}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  private renderDrawer(s: HUDState): string {
    if (this.drawer === 'tackle') {
      const activeLure = LURES[s.lureId];
      const activeTargets = activeLure.bestSpecies.map((id) => SPECIES[id].name).join(' · ');
      return `
        <div class="drawer-backdrop hud-interactive" id="drawer-backdrop">
          <div class="drawer-modal tackle-drawer-modal">
            <div class="drawer-header">
              <div class="drawer-title">Tackle Box</div>
              <button class="drawer-close" id="btn-close-drawer">Close<span class="key-hint"> · Esc</span></button>
            </div>
            <div class="weather-forecast-banner">
              <span class="forecast-tag">${WEATHER_ICON[s.weather]} ${s.weather.toUpperCase()}</span>
              <span>${escapeHtml(s.weatherBiteNote)}</span>
            </div>
            <div class="tackle-showcase-bay">
              <div class="tackle-3d-wrap">
                <div id="tackle-3d-stage" class="tackle-3d-stage" aria-label="Interactive 3D lure model"></div>
                <span class="tackle-spin-badge">⇄ Drag to Inspect 3D</span>
              </div>
              <div class="tackle-showcase-info">
                <div class="tackle-showcase-eyebrow">Equipped · Key ${activeLure.hotkey} · ${activeLure.lengthIn}&Prime;</div>
                <div class="tackle-showcase-name">${activeLure.name}</div>
                <div class="tackle-showcase-desc">${activeLure.description}</div>
                <div class="option-meta-row">${activeLure.targetDepthFt[0]}–${activeLure.targetDepthFt[1]} ft · ${activeLure.shortAction}</div>
                <div class="tackle-showcase-species">Best for: ${activeTargets}</div>
                <div class="option-meta-row">${activeLure.bestSpecies
                  .map((id) => `${SPECIES[id].name} ${Math.max(SPECIES[id].minLengthIn, Math.ceil(smallestTaker(id, activeLure.biteIn)))}&Prime;+`)
                  .join(' · ')}</div>
                <button id="btn-equip-lure" class="btn-launch tackle-equip-btn">Fish This Lure</button>
              </div>
            </div>
            <div class="drawer-body drawer-grid-2 tackle-cards-grid">
              ${LURE_LIST.map((l) => {
                const targetNames = l.bestSpecies.map((id) => SPECIES[id].name).join(' · ');
                return `
                  <button class="option-card lure-card ${s.lureId === l.id ? 'selected' : ''}" data-lure="${l.id}">
                    <div class="lure-card-thumb-wrap">
                      <img class="lure-card-3d-thumb" data-lure-thumb="${l.id}" alt="${l.name} 3D model" />
                      <span class="option-tag lure-card-key">Key ${l.hotkey}</span>
                    </div>
                    <div class="lure-card-content">
                      <div class="option-card-head">
                        <span class="option-card-title" style="display:flex;align-items:center;gap:7px;">
                          <span style="width:9px;height:9px;border-radius:50%;background:${l.primaryColor};border:1.5px solid #0a1113;display:inline-block;flex:0 0 9px;"></span>
                          ${l.name}
                        </span>
                      </div>
                      <div class="option-meta-row">${l.lengthIn}&Prime; · ${l.targetDepthFt[0]}–${l.targetDepthFt[1]} ft · ${l.shortAction}</div>
                      <div class="option-meta-row" style="color:var(--parchment-muted);margin-top:2px;">${targetNames}</div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        </div>
      `;
    }

    if (this.drawer === 'spots') {
      return `
        <div class="drawer-backdrop hud-interactive" id="drawer-backdrop">
          <div class="drawer-modal">
            <div class="drawer-header">
              <div class="drawer-title">Fredericton · Wolastoq River Spots</div>
              <button class="drawer-close" id="btn-close-drawer">Close<span class="key-hint"> · Esc</span></button>
            </div>
            <div class="weather-forecast-banner">
              <span class="forecast-tag">${WEATHER_ICON[s.weather]} ${s.weather.toUpperCase()}</span>
              <span>${escapeHtml(s.weatherBiteNote)}</span>
            </div>
            <div class="drawer-body drawer-grid-2">
              ${SPOT_LIST.map((sp) => `
                <button class="option-card ${s.spotId === sp.id ? 'selected' : ''}" data-spot="${sp.id}">
                  <div class="option-card-head">
                    <span class="option-card-title">${sp.name}</span>
                    <span class="option-tag">${sp.depthRangeFt[0]}–${sp.depthRangeFt[1]} ft</span>
                  </div>
                  <div class="option-desc">${sp.description}</div>
                  <div class="option-meta-row">Current ${sp.currentSpeed.toFixed(2)} m/s · ${sp.structureNote}</div>
                </button>
              `).join('')}
            </div>
          </div>
        </div>
      `;
    }

    if (this.drawer === 'livewell') {
      const pbHtml = Object.entries(SPECIES)
        .map(([id, spec]) => {
          const pb = s.personalBests[id as keyof typeof s.personalBests];
          return `<div class="log-row"><span>${spec.tripleCrown ? '★ ' : ''}${spec.name}</span><span style="font-family:var(--font-mono);color:${pb ? 'var(--brass-bright)' : 'var(--parchment-muted)'}">${pb ? `${pb.toFixed(1)} lb` : '—'}</span></div>`;
        })
        .join('');

      const recentHtml =
        s.catchLog.length === 0
          ? `<div class="option-desc" style="padding:10px 0;">No catches logged yet — hold the left REEL button or click to cast beneath the Bill Thorpe Walking Bridge.</div>`
          : s.catchLog
              .slice(0, 14)
              .map(
                (c) => `
                <div class="log-row">
                  <div>
                    <strong>${c.speciesName}</strong>
                    <span style="color:var(--parchment-muted);font-size:11px;margin-left:6px;">${c.spotName} · ${c.lureName}</span>
                  </div>
                  <span style="font-family:var(--font-mono);color:var(--teal);">${c.weightLb.toFixed(1)} lb · ${c.lengthIn.toFixed(1)}"</span>
                </div>
              `
              )
              .join('');

      return `
        <div class="drawer-backdrop hud-interactive" id="drawer-backdrop">
          <div class="drawer-modal">
            <div class="drawer-header">
              <div class="drawer-title">Captain Angus’s Livewell & Log</div>
              <button class="drawer-close" id="btn-close-drawer">Close<span class="key-hint"> · Esc</span></button>
            </div>
            <div class="drawer-body">
              <div class="captain-profile-banner">
                <img src="./textures/angus_caricature.png" alt="Captain Angus" class="captain-profile-img" />
                <div>
                  <div class="captain-profile-name">Captain Angus</div>
                  <div class="captain-profile-stats">Total Logged: ${s.catchLog.length} · Triple Crown: ${s.tripleCrownCaught.length} / 3 · Lowe 165 Stinger</div>
                </div>
              </div>
              <div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:var(--brass-bright);">Personal Bests</div>
              <div class="drawer-body drawer-grid-2" style="padding:0;">${pbHtml}</div>
              <div style="font-family:var(--font-mono);font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:var(--brass-bright);margin-top:8px;">Recent Catches</div>
              ${recentHtml}
            </div>
          </div>
        </div>
      `;
    }

    return `
      <div class="drawer-backdrop hud-interactive" id="drawer-backdrop">
        <div class="drawer-modal" style="width:min(520px,100%);">
          <div class="drawer-header">
            <div class="drawer-title">Controls & Sound</div>
            <button class="drawer-close" id="btn-close-drawer">Close<span class="key-hint"> · Esc</span></button>
          </div>
          <div class="drawer-body controls-list">
            <label class="control-row volume-row"><span>Effects Volume</span><input type="range" min="0" max="100" value="${Math.round(s.effectsVolume * 100)}" data-volume="effects" /></label>
            <label class="control-row volume-row"><span>River & Wildlife Volume</span><input type="range" min="0" max="100" value="${Math.round(s.ambienceVolume * 100)}" data-volume="ambience" /></label>
            <div class="control-row"><span>Cast / Set Hook / Reel</span><span class="kbd">Left Reel Btn / Click / W</span></div>
            <div class="control-row"><span>Angle Rod / Counter-Pull / Lift</span><span class="kbd">Right Thumb Stick</span></div>
            <div class="control-row"><span>Twitch / Slash / Hop Lure</span><span class="kbd">Jig Btn / Right-Click / Space</span></div>
            <div class="control-row"><span>Ask Skipper Josh for a Tip</span><span class="kbd">Skipper Btn / G</span></div>
            <div class="control-row"><span>Retrieve Speed / Star Drag</span><span class="kbd">Star-Drag Slider / − + / A D / Q E / Scroll</span></div>
            <div class="control-row"><span>Surface / Underwater Camera</span><span class="kbd">V</span></div>
            <div class="control-row"><span>Arcade / Realistic Fight Mode</span><span class="kbd">F</span></div>
            <div class="control-row"><span>Quick-Select Lures</span><span class="kbd">1 – 7</span></div>
            <div class="control-row"><span>Tackle / River Spots / Log</span><span class="kbd">T / M / L</span></div>
          </div>
        </div>
      </div>
    `;
  }

  private renderTrophyModal(s: HUDState): string {
    const c = s.currentCatch!;
    const d = s.afterActionDebrief;
    const debriefHtml = d
      ? `<div class="debrief-strip">
           <img src="${SKIPPER_ART_SRC[d.art]}" alt="Skipper Josh" class="debrief-strip-img" />
           <div class="debrief-strip-content">
             <div class="debrief-strip-tag">SKIPPER’S DEBRIEF</div>
             <ul class="debrief-strip-tips">${d.tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')}</ul>
           </div>
           ${d.action ? `<button type="button" class="skipper-action-btn debrief-strip-action" data-debrief-action="${d.action.kind}" ${d.action.value ? `data-debrief-value="${escapeHtml(d.action.value)}"` : ''}>${escapeHtml(d.action.label)}</button>` : ''}
         </div>`
      : '';
    return `
      <div class="trophy-showcase-dock">
        <div class="trophy-spin-hint">⇄ Drag Fish to Inspect 360°</div>
        <div class="maritime-panel trophy-plaque hud-interactive">
          <div class="trophy-plaque-head">
            <img src="./textures/angus_caricature.png" alt="Capt. Angus" class="trophy-portrait-mini" />
            <div class="trophy-title-col">
              <div class="trophy-eyebrow">${s.newTripleCrownComplete ? 'WOLASTOQ TRIPLE CROWN COMPLETE!' : 'Landed Boat-Side!'}</div>
              <div class="trophy-species">${c.speciesName}</div>
              <div class="trophy-submeta">${c.spotName} · ${c.lureName}</div>
            </div>
            <div class="trophy-badges">
              ${c.isPB ? '<span class="trophy-badge">Personal Best</span>' : ''}
              ${c.tripleCrown ? '<span class="trophy-badge">★ Triple Crown</span>' : ''}
            </div>
          </div>
          ${debriefHtml}
          <div class="trophy-plaque-foot">
            <div class="trophy-stats">
              <div class="trophy-stat">
                <div class="ribbon-label">Weight</div>
                <div class="trophy-stat-num">${c.weightLb.toFixed(1)} lb</div>
              </div>
              <div class="trophy-stat">
                <div class="ribbon-label">Length</div>
                <div class="trophy-stat-num">${c.lengthIn.toFixed(1)}"</div>
              </div>
            </div>
            <div class="trophy-actions">
              <button id="btn-release" class="btn-secondary">Release</button>
              <button id="btn-keep" class="btn-launch">Log &amp; Keep</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private drawSonar(s: HUDState): void {
    const canvas = this.sonarCanvas;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const maxDistM = 40;
    const maxDepthM = Math.max(8, SPOTS[s.spotId].maxDepthM + 1.4);

    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#071b2d');
    bg.addColorStop(1, '#040d17');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(236, 196, 110, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 1; i <= 3; i++) {
      const gy = (i / 4) * h;
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    if (s.sonarBottomSamples.length > 1) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      s.sonarBottomSamples.forEach((depthM, idx) => {
        const px = (idx / (s.sonarBottomSamples.length - 1)) * w;
        const py = Math.min(h - 3, (depthM / maxDepthM) * h);
        ctx.lineTo(px, py);
      });
      ctx.lineTo(w, h);
      ctx.closePath();
      const bedGrad = ctx.createLinearGradient(0, h * 0.45, 0, h);
      bedGrad.addColorStop(0, '#c8943a');
      bedGrad.addColorStop(0.32, '#6e421d');
      bedGrad.addColorStop(1, '#241409');
      ctx.fillStyle = bedGrad;
      ctx.fill();
    }

    for (const echo of s.sonarEchoes) {
      const ex = (Math.min(maxDistM, echo.distanceM) / maxDistM) * (w - 12) + 8;
      const ey = Math.min(h - 6, (echo.depthM / maxDepthM) * h);
      const r = 3 + echo.size * 4;
      ctx.strokeStyle =
        echo.state === 'follow' || echo.state === 'strike'
          ? '#ff5a5f'
          : echo.speciesId === 'muskie' || echo.speciesId === 'sturgeon' || echo.speciesId === 'striped-bass'
            ? '#ecc46e'
            : '#57c7bb';
      ctx.lineWidth = echo.state === 'follow' ? 2.6 : 1.8;
      ctx.beginPath();
      ctx.arc(ex, ey + 2, r, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }

    if (s.sonarLureDistM !== null && s.sonarLureDepthM !== null) {
      const lx = (Math.min(maxDistM, s.sonarLureDistM) / maxDistM) * (w - 12) + 8;
      const ly = Math.min(h - 5, (s.sonarLureDepthM / maxDepthM) * h);
      ctx.fillStyle = '#f5ebd4';
      ctx.beginPath();
      ctx.arc(lx, ly, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#dc2f2f';
    ctx.fillRect(2, 2, 13, 3.5);
  }

  private openRenderDiagModal(): void {
    if (!this.diagModalEl) {
      const modal = document.createElement('div');
      modal.id = 'render-diag-modal';
      modal.className = 'render-diag-modal';
      modal.innerHTML = `
        <div class="render-diag-card" role="dialog" aria-modal="true" aria-label="Render Diagnostics">
          <div class="render-diag-header">
            <div class="render-diag-title">Render Diagnostics</div>
            <button type="button" id="btn-diag-close" class="render-diag-btn" style="flex:0 0 auto;padding:4px 10px;">Close</button>
          </div>
          <pre id="render-diag-pre" class="render-diag-pre"></pre>
          <div class="render-diag-actions">
            <button type="button" id="btn-diag-direct-gl" class="render-diag-btn primary">Toggle Direct GL</button>
            <button type="button" id="btn-diag-test-2d" class="render-diag-btn">Test 2D Canvas</button>
            <button type="button" id="btn-diag-refresh" class="render-diag-btn">Refresh</button>
          </div>
        </div>
      `;
      modal.addEventListener('click', (ev) => {
        const t = ev.target as HTMLElement | null;
        if (!t) return;
        if (t === modal || t.closest('#btn-diag-close')) {
          this.closeRenderDiagModal();
        } else if (t.closest('#btn-diag-refresh')) {
          this.refreshRenderDiagModal();
        } else if (t.closest('#btn-diag-direct-gl')) {
          this.callbacks.onToggleDirectGl();
          this.refreshRenderDiagModal();
        } else if (t.closest('#btn-diag-test-2d')) {
          this.runCanvas2dTest();
        }
      });
      this.diagModalEl = modal;
    }
    if (!this.diagModalEl.isConnected) {
      document.body.appendChild(this.diagModalEl);
    }
    this.refreshRenderDiagModal();
  }

  private closeRenderDiagModal(): void {
    this.diagModalEl?.remove();
  }

  private refreshRenderDiagModal(): void {
    if (!this.diagModalEl) return;
    const pre = this.diagModalEl.querySelector<HTMLElement>('#render-diag-pre');
    if (!pre) return;
    const d = this.callbacks.onGetRenderDiag();
    pre.textContent = [
      `version:  ${d.version}  mode: ${d.mode}  diag: ${d.diagTag}`,
      `gpu:      ${d.renderer}`,
      `gl:       ${d.glVersion}`,
      `frames:   ${d.frames}  fps: ${d.fps}  q: ${d.qualityLevel}  dpr: ${d.dpr}`,
      `buffer:   ${d.drawingBuffer}  rect: ${d.canvasRect}`,
      `attrs:    ${d.ctxAttrs}`,
      `lost:     ${d.lost}  glErr: ${d.glErr}`,
      `centerPx: [${d.centerPx}]`,
      `topPx:    [${d.topPx}]`,
    ].join('\n');
  }

  private runCanvas2dTest(): void {
    const mount = document.getElementById('canvas-mount');
    if (!mount) return;
    const existing = document.getElementById('diag-2d-test-canvas');
    if (existing) existing.remove();
    if (this.diagTestTimer !== null) {
      window.clearTimeout(this.diagTestTimer);
      this.diagTestTimer = null;
    }

    const canvas = document.createElement('canvas');
    canvas.id = 'diag-2d-test-canvas';
    canvas.style.position = 'fixed';
    canvas.style.inset = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.zIndex = '2';
    canvas.style.pointerEvents = 'none';
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, w, h);
      grad.addColorStop(0, '#148f8b');
      grad.addColorStop(0.5, '#0e4f58');
      grad.addColorStop(1, '#c8943a');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#081217';
      ctx.fillRect(w * 0.1, h * 0.42, w * 0.8, 64);
      ctx.strokeStyle = '#ecc46e';
      ctx.lineWidth = 3;
      ctx.strokeRect(w * 0.1, h * 0.42, w * 0.8, 64);
      ctx.fillStyle = '#f5ebd4';
      ctx.font = 'bold 26px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('2D CANVAS OK', w * 0.5, h * 0.42 + 32);
    }
    mount.appendChild(canvas);
    this.diagTestTimer = window.setTimeout(() => {
      canvas.remove();
      this.diagTestTimer = null;
    }, 3000);
  }

  public dispose(): void {
    this.root.removeEventListener('click', this.handleDelegatedClick);
    this.root.removeEventListener('input', this.handleVolumeInput);
    this.root.removeEventListener('pointerdown', this.handlePointerDown);
    this.root.removeEventListener('pointermove', this.handlePointerMove);
    this.root.removeEventListener('pointerup', this.handlePointerUpOrCancel);
    this.root.removeEventListener('pointercancel', this.handlePointerUpOrCancel);
    window.removeEventListener('keydown', this.handleHotkey);
    if (this.diagTestTimer !== null) {
      window.clearTimeout(this.diagTestTimer);
      this.diagTestTimer = null;
    }
    document.getElementById('diag-2d-test-canvas')?.remove();
    this.diagModalEl?.remove();
    this.diagModalEl = null;
    this.tacklePreview?.dispose();
    this.tacklePreview = null;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
