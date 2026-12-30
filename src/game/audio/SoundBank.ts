/**
 * Recorded clips in public/audio. `takes` > 1 means files name_1.mp3, name_2.mp3 and so on,
 * and one is picked at random each time.
 */
export interface ClipSpec {
  takes: number;
  /** For loops: exact loop length in seconds, printed by scripts/prepare_audio.py. */
  loop?: number;
}

export const CLIPS = {
  amb_river: { takes: 1, loop: 16 },
  amb_dam: { takes: 1, loop: 16 },
  amb_shallows: { takes: 1, loop: 16 },
  amb_crickets: { takes: 1, loop: 14 },
  amb_town: { takes: 1, loop: 14 },
  amb_wind: { takes: 1, loop: 16 },
  amb_under: { takes: 1, loop: 16 },
  lure_rattle: { takes: 1, loop: 3 },
  lure_blade: { takes: 1, loop: 1.3 },
  lure_tail: { takes: 1, loop: 3 },
  splash_small: { takes: 2 },
  splash_big: { takes: 2 },
  splash_huge: { takes: 2 },
  plop_light: { takes: 1 },
  plop_heavy: { takes: 2 },
  thrash: { takes: 2 },
  surface_roll: { takes: 1 },
  run_under: { takes: 1 },
  headshake: { takes: 2 },
  strike_under: { takes: 2 },
  hookset: { takes: 1 },
  cast: { takes: 2 },
  line_snap: { takes: 1 },
  land_fish: { takes: 1 },
  release: { takes: 1 },
  submerge: { takes: 1 },
  rock_knock: { takes: 1 },
  lure_dart: { takes: 2 },
  sinker_tick: { takes: 2 },
  loon: { takes: 2 },
  osprey: { takes: 2 },
  chickadee: { takes: 1 },
  crow: { takes: 1 },
  cow: { takes: 1 },
  church_bell: { takes: 1 },
  buoy_bell: { takes: 1 },
  geese: { takes: 1 },
  ui_tackle: { takes: 1 },
  sting_catch: { takes: 1 },
  sting_trophy: { takes: 1 },
} as const satisfies Record<string, ClipSpec>;

export type ClipId = keyof typeof CLIPS;

/**
 * Every looping file has this much of its own loop repeated at each end. That keeps the join
 * seamless even in browsers that leave MP3 encoder padding at the start of the clip.
 */
export const LOOP_PAD = 0.12;

/** What the player hears first, so it loads first. */
const FIRST: ClipId[] = ['cast', 'plop_heavy', 'plop_light', 'submerge'];

export class SoundBank {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly requested = new Set<ClipId>();
  private readonly queue: ClipId[] = [];
  private workers = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly onReady: (id: ClipId) => void
  ) {}

  /** Everything except ambience, which is large and loads per location. */
  public loadEffects(): void {
    const ids = (Object.keys(CLIPS) as ClipId[]).filter((id) => !id.startsWith('amb_'));
    this.load([...FIRST, ...ids]);
  }

  /** Queues clips to load in the background. A clip that fails just stays missing. */
  public load(ids: ClipId[]): void {
    for (const id of ids) {
      if (this.requested.has(id)) continue;
      this.requested.add(id);
      this.queue.push(id);
    }
    while (this.workers < 3 && this.queue.length > 0) {
      this.workers++;
      void this.work();
    }
  }

  private async work(): Promise<void> {
    for (let id = this.queue.shift(); id; id = this.queue.shift()) {
      const { takes } = CLIPS[id];
      for (let n = 1; n <= takes; n++) {
        const file = takes > 1 ? `${id}_${n}` : id;
        try {
          const res = await fetch(`./audio/${file}.mp3`);
          if (!res.ok) continue;
          this.buffers.set(`${id}:${n}`, await this.ctx.decodeAudioData(await res.arrayBuffer()));
        } catch {
          // Offline or undecodable: the synthesized fallback plays instead
        }
      }
      if (this.pick(id)) this.onReady(id);
    }
    this.workers--;
  }

  public pick(id: ClipId): AudioBuffer | null {
    const { takes } = CLIPS[id];
    const start = Math.floor(Math.random() * takes);
    for (let i = 0; i < takes; i++) {
      const buf = this.buffers.get(`${id}:${((start + i) % takes) + 1}`);
      if (buf) return buf;
    }
    return null;
  }
}
