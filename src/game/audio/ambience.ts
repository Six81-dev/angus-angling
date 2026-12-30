import { SpotId, WeatherPreset } from '../types';
import { ClipId } from './SoundBank';

export type LoopMix = Partial<Record<ClipId, number>>;

export interface SpotAmbience {
  loops: LoopMix;
  /** One-off calls and their relative odds. */
  calls: Partial<Record<ClipId, number>>;
}

export const SPOT_AMBIENCE: Record<SpotId, SpotAmbience> = {
  'walking-bridge': {
    loops: { amb_river: 0.55, amb_town: 0.4, amb_wind: 0.2 },
    calls: { crow: 2, osprey: 2, geese: 1, buoy_bell: 2, church_bell: 1, loon: 0.5 },
  },
  'nashwaak-confluence': {
    loops: { amb_shallows: 0.5, amb_wind: 0.28, amb_crickets: 0.3 },
    calls: { crow: 2, cow: 2, chickadee: 2, osprey: 1, loon: 1.5, geese: 1 },
  },
  'mactaquac-tailrace': {
    loops: { amb_dam: 0.75, amb_wind: 0.15 },
    calls: { osprey: 4, crow: 1.5, geese: 1, loon: 0.5 },
  },
  'the-green': {
    loops: { amb_river: 0.45, amb_wind: 0.32, amb_town: 0.22 },
    calls: { chickadee: 3, church_bell: 2, crow: 1, geese: 1.5, buoy_bell: 1, loon: 0.7 },
  },
};

export interface WeatherAmbience {
  wind: number;
  crickets: number;
  town: number;
  /** Above-water brightness in Hz. Mist swallows the high end. */
  airCutoff: number;
  /** Average seconds between calls. */
  callGap: number;
}

export const WEATHER_AMBIENCE: Record<WeatherPreset, WeatherAmbience> = {
  dawn: { wind: 0.5, crickets: 0.8, town: 0.5, airCutoff: 18000, callGap: 9 },
  noon: { wind: 1, crickets: 0.25, town: 1, airCutoff: 18000, callGap: 15 },
  sunset: { wind: 0.75, crickets: 1, town: 0.9, airCutoff: 15000, callGap: 12 },
  mist: { wind: 0.25, crickets: 0.35, town: 0.5, airCutoff: 4200, callGap: 17 },
};
