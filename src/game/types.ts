export type GamePhase =
  | 'title'
  | 'ready'
  | 'charging'
  | 'casting'
  | 'retrieving'
  | 'strike'
  | 'fighting'
  | 'landed';

export type CameraMode =
  | 'title'
  | 'boat'
  | 'castFlight'
  | 'underwater'
  | 'fight'
  | 'trophy';

export type WeatherPreset = 'dawn' | 'noon' | 'sunset' | 'mist';

export type SpotId =
  | 'walking-bridge'
  | 'nashwaak-confluence'
  | 'mactaquac-tailrace'
  | 'the-green';

export type LureId =
  | 'crankbait'
  | 'bucktail'
  | 'jerkbait'
  | 'swimbait'
  | 'bottom-rig'
  | 'marabou-jig'
  | 'inline-spinner';

export type SpeciesId =
  | 'smallmouth'
  | 'muskie'
  | 'striped-bass'
  | 'sturgeon'
  | 'pickerel'
  | 'perch';

export type FishAIState =
  | 'patrol'
  | 'curious'
  | 'follow'
  | 'strike'
  | 'fight'
  | 'landed'
  | 'spooked';

/** Everything that makes one location look unlike the others. */
export interface SpotScene {
  /** Walking bridge position; null where it is out of sight. yaw PI/2 crosses the river. */
  bridge: { x: number; z: number; yaw: number } | null;
  town: boolean;
  lighthouse: boolean;
  buoys: boolean;
  farm: boolean;
  dam: boolean;
  park: boolean;
  /** Bank height multiplier: below 1 is flood plain, above 1 a steep valley. */
  bankHeight: number;
  ridgeHeight: number;
  /** Gravel islands standing just clear of the water. */
  bars: { x: number; z: number; rx: number; rz: number; top: number }[];
  /** Planting multipliers. */
  spruce: number;
  maple: number;
  birch: number;
  elm: number;
  bush: number;
  reeds: number;
  shoreRock: number;
  leaves: string[];
  /** Light absorbed per metre of water (r, g, b): sets the river's colour with depth. */
  absorb: [number, number, number];
  ripple: number;
  /** 0 = calm, 1 = streaked with fast-water foam. */
  rapids: number;
  boulderScale: number;
  /** 0 = clean cobble, 1 = mostly buried in silt. */
  silt: number;
  bedTint: string;
}

export interface SpotConfig {
  id: SpotId;
  name: string;
  subtitle: string;
  coordinates: string;
  description: string;
  depthRangeFt: [number, number];
  minDepthM: number;
  maxDepthM: number;
  currentSpeed: number; // m/s downstream along +X
  waterTintSurface: string;
  waterTintDeep: string;
  underwaterFogHex: string;
  underwaterFogDensity: number;
  clarity: number; // 0..1 affects underwater visibility distance
  scene: SpotScene;
  cathedralOffsetX: number;
  cathedralOffsetZ: number;
  weedDensity: number;
  boulderDensity: number;
  logCount: number;
  depthSeed: number;
  speciesWeights: Record<SpeciesId, number>;
  structureNote: string;
}

export interface LureSpec {
  id: LureId;
  name: string;
  variant: string;
  hotkey: number;
  /** Overall length in inches; drawn at the same scale as the fish. */
  lengthIn: number;
  /** Size a fish sees as the meal, in inches (a threaded worm is less than the whole rig). */
  biteIn: number;
  /** Retrieve style it is scored like. */
  family: 'crankbait' | 'bucktail' | 'jerkbait' | 'swimbait' | 'bottom-rig';
  shortAction: string;
  description: string;
  targetDepthFt: [number, number];
  minDepthM: number;
  maxDepthM: number;
  buoyancy: number; // positive floats up, negative sinks (m/s)
  diveRate: number; // m/s downward per unit reel speed
  dragResistance: number;
  actionStyle: 'wobble' | 'flash' | 'slash' | 'kick' | 'hop';
  soundSignature: string;
  bestSpecies: SpeciesId[];
  primaryColor: string;
  accentColor: string;
  optimalRetrieveSpeed: [number, number]; // 0..1 normalized
}

export interface SpeciesPalette {
  dorsal: string;
  flank: string;
  belly: string;
  marking: string;
  fin: string;
  eye: string;
  iris: string;
  specular: string;
}

export interface SpeciesSpec {
  id: SpeciesId;
  name: string;
  latinName: string;
  description: string;
  tripleCrown: boolean;
  minLengthIn: number;
  maxLengthIn: number;
  minWeightLb: number;
  maxWeightLb: number;
  depthBandM: [number, number]; // preferred distance below water surface
  preferredLures: Record<LureId, number>; // affinity multiplier 0.2..1.6
  aggression: number; // 0.3..1.0
  speedMs: number;
  fightPower: number; // 0.4..1.5
  staminaBase: number;
  jumpPropensity: number; // 0..1
  headshakeFreq: number;
  palette: SpeciesPalette;
  bodyAspect: {
    lengthScale: number; // base scale factor
    heightRatio: number;
    widthRatio: number;
    snoutRatio: number;
    tailFork: number;
  };
}

export interface CatchRecord {
  id: string;
  speciesId: SpeciesId;
  speciesName: string;
  spotId: SpotId;
  spotName: string;
  lureId: LureId;
  lureName: string;
  weightLb: number;
  lengthIn: number;
  timestamp: number;
  kept: boolean;
  isPB: boolean;
  tripleCrown: boolean;
}

export interface SonarEcho {
  id: string;
  distanceM: number; // distance from boat in front arc
  depthM: number;
  size: number; // 0.3..1.4
  speciesId: SpeciesId;
  state: FishAIState;
}

export interface HUDState {
  phase: GamePhase;
  cameraMode: CameraMode;
  isUnderwater: boolean;
  spotId: SpotId;
  weather: WeatherPreset;
  lureId: LureId;
  muted: boolean;
  effectsVolume: number;
  ambienceVolume: number;
  aimDistanceFt: number;
  aimDepthFt: number;
  castPower: number; // 0..1
  castDistanceFt: number;
  lureDepthFt: number;
  bottomDepthFt: number;
  retrieveSpeed: number; // 0.2..1.0
  isReeling: boolean;
  lureActionLabel: string;
  lureDistanceFt: number;
  followingCount: number;
  followingSpecies: string | null;
  curiousCount: number;
  strikeWindowPct: number; // 0..1
  strikeSpeciesName: string | null;
  // Fight telemetry
  tension: number; // 0..1
  dragSetting: number; // 0.2..1.0
  fishStamina: number; // 0..1
  fishDistanceFt: number;
  fishDepthFt: number;
  fishBreaching: boolean;
  hookedSpeciesName: string | null;
  hookedEstimatedLb: number;
  lineWarning: 'none' | 'slack' | 'high' | 'critical';
  rodStickX: number; // -1..+1
  rodStickY: number; // -1..+1 (+1 = lift high, -1 = bow tip)
  fishRunDir: -1 | 0 | 1;
  rodAngleQuality: 'neutral' | 'counter' | 'lift' | 'bow';
  // Catch & collection
  currentCatch: CatchRecord | null;
  newTripleCrownComplete: boolean;
  catchLog: CatchRecord[];
  personalBests: Partial<Record<SpeciesId, number>>;
  tripleCrownCaught: SpeciesId[];
  sonarEchoes: SonarEcho[];
  sonarLureDistM: number | null;
  sonarLureDepthM: number | null;
  sonarBottomSamples: number[];
  // UI toast
  toastMessage: string | null;
  // Fight phase, mode, Skipper Josh live advisor & kinetic callouts
  fightMode: FightMode;
  fishFightPhase: FishFightPhase | null;
  skipperTip: SkipperTip | null;
  skipperHasFreshTip: boolean;
  actionCallout: ActionCallout | null;
  weatherBiteNote: string;
  renderDiagTag?: string;
  // Star-drag wrestling & after-action debrief
  lineStrain: number; // 0..1 danger buildup before snap
  idealDragMin: number; // 0.1..0.95
  idealDragMax: number; // 0.1..0.95
  dragSlipping: boolean;
  dragPrompt: 'ok' | 'loosen' | 'tighten';
  afterActionDebrief: AfterActionDebrief | null;
}

export interface AfterActionDebrief {
  id: string;
  outcome: 'caught' | 'snapped';
  speciesName: string;
  weightLb: number;
  headline: string;
  tips: string[];
  art: SkipperArt;
  action?: SkipperAction;
}

export interface RenderDiagnostics {
  version: string;
  renderer: string;
  glVersion: string;
  frames: number;
  fps: number;
  mode: string;
  qualityLevel: number;
  dpr: number;
  drawingBuffer: string;
  canvasRect: string;
  ctxAttrs: string;
  lost: boolean;
  glErr: number;
  centerPx: string;
  topPx: string;
  diagTag: string;
}

export type FightMode = 'arcade' | 'realistic';

export type FishFightPhase =
  | 'power-run'
  | 'surface-surge'
  | 'breach'
  | 'deep-dive'
  | 'headshake'
  | 'station-hold'
  | 'surface-roll'
  | 'boatside-surge';

export type SkipperArt = 'portrait' | 'handoff' | 'fight' | 'helm';

export type SkipperTipCategory =
  | 'cast'
  | 'reel'
  | 'lure'
  | 'weather'
  | 'spot'
  | 'fight'
  | 'catch';

export interface SkipperAction {
  label: string;
  kind: 'lure' | 'spot' | 'weather' | 'open-tackle' | 'open-spots';
  value?: string;
}

export interface SkipperTip {
  id: string;
  category: SkipperTipCategory;
  title: string;
  body: string;
  art: SkipperArt;
  action?: SkipperAction;
  urgent?: boolean;
}

export type CalloutTheme =
  | 'strike'
  | 'hooked'
  | 'breach'
  | 'dive'
  | 'run'
  | 'skill'
  | 'handoff'
  | 'cadence';

export interface ActionCallout {
  id: number;
  text: string;
  subtext?: string;
  theme: CalloutTheme;
  art?: SkipperArt;
}

export interface PersistenceState {
  catchLog: CatchRecord[];
  personalBests: Partial<Record<SpeciesId, number>>;
  tripleCrownCaught: SpeciesId[];
  lastSpotId: SpotId;
  lastLureId: LureId;
  lastWeather: WeatherPreset;
  fightMode?: FightMode;
}
