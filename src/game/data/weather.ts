import { biteFit } from './biteSize';
import { LURES } from './lures';
import { LureId, SpeciesId, SpotId, WeatherPreset } from '../types';
import { SPOTS } from './spots';
import { SPECIES } from './species';

export interface WeatherEcology {
  id: WeatherPreset;
  label: string;
  depthOffsetM: number; // negative = shallower feeding band, positive = deeper shade
  aggressionMult: number;
  speciesMult: Record<SpeciesId, number>;
  bestLures: LureId[];
  biteNote: string;
  shortTip: string;
}

export const WEATHER_ECOLOGY: Record<WeatherPreset, WeatherEcology> = {
  dawn: {
    id: 'dawn',
    label: 'Golden Dawn',
    depthOffsetM: -0.5,
    aggressionMult: 1.14,
    speciesMult: {
      smallmouth: 1.26,
      'striped-bass': 1.36,
      muskie: 1.16,
      sturgeon: 1.0,
      pickerel: 1.15,
      perch: 1.12,
    },
    bestLures: ['swimbait', 'jerkbait', 'bucktail'],
    biteNote: 'Dawn shad surge — Bass & Stripers feed shallow!',
    shortTip: 'Shallow morning feed — fast flashes & darting shad win.',
  },
  noon: {
    id: 'noon',
    label: 'High Sun',
    depthOffsetM: 0.75,
    aggressionMult: 0.9,
    speciesMult: {
      smallmouth: 1.04,
      'striped-bass': 0.8,
      muskie: 0.76,
      sturgeon: 1.18,
      pickerel: 0.86,
      perch: 1.3,
    },
    bestLures: ['crankbait', 'bottom-rig'],
    biteNote: 'Bright overhead sun — Work deeper boulders & cobble!',
    shortTip: 'High sun drives fish tight to cover & deep riverbed seams.',
  },
  sunset: {
    id: 'sunset',
    label: 'Amber Dusk',
    depthOffsetM: -0.45,
    aggressionMult: 1.22,
    speciesMult: {
      smallmouth: 1.18,
      'striped-bass': 1.28,
      muskie: 1.44,
      sturgeon: 1.05,
      pickerel: 1.32,
      perch: 0.95,
    },
    bestLures: ['bucktail', 'swimbait', 'jerkbait'],
    biteNote: 'Apex dusk window — Trophy Muskies & Stripers prowl!',
    shortTip: 'Prime trophy light — throw big profiles along current breaks.',
  },
  mist: {
    id: 'mist',
    label: 'Wolastoq Mist',
    depthOffsetM: -0.15,
    aggressionMult: 1.16,
    speciesMult: {
      smallmouth: 1.12,
      'striped-bass': 1.16,
      muskie: 1.32,
      sturgeon: 1.34,
      pickerel: 1.24,
      perch: 1.06,
    },
    bestLures: ['bucktail', 'crankbait', 'bottom-rig'],
    biteNote: 'Diffused fog cover — Muskies & Sturgeon roam bold!',
    shortTip: 'Low glare makes trophy fish bold all day long.',
  },
};

export function getBestWeatherForSpecies(speciesId: SpeciesId): WeatherPreset {
  let best: WeatherPreset = 'sunset';
  let bestScore = -1;
  for (const w of ['dawn', 'noon', 'sunset', 'mist'] as WeatherPreset[]) {
    const score = WEATHER_ECOLOGY[w].speciesMult[speciesId] * WEATHER_ECOLOGY[w].aggressionMult;
    if (score > bestScore) {
      bestScore = score;
      best = w;
    }
  }
  return best;
}

export function getSynergyScore(
  spotId: SpotId,
  weather: WeatherPreset,
  lureId: LureId
): number {
  const spot = SPOTS[spotId];
  const eco = WEATHER_ECOLOGY[weather];
  let total = 0;
  for (const speciesId of Object.keys(spot.speciesWeights) as SpeciesId[]) {
    const weight = spot.speciesWeights[speciesId];
    const spec = SPECIES[speciesId];
    // Weigh in whether a typical fish of this species could actually eat it
    const typicalIn = spec.minLengthIn + (spec.maxLengthIn - spec.minLengthIn) * 0.42;
    const lureAff = spec.preferredLures[lureId] * biteFit(speciesId, typicalIn, LURES[lureId].biteIn);
    const weatherMult = eco.speciesMult[speciesId] * eco.aggressionMult;
    total += weight * lureAff * weatherMult;
  }
  if (eco.bestLures.includes(lureId)) total *= 1.12;
  return total;
}

export function getBestLureForContext(
  spotId: SpotId,
  weather: WeatherPreset
): LureId {
  const lureIds: LureId[] = ['crankbait', 'bucktail', 'jerkbait', 'swimbait', 'bottom-rig', 'marabou-jig', 'inline-spinner'];
  let best: LureId = 'bucktail';
  let bestScore = -1;
  for (const id of lureIds) {
    const score = getSynergyScore(spotId, weather, id);
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

export function getBestSpotForWeather(weather: WeatherPreset, lureId: LureId): SpotId {
  const spotIds: SpotId[] = [
    'walking-bridge',
    'nashwaak-confluence',
    'mactaquac-tailrace',
    'the-green',
  ];
  let best: SpotId = 'walking-bridge';
  let bestScore = -1;
  for (const id of spotIds) {
    const score = getSynergyScore(id, weather, lureId);
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}
