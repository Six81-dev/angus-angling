import {
  AfterActionDebrief,
  CatchRecord,
  FishFightPhase,
  GamePhase,
  LureId,
  SkipperArt,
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

  // Gameplay telemetry counters (consolidated into after-action debriefs instead of mid-play popups)
  private totalCasts = 0;
  private castsWithoutStrike = 0;
  private wrongCadenceSec = 0;
  private highTensionSec = 0;
  private slackSec = 0;
  private noCounterSec = 0;
  private goodCounterSec = 0;
  private deepDiveSec = 0;
  private dragAdjustCount = 0;
  private dragSlipSaves = 0;
  private bowedBreachCount = 0;
  private missedBowCount = 0;
  private missedStrikes = 0;
  private peakTension = 0;
  private dragTightOvershootSec = 0;
  private lastTurnAwaySpecies: SpeciesId | null = null;
  private debriefSeq = 0;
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
    this.missedStrikes = 0;
    this.lastTurnAwaySpecies = null;
    this.resetFightCounters();
    this.wrongCadenceSec = 0;
  }

  private resetFightCounters(): void {
    this.highTensionSec = 0;
    this.slackSec = 0;
    this.noCounterSec = 0;
    this.goodCounterSec = 0;
    this.deepDiveSec = 0;
    this.dragAdjustCount = 0;
    this.dragSlipSaves = 0;
    this.bowedBreachCount = 0;
    this.missedBowCount = 0;
    this.peakTension = 0;
    this.dragTightOvershootSec = 0;
  }

  public onDragAdjusted(isSaving: boolean): void {
    this.dragAdjustCount++;
    if (isSaving) this.dragSlipSaves++;
  }

  public onBreachBowed(): void {
    this.bowedBreachCount++;
  }

  public onBreachUnbowed(): void {
    this.missedBowCount++;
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

  public onBoatLaunched(_ctx: AdvisorContext): void {
    this.resetSession();
    this.hasFreshTip = false;
  }

  public onCastStarted(): void {
    this.totalCasts++;
    this.wrongCadenceSec = 0;
  }

  public onLureHandoffAccepted(lureId: LureId): void {
    this.castsWithoutStrike = 0;
    this.wrongCadenceSec = 0;
    this.lastTurnAwaySpecies = null;
    this.activeTip = null;
    this.hasFreshTip = false;
    this.lastShownAt.set(`handoff-${lureId}`, this.clockSec);
  }

  public onWeatherChanged(_weather: WeatherPreset): void {
    this.castsWithoutStrike = 0;
  }

  public onSpotChanged(_spotId: SpotId, _weather: WeatherPreset): void {
    this.castsWithoutStrike = 0;
    this.hasFreshTip = true;
  }

  public onCastEndedWithoutStrike(ctx: AdvisorContext): string | null {
    this.castsWithoutStrike++;
    if (this.castsWithoutStrike < 2) return null;

    const bestLure = getBestLureForContext(ctx.spotId, ctx.weather);
    const curScore = getSynergyScore(ctx.spotId, ctx.weather, ctx.lureId);
    const bestScore = getSynergyScore(ctx.spotId, ctx.weather, bestLure);
    if ((bestLure !== ctx.lureId && bestScore > curScore * 1.1) || this.castsWithoutStrike >= 3 || ctx.weather === 'noon') {
      this.hasFreshTip = true;
      return 'Skipper Josh has a tip — tap Skipper';
    }
    return null;
  }

  public onFollowTurnAway(speciesId: SpeciesId, _ctx: AdvisorContext): void {
    this.lastTurnAwaySpecies = speciesId;
    this.hasFreshTip = true;
  }

  public onMissedStrike(_speciesId: SpeciesId): void {
    this.missedStrikes++;
    this.hasFreshTip = true;
  }

  public onLineBreak(): void {
    // Handled cleanly via buildAfterActionDebrief('snapped', ...)
    this.hasFreshTip = false;
  }

  public onFishHooked(): void {
    this.castsWithoutStrike = 0;
    this.wrongCadenceSec = 0;
    this.lastTurnAwaySpecies = null;
    this.resetFightCounters();
    // Clear any manual card so the fight stays 100% unobstructed
    this.activeTip = null;
    this.hasFreshTip = false;
  }

  public onCatch(_record: CatchRecord, _tripleCrownCaught: SpeciesId[]): void {
    this.castsWithoutStrike = 0;
    this.lastTurnAwaySpecies = null;
    this.activeTip = null;
    this.hasFreshTip = false;
  }

  public buildAfterActionDebrief(params: {
    outcome: 'caught' | 'snapped';
    speciesId: SpeciesId;
    speciesName: string;
    weightLb: number;
    record?: CatchRecord;
    tripleCrownCaught: SpeciesId[];
    ctx: AdvisorContext;
    reason?: string;
  }): AfterActionDebrief {
    const { outcome, speciesId, speciesName, weightLb, tripleCrownCaught, ctx } = params;
    const tips: string[] = [];
    let headline = '';
    let art: SkipperArt = outcome === 'caught' ? 'portrait' : 'fight';
    let action: SkipperTip['action'] | undefined;

    if (outcome === 'snapped') {
      headline = `Snapped off a ${weightLb.toFixed(1)} lb ${speciesName}!`;
      if (this.dragTightOvershootSec > 0.6 || this.peakTension > 0.88) {
        tips.push('Dial the Star Drag LEFT (loosen) as soon as a big fish surges so the spool slips instead of snapping.');
      }
      if (this.missedBowCount > 0) {
        tips.push('Bow the Rod Stick DOWN when it leaps to absorb headshakes.');
      } else if (this.noCounterSec > 1.8) {
        tips.push('Pull the Rod Stick OPPOSITE the fish’s run to turn it and ease line tension.');
      } else if (this.dragSlipSaves === 0) {
        tips.push('Watch the strain bar: scrub Drag down during runs, then tighten back up to winch it in.');
      }

      const bestLure = getBestLureForContext(ctx.spotId, ctx.weather);
      if (bestLure !== ctx.lureId && getSynergyScore(ctx.spotId, ctx.weather, bestLure) > getSynergyScore(ctx.spotId, ctx.weather, ctx.lureId) * 1.12) {
        action = {
          label: `Try ${LURE_SHORT_NAME[bestLure]}`,
          kind: 'lure',
          value: bestLure,
        };
      }
    } else {
      const remaining = TRIPLE_CROWN_SPECIES.filter((id) => !tripleCrownCaught.includes(id));
      if (remaining.length === 0) {
        headline = 'Wolastoq Triple Crown Complete!';
        tips.push('You swept Muskie, Striped Bass & Shortnose Sturgeon — legend of the Saint John River!');
        art = 'fight';
      } else {
        headline = `Clean fight on that ${weightLb.toFixed(1)} lb ${speciesName}!`;
        if (this.dragSlipSaves > 0) {
          tips.push(`Nice clutch work — you saved the line ${this.dragSlipSaves}× by loosening drag during surges.`);
        } else if (this.goodCounterSec > 1.8) {
          tips.push('Solid rod control countering those runs to drain stamina faster.');
        } else if (this.missedBowCount > 0) {
          tips.push('Next leap, push the Rod Stick DOWN to bow and protect the hook.');
        } else if (this.peakTension > 0.88) {
          tips.push('You nearly redlined! Slide Star Drag left on heavy surges to let the spool sing.');
        } else if (this.deepDiveSec > 2.2) {
          tips.push('Push the Rod Stick UP on deep dives to pump heavy fish off the cobble.');
        } else if (this.missedStrikes > 0) {
          tips.push('Snap the Rod Stick UP or tap JIG the instant slow-mo hits for crisp hooksets.');
        }

        const nextTarget = remaining[0];
        const targetBestWeather = getBestWeatherForSpecies(nextTarget);
        const targetSpot: SpotId = nextTarget === 'muskie' ? 'walking-bridge' : 'mactaquac-tailrace';
        const targetLure: LureId =
          nextTarget === 'sturgeon'
            ? 'bottom-rig'
            : nextTarget === 'striped-bass'
              ? 'swimbait'
              : 'bucktail';
        tips.push(`Next Triple Crown: ${SPECIES[nextTarget].name} at ${SPOT_SHORT_NAME[targetSpot]} (${WEATHER_ECOLOGY[targetBestWeather].label}).`);
        if (ctx.lureId !== targetLure) {
          art = 'handoff';
          action = {
            label: `Rig ${LURE_SHORT_NAME[targetLure]}`,
            kind: 'lure',
            value: targetLure,
          };
        }
      }
    }

    // Keep debrief ultra-scannable (max 2 bullets)
    if (tips.length === 0) {
      tips.push('Adjust Star Drag left on heavy runs, then tighten back up when the fish tires.');
    }
    const finalTips = tips.slice(0, 2);

    this.resetFightCounters();
    this.missedStrikes = 0;
    this.activeTip = null;
    this.hasFreshTip = false;

    return {
      id: `debrief-${++this.debriefSeq}-${speciesId}`,
      outcome,
      speciesName,
      weightLb,
      headline,
      tips: finalTips,
      art,
      action,
    };
  }

  public requestManualTip(ctx: AdvisorContext): void {
    const bestLure = getBestLureForContext(ctx.spotId, ctx.weather);
    const eco = WEATHER_ECOLOGY[ctx.weather];

    // Prioritize contextual lure handoff when a fish recently turned away
    if (this.lastTurnAwaySpecies) {
      const spId = this.lastTurnAwaySpecies;
      const spec = SPECIES[spId];
      let prefLure: LureId = ctx.lureId;
      let prefAff = spec.preferredLures[ctx.lureId];
      for (const id of Object.keys(spec.preferredLures) as LureId[]) {
        if (spec.preferredLures[id] > prefAff) {
          prefAff = spec.preferredLures[id];
          prefLure = id;
        }
      }
      this.lastTurnAwaySpecies = null;
      if (prefLure !== ctx.lureId && prefAff > spec.preferredLures[ctx.lureId] + 0.1) {
        this.show(
          `manual-turnaway-${spId}`,
          {
            category: 'lure',
            title: `${spec.name} Rejected It!`,
            body: `Swap to the ${LURES[prefLure].name} to seal the deal on ${spec.name}.`,
            art: 'handoff',
            action: {
              label: `Take ${LURE_SHORT_NAME[prefLure]}`,
              kind: 'lure',
              value: prefLure,
            },
          },
          16.0,
          1.2
        );
        return;
      }
    }

    const slot = this.manualCycle++ % 4;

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
      const spotId: SpotId = target === 'muskie' ? 'walking-bridge' : 'mactaquac-tailrace';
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
          body: 'Slide Star Drag LEFT when fish surge so the spool slips, tighten back up to reel in, and bow DOWN on leaps!',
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

    // Silently gather telemetry — NEVER auto-popup blocking cards during active play
    if (ctx.phase === 'retrieving') {
      if (ctx.presentationScore < 0.34) {
        this.wrongCadenceSec += rawDt;
      } else {
        this.wrongCadenceSec = Math.max(0, this.wrongCadenceSec - rawDt * 1.4);
      }
    } else if (ctx.phase === 'fighting') {
      if (ctx.tension > this.peakTension) this.peakTension = ctx.tension;
      if (ctx.tension > 0.82) {
        this.highTensionSec += rawDt;
        this.dragTightOvershootSec += rawDt;
      }
      if (ctx.tension < 0.16) {
        this.slackSec += rawDt;
      }
      if (ctx.fishFightPhase === 'deep-dive' && ctx.rodLift < 0.25) {
        this.deepDiveSec += rawDt;
      }
      if (ctx.isCounterAngle) {
        this.goodCounterSec += rawDt;
      } else if (ctx.fishRunDir !== 0 && !ctx.fishBreaching) {
        this.noCounterSec += rawDt;
      }
    }
  }
}
