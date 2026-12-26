import {
  CatchRecord,
  FishFightPhase,
  GamePhase,
  LureId,
  SkipperTip,
  SpeciesId,
  SpotId,
  WeatherPreset,
} from './types';
import { LURES } from './data/lures';
import { SPOTS } from './data/spots';
import { SPECIES, TRIPLE_CROWN_SPECIES } from './data/species';
import {
  WEATHER_ECOLOGY,
  getBestLureForContext,
  getBestSpotForWeather,
  getBestWeatherForSpecies,
  getSynergyScore,
} from './data/weather';

export interface AdvisorContext {
  phase: GamePhase;
  spotId: SpotId;
  weather: WeatherPreset;
  lureId: LureId;
  retrieveSpeed: number;
  presentationScore: number;
  isReeling: boolean;
  tension: number;
  fishBreaching: boolean;
  fishFightPhase: FishFightPhase | null;
  fishRunDir: -1 | 0 | 1;
  rodLift: number;
  isCounterAngle: boolean;
  tripleCrownCaught: SpeciesId[];
}

const LURE_SHORT_NAME: Record<LureId, string> = {
  crankbait: 'Crankbait',
  bucktail: 'Bucktail',
  jerkbait: 'Jerkbait',
  swimbait: 'Swimbait',
  'bottom-rig': 'Bottom Rig',
  'marabou-jig': 'Micro Jig',
  'inline-spinner': 'Inline Spinner',
};

const SPOT_SHORT_NAME: Record<SpotId, string> = {
  'walking-bridge': 'Walking Bridge',
  'nashwaak-confluence': 'Nashwaak',
  'mactaquac-tailrace': 'Mactaquac',
  'the-green': 'The Green',
};

const LURE_CADENCE_TIPS: Record<LureId, { title: string; body: string }> = {
  crankbait: {
    title: 'Dial in the Crankbait Wobble',
    body: 'Steady reel at 45–75% speed to dive down to the boulders. Pause for a beat so it floats up — that triggers Bass!',
  },
  bucktail: {
    title: 'Keep the Willow Blade Flashing',
    body: 'Muskies love a firm steady reel (50–85%). Don’t let the blade stall out — steady thump calls them from afar!',
  },
  jerkbait: {
    title: 'Slash, Pause, Let It Suspend',
    body: 'Tap JIG (or right-click) to dart sideways, then PAUSE 1–2 seconds. Stripers and Smallmouth crush it on the dead hang!',
  },
  swimbait: {
    title: 'Slow-Roll the Gaspereau Tail',
    body: 'Keep speed mellow (30–65%) so that paddle tail thumps deep and steady. Burn it too fast and Stripers lose interest.',
  },
  'bottom-rig': {
    title: 'Work the Gravel Cobble',
    body: 'Let the bell sinker hit bottom, then slowly drag or tap JIG to puff silt. That’s pure candy for Shortnose Sturgeon!',
  },
  'marabou-jig': {
    title: 'Let the Feathers Breathe',
    body: 'Tiny twitches, then let it sink on a pause. Perch have small mouths, so this is the one they can actually eat!',
  },
  'inline-spinner': {
    title: 'Keep the Little Blade Ticking',
    body: 'Steady reel at 35–70%, just fast enough to spin. Perch and Pickerel can’t leave it alone!',
  },
};

export class SkipperAdvisor {
  private activeTip: SkipperTip | null = null;
  private tipTimer = 0;
  private cooldownTimer = 0;
  private tipSeq = 0;
  private manualCycle = 0;
  private hasFreshTip = false;
  private lastShownAt = new Map<string, number>();

  // Gameplay telemetry counters
  private totalCasts = 0;
  private castsWithoutStrike = 0;
  private wrongCadenceSec = 0;
  private highTensionSec = 0;
  private slackSec = 0;
  private noCounterSec = 0;
  private deepDiveSec = 0;
  private clockSec = 0;

  public getTip(): SkipperTip | null {
    return this.activeTip;
  }

  public getHasFreshTip(): boolean {
    return this.hasFreshTip;
  }

  public dismissTip(): void {
    this.activeTip = null;
    this.tipTimer = 0;
    this.hasFreshTip = false;
  }

  public resetSession(): void {
    this.activeTip = null;
    this.tipTimer = 0;
    this.cooldownTimer = 0;
    this.hasFreshTip = false;
    this.totalCasts = 0;
    this.castsWithoutStrike = 0;
    this.resetFightCounters();
    this.wrongCadenceSec = 0;
  }

  private resetFightCounters(): void {
    this.highTensionSec = 0;
    this.slackSec = 0;
    this.noCounterSec = 0;
    this.deepDiveSec = 0;
  }

  private canShow(key: string, minIntervalSec: number, urgent = false): boolean {
    if (!urgent && this.cooldownTimer > 0) return false;
    const prev = this.lastShownAt.get(key);
    if (prev !== undefined && this.clockSec - prev < minIntervalSec) return false;
    return true;
  }

  private show(
    key: string,
    tip: Omit<SkipperTip, 'id'>,
    durationSec: number,
    cooldownSec = 5.0
  ): void {
    this.activeTip = { ...tip, id: `skipper-${++this.tipSeq}-${key}` };
    // Choice cards with interactive buttons stay open until the player acts, dismisses, or hooks a fish
    this.tipTimer = tip.action ? -1 : tip.urgent ? Math.max(6.2, durationSec) : Math.max(14.0, durationSec);
    this.cooldownTimer = tip.urgent ? 2.6 : cooldownSec;
    this.hasFreshTip = true;
    this.lastShownAt.set(key, this.clockSec);
  }

  public onBoatLaunched(ctx: AdvisorContext): void {
    this.resetSession();
    const eco = WEATHER_ECOLOGY[ctx.weather];
    this.show(
      'welcome',
      {
        category: 'cast',
        title: `Welcome Aboard, Angus!`,
        body: `${eco.biteNote} Aim with the right stick, then hold REEL to launch a cast toward the piers.`,
        art: 'portrait',
      },
      15.0,
      4.0
    );
  }

  public onCastStarted(): void {
    this.totalCasts++;
    this.wrongCadenceSec = 0;
  }

  public onLureHandoffAccepted(lureId: LureId): void {
    this.castsWithoutStrike = 0;
    this.wrongCadenceSec = 0;
    this.activeTip = null;
    this.hasFreshTip = false;
    this.lastShownAt.set(`handoff-${lureId}`, this.clockSec);
  }

  public onWeatherChanged(weather: WeatherPreset): void {
    const eco = WEATHER_ECOLOGY[weather];
    this.castsWithoutStrike = 0;
    this.show(
      `weather-${weather}`,
      {
        category: 'weather',
        title: `${eco.label} Bite Window`,
        body: `${eco.biteNote} ${eco.shortTip}`,
        art: 'helm',
      },
      14.0,
      2.5
    );
  }

  public onSpotChanged(spotId: SpotId, weather: WeatherPreset): void {
    const spot = SPOTS[spotId];
    const bestLure = getBestLureForContext(spotId, weather);
    this.castsWithoutStrike = 0;
    this.show(
      `spot-${spotId}`,
      {
        category: 'spot',
        title: `${SPOT_SHORT_NAME[spotId]} Briefing`,
        body: `${spot.structureNote}. Try rigging the ${LURES[bestLure].name} here right now.`,
        art: 'handoff',
        action: {
          label: `Take ${LURE_SHORT_NAME[bestLure]}`,
          kind: 'lure',
          value: bestLure,
        },
      },
      14.0,
      2.5
    );
  }

  public onCastEndedWithoutStrike(ctx: AdvisorContext): void {
    this.castsWithoutStrike++;
    if (this.castsWithoutStrike < 2) return;

    const bestLure = getBestLureForContext(ctx.spotId, ctx.weather);
    const curScore = getSynergyScore(ctx.spotId, ctx.weather, ctx.lureId);
    const bestScore = getSynergyScore(ctx.spotId, ctx.weather, bestLure);

    if (bestLure !== ctx.lureId && bestScore > curScore * 1.1 && this.canShow('dry-lure', 32)) {
      this.show(
        'dry-lure',
        {
          category: 'lure',
          title: 'Here — Try This One!',
          body: `Slow bite on the ${LURE_SHORT_NAME[ctx.lureId]}. In ${WEATHER_ECOLOGY[ctx.weather].label} water, toss my ${LURES[bestLure].name}!`,
          art: 'handoff',
          action: {
            label: `Take ${LURE_SHORT_NAME[bestLure]}`,
            kind: 'lure',
            value: bestLure,
          },
        },
        14.0
      );
      return;
    }

    if (ctx.weather === 'noon' && this.canShow('dry-weather', 36)) {
      this.show(
        'dry-weather',
        {
          category: 'weather',
          title: 'Wait Out the High Sun',
          body: 'Midday glare slows predator strikes. Push into Amber Dusk for an explosive shallow feeding window!',
          art: 'helm',
          action: {
            label: 'Switch to Sunset',
            kind: 'weather',
            value: 'sunset',
          },
        },
        14.0
      );
      return;
    }

    if (this.castsWithoutStrike >= 3 && this.canShow('dry-spot', 40)) {
      const bestSpot = getBestSpotForWeather(ctx.weather, ctx.lureId);
      const targetSpot = bestSpot === ctx.spotId ? 'mactaquac-tailrace' : bestSpot;
      this.show(
        'dry-spot',
        {
          category: 'spot',
          title: 'Time to Burn Gas?',
          body: `${SPOTS[targetSpot].name} fits this light and lure even better. ${SPOTS[targetSpot].structureNote}.`,
          art: 'helm',
          action: {
            label: `Move to ${SPOT_SHORT_NAME[targetSpot]}`,
            kind: 'spot',
            value: targetSpot,
          },
        },
        14.0
      );
    }
  }

  public onFollowTurnAway(speciesId: SpeciesId, ctx: AdvisorContext): void {
    const spec = SPECIES[speciesId];
    let bestLure: LureId = ctx.lureId;
    let bestAff = spec.preferredLures[ctx.lureId];
    for (const id of Object.keys(spec.preferredLures) as LureId[]) {
      if (spec.preferredLures[id] > bestAff) {
        bestAff = spec.preferredLures[id];
        bestLure = id;
      }
    }

    if (bestLure !== ctx.lureId && bestAff > spec.preferredLures[ctx.lureId] + 0.12) {
      if (!this.canShow(`turnaway-${speciesId}`, 24)) return;
      this.show(
        `turnaway-${speciesId}`,
        {
          category: 'lure',
          title: `${spec.name} Rejected It!`,
          body: `It trailed close and peeled off. Swap to the ${LURES[bestLure].name} to close the deal on ${spec.name}!`,
          art: 'handoff',
          action: {
            label: `Take ${LURE_SHORT_NAME[bestLure]}`,
            kind: 'lure',
            value: bestLure,
          },
        },
        14.0
      );
    } else if (this.canShow('turnaway-cadence', 22)) {
      const cadence = LURE_CADENCE_TIPS[ctx.lureId];
      this.show(
        'turnaway-cadence',
        {
          category: 'reel',
          title: `Give That ${spec.name} a Trigger!`,
          body: `It followed your bait! ${cadence.body}`,
          art: 'portrait',
        },
        14.0
      );
    }
  }

  public onMissedStrike(speciesId: SpeciesId): void {
    if (!this.canShow('missed-strike', 20)) return;
    this.show(
      'missed-strike',
      {
        category: 'fight',
        title: `Quick Hands on the Hookset!`,
        body: `${SPECIES[speciesId].name} spit the hook! Snap the Rod Stick UP or tap JIG the instant slow-mo hits.`,
        art: 'fight',
        urgent: true,
      },
      8.0
    );
  }

  public onLineBreak(): void {
    this.resetFightCounters();
    this.show(
      'line-break',
      {
        category: 'fight',
        title: 'Heartbreaker — Snapped Off!',
        body: 'Ease off REEL when the ring glows red, or lower drag with (−). Let big river fish tire out on the runs!',
        art: 'fight',
        urgent: true,
      },
      8.0
    );
  }

  public onFishHooked(): void {
    this.castsWithoutStrike = 0;
    this.wrongCadenceSec = 0;
    this.resetFightCounters();
    // Clear casual chatter so the fight screen stays crisp & readable
    if (this.activeTip && !this.activeTip.urgent) {
      this.activeTip = null;
      this.hasFreshTip = false;
    }
  }

  public onCatch(record: CatchRecord, tripleCrownCaught: SpeciesId[]): void {
    this.castsWithoutStrike = 0;
    this.resetFightCounters();

    const remaining = TRIPLE_CROWN_SPECIES.filter((id) => !tripleCrownCaught.includes(id));
    if (remaining.length === 0) {
      this.show(
        'catch-crown',
        {
          category: 'catch',
          title: 'Triple Crown Legend!',
          body: `Unbelievable work, Angus! You swept the Wolastoq Triple Crown — Muskie, Striper & Shortnose Sturgeon!`,
          art: 'fight',
        },
        16.0,
        2.0
      );
      return;
    }

    const nextTarget = remaining[0];
    const targetBestWeather = getBestWeatherForSpecies(nextTarget);
    const targetSpot: SpotId =
      nextTarget === 'striped-bass'
        ? 'mactaquac-tailrace'
        : nextTarget === 'sturgeon'
          ? 'mactaquac-tailrace'
          : 'walking-bridge';
    const targetLure: LureId =
      nextTarget === 'sturgeon'
        ? 'bottom-rig'
        : nextTarget === 'striped-bass'
          ? 'swimbait'
          : 'bucktail';

    this.show(
      `catch-${record.id}`,
      {
        category: 'catch',
        title: `Beauty ${record.speciesName}!`,
        body: `${record.weightLb.toFixed(1)} lb in the net! Next Triple Crown target: ${SPECIES[nextTarget].name} at ${SPOT_SHORT_NAME[targetSpot]} (${WEATHER_ECOLOGY[targetBestWeather].label}).`,
        art: 'handoff',
        action: {
          label: `Rig ${LURE_SHORT_NAME[targetLure]}`,
          kind: 'lure',
          value: targetLure,
        },
      },
      14.0,
      2.0
    );
  }

  public requestManualTip(ctx: AdvisorContext): void {
    const slot = this.manualCycle++ % 4;
    const bestLure = getBestLureForContext(ctx.spotId, ctx.weather);
    const eco = WEATHER_ECOLOGY[ctx.weather];

    if (slot === 0) {
      if (bestLure !== ctx.lureId) {
        this.show(
          'manual-lure',
          {
            category: 'lure',
            title: 'Skipper’s Hot-Hand Lure',
            body: `Right now at ${SPOT_SHORT_NAME[ctx.spotId]} during ${eco.label}, my confidence bait is the ${LURES[bestLure].name}.`,
            art: 'handoff',
            action: {
              label: `Take ${LURE_SHORT_NAME[bestLure]}`,
              kind: 'lure',
              value: bestLure,
            },
          },
          14.0,
          1.5
        );
      } else {
        const cad = LURE_CADENCE_TIPS[ctx.lureId];
        this.show(
          'manual-reel',
          {
            category: 'reel',
            title: cad.title,
            body: cad.body,
            art: 'portrait',
          },
          14.0,
          1.5
        );
      }
      return;
    }

    if (slot === 1) {
      const nextWeather: WeatherPreset =
        ctx.weather === 'noon' ? 'sunset' : ctx.weather === 'dawn' ? 'sunset' : 'dawn';
      this.show(
        'manual-weather',
        {
          category: 'weather',
          title: `Reading the Light: ${eco.label}`,
          body: `${eco.biteNote} Want prime surface feeding? Try ${WEATHER_ECOLOGY[nextWeather].label}!`,
          art: 'helm',
          action: {
            label: `Switch to ${nextWeather.charAt(0).toUpperCase() + nextWeather.slice(1)}`,
            kind: 'weather',
            value: nextWeather,
          },
        },
        14.0,
        1.5
      );
      return;
    }

    if (slot === 2) {
      const cad = LURE_CADENCE_TIPS[ctx.lureId];
      this.show(
        'manual-cadence',
        {
          category: 'reel',
          title: cad.title,
          body: cad.body,
          art: 'portrait',
        },
        14.0,
        1.5
      );
      return;
    }

    const remaining = TRIPLE_CROWN_SPECIES.filter((id) => !ctx.tripleCrownCaught.includes(id));
    if (remaining.length > 0) {
      const target = remaining[0];
      const spotId: SpotId =
        target === 'muskie' ? 'walking-bridge' : 'mactaquac-tailrace';
      this.show(
        'manual-crown',
        {
          category: 'spot',
          title: `Hunting ${SPECIES[target].name}`,
          body: `${SPOTS[spotId].structureNote}. Best bite happens at ${WEATHER_ECOLOGY[getBestWeatherForSpecies(target)].label}.`,
          art: 'helm',
          action:
            spotId !== ctx.spotId
              ? {
                  label: `Move to ${SPOT_SHORT_NAME[spotId]}`,
                  kind: 'spot',
                  value: spotId,
                }
              : { label: 'Open River Spots', kind: 'open-spots' },
        },
        14.0,
        1.5
      );
    } else {
      this.show(
        'manual-fight',
        {
          category: 'fight',
          title: 'Pro Fighting Checklist',
          body: 'Pull stick OPPOSITE the fish’s run, pump UP on deep dives, and BOW DOWN when it explodes into the air!',
          art: 'fight',
        },
        14.0,
        1.5
      );
    }
  }

  public update(rawDt: number, ctx: AdvisorContext): void {
    this.clockSec += rawDt;
    if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - rawDt);
    }
    if (this.tipTimer > 0) {
      this.tipTimer -= rawDt;
      if (this.tipTimer <= 0) {
        this.activeTip = null;
        this.hasFreshTip = false;
      }
    }

    if (ctx.phase === 'retrieving') {
      if (ctx.presentationScore < 0.34) {
        this.wrongCadenceSec += rawDt;
        if (this.wrongCadenceSec >= 3.2 && this.canShow(`cadence-${ctx.lureId}`, 38)) {
          this.wrongCadenceSec = 0;
          const cad = LURE_CADENCE_TIPS[ctx.lureId];
          this.show(
            `cadence-${ctx.lureId}`,
            {
              category: 'reel',
              title: cad.title,
              body: cad.body,
              art: 'portrait',
            },
            14.0
          );
        }
      } else {
        this.wrongCadenceSec = Math.max(0, this.wrongCadenceSec - rawDt * 1.4);
      }
    } else if (ctx.phase === 'fighting') {
      if (ctx.fishBreaching && this.canShow('fight-breach', 11, true)) {
        this.show(
          'fight-breach',
          {
            category: 'fight',
            title: 'AIRBORNE! Bow the Rod!',
            body: 'Push the Rod Stick DOWN while it jumps so it can’t throw the hooks!',
            art: 'fight',
            urgent: true,
          },
          6.2,
          2.6
        );
        return;
      }

      if (ctx.tension > 0.8) {
        this.highTensionSec += rawDt;
        if (this.highTensionSec > 0.7 && this.canShow('fight-tension', 10, true)) {
          this.highTensionSec = 0;
          this.show(
            'fight-tension',
            {
              category: 'fight',
              title: 'Drag Screaming!',
              body: 'Ease off REEL or tap (−) to drop drag before the braid snaps!',
              art: 'fight',
              urgent: true,
            },
            6.2,
            2.6
          );
          return;
        }
      } else {
        this.highTensionSec = 0;
      }

      if (ctx.tension < 0.16) {
        this.slackSec += rawDt;
        if (this.slackSec > 0.85 && this.canShow('fight-slack', 10, true)) {
          this.slackSec = 0;
          this.show(
            'fight-slack',
            {
              category: 'fight',
              title: 'Line Going Slack!',
              body: 'Hold REEL and LIFT the Rod Stick so the hook stays pinned!',
              art: 'fight',
              urgent: true,
            },
            6.2,
            2.6
          );
          return;
        }
      } else {
        this.slackSec = 0;
      }

      if (ctx.fishFightPhase === 'deep-dive' && ctx.rodLift < 0.25) {
        this.deepDiveSec += rawDt;
        if (this.deepDiveSec > 1.1 && this.canShow('fight-dive', 12, true)) {
          this.deepDiveSec = 0;
          this.show(
            'fight-dive',
            {
              category: 'fight',
              title: 'Sounding for the Rocks!',
              body: 'Push the Rod Stick UP to pump it off the riverbed cobble!',
              art: 'fight',
              urgent: true,
            },
            6.2,
            2.6
          );
          return;
        }
      } else {
        this.deepDiveSec = 0;
      }

      if (!ctx.isCounterAngle && ctx.fishRunDir !== 0 && !ctx.fishBreaching) {
        this.noCounterSec += rawDt;
        if (this.noCounterSec > 2.2 && this.canShow('fight-counter', 15, true)) {
          this.noCounterSec = 0;
          // fishRunDir > 0 swims toward +X (screen LEFT), so counter pull is RIGHT
          const runSide = ctx.fishRunDir > 0 ? 'LEFT' : 'RIGHT';
          const counterSide = ctx.fishRunDir > 0 ? 'RIGHT' : 'LEFT';
          this.show(
            'fight-counter',
            {
              category: 'fight',
              title: `Pull ${counterSide} to Turn It!`,
              body: `Fish is ripping ${runSide} — drag the Rod Stick ${counterSide} to drain stamina fast!`,
              art: 'fight',
              urgent: true,
            },
            6.2,
            2.6
          );
        }
      } else {
        this.noCounterSec = 0;
      }
    }
  }
}
