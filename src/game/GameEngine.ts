import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  ActionCallout,
  AfterActionDebrief,
  CalloutTheme,
  CameraMode,
  CatchRecord,
  FightMode,
  FishFightPhase,
  GamePhase,
  HUDState,
  LureId,
  PersistenceState,
  RenderDiagnostics,
  SkipperAction,
  SkipperArt,
  SpeciesId,
  SpotId,
  WeatherPreset,
} from './types';
import { SPOTS } from './data/spots';
import { LURES } from './data/lures';
import { SPECIES, TRIPLE_CROWN_SPECIES } from './data/species';
import { WEATHER_ECOLOGY } from './data/weather';
import { Environment, getRiverbedHeight } from './world/Environment';
import { LoweBoat } from './world/LoweBoat';
import { LureRenderer } from './world/LureRenderer';
import { ActiveFish, FishSystem } from './world/FishSystem';
import { CameraController } from './camera/CameraController';
import { GradePass } from './render/GradePass';
import { enableWaterOptics } from './world/WaterOptics';
import { SoundEngine } from './audio/SoundEngine';
import { AdvisorContext, SkipperAdvisor } from './SkipperAdvisor';

const STORAGE_KEY = 'angus_angling_save_v1';

interface RenderTargetCaps {
  canHalfFloatRT: boolean;
  composerSamples: number;
}

/**
 * Probes WebGL2 render-target compatibility before allocating post-processing FBOs.
 * Disables MSAA renderbuffers on touch/mobile GPUs (avoiding WEBGL_multisampled_render_to_texture
 * + RGBA16F incomplete framebuffer black screens on Mali/Adreno/iOS drivers).
 */
function probeRenderTargetCapabilities(
  renderer: THREE.WebGLRenderer,
  isMobile: boolean
): RenderTargetCaps {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const hasHalfFloatExt = Boolean(
    gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
  );

  let canHalfFloatRT = false;
  if (hasHalfFloatExt && typeof gl.RGBA16F === 'number' && typeof gl.HALF_FLOAT === 'number') {
    const fbo = gl.createFramebuffer();
    const tex = gl.createTexture();
    const depthRb = gl.createRenderbuffer();
    if (fbo && tex && depthRb) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 16, 16, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, 16, 16);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
      canHalfFloatRT = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.deleteRenderbuffer(depthRb);
      gl.deleteTexture(tex);
      gl.deleteFramebuffer(fbo);
    }
  }

  let composerSamples = 0;
  if (
    !isMobile &&
    !gl.getExtension('WEBGL_multisampled_render_to_texture') &&
    typeof gl.renderbufferStorageMultisample === 'function'
  ) {
    const desired = renderer.getPixelRatio() >= 2 ? 2 : 4;
    const internalFormat = canHalfFloatRT ? gl.RGBA16F : gl.RGBA8;
    const fbo = gl.createFramebuffer();
    const rb = gl.createRenderbuffer();
    if (fbo && rb) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, desired, internalFormat, 16, 16);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
        composerSamples = desired;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindRenderbuffer(gl.RENDERBUFFER, null);
      gl.deleteRenderbuffer(rb);
      gl.deleteFramebuffer(fbo);
    }
  }

  return { canHalfFloatRT, composerSamples };
}

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly onStateUpdate: (state: HUDState) => void;
  private readonly onUnderwaterTransition: (submerged: boolean) => void;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass | null = null;
  private readonly gradePass = new GradePass();
  private useComposer = true;
  private checkedComposerHealth = false;
  private renderFrameCount = 0;
  private blackFrameChecked = false;
  private postSplashChecked = false;
  private renderDiagTag = '';
  private contextLost = false;
  private qualityLevel = 0;
  private frameMsAvg = 16;
  private slowFor = 0;
  private readonly scene: THREE.Scene;
  private readonly cameraCtrl: CameraController;
  private readonly env: Environment;
  private readonly boat: LoweBoat;
  private readonly lureRenderer: LureRenderer;
  private readonly fishSystem: FishSystem;
  private readonly sound = new SoundEngine();
  private readonly skipper = new SkipperAdvisor();

  private readonly aimReticle: THREE.Group;
  private readonly raycaster = new THREE.Raycaster();
  private readonly waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly tmpRendererSize = new THREE.Vector2();

  private rafId = 0;
  private lastFrameMs = 0;
  private elapsedTime = 0;
  private lastHudEmit = 0;
  private lastLowranceUpdate = 0;

  // Core state
  private phase: GamePhase = 'title';
  private cameraMode: CameraMode = 'title';
  private manualSurfacePeek = false;
  private isUnderwater = false;
  private spotId: SpotId = 'walking-bridge';
  private weather: WeatherPreset = 'dawn';
  private lureId: LureId = 'crankbait';
  private fightMode: FightMode = 'realistic';

  // Input & aiming
  private mouseNdc = new THREE.Vector2(0, 0);
  private aimWorld = new THREE.Vector3(0, 0, 22);
  private pointerDownLeft = false;
  private reelButtonHeld = false;
  private rodStickX = 0;
  private rodStickY = 0;
  private rodStickActive = false;
  private keys = new Set<string>();

  // Casting & lure physics
  private castPower = 0;
  private castChargeDir = 1;
  private lurePos = new THREE.Vector3(0.4, 0.8, 3.6);
  private lureVel = new THREE.Vector3();
  private lureHeadingYaw = Math.PI;
  private retrieveSpeed = 0.55;
  private twitchImpulse = 0;
  private underwaterDelayTimer = 0;
  private castOriginDistM = 20;

  // Strike & Fight
  private strikeFish: ActiveFish | null = null;
  private strikeWindowTimer = 0;
  private readonly strikeWindowDuration = 0.95;
  private hookedFish: ActiveFish | null = null;
  private currentFightPhase: FishFightPhase | null = null;
  private tension = 0.3;
  private dragSetting = 0.5;
  private lineStrain = 0;
  private idealDragMin = 0.42;
  private idealDragMax = 0.68;
  private dragSlipping = false;
  private dragPrompt: HUDState['dragPrompt'] = 'ok';
  private afterActionDebrief: AfterActionDebrief | null = null;
  private lastDragCalloutAt = -10;
  private wasBreachingLastFrame = false;
  private bowedThisBreach = false;
  private resizeObserver: ResizeObserver | null = null;
  private lineWarning: HUDState['lineWarning'] = 'none';
  private rodAngleQuality: HUDState['rodAngleQuality'] = 'neutral';
  private counterHoldSec = 0;
  private goodCadenceHoldSec = 0;

  // Presentation cadence & strike pacing
  private reelDuty = 0;
  private pauseTimer = 0;
  private recentTwitchEnergy = 0;
  private wasReelingLastFrame = false;
  private presentationScore = 0;
  private presentationTrigger = 0;
  private strikeCooldown = 0;
  private rockHitCooldown = 0;

  // Follow telemetry
  private followingCount = 0;
  private followingSpecies: string | null = null;
  private curiousCount = 0;

  // Cinematic slow-motion & camera tracking velocity
  private timeScale = 1.0;
  private slowMoTarget = 1.0;
  private slowMoTimer = 0;
  private prevLurePos = new THREE.Vector3(0.4, 0.8, 3.6);
  private lureFrameVel = new THREE.Vector3();
  private actionVignetteEl: HTMLElement | null = null;

  // Catch, persistence, callouts & toast
  private catchLog: CatchRecord[] = [];
  private personalBests: Partial<Record<SpeciesId, number>> = {};
  private tripleCrownCaught: SpeciesId[] = [];
  private currentCatch: CatchRecord | null = null;
  private newTripleCrownComplete = false;
  private trophyYaw = Math.PI * 0.5;
  private trophyDragging = false;
  private trophyLastDragX = 0;
  private trophyDripTimer = 0;
  private toastMessage: string | null = null;
  private toastTimer = 0;
  private actionCallout: ActionCallout | null = null;
  private calloutTimer = 0;
  private calloutSeq = 0;
  private realClockSec = 0;
  private lastSkillCalloutAt = -10;
  private lastCadenceCalloutAt = -20;

  constructor(
    container: HTMLElement,
    onStateUpdate: (state: HUDState) => void,
    onUnderwaterTransition: (submerged: boolean) => void
  ) {
    this.container = container;
    this.onStateUpdate = onStateUpdate;
    this.onUnderwaterTransition = onUnderwaterTransition;
    this.actionVignetteEl = document.getElementById('action-vignette');

    this.loadSave();

    const isMobile =
      window.matchMedia('(any-pointer: coarse)').matches ||
      navigator.maxTouchPoints > 0 ||
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    this.qualityLevel = isMobile ? 1 : 0;
    const cap = [2, 1.5, 1.2, 1][this.qualityLevel];
    const scale = [1, 0.92, 0.82, 0.72][this.qualityLevel];
    const initDpr = Math.min(window.devicePixelRatio || 1, cap) * scale;
    const initW = Math.max(1, container.clientWidth || window.innerWidth);
    const initH = Math.max(1, container.clientHeight || window.innerHeight);

    // Renderer configured for realistic PBR, crisp shadows, and filmic tone mapping
    // Disable default-backbuffer MSAA on mobile to work around Android Chrome ANGLE-Vulkan MSAA swapchain invisibility
    this.renderer = new THREE.WebGLRenderer({
      antialias: !isMobile,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(initDpr);
    this.renderer.setSize(initW, initH, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    const caps = probeRenderTargetCapabilities(this.renderer, isMobile);
    this.renderer.resetState();
    const rtType = caps.canHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType;

    this.scene = new THREE.Scene();
    this.cameraCtrl = new CameraController(initW / initH);

    // Subtle AAA post-processing bloom for sun glitter on river, metallic Lowe clearcoat, and spinner flash
    const composerRT = new THREE.WebGLRenderTarget(initW, initH, { type: rtType });
    this.composer = new EffectComposer(this.renderer, composerRT);
    this.composer.setPixelRatio(initDpr);
    this.composer.addPass(new RenderPass(this.scene, this.cameraCtrl.camera));
    if (caps.canHalfFloatRT) {
      this.bloomPass = new UnrealBloomPass(new THREE.Vector2(initW, initH), 0.3, 0.55, 0.92);
      this.composer.addPass(this.bloomPass);
    }
    this.composer.addPass(new OutputPass());
    this.gradePass.setShaftsEnabled(true);
    this.composer.addPass(this.gradePass);
    // Only apply MSAA to the scene buffer when the GPU supports it cleanly
    if (caps.composerSamples > 0) {
      this.composer.renderTarget2.samples = caps.composerSamples;
    }

    this.env = new Environment(this.scene, this.renderer, {
      initialSpot: this.spotId,
      initialWeather: this.weather,
      rtType,
      shadowMapSize: isMobile ? 1024 : 2048,
    });
    this.env.reflectionQuality = [
      { every: 1, scale: 0.5 },
      { every: 1, scale: 0.4 },
      { every: 2, scale: 0.35 },
      { every: 3, scale: 0.3 },
    ][this.qualityLevel];
    this.gradePass.setLook(this.weather);

    this.boat = new LoweBoat();
    this.scene.add(this.boat.group);
    enableWaterOptics(this.boat.group);

    this.lureRenderer = new LureRenderer(this.scene);
    this.lureRenderer.setLure(this.lureId);
    this.lureRenderer.setVisible(false);

    this.fishSystem = new FishSystem(this.scene, SPOTS[this.spotId]);

    this.aimReticle = this.buildAimReticle();
    this.aimReticle.visible = false;
    this.scene.add(this.aimReticle);

    this.bindEvents();
    this.emitHud();
    this.lastFrameMs = performance.now();
    this.loop(this.lastFrameMs);
  }

  private buildAimReticle(): THREE.Group {
    const g = new THREE.Group();
    const shadow = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.86, 36),
      new THREE.MeshBasicMaterial({
        color: '#09141a',
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 6;
    g.add(shadow);

    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffca4b',
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const outer = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.79, 36), ringMat);
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = 0.01;
    outer.renderOrder = 7;
    g.add(outer);

    const inner = new THREE.Mesh(
      new THREE.RingGeometry(0.12, 0.21, 24),
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.y = 0.012;
    inner.renderOrder = 7;
    g.add(inner);

    g.position.set(0, 0.12, 22);
    return g;
  }

  private loadSave(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw) as Partial<PersistenceState>;
      if (Array.isArray(data.catchLog)) this.catchLog = data.catchLog.slice(0, 80);
      if (data.personalBests) this.personalBests = data.personalBests;
      if (Array.isArray(data.tripleCrownCaught)) {
        this.tripleCrownCaught = data.tripleCrownCaught;
      }
      if (data.lastSpotId && SPOTS[data.lastSpotId]) this.spotId = data.lastSpotId;
      if (data.lastLureId && LURES[data.lastLureId]) this.lureId = data.lastLureId;
      if (
        data.lastWeather === 'dawn' ||
        data.lastWeather === 'noon' ||
        data.lastWeather === 'sunset' ||
        data.lastWeather === 'mist'
      ) {
        this.weather = data.lastWeather;
      }
      if (data.fightMode === 'arcade' || data.fightMode === 'realistic') {
        this.fightMode = data.fightMode;
      }
    } catch {
      // Ignore corrupt storage
    }
  }

  private persistSave(): void {
    try {
      const payload: PersistenceState = {
        catchLog: this.catchLog,
        personalBests: this.personalBests,
        tripleCrownCaught: this.tripleCrownCaught,
        lastSpotId: this.spotId,
        lastLureId: this.lureId,
        lastWeather: this.weather,
        fightMode: this.fightMode,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }

  private showToast(msg: string, duration = 4.5): void {
    this.toastMessage = msg;
    this.toastTimer = duration;
    this.emitHud();
  }

  private pushCallout(
    text: string,
    theme: CalloutTheme,
    subtext?: string,
    art?: SkipperArt,
    duration = 2.2
  ): void {
    if (this.phase === 'landed' || this.phase === 'title') return;
    this.actionCallout = {
      id: ++this.calloutSeq,
      text,
      subtext,
      theme,
      art,
    };
    this.calloutTimer = duration;
    this.emitHud();
  }

  private buildAdvisorContext(): AdvisorContext {
    const isReeling =
      (this.pointerDownLeft || this.reelButtonHeld || this.keys.has('KeyW')) &&
      (this.phase === 'retrieving' || this.phase === 'fighting');
    const fishRunDir: -1 | 0 | 1 = this.hookedFish
      ? this.hookedFish.runDir > 0
        ? 1
        : -1
      : 0;
    return {
      phase: this.phase,
      spotId: this.spotId,
      weather: this.weather,
      lureId: this.lureId,
      retrieveSpeed: this.retrieveSpeed,
      presentationScore: this.presentationScore,
      isReeling,
      tension: this.tension,
      fishBreaching: this.hookedFish ? this.hookedFish.breaching : false,
      fishFightPhase: this.currentFightPhase,
      fishRunDir,
      rodLift: this.rodStickActive ? this.rodStickY : 0,
      isCounterAngle: this.rodAngleQuality === 'counter',
      tripleCrownCaught: this.tripleCrownCaught,
    };
  }

  // Public UI actions
  public launchBoat(): void {
    this.sound.setScene(this.spotId, this.weather);
    this.sound.unlock();
    this.phase = 'ready';
    this.cameraMode = 'boat';
    this.manualSurfacePeek = false;
    this.aimReticle.visible = true;
    this.skipper.onBoatLaunched(this.buildAdvisorContext());
    this.emitHud();
  }

  public askSkipper(): void {
    this.sound.unlock();
    if (this.phase === 'title') return;
    this.skipper.requestManualTip(this.buildAdvisorContext());
    this.emitHud();
  }

  public dismissSkipperTip(): void {
    this.skipper.dismissTip();
    this.emitHud();
  }

  public executeSkipperAction(action: SkipperAction): void {
    this.sound.unlock();
    if (action.kind === 'lure' && action.value && LURES[action.value as LureId]) {
      const nextLure = action.value as LureId;
      this.lureId = nextLure;
      this.lureRenderer.setLure(nextLure);
      this.persistSave();
      this.skipper.onLureHandoffAccepted(nextLure);
      this.pushCallout(
        'LURE HANDOFF!',
        'handoff',
        LURES[nextLure].name,
        'handoff',
        3.0
      );
      this.emitHud();
    } else if (action.kind === 'weather' && action.value) {
      this.skipper.dismissTip();
      this.setWeather(action.value as WeatherPreset);
    } else if (action.kind === 'spot' && action.value && SPOTS[action.value as SpotId]) {
      this.skipper.dismissTip();
      this.setSpot(action.value as SpotId);
    }
  }

  public setSpot(spotId: SpotId): void {
    if (this.spotId === spotId) return;
    this.spotId = spotId;
    this.afterActionDebrief = null;
    this.cancelActiveCast();
    this.env.applySpot(spotId);
    this.sound.setScene(spotId, this.weather);
    this.fishSystem.populateSpot(SPOTS[spotId]);
    this.persistSave();
    this.skipper.onSpotChanged(spotId, this.weather);
    this.showToast(`Anchored at ${SPOTS[spotId].name}`, 4.5);
    this.emitHud();
  }

  public setWeather(weather: WeatherPreset): void {
    this.weather = weather;
    this.env.applyWeather(weather);
    this.sound.setScene(this.spotId, weather);
    this.gradePass.setLook(weather);
    this.persistSave();
    if (this.phase !== 'title') {
      this.skipper.onWeatherChanged(weather);
    }
    this.showToast(WEATHER_ECOLOGY[weather].biteNote, 4.5);
    this.emitHud();
  }

  public cycleWeather(): void {
    const order: WeatherPreset[] = ['dawn', 'noon', 'sunset', 'mist'];
    const next = order[(order.indexOf(this.weather) + 1) % order.length];
    this.setWeather(next);
  }

  public setReelButtonHeld(held: boolean): void {
    this.sound.unlock();
    this.reelButtonHeld = held;
    if (this.phase === 'title' || this.phase === 'landed') return;
    if (held) {
      if (this.phase === 'ready') {
        this.beginCastCharge();
      } else if (this.phase === 'strike') {
        this.setHook();
      } else if (this.phase === 'retrieving' && !this.manualSurfacePeek) {
        this.cameraMode = 'underwater';
      }
    } else if (this.phase === 'charging') {
      this.releaseCast();
    }
  }

  public setRodStick(x: number, y: number, active: boolean): void {
    const mag = Math.hypot(x, y);
    if (mag > 1) {
      x /= mag;
      y /= mag;
    }
    this.rodStickX = THREE.MathUtils.clamp(x, -1, 1);
    this.rodStickY = THREE.MathUtils.clamp(y, -1, 1);
    this.rodStickActive = active;

    // Snapping the right thumb stick upward or hard sideways sets the hook during a strike!
    if (active && this.phase === 'strike' && (this.rodStickY > 0.35 || Math.abs(this.rodStickX) > 0.55)) {
      this.setHook();
    }
  }

  public setLure(lureId: LureId): void {
    this.lureId = lureId;
    this.lureRenderer.setLure(lureId);
    this.persistSave();
    this.sound.playTackle();
    this.showToast(`Rigged ${LURES[lureId].name}`);
    this.emitHud();
  }

  public toggleMute(): void {
    this.sound.unlock();
    this.sound.setMuted(!this.sound.isMuted());
    this.emitHud();
  }

  public setVolume(channel: 'effects' | 'ambience', value: number): void {
    this.sound.unlock();
    this.sound.setVolume(channel, value);
  }

  /** -1 left to 1 right, from where a point sits in the camera's view. */
  private panFor(x: number, z: number): number {
    const cam = this.cameraCtrl.camera;
    const e = cam.matrixWorld.elements;
    const dx = x - cam.position.x;
    const dz = z - cam.position.z;
    return (dx * e[0] + dz * e[2]) / Math.max(3, Math.hypot(dx, dz));
  }

  public setFightMode(mode: FightMode): void {
    if (this.fightMode === mode) return;
    this.fightMode = mode;
    this.persistSave();
    this.showToast(
      mode === 'realistic'
        ? 'Fight Mode: Realistic — species-authentic fights'
        : 'Fight Mode: Arcade — high-flying action',
      3.4
    );
    this.emitHud();
  }

  public toggleFightMode(): void {
    this.setFightMode(this.fightMode === 'realistic' ? 'arcade' : 'realistic');
  }

  public toggleCameraView(): void {
    if (this.phase === 'retrieving' || this.phase === 'strike') {
      this.manualSurfacePeek = !this.manualSurfacePeek;
      this.cameraMode = this.manualSurfacePeek ? 'boat' : 'underwater';
      this.emitHud();
    } else if (this.phase === 'fighting') {
      this.manualSurfacePeek = !this.manualSurfacePeek;
      this.cameraMode = this.manualSurfacePeek ? 'boat' : 'fight';
      this.emitHud();
    }
  }

  public setDragSetting(value: number): void {
    const prev = this.dragSetting;
    const next = THREE.MathUtils.clamp(value, 0.1, 0.95);
    if (Math.abs(next - prev) < 0.002) return;
    this.dragSetting = next;
    this.sound.unlock();
    this.sound.playDragDialClick(this.dragSetting);
    if (this.phase === 'fighting') {
      this.skipper.onDragAdjusted(this.tension > 0.76 && next < prev);
    }
    this.emitHud();
  }

  public dismissDebrief(): void {
    if (!this.afterActionDebrief) return;
    this.afterActionDebrief = null;
    this.emitHud();
  }

  public setRetrieveSpeedDelta(delta: number): void {
    if (this.phase === 'fighting') {
      this.setDragSetting(this.dragSetting + delta);
    } else {
      this.retrieveSpeed = THREE.MathUtils.clamp(this.retrieveSpeed + delta, 0.2, 1.0);
      this.emitHud();
    }
  }

  public resolveCatch(keep: boolean): void {
    if (this.currentCatch) {
      this.currentCatch.kept = keep;
      const entry = this.catchLog.find((c) => c.id === this.currentCatch!.id);
      if (entry) entry.kept = keep;
      this.persistSave();
    }
    if (this.hookedFish) {
      if (!keep) this.sound.playRelease(this.hookedFish.weightLb);
      this.fishSystem.respawnFish(this.hookedFish);
      this.hookedFish = null;
    }
    this.currentCatch = null;
    this.newTripleCrownComplete = false;
    this.afterActionDebrief = null;
    this.phase = 'ready';
    this.cameraMode = 'boat';
    this.manualSurfacePeek = false;
    this.lureRenderer.setVisible(false);
    this.aimReticle.visible = true;
    this.emitHud();
  }

  private resetPresentation(): void {
    this.reelDuty = 0;
    this.pauseTimer = 0;
    this.recentTwitchEnergy = 0;
    this.wasReelingLastFrame = false;
    this.presentationScore = 0;
    this.presentationTrigger = 0;
  }

  private evaluatePresentation(dt: number, isReeling: boolean, bottomY: number): void {
    const spec = LURES[this.lureId];
    const [optMin, optMax] = spec.optimalRetrieveSpeed;

    // Track rolling reel duty, pause duration, and recent twitch/jig energy
    this.reelDuty = THREE.MathUtils.lerp(this.reelDuty, isReeling ? 1 : 0, Math.min(1, dt * 2.1));
    if (isReeling) {
      this.pauseTimer = 0;
    } else {
      this.pauseTimer += dt;
    }
    this.recentTwitchEnergy = Math.max(0, this.recentTwitchEnergy - dt * 0.48);

    // Subtle trigger pulse on a cadence pause shift right after active reeling or twitching
    const pauseTransition = this.wasReelingLastFrame && !isReeling && this.reelDuty > 0.35;
    this.presentationTrigger = Math.max(
      this.twitchImpulse,
      pauseTransition ? 0.55 : Math.max(0, this.presentationTrigger - dt * 1.4)
    );
    this.wasReelingLastFrame = isReeling;

    const nearBottom = this.lurePos.y <= bottomY + 0.75;
    let targetScore = 0.06;

    if (spec.family === 'crankbait') {
      if (isReeling) {
        if (this.retrieveSpeed >= optMin && this.retrieveSpeed <= optMax) {
          targetScore = 0.94;
        } else if (this.retrieveSpeed >= optMin - 0.12 && this.retrieveSpeed <= optMax + 0.12) {
          targetScore = 0.52;
        } else {
          targetScore = 0.32;
        }
      } else if (this.pauseTimer < 0.75 && this.reelDuty > 0.35) {
        targetScore = 0.78;
      } else {
        targetScore = 0.06;
      }
    } else if (spec.family === 'bucktail') {
      if (isReeling) {
        if (this.retrieveSpeed >= optMin && this.retrieveSpeed <= optMax) {
          targetScore = 0.95;
        } else if (this.retrieveSpeed < optMin) {
          targetScore = 0.28;
        } else {
          targetScore = 0.52;
        }
      } else {
        targetScore = 0.05;
      }
    } else if (spec.family === 'jerkbait') {
      if (this.recentTwitchEnergy > 0.25) {
        if (!isReeling && this.pauseTimer >= 0.15 && this.pauseTimer <= 1.9) {
          targetScore = 0.98;
        } else if (this.twitchImpulse > 0.2) {
          targetScore = 0.94;
        } else {
          targetScore = 0.72;
        }
      } else if (isReeling) {
        targetScore = 0.28;
      } else {
        targetScore = 0.06;
      }
    } else if (spec.family === 'swimbait') {
      if (isReeling) {
        if (this.retrieveSpeed >= optMin && this.retrieveSpeed <= optMax) {
          targetScore = 0.93;
        } else if (this.retrieveSpeed > 0.78) {
          targetScore = 0.32;
        } else {
          targetScore = 0.48;
        }
      } else if (this.pauseTimer < 0.65 && this.reelDuty > 0.3) {
        targetScore = 0.6;
      } else {
        targetScore = 0.06;
      }
    } else {
      // bottom-rig: requires staying near riverbed cobble + slow drag or Jig hops
      if (nearBottom) {
        if (this.recentTwitchEnergy > 0.2 || (isReeling && this.retrieveSpeed <= optMax + 0.05)) {
          targetScore = 0.95;
        } else if (this.pauseTimer < 1.3 && this.reelDuty > 0.18) {
          targetScore = 0.74;
        } else if (isReeling) {
          targetScore = 0.34;
        } else {
          targetScore = 0.12;
        }
      } else if (isReeling && this.retrieveSpeed > 0.55) {
        targetScore = 0.08;
      } else {
        targetScore = 0.14;
      }
    }

    this.presentationScore = THREE.MathUtils.lerp(
      this.presentationScore,
      targetScore,
      Math.min(1, dt * (targetScore > this.presentationScore ? 5.5 : 3.2))
    );
  }

  private triggerSlowMo(scale: number, durationRealSec: number, shake = 0): void {
    this.slowMoTarget = THREE.MathUtils.clamp(scale, 0.12, 1.0);
    this.slowMoTimer = Math.max(this.slowMoTimer, durationRealSec);
    if (shake > 0) this.cameraCtrl.addTrauma(shake);
  }

  private resetSlowMo(): void {
    this.slowMoTimer = 0;
    this.slowMoTarget = 1.0;
    this.timeScale = 1.0;
    if (this.actionVignetteEl) {
      this.actionVignetteEl.style.opacity = '0';
    }
  }

  private cancelActiveCast(): void {
    if (this.hookedFish) {
      this.fishSystem.respawnFish(this.hookedFish);
      this.hookedFish = null;
    }
    this.strikeFish = null;
    this.strikeWindowTimer = 0;
    this.strikeCooldown = 0;
    this.resetPresentation();
    this.resetSlowMo();
    this.lureRenderer.setVisible(false);
    this.fishSystem.resetNonFightFish();
    if (this.phase !== 'title') {
      this.phase = 'ready';
      this.cameraMode = 'boat';
      this.manualSurfacePeek = false;
      this.aimReticle.visible = true;
    }
  }

  public triggerTwitch(): void {
    if (this.phase === 'retrieving') {
      this.twitchImpulse = 1.0;
      this.recentTwitchEnergy = 1.0;
      this.sound.playTwitch(this.lureId);
      const spec = LURES[this.lureId];
      if (spec.actionStyle === 'hop') {
        this.lurePos.y = Math.min(-0.8, this.lurePos.y + 0.45);
        this.lureRenderer.triggerSiltPuff();
        this.env.spawnBubbles(this.lurePos, 5, 0.14);
      } else if (spec.actionStyle === 'slash') {
        this.lurePos.x += (Math.random() > 0.5 ? 1 : -1) * 0.36;
        this.env.spawnBubbles(this.lurePos, 4, 0.1);
      } else {
        this.env.spawnBubbles(this.lurePos, 4, 0.1);
      }
      this.boat.impulseSway((Math.random() - 0.5) * 0.2, -0.35);
    } else if (this.phase === 'strike') {
      this.setHook();
    }
  }

  private beginCastCharge(): void {
    this.sound.unlock();
    this.afterActionDebrief = null;
    this.phase = 'charging';
    this.castPower = 0.22;
    this.castChargeDir = 1;
    this.aimReticle.visible = true;
    this.emitHud();
  }

  private releaseCast(): void {
    if (this.phase !== 'charging') return;
    this.phase = 'casting';
    this.cameraMode = 'castFlight';
    this.manualSurfacePeek = false;
    this.aimReticle.visible = false;
    this.strikeCooldown = 0;
    this.goodCadenceHoldSec = 0;
    this.resetPresentation();
    this.skipper.onCastStarted();

    const start = this.boat.getRodTipWorldPosition(new THREE.Vector3());
    this.lurePos.copy(start);
    this.prevLurePos.copy(start);
    this.lureFrameVel.set(0, 0, 0);

    // Target cast point along aimed vector scaled cleanly by cast power
    const aimDir = new THREE.Vector3(this.aimWorld.x, 0, this.aimWorld.z);
    if (aimDir.length() < 1) aimDir.set(0, 0, 1);
    aimDir.normalize();

    const dist = 10 + this.castPower * 28; // 10m..38m cast
    this.castOriginDistM = dist;
    const targetX = THREE.MathUtils.clamp(aimDir.x * dist, -20, 20);
    const targetZ = THREE.MathUtils.clamp(aimDir.z * dist, 9, 40);

    const flightTime = 0.72 + this.castPower * 0.62;
    const gravity = 11.8;
    this.lureVel.set(
      (targetX - start.x) / flightTime,
      (0 - start.y + 0.5 * gravity * flightTime * flightTime) / flightTime,
      (targetZ - start.z) / flightTime
    );

    this.lureRenderer.setVisible(true);
    this.sound.playCast(this.castPower);
    this.boat.impulseSway(0, 0.55);
    this.emitHud();
  }

  private setHook(): void {
    if (!this.strikeFish) return;
    this.hookedFish = this.strikeFish;
    this.strikeFish = null;
    this.strikeWindowTimer = 0;
    this.hookedFish.state = 'fight';
    this.hookedFish.stateTimer = 0;
    this.fishSystem.initFishFight(this.hookedFish, this.fightMode);
    this.currentFightPhase = this.hookedFish.fightPhase;
    this.counterHoldSec = 0;
    this.tension = 0.42;
    this.lineStrain = 0;
    this.dragSetting = 0.5;
    this.dragSlipping = false;
    this.dragPrompt = 'ok';
    this.afterActionDebrief = null;
    this.wasBreachingLastFrame = false;
    this.phase = 'fighting';
    this.cameraMode = 'fight';
    this.manualSurfacePeek = false;
    this.triggerSlowMo(0.18, 0.09, 0.28);
    this.env.spawnBubbles(this.hookedFish.position, 22, 0.65);
    this.boat.impulseSway(0.45, -0.8);
    this.sound.playHookset();
    this.skipper.onFishHooked();
    this.pushCallout('FISH ON!', 'hooked', SPECIES[this.hookedFish.speciesId].name, undefined, 2.2);
    this.emitHud();
  }

  private finishCatch(fish: ActiveFish): void {
    this.resetSlowMo();
    this.currentFightPhase = null;
    const spec = SPECIES[fish.speciesId];
    const prevPB = this.personalBests[fish.speciesId] ?? 0;
    const isPB = fish.weightLb > prevPB;
    if (isPB) this.personalBests[fish.speciesId] = fish.weightLb;

    let unlockedTriple = false;
    if (spec.tripleCrown && !this.tripleCrownCaught.includes(fish.speciesId)) {
      this.tripleCrownCaught.push(fish.speciesId);
      if (this.tripleCrownCaught.length === TRIPLE_CROWN_SPECIES.length) {
        unlockedTriple = true;
      }
    }

    const record: CatchRecord = {
      id: `catch-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      speciesId: fish.speciesId,
      speciesName: spec.name,
      spotId: this.spotId,
      spotName: SPOTS[this.spotId].name,
      lureId: this.lureId,
      lureName: LURES[this.lureId].name,
      weightLb: fish.weightLb,
      lengthIn: fish.lengthIn,
      timestamp: Date.now(),
      kept: false,
      isPB,
      tripleCrown: spec.tripleCrown,
    };

    this.catchLog.unshift(record);
    if (this.catchLog.length > 80) this.catchLog.pop();
    this.persistSave();

    this.currentCatch = record;
    this.newTripleCrownComplete = unlockedTriple;
    this.phase = 'landed';
    this.cameraMode = 'trophy';

    // Stage gleaming fish proud in front of the red Lowe 165 Stinger for 360° showcase inspection
    fish.state = 'landed';
    this.actionCallout = null;
    this.calloutTimer = 0;
    this.toastMessage = null;
    this.toastTimer = 0;
    this.lineWarning = 'none';
    this.rodAngleQuality = 'neutral';
    this.trophyYaw = Math.PI * 0.5;
    this.trophyDragging = false;
    this.trophyDripTimer = 0;
    fish.position.set(0.0, 1.55, 3.2);
    fish.breaching = false;
    fish.mesh.position.copy(fish.position);
    fish.mesh.rotation.set(0, this.trophyYaw, 0.08);
    this.lureRenderer.setVisible(false);
    this.env.setLineWake(0, 0, 0, -1, 0);
    this.env.spawnTrophyDrips(fish.position, 14);

    this.lineStrain = 0;
    this.dragSlipping = false;
    this.dragPrompt = 'ok';
    this.wasBreachingLastFrame = false;
    this.skipper.onCatch(record, this.tripleCrownCaught);
    this.afterActionDebrief = this.skipper.buildAfterActionDebrief({
      outcome: 'caught',
      speciesId: fish.speciesId,
      speciesName: spec.name,
      weightLb: fish.weightLb,
      record,
      tripleCrownCaught: this.tripleCrownCaught,
      ctx: this.buildAdvisorContext(),
    });
    this.sound.playLanded(isPB || spec.tripleCrown || unlockedTriple);
    this.emitHud();
  }

  private breakOrLoseFish(reason: string, showToast = true): void {
    this.resetSlowMo();
    this.currentFightPhase = null;
    this.lineStrain = 0;
    this.dragSlipping = false;
    this.dragPrompt = 'ok';
    this.wasBreachingLastFrame = false;
    if (this.hookedFish) {
      this.hookedFish.state = 'spooked';
      this.hookedFish.stateTimer = 0;
      this.hookedFish = null;
    }
    this.strikeFish = null;
    this.phase = 'ready';
    this.cameraMode = 'boat';
    this.manualSurfacePeek = false;
    this.lureRenderer.setVisible(false);
    this.env.setLineWake(0, 0, 0, -1, 0);
    this.aimReticle.visible = true;
    this.skipper.onLineBreak();
    if (showToast) {
      this.showToast(reason, 2.8);
    }
    this.emitHud();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    dom.addEventListener('pointermove', this.handlePointerMove);
    dom.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    dom.addEventListener('contextmenu', this.handleContextMenu);
    dom.addEventListener('wheel', this.handleWheel, { passive: false });
    dom.addEventListener('webglcontextlost', this.handleContextLost);
    dom.addEventListener('webglcontextrestored', this.handleContextRestored);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('orientationchange', this.handleResize);
    window.visualViewport?.addEventListener('resize', this.handleResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(this.container);
    }
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.renderDiagTag = 'ctx-lost';
    // Ensure context restoration returns in ultra-safe lightweight mode
    this.useComposer = false;
    this.env.disableReflection();
    this.renderer.shadowMap.enabled = false;
    this.emitHud();
  };

  private handleContextRestored = (): void => {
    this.contextLost = false;
    this.checkedComposerHealth = false;
    this.blackFrameChecked = false;
    this.postSplashChecked = false;
    this.renderFrameCount = 0;
    this.renderDiagTag = 'restored';
    this.handleResize();
    this.emitHud();
  };

  private isBackbufferBlack(): boolean {
    const gl = this.renderer.getContext();
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    if (w < 4 || h < 4) {
      this.renderDiagTag = `sz:${w}x${h}`;
      this.handleResize();
      return true;
    }
    const px = new Uint8Array(4);
    const pts: [number, number][] = [
      [0.5, 0.85],
      [0.5, 0.5],
      [0.85, 0.5],
      [0.2, 0.5],
      [0.5, 0.15],
    ];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const [fx, fy] of pts) {
      gl.readPixels(Math.floor(w * fx), Math.floor(h * fy), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (px[3] > 0 && px[0] + px[1] + px[2] > 6) {
        return false;
      }
    }
    return true;
  }

  private runBlackFrameFallback(cam: THREE.PerspectiveCamera): void {
    if (!this.isBackbufferBlack()) return;
    if (this.useComposer && (this.bloomPass?.enabled || this.gradePass.enabled)) {
      if (this.bloomPass) this.bloomPass.enabled = false;
      this.gradePass.enabled = false;
      this.composer.render();
      if (!this.isBackbufferBlack()) {
        this.renderDiagTag = 'lite-post';
      }
    }
    if (!this.renderDiagTag && this.useComposer && this.isBackbufferBlack()) {
      this.useComposer = false;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, cam);
      if (!this.isBackbufferBlack()) {
        this.renderDiagTag = 'direct-gl';
      }
    }
    if (!this.renderDiagTag && this.isBackbufferBlack()) {
      this.env.disableReflection();
      this.renderer.shadowMap.enabled = false;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, cam);
      this.renderDiagTag = 'safe-gl';
    }
    console.warn(`[Angus Angling] Black frame detected; switched to fallback mode: ${this.renderDiagTag}`);
    this.emitHud();
  }

  public getRenderDiagnostics(): RenderDiagnostics {
    const gl = this.renderer.getContext();
    const lost = this.contextLost || gl.isContextLost();
    let rendererStr = 'unknown';
    let glVersion = 'unknown';
    let glErr = 0;
    let centerPx = 'n/a';
    let topPx = 'n/a';
    let ctxAttrsStr = 'n/a';

    if (!lost) {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      rendererStr = String(
        dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      );
      glVersion = String(gl.getParameter(gl.VERSION));
      const attrs = gl.getContextAttributes();
      if (attrs) {
        ctxAttrsStr = `aa:${attrs.antialias} alpha:${attrs.alpha} pwr:${attrs.powerPreference}`;
      }
      // Force one synchronous render so readPixels sees live pixels even with preserveDrawingBuffer: false
      try {
        if (this.useComposer) {
          this.composer.render();
        } else {
          this.renderer.setRenderTarget(null);
          this.renderer.render(this.scene, this.cameraCtrl.camera);
        }
        const w = gl.drawingBufferWidth;
        const h = gl.drawingBufferHeight;
        if (w >= 2 && h >= 2) {
          const px = new Uint8Array(4);
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.readPixels(Math.floor(w * 0.5), Math.floor(h * 0.5), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          centerPx = `${px[0]},${px[1]},${px[2]},${px[3]}`;
          gl.readPixels(Math.floor(w * 0.5), Math.floor(h * 0.85), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          topPx = `${px[0]},${px[1]},${px[2]},${px[3]}`;
        }
        glErr = gl.getError();
      } catch (err) {
        centerPx = `err:${err instanceof Error ? err.message : String(err)}`;
      }
    }

    const rect = this.renderer.domElement.getBoundingClientRect();
    const mode = this.useComposer
      ? this.bloomPass?.enabled || this.gradePass.enabled
        ? 'composer'
        : 'lite-post'
      : 'direct-gl';

    return {
      version: 'r8',
      renderer: rendererStr,
      glVersion,
      frames: this.renderFrameCount,
      fps: this.frameMsAvg > 0 ? Math.round(1000 / this.frameMsAvg) : 0,
      mode,
      qualityLevel: this.qualityLevel,
      dpr: Number(this.renderer.getPixelRatio().toFixed(2)),
      drawingBuffer: `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`,
      canvasRect: `${Math.round(rect.width)}x${Math.round(rect.height)}`,
      ctxAttrs: ctxAttrsStr,
      lost,
      glErr,
      centerPx,
      topPx,
      diagTag: this.renderDiagTag || 'none',
    };
  }

  public toggleDirectGlMode(): boolean {
    this.useComposer = !this.useComposer;
    this.renderDiagTag = this.useComposer ? '' : 'direct-gl';
    this.handleResize();
    if (!this.contextLost && !this.renderer.getContext().isContextLost()) {
      try {
        if (this.useComposer) {
          this.composer.render();
        } else {
          this.renderer.setRenderTarget(null);
          this.renderer.render(this.scene, this.cameraCtrl.camera);
        }
      } catch (err) {
        console.warn('[Angus Angling] Toggle direct GL render failed:', err);
      }
    }
    this.emitHud();
    return !this.useComposer;
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.phase === 'landed' && this.trophyDragging) {
      const dx = e.clientX - this.trophyLastDragX;
      this.trophyLastDragX = e.clientX;
      this.trophyYaw += dx * 0.014;
      return;
    }
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouseNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouseNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.sound.unlock();
    if (this.phase === 'landed' && e.button === 0) {
      this.trophyDragging = true;
      this.trophyLastDragX = e.clientX;
      return;
    }
    if (this.phase === 'title' || this.phase === 'landed') return;

    if (e.button === 2) {
      this.triggerTwitch();
      return;
    }
    if (e.button !== 0) return;
    this.pointerDownLeft = true;

    if (this.phase === 'ready') {
      this.beginCastCharge();
    } else if (this.phase === 'strike') {
      this.setHook();
    } else if (this.phase === 'retrieving' && !this.manualSurfacePeek) {
      this.cameraMode = 'underwater';
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button !== 0) return;
    this.trophyDragging = false;
    this.pointerDownLeft = false;
    if (this.phase === 'charging') {
      this.releaseCast();
    }
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.phase === 'title') return;
    e.preventDefault();
    this.setRetrieveSpeedDelta(e.deltaY < 0 ? 0.08 : -0.08);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat && e.code === 'Space') return;
    this.keys.add(e.code);

    if (this.phase === 'title') {
      if (e.code === 'Enter' || e.code === 'Space') {
        this.launchBoat();
      }
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (this.phase === 'ready') {
        this.beginCastCharge();
      } else if (this.phase === 'retrieving' || this.phase === 'strike') {
        this.triggerTwitch();
      }
    } else if (e.code === 'KeyV') {
      this.toggleCameraView();
    } else if (e.code === 'KeyF') {
      this.toggleFightMode();
    } else if (e.code === 'KeyQ') {
      this.setRetrieveSpeedDelta(-0.08);
    } else if (e.code === 'KeyE') {
      this.setRetrieveSpeedDelta(0.08);
    } else if ((e.code === 'KeyA' || e.code === 'ArrowLeft') && this.phase === 'fighting') {
      this.setDragSetting(this.dragSetting - 0.08);
    } else if ((e.code === 'KeyD' || e.code === 'ArrowRight') && this.phase === 'fighting') {
      this.setDragSetting(this.dragSetting + 0.08);
    } else if (e.code === 'Digit1') {
      this.setLure('crankbait');
    } else if (e.code === 'Digit2') {
      this.setLure('bucktail');
    } else if (e.code === 'Digit3') {
      this.setLure('jerkbait');
    } else if (e.code === 'Digit4') {
      this.setLure('swimbait');
    } else if (e.code === 'Digit5') {
      this.setLure('bottom-rig');
    } else if (e.code === 'Digit6') {
      this.setLure('marabou-jig');
    } else if (e.code === 'Digit7') {
      this.setLure('inline-spinner');
    } else if (e.code === 'KeyR' && this.phase === 'retrieving') {
      this.cancelActiveCast();
      this.showToast('Retrieved line to boat.');
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'Space' && this.phase === 'charging') {
      this.releaseCast();
    }
  };

  /**
   * Steps rendering cost down if the device can't hold a smooth frame rate. It never steps
   * back up, which avoids visible flicker between levels.
   */
  private governQuality(ms: number): void {
    if (this.elapsedTime < 3 || document.hidden) return;
    this.frameMsAvg += (ms - this.frameMsAvg) * 0.05;
    this.slowFor = this.frameMsAvg > 25 ? this.slowFor + ms : 0;
    if (this.slowFor < 1500 || this.qualityLevel >= 3) return;
    this.setQuality(this.qualityLevel + 1);
  }

  private setQuality(level: number): void {
    this.qualityLevel = level;
    this.slowFor = 0;
    this.frameMsAvg = 16;
    const cap = [2, 1.5, 1.2, 1][this.qualityLevel];
    const scale = [1, 0.92, 0.82, 0.72][this.qualityLevel];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap) * scale);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.env.reflectionQuality = [
      { every: 1, scale: 0.5 },
      { every: 1, scale: 0.4 },
      { every: 2, scale: 0.35 },
      { every: 3, scale: 0.3 },
    ][this.qualityLevel];
    if (this.qualityLevel >= 2 && this.composer.renderTarget2.samples !== 0) {
      this.composer.renderTarget2.samples = 0;
      this.composer.renderTarget2.dispose();
    }
    this.handleResize();
  }

  private handleResize = (): void => {
    const rect = this.container.getBoundingClientRect();
    const vv = window.visualViewport;
    const w = Math.max(1, Math.round(rect.width || vv?.width || window.innerWidth));
    const h = Math.max(1, Math.round(rect.height || vv?.height || window.innerHeight));
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloomPass?.resolution.set(w, h);
    this.cameraCtrl.resize(w / h);
  };

  private loop = (nowMs: number): void => {
    this.rafId = requestAnimationFrame(this.loop);
    try {
    const rawDt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    // Cinematic time-scale ramp (bullet-time on strike/breach + brief impact hitstop on hookset)
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
    }
    const targetScale = this.slowMoTimer > 0 ? this.slowMoTarget : 1.0;
    const scaleRate = this.slowMoTimer > 0 ? 18.0 : 4.5;
    this.timeScale = THREE.MathUtils.lerp(
      this.timeScale,
      targetScale,
      1 - Math.exp(-rawDt * scaleRate)
    );
    if (this.slowMoTimer <= 0 && Math.abs(1.0 - this.timeScale) < 0.005) {
      this.timeScale = 1.0;
    }
    if (this.actionVignetteEl) {
      const vig = THREE.MathUtils.clamp((1.0 - this.timeScale) * 1.25, 0, 0.92);
      this.actionVignetteEl.style.opacity = vig > 0.01 ? vig.toFixed(3) : '0';
    }

    const dt = rawDt * this.timeScale;
    this.elapsedTime += dt;
    this.realClockSec += rawDt;
    this.prevLurePos.copy(this.lurePos);

    if (this.actionVignetteEl) {
      const isFighting = this.phase === 'fighting';
      const isBreaching = Boolean(this.hookedFish?.breaching);
      const isHighTension = isFighting && this.tension > 0.78;
      const isStrike = this.phase === 'strike';
      this.actionVignetteEl.classList.toggle('mode-breach', isBreaching);
      this.actionVignetteEl.classList.toggle('mode-tension', isHighTension && !isBreaching);
      this.actionVignetteEl.classList.toggle('mode-strike', isStrike);

      let vig = THREE.MathUtils.clamp((1.0 - this.timeScale) * 1.25, 0, 0.92);
      if (isHighTension && !isBreaching) {
        vig = Math.max(vig, THREE.MathUtils.clamp((this.tension - 0.75) * 2.8, 0, 0.72));
      }
      this.actionVignetteEl.style.opacity = vig > 0.01 ? vig.toFixed(3) : '0';
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= rawDt;
      if (this.toastTimer <= 0) this.toastMessage = null;
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer -= rawDt;
      if (this.calloutTimer <= 0) this.actionCallout = null;
    }

    this.twitchImpulse = Math.max(0, this.twitchImpulse - dt * 2.4);

    // Update boat buoyancy first
    this.boat.update(dt, this.elapsedTime);

    // Update aim reticle raycast onto river surface (or thumb stick aiming when active)
    if (this.phase === 'ready' || this.phase === 'charging') {
      if (this.rodStickActive) {
        const clampedX = THREE.MathUtils.clamp(-this.rodStickX * 18, -22, 22); // +Z bow: -X is screen right
        const clampedZ = THREE.MathUtils.clamp(24 + this.rodStickY * 14, 10, 40);
        this.aimWorld.set(clampedX, 0.06, clampedZ);
        this.aimReticle.position.copy(this.aimWorld);
        const pulse = 1 + Math.sin(this.elapsedTime * 4) * 0.08;
        this.aimReticle.scale.setScalar(pulse);
      } else {
        this.raycaster.setFromCamera(this.mouseNdc, this.cameraCtrl.camera);
        const hit = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.waterPlane, hit)) {
          const clampedZ = THREE.MathUtils.clamp(hit.z, 9, 42);
          const clampedX = THREE.MathUtils.clamp(hit.x, -22, 22);
          this.aimWorld.set(clampedX, 0.06, clampedZ);
          this.aimReticle.position.copy(this.aimWorld);
          const pulse = 1 + Math.sin(this.elapsedTime * 4) * 0.08;
          this.aimReticle.scale.setScalar(pulse);
        }
      }
    }

    const isReeling =
      (this.pointerDownLeft || this.reelButtonHeld || this.keys.has('KeyW')) &&
      (this.phase === 'retrieving' || this.phase === 'fighting');

    const activeSidePull = this.rodStickActive
      ? this.rodStickX
      : this.mouseNdc.x;
    const activeRodLift = this.rodStickActive ? this.rodStickY : 0;

    // Step phase simulation
    if (this.phase === 'charging') {
      this.castPower += this.castChargeDir * dt * 1.15;
      if (this.castPower >= 1) {
        this.castPower = 1;
        this.castChargeDir = -1;
      } else if (this.castPower <= 0.18) {
        this.castPower = 0.18;
        this.castChargeDir = 1;
      }
    } else if (this.phase === 'casting') {
      this.lureVel.y -= 11.8 * dt;
      this.lurePos.addScaledVector(this.lureVel, dt);
      if (this.lurePos.y <= 0.0) {
        this.lurePos.y = -0.35;
        this.env.triggerSplash(this.lurePos.x, this.lurePos.z, 0.26 + LURES[this.lureId].lengthIn * 0.035 + this.castPower * 0.16);
        this.sound.playLureSplash(this.lureId, this.castPower, this.panFor(this.lurePos.x, this.lurePos.z));
        this.phase = 'retrieving';
        this.underwaterDelayTimer = 0.36;
      }
    } else if (this.phase === 'retrieving' || this.phase === 'strike') {
      this.rodAngleQuality = 'neutral';
      // Smoothly transition into the signature UNDERWATER lure-action camera ~0.36s after splashdown
      if (this.underwaterDelayTimer > 0) {
        this.underwaterDelayTimer -= rawDt;
        if (this.underwaterDelayTimer <= 0 && !this.manualSurfacePeek) {
          this.cameraMode = 'underwater';
        }
      }

      const spec = LURES[this.lureId];
      const boatBow = new THREE.Vector3(0, -0.25, 2.4);
      const toBoat = boatBow.clone().sub(this.lurePos);
      const flatDist = Math.hypot(toBoat.x, toBoat.z);
      const dirX = flatDist > 0.01 ? toBoat.x / flatDist : 0;
      const dirZ = flatDist > 0.01 ? toBoat.z / flatDist : -1;
      this.lureHeadingYaw = Math.atan2(dirX, dirZ);

      const bottomY = getRiverbedHeight(this.lurePos.x, this.lurePos.z, this.spotId);
      const maxDepthY = bottomY + 0.24;

      this.strikeCooldown = Math.max(0, this.strikeCooldown - dt);
      if (this.phase === 'retrieving') {
        this.evaluatePresentation(dt, isReeling, bottomY);
        if (this.presentationScore >= 0.85) {
          this.goodCadenceHoldSec += rawDt;
          if (
            this.goodCadenceHoldSec >= 1.2 &&
            this.realClockSec - this.lastCadenceCalloutAt >= 12.0
          ) {
            this.lastCadenceCalloutAt = this.realClockSec;
            const cadenceSub =
              spec.family === 'crankbait'
                ? 'TIGHT WOBBLE'
                : spec.family === 'bucktail'
                  ? 'BLADE FLASHING'
                  : spec.family === 'jerkbait'
                    ? 'TWITCH-PAUSE'
                    : spec.family === 'swimbait'
                      ? 'SLOW-ROLL'
                      : 'COBBLE HOP';
            this.pushCallout('PERFECT CADENCE ★', 'cadence', cadenceSub, undefined, 2.1);
          }
        } else {
          this.goodCadenceHoldSec = Math.max(0, this.goodCadenceHoldSec - rawDt);
        }
      }

      if (isReeling) {
        const pull = 0.9 + this.retrieveSpeed * 2.15;
        this.lurePos.x += dirX * pull * dt;
        this.lurePos.z += dirZ * pull * dt;
        // Dive (crankbait) or steady-track based on lure specs
        const verticalDive = -spec.diveRate * this.retrieveSpeed * 0.75;
        this.lurePos.y += verticalDive * dt;
        if (spec.family === 'bucktail' || spec.family === 'swimbait') {
          this.lurePos.y += 0.28 * this.retrieveSpeed * dt;
        }
        if (spec.family === 'bottom-rig') {
          this.lurePos.y += 0.4 * this.retrieveSpeed * dt;
        }
      } else {
        // Sink / float / suspend naturally + gentle Saint John River current drift
        this.lurePos.y += spec.buoyancy * dt;
        this.lurePos.x += SPOTS[this.spotId].currentSpeed * 0.28 * dt;
      }

      // Clamp to riverbed & minimum underwater depth
      if (this.lurePos.y < maxDepthY) {
        if (spec.actionStyle === 'hop' && isReeling && Math.random() < dt * 2.5) {
          this.lureRenderer.triggerSiltPuff();
        }
        this.lurePos.y = maxDepthY;
      }
      this.lurePos.y = THREE.MathUtils.clamp(
        this.lurePos.y,
        maxDepthY,
        -Math.max(0.45, spec.minDepthM * 0.65)
      );

      // Physical 3D lure-vs-rock collision & deflection response
      this.rockHitCooldown = Math.max(0, this.rockHitCooldown - dt);
      const rockHit = this.env.resolveLureRockCollision(this.lurePos, 0.07);
      if (rockHit.hit) {
        this.lurePos.y = Math.min(this.lurePos.y, -0.35);
        if (this.rockHitCooldown <= 0) {
          this.rockHitCooldown = 0.26;
          this.lurePos.x += rockHit.normal.x * 0.11;
          this.lurePos.y = Math.min(-0.35, this.lurePos.y + Math.max(0.05, rockHit.normal.y * 0.1));
          this.lurePos.z += rockHit.normal.z * 0.08;
          this.twitchImpulse = Math.max(this.twitchImpulse, 0.62);
          this.lureRenderer.triggerSiltPuff();
          this.env.spawnBubbles(this.lurePos, 8, 0.26);
          this.sound.playRockKnock(isReeling ? 0.85 : 0.45);
          this.cameraCtrl.addTrauma(0.055);
          // Classic bass/muskie crankbait rock-deflection reaction strike bonus!
          this.presentationTrigger = Math.min(1, this.presentationTrigger + 0.35);
        }
      }

      // Update camera velocity-lead vector from real frame displacement
      const invDt = 1 / Math.max(0.001, dt);
      this.lureFrameVel.subVectors(this.lurePos, this.prevLurePos).multiplyScalar(invDt);

      if (this.phase === 'strike') {
        this.strikeWindowTimer -= rawDt;
        if (this.strikeWindowTimer <= 0) {
          const missedSpecies = this.strikeFish?.speciesId;
          if (this.strikeFish) {
            this.strikeFish.state = 'spooked';
            this.strikeFish.stateTimer = 0;
            this.strikeFish = null;
          }
          this.strikeCooldown = 3.2;
          this.phase = 'retrieving';
          if (missedSpecies) this.skipper.onMissedStrike(missedSpecies);
          this.showToast('Missed the strike — lift rod or tap Jig right on the hit!');
        }
      }

      // End cast cleanly when reeled right back to the Lowe bow
      if (flatDist < 2.2 && this.phase === 'retrieving') {
        const advisorCtx = this.buildAdvisorContext();
        this.cancelActiveCast();
        const hint = this.skipper.onCastEndedWithoutStrike(advisorCtx);
        this.showToast(hint ?? 'Ready for the next cast.', hint ? 4.2 : 2.8);
      }
    } else if (this.phase === 'fighting' && this.hookedFish) {
      const fish = this.hookedFish;
      const spec = SPECIES[fish.speciesId];
      const staminaPct = Math.max(0, fish.stamina / fish.maxStamina);

      // Right thumb-stick fighting bonuses: counter-pull opposite run, lift/pump, bow on breach
      // fish.runDir > 0 swims toward +X (screen left), so pulling right (activeSidePull > 0) counters it
      const isCounterAngle = this.rodStickActive && activeSidePull * fish.runDir > 0.25;
      const isLifting = this.rodStickActive && activeRodLift > 0.35;
      const isBowingBreach = this.rodStickActive && fish.breaching && activeRodLift < -0.2;

      if (fish.breaching && !this.wasBreachingLastFrame) {
        this.wasBreachingLastFrame = true;
        this.bowedThisBreach = isBowingBreach;
      } else if (fish.breaching && isBowingBreach) {
        this.bowedThisBreach = true;
      } else if (!fish.breaching && this.wasBreachingLastFrame) {
        this.wasBreachingLastFrame = false;
        if (!this.bowedThisBreach) {
          this.skipper.onBreachUnbowed();
        }
        this.bowedThisBreach = false;
      }

      if (isBowingBreach) {
        this.rodAngleQuality = 'bow';
        this.skipper.onBreachBowed();
        if (this.realClockSec - this.lastSkillCalloutAt >= 4.5) {
          this.lastSkillCalloutAt = this.realClockSec;
          this.pushCallout('BOWED TO JUMP!', 'skill', 'HOOK PROTECTED', undefined, 2.0);
        }
      } else if (isCounterAngle) {
        this.rodAngleQuality = 'counter';
        this.counterHoldSec += rawDt;
        if (
          this.counterHoldSec >= 0.6 &&
          this.realClockSec - this.lastSkillCalloutAt >= 4.5
        ) {
          this.lastSkillCalloutAt = this.realClockSec;
          this.pushCallout('PERFECT COUNTER!', 'skill', 'DRAINING STAMINA', undefined, 2.0);
        }
      } else if (isLifting) {
        this.rodAngleQuality = 'lift';
        this.counterHoldSec = 0;
      } else {
        this.rodAngleQuality = 'neutral';
        this.counterHoldSec = 0;
      }

      // Dynamic Star-Drag wrestling: match the drag sweet spot as fish surges ebb and flow!
      const phaseSurge =
        this.currentFightPhase === 'boatside-surge'
          ? 1.34
          : this.currentFightPhase === 'power-run'
            ? 1.22
            : this.currentFightPhase === 'deep-dive'
              ? 1.12
              : this.currentFightPhase === 'station-hold'
                ? 1.08
                : this.currentFightPhase === 'surface-surge'
                  ? 1.05
                  : fish.breaching
                    ? isBowingBreach
                      ? 0.42
                      : 0.96
                    : this.currentFightPhase === 'headshake'
                      ? 0.8
                      : this.currentFightPhase === 'surface-roll'
                        ? 0.66
                        : 0.9;
      const wave = 0.92 + 0.14 * Math.sin(this.elapsedTime * 2.1 + fish.id.length);
      const fishSurge =
        spec.fightPower * (0.36 + staminaPct * 0.64) * phaseSurge * wave * (isCounterAngle ? 0.84 : 1.0);

      const idealCenter = THREE.MathUtils.clamp(
        0.88 - fishSurge * 0.38 + (isCounterAngle ? 0.06 : 0),
        0.18,
        0.84
      );
      this.idealDragMin = Math.max(0.1, idealCenter - 0.13);
      this.idealDragMax = Math.min(0.95, idealCenter + 0.13);

      let targetTension: number;
      if (this.dragSetting <= this.idealDragMax) {
        // Safe drag setting — clutch slips smoothly on hard surges!
        const ratio = this.dragSetting / Math.max(0.18, this.idealDragMax);
        targetTension = THREE.MathUtils.clamp(
          0.24 + ratio * 0.44 + (isReeling ? 0.07 : -0.07),
          0.14,
          0.78
        );
        this.dragSlipping = fishSurge > 0.72 && this.dragSetting <= this.idealDragMax - 0.02;
      } else {
        // Drag too tight for current surge — overload!
        const excess = (this.dragSetting - this.idealDragMax) / 0.28;
        const reelLoad = isReeling ? 0.14 : -0.06;
        targetTension = THREE.MathUtils.clamp(0.74 + excess * 0.28 + reelLoad, 0.45, 1.0);
        this.dragSlipping = false;
      }

      // Drop tension nearly twice as fast when loosening drag for crisp, gratifying relief
      const tensionRate = targetTension < this.tension ? 4.5 : 2.4;
      this.tension = THREE.MathUtils.clamp(
        THREE.MathUtils.lerp(this.tension, targetTension, 1 - Math.exp(-rawDt * tensionRate)),
        0.04,
        1.0
      );

      // Line strain accumulates in the red zone (>84%) over ~2.4s before snapping
      if (this.tension > 0.84) {
        const overload = (this.tension - 0.84) / 0.16;
        this.lineStrain = Math.min(1, this.lineStrain + overload * 0.42 * rawDt);
      } else {
        this.lineStrain = Math.max(0, this.lineStrain - 0.4 * rawDt);
      }

      if (this.tension > 0.78 || this.dragSetting > this.idealDragMax + 0.03) {
        this.dragPrompt = 'loosen';
      } else if (this.dragSetting < this.idealDragMin - 0.04) {
        this.dragPrompt = 'tighten';
      } else {
        this.dragPrompt = 'ok';
      }

      if (this.lineStrain > 0.35 && this.realClockSec - this.lastDragCalloutAt >= 4.0) {
        this.lastDragCalloutAt = this.realClockSec;
        this.pushCallout('LOOSEN DRAG!', 'strike', 'SLIDE DRAG LEFT TO SLIP!', undefined, 1.7);
      }

      // Drain stamina fastest in the Star-Drag sweet spot!
      const realisticStaminaMult =
        this.fightMode === 'realistic'
          ? fish.speciesId === 'pickerel'
            ? 1.32
            : fish.speciesId === 'perch'
              ? 1.45
              : fish.speciesId === 'sturgeon'
                ? 0.78
                : fish.speciesId === 'striped-bass'
                  ? 0.85
                  : fish.speciesId === 'muskie'
                    ? 1.15
                    : 1.0
          : 1.0;
      const dragStaminaMult =
        this.dragPrompt === 'ok'
          ? 1.25
          : this.dragSetting < this.idealDragMin - 0.05
            ? 0.45
            : 0.9;
      const staminaBonus =
        (isCounterAngle ? 1.6 : 1.0) *
        (isLifting ? 1.25 : 1.0) *
        realisticStaminaMult *
        dragStaminaMult;
      if (this.tension > 0.28 && this.tension < 0.88) {
        fish.stamina = Math.max(0, fish.stamina - (8.5 + this.tension * 14) * staminaBonus * dt);
      } else if (this.tension >= 0.88) {
        fish.stamina = Math.max(0, fish.stamina - 18 * staminaBonus * dt);
      }

      // Update warning indicator
      if (this.lineStrain > 0.45 || this.tension > 0.9) this.lineWarning = 'critical';
      else if (this.tension > 0.78) this.lineWarning = 'high';
      else if (this.tension < 0.16) this.lineWarning = 'slack';
      else this.lineWarning = 'none';

      // Attach lure cleanly at hooked fish's mouth/snout tip (avoid center-body clipping)
      const mouthOffset = fish.bodyLen * 0.48;
      this.lurePos.set(
        fish.position.x + Math.sin(fish.headingYaw) * mouthOffset,
        fish.position.y,
        fish.position.z + Math.cos(fish.headingYaw) * mouthOffset
      );

      const distToBow = Math.hypot(fish.position.x, fish.position.z - 2.5);
      if (this.lineStrain >= 1.0) {
        this.sound.playLineSnap();
        this.afterActionDebrief = this.skipper.buildAfterActionDebrief({
          outcome: 'snapped',
          speciesId: fish.speciesId,
          speciesName: spec.name,
          weightLb: fish.weightLb,
          tripleCrownCaught: this.tripleCrownCaught,
          ctx: this.buildAdvisorContext(),
          reason: 'Line snapped under overload',
        });
        this.breakOrLoseFish('Line snapped!', false);
      } else if (distToBow < 3.6 && fish.stamina <= fish.maxStamina * 0.36) {
        this.finishCatch(fish);
      } else if (distToBow < 3.1) {
        this.finishCatch(fish);
      }
    } else {
      this.rodAngleQuality = 'neutral';
      this.lureFrameVel.set(0, 0, 0);
      this.counterHoldSec = 0;
      this.dragSlipping = false;
      this.dragPrompt = 'ok';
      this.lineStrain = Math.max(0, this.lineStrain - rawDt * 0.8);
    }

    // Update all 3D fish AI & animations with live time-of-day/weather ecology
    const aiStats = this.fishSystem.update({
      dt,
      lurePos: this.phase === 'retrieving' || this.phase === 'strike' ? this.lurePos : null,
      lureId: this.lureId,
      lureActive: this.phase === 'retrieving',
      retrieveSpeed: isReeling ? this.retrieveSpeed : 0.05,
      twitchImpulse: this.twitchImpulse,
      presentationScore: this.presentationScore,
      presentationTrigger: this.presentationTrigger,
      canStrike: this.strikeCooldown <= 0,
      weather: this.weather,
      fightMode: this.fightMode,
      hookedFish: this.phase === 'fighting' ? this.hookedFish : null,
      tension: this.tension,
      rodSidePull: activeSidePull,
      rodLift: activeRodLift,
      isReeling,
      dragSetting: this.dragSetting,
      dragSlipping: this.dragSlipping,
      callbacks: {
        onStrike: (fish) => {
          this.strikeFish = fish;
          this.strikeWindowTimer = this.strikeWindowDuration;
          this.phase = 'strike';
          this.triggerSlowMo(0.28, 0.58, 0.14);
          this.env.spawnBubbles(fish.position, 18, 0.5);
          this.sound.playStrike();
          this.pushCallout('STRIKE!', 'strike', 'LIFT ROD OR TAP JIG!', undefined, 1.6);
          this.emitHud();
        },
        onFollowTurnAway: (fish) => {
          this.strikeCooldown = 2.6;
          this.skipper.onFollowTurnAway(fish.speciesId, this.buildAdvisorContext());
          this.showToast(`${SPECIES[fish.speciesId].name} followed — turned away!`, 4.2);
        },
        onBreach: () => {
          if (this.phase !== 'fighting') return;
          this.triggerSlowMo(0.38, 0.65, 0.18);
          this.pushCallout('AIRBORNE BREACH!', 'breach', 'BOW ROD DOWN!', undefined, 2.2);
        },
        onTailWalk: () => {
          if (this.phase !== 'fighting') return;
          this.triggerSlowMo(0.45, 0.45, 0.14);
          this.pushCallout('TAIL-WALKING!', 'breach', 'KEEP BOWED!', undefined, 2.0);
        },
        onFightPhaseChange: (fish, nextPhase) => {
          if (this.phase !== 'fighting') return;
          const prevPhase = this.currentFightPhase;
          this.currentFightPhase = nextPhase;
          if (nextPhase === 'station-hold') {
            if (fish.speciesId === 'sturgeon') {
              this.pushCallout('BOTTOM HOLD!', 'dive', 'LIFT STICK TO BREAK GRIP', undefined, 2.2);
            } else if (fish.speciesId === 'muskie') {
              this.pushCallout('JAW CLAMPED!', 'run', 'HOLD TIGHT — HEAVY WEIGHT!', undefined, 2.0);
            }
          } else if (nextPhase === 'surface-roll') {
            this.sound.playSurfaceRoll(this.panFor(fish.position.x, fish.position.z));
            this.pushCallout('SURFACE ROLL!', 'breach', 'KEEP STEADY TENSION', undefined, 2.1);
          } else if (nextPhase === 'boatside-surge') {
            this.pushCallout('BOATSIDE SURGE!', 'run', 'EASE UP — SECOND WIND!', undefined, 2.1);
          } else if (nextPhase === 'deep-dive') {
            this.pushCallout('DEEP DIVE!', 'dive', 'LIFT STICK TO PUMP', undefined, 2.1);
          } else if (nextPhase === 'power-run' && prevPhase !== null) {
            this.pushCallout(
              'POWER RUN!',
              'run',
              fish.runDir > 0 ? 'PULL STICK RIGHT' : 'PULL STICK LEFT',
              undefined,
              2.1
            );
          }
        },
        onBubbles: (pos, count, spread) => {
          this.env.spawnBubbles(pos, count, spread);
        },
        onSplash: (x, z, amp) => {
          this.env.triggerSplash(x, z, amp);
          if (this.phase === 'fighting') {
            this.sound.playFishSplash(this.hookedFish?.weightLb ?? 4, amp, this.panFor(x, z));
            this.cameraCtrl.addTrauma(0.16);
          }
        },
        onSurfaceChurn: (x, z, intensity) => {
          if (this.phase !== 'fighting') return;
          this.env.triggerSurfaceChurn(x, z, intensity);
          this.sound.playThrash(intensity, this.panFor(x, z));
        },
      },
    });
    this.followingCount = aiStats.followingCount;
    this.followingSpecies = aiStats.followingSpecies;
    this.curiousCount = aiStats.curiousCount;
    this.currentFightPhase = aiStats.hookedFightPhase;

    this.sound.update({
      phase: this.phase,
      lureId: this.lureId,
      isReeling,
      retrieveSpeed: this.retrieveSpeed,
      tension: this.tension,
      lineStrain: this.lineStrain,
      dragSlipping: this.dragSlipping,
      fightPhase: this.currentFightPhase,
    });

    // Living 360° trophy showcase turntable with glistening drips
    if (this.phase === 'landed' && this.hookedFish) {
      if (!this.trophyDragging) {
        this.trophyYaw += rawDt * 0.42;
      }
      const boatY = this.boat.hullGroup.position.y;
      this.hookedFish.position.set(
        0.0,
        1.55 + boatY * 0.55 + Math.sin(this.elapsedTime * 1.4) * 0.035,
        3.2
      );
      this.hookedFish.mesh.position.copy(this.hookedFish.position);
      this.hookedFish.mesh.rotation.set(
        Math.sin(this.elapsedTime * 1.1) * 0.03,
        this.trophyYaw,
        0.08 + Math.cos(this.elapsedTime * 0.9) * 0.025
      );
      this.fishSystem.animateTrophyFish(this.hookedFish, rawDt);
      this.trophyDripTimer += rawDt;
      if (this.trophyDripTimer >= 0.2) {
        this.trophyDripTimer = 0;
        this.env.spawnTrophyDrips(this.hookedFish.position, 2);
      }
    }

    // Tick Skipper Josh live advisor coaching
    if (this.phase !== 'title') {
      this.skipper.update(rawDt, this.buildAdvisorContext());
    }

    // Update graphite rod flexing & spinning reel handle
    const rodBend =
      this.phase === 'fighting'
        ? 0.25 + this.tension * 0.95
        : this.phase === 'strike'
          ? 0.72
          : this.phase === 'retrieving'
            ? (isReeling ? 0.22 + this.retrieveSpeed * 0.16 : 0.08) + this.twitchImpulse * 0.25
            : 0;
    this.boat.setRodState({
      aimYaw: this.rodStickActive ? this.rodStickX * 0.45 : this.mouseNdc.x * 0.55,
      charge: this.phase === 'charging' ? this.castPower : 0,
      bend: rodBend,
      sidePull: activeSidePull * (this.phase === 'fighting' ? 1.0 : 0.35),
      rodLift: this.phase === 'fighting' ? activeRodLift : activeRodLift * 0.3,
      isReeling,
      dt,
    });

    // Update lure mesh & dynamic catenary line
    const rodTip = this.boat.getRodTipWorldPosition(new THREE.Vector3());
    this.lureRenderer.update({
      dt,
      time: this.elapsedTime,
      position: this.lurePos,
      headingYaw: this.lureHeadingYaw,
      retrieveSpeed: isReeling ? this.retrieveSpeed : 0.08,
      twitchImpulse: this.twitchImpulse,
      isSubmerged: this.lurePos.y < -0.05,
      rodTip,
      currentSpeed: SPOTS[this.spotId].currentSpeed,
      lineTightness:
        this.phase === 'fighting'
          ? Math.max(0.6, this.tension)
          : isReeling
            ? 0.92
            : 0.35,
    });

    // Sync fishing-line V-wake state into the GLSL river surface shader
    const wake = this.lureRenderer.lineWakeState;
    if (wake.active && this.phase !== 'landed' && this.phase !== 'title') {
      this.env.setLineWake(wake.x, wake.z, wake.dirX, wake.dirZ, wake.intensity);
    } else {
      this.env.setLineWake(0, 0, 0, -1, 0);
    }

    // Update camera on real-time rawDt so tracking stays razor-sharp even in slow-motion!
    const camAimX = this.rodStickActive ? this.rodStickX : this.mouseNdc.x;
    const camAimY = this.rodStickActive ? -this.rodStickY : this.mouseNdc.y;
    const camResult = this.cameraCtrl.update({
      dt: rawDt,
      time: this.elapsedTime,
      mode: this.cameraMode,
      spotId: this.spotId,
      boatY: this.boat.hullGroup.position.y,
      aimX: camAimX,
      aimY: camAimY,
      lurePos: this.lurePos,
      lureVel: this.lureFrameVel,
      isReeling,
      retrieveSpeed: this.retrieveSpeed,
      nearbyFishPos: aiStats.focusFishPos,
      nearbyFishDist: aiStats.focusFishDist,
      nearbyFishLen: aiStats.focusFishLen,
      isStrike: this.phase === 'strike',
      fishPos: this.hookedFish ? this.hookedFish.position : null,
      fishBodyLen: this.hookedFish ? this.hookedFish.bodyLen : undefined,
      fishStamina: this.hookedFish
        ? this.hookedFish.stamina / Math.max(1, this.hookedFish.maxStamina)
        : 1.0,
      fishBreaching: this.hookedFish ? this.hookedFish.breaching : false,
      fishFightPhase: this.currentFightPhase,
      tension: this.tension,
      onCrossSurface: (submerged) => {
        this.isUnderwater = submerged;
        this.env.setUnderwaterState(submerged, 1);
        this.sound.setUnderwater(submerged);
        this.onUnderwaterTransition(submerged);
      },
    });
    this.isUnderwater = camResult.isUnderwater;

    // Update sky/water/riverbed/particles
    this.env.update(dt, this.cameraCtrl.camera.position);

    // Update bow Lowrance physical screen periodically
    if (nowMs - this.lastLowranceUpdate > 650) {
      this.lastLowranceUpdate = nowMs;
      const boatDepthFt = -getRiverbedHeight(0, 6, this.spotId) * 3.28084;
      this.boat.updateLowranceDisplay(boatDepthFt);
    }

    if (this.contextLost || this.renderer.getContext().isContextLost()) {
      if (!this.contextLost) {
        this.contextLost = true;
        this.renderDiagTag = 'ctx-lost';
        this.emitHud();
      } else if (nowMs - this.lastHudEmit > 50) {
        this.lastHudEmit = nowMs;
        this.emitHud();
      }
      return;
    }

    const cw = this.container.clientWidth;
    const ch = this.container.clientHeight;
    if (cw > 0 && ch > 0) {
      const sz = this.renderer.getSize(this.tmpRendererSize);
      if (Math.abs(sz.x - cw) > 1 || Math.abs(sz.y - ch) > 1) {
        this.handleResize();
      }
    }

    const cam = this.cameraCtrl.camera;
    const sun = this.env.getSun();
    this.env.renderReflection(cam, [this.fishSystem.group, this.aimReticle]);
    this.gradePass.sync(cam, sun.dir, sun.color, this.isUnderwater, this.elapsedTime, rawDt);
    if (this.useComposer) {
      try {
        if (!this.checkedComposerHealth) {
          const gl = this.renderer.getContext();
          while (gl.getError() !== gl.NO_ERROR) {
            // Drain prior errors before checking post-processing pass health
          }
          this.composer.render();
          const err = gl.getError();
          this.checkedComposerHealth = true;
          if (err === gl.INVALID_FRAMEBUFFER_OPERATION || err === gl.OUT_OF_MEMORY) {
            console.warn('[Angus Angling] Post-processing FBO failed (gl error ' + err + '); falling back to direct rendering.');
            this.useComposer = false;
            this.renderer.render(this.scene, cam);
          }
        } else {
          this.composer.render();
        }
      } catch (err) {
        console.warn('[Angus Angling] Post-processing threw an error; falling back to direct rendering.', err);
        this.useComposer = false;
        this.renderer.render(this.scene, cam);
      }
    } else {
      this.renderer.render(this.scene, cam);
    }

    this.renderFrameCount++;
    if (!this.blackFrameChecked && this.renderFrameCount >= 3) {
      this.blackFrameChecked = true;
      this.runBlackFrameFallback(cam);
    } else if (!this.postSplashChecked && this.renderFrameCount >= 120) {
      this.postSplashChecked = true;
      if (!this.renderDiagTag) {
        this.runBlackFrameFallback(cam);
      }
    }

    this.governQuality(rawDt * 1000);

    // Throttle React/DOM HUD emission to ~20 Hz for buttery 60fps 3D rendering
    if (nowMs - this.lastHudEmit > 50) {
      this.lastHudEmit = nowMs;
      this.emitHud();
    }
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 36);
      this.renderDiagTag = `err:${msg}`;
      console.error('[Angus Angling] Render loop error:', err);
      this.emitHud();
    }
  };

  private emitHud(): void {
    const mToFt = 3.28084;
    const aimDistM = Math.hypot(this.aimWorld.x, this.aimWorld.z - 2.0);
    const aimDepthM = Math.max(0.5, -getRiverbedHeight(this.aimWorld.x, this.aimWorld.z, this.spotId));

    const lureDistM = Math.hypot(this.lurePos.x, Math.max(0, this.lurePos.z - 2.0));
    const lureDepthM = Math.max(0, -this.lurePos.y);
    const bottomAtLureM = Math.max(0.5, -getRiverbedHeight(this.lurePos.x, this.lurePos.z, this.spotId));

    const bottomSamples: number[] = [];
    for (let i = 0; i <= 16; i++) {
      const z = 4 + (i / 16) * 38;
      bottomSamples.push(Math.max(0.8, -getRiverbedHeight(0, z, this.spotId)));
    }

    const spec = LURES[this.lureId];
    const [optMin, optMax] = spec.optimalRetrieveSpeed;
    const isReeling =
      (this.pointerDownLeft || this.reelButtonHeld || this.keys.has('KeyW')) &&
      (this.phase === 'retrieving' || this.phase === 'fighting');
    const nearBottom = this.lurePos.y <= -bottomAtLureM + 0.75;

    let actionLabel: string;
    if (this.twitchImpulse > 0.25) {
      actionLabel =
        spec.actionStyle === 'slash'
          ? 'Darting Slash! ★'
          : spec.actionStyle === 'hop'
            ? 'Silt Hop! ★'
            : 'Twitched! ★';
    } else if (this.presentationScore >= 0.65) {
      actionLabel =
        spec.family === 'crankbait'
          ? 'Tight Wobble ★'
          : spec.family === 'bucktail'
            ? 'Blade Flashing ★'
            : spec.family === 'jerkbait'
              ? 'Twitch-Pause ★'
              : spec.family === 'swimbait'
                ? 'Slow-Roll ★'
                : 'Cobble Hop ★';
    } else if (spec.family === 'bottom-rig' && !nearBottom) {
      actionLabel = 'Drop to Bottom';
    } else if (spec.family === 'jerkbait' && this.recentTwitchEnergy <= 0.25) {
      actionLabel = 'Try Jig+Pause';
    } else if (isReeling) {
      if (this.retrieveSpeed > optMax + 0.08) actionLabel = 'Too Fast';
      else if (this.retrieveSpeed < optMin - 0.08) actionLabel = 'Too Slow';
      else actionLabel = 'Retrieving';
    } else {
      actionLabel =
        spec.buoyancy > 0.08
          ? 'Rising Slowly'
          : spec.buoyancy < -0.08
            ? 'Sinking'
            : 'Suspending';
    }

    this.onStateUpdate({
      phase: this.phase,
      cameraMode: this.cameraMode,
      isUnderwater: this.isUnderwater,
      spotId: this.spotId,
      weather: this.weather,
      lureId: this.lureId,
      muted: this.sound.isMuted(),
      effectsVolume: this.sound.getSettings().effects,
      ambienceVolume: this.sound.getSettings().ambience,
      aimDistanceFt: Math.round(aimDistM * mToFt),
      aimDepthFt: Math.round(aimDepthM * mToFt),
      castPower: this.castPower,
      castDistanceFt: Math.round(this.castOriginDistM * mToFt),
      lureDepthFt: Number((lureDepthM * mToFt).toFixed(1)),
      bottomDepthFt: Math.round(bottomAtLureM * mToFt),
      retrieveSpeed: this.retrieveSpeed,
      isReeling,
      lureActionLabel: actionLabel,
      lureDistanceFt: Math.round(lureDistM * mToFt),
      followingCount: this.followingCount,
      followingSpecies: this.followingSpecies,
      curiousCount: this.curiousCount,
      strikeWindowPct:
        this.phase === 'strike'
          ? Math.max(0, this.strikeWindowTimer / this.strikeWindowDuration)
          : 0,
      strikeSpeciesName: this.strikeFish ? SPECIES[this.strikeFish.speciesId].name : null,
      tension: this.tension,
      dragSetting: this.dragSetting,
      fishStamina: this.hookedFish ? this.hookedFish.stamina / this.hookedFish.maxStamina : 0,
      fishDistanceFt: this.hookedFish
        ? Math.round(Math.hypot(this.hookedFish.position.x, Math.max(0, this.hookedFish.position.z - 2.4)) * mToFt)
        : 0,
      fishDepthFt: this.hookedFish
        ? Number(Math.max(0, -this.hookedFish.position.y * mToFt).toFixed(1))
        : 0,
      fishBreaching: this.hookedFish ? this.hookedFish.breaching : false,
      hookedSpeciesName: this.hookedFish ? SPECIES[this.hookedFish.speciesId].name : null,
      hookedEstimatedLb: this.hookedFish ? this.hookedFish.weightLb : 0,
      lineWarning: this.lineWarning,
      rodStickX: this.rodStickX,
      rodStickY: this.rodStickY,
      fishRunDir: this.hookedFish ? (this.hookedFish.runDir > 0 ? 1 : -1) : 0,
      rodAngleQuality: this.rodAngleQuality,
      currentCatch: this.currentCatch,
      newTripleCrownComplete: this.newTripleCrownComplete,
      catchLog: this.catchLog,
      personalBests: this.personalBests,
      tripleCrownCaught: this.tripleCrownCaught,
      sonarEchoes: this.fishSystem.getSonarEchoes(),
      sonarLureDistM:
        this.phase === 'retrieving' || this.phase === 'strike' || this.phase === 'fighting'
          ? lureDistM
          : null,
      sonarLureDepthM:
        this.phase === 'retrieving' || this.phase === 'strike' || this.phase === 'fighting'
          ? lureDepthM
          : null,
      sonarBottomSamples: bottomSamples,
      toastMessage: this.toastMessage,
      fightMode: this.fightMode,
      fishFightPhase: this.currentFightPhase,
      skipperTip: this.skipper.getTip(),
      skipperHasFreshTip: this.skipper.getHasFreshTip(),
      actionCallout: this.actionCallout,
      weatherBiteNote: WEATHER_ECOLOGY[this.weather].biteNote,
      renderDiagTag: this.renderDiagTag,
      lineStrain: this.lineStrain,
      idealDragMin: this.idealDragMin,
      idealDragMax: this.idealDragMax,
      dragSlipping: this.dragSlipping,
      dragPrompt: this.dragPrompt,
      afterActionDebrief: this.afterActionDebrief,
    });
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointermove', this.handlePointerMove);
    dom.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    dom.removeEventListener('contextmenu', this.handleContextMenu);
    dom.removeEventListener('wheel', this.handleWheel);
    dom.removeEventListener('webglcontextlost', this.handleContextLost);
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('orientationchange', this.handleResize);
    window.visualViewport?.removeEventListener('resize', this.handleResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.sound.dispose();
    this.env.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
