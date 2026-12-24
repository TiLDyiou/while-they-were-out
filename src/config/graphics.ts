export type QualityMode = 'low' | 'high';
export type LightingMode = 'dusk' | 'evening' | 'lateNight';

export const LIGHTING_ORDER: readonly LightingMode[] = [
  'dusk',
  'evening',
  'lateNight',
];

export interface GraphicsPreset {
  dpr: [number, number];
  chunkRadius: number;
  shadows: boolean;
  shadowMapSize: number;
  snowCount: number;
  blizzardSnowCount: number;
  bloom: boolean;
  fogDensityScale: number;
  snowArea: number;
}

export interface LightingPreset {
  label: string;
  timeRange: string;
  icon: string;
  bg: string;
  skyTop: string;
  skyHorizon: string;
  blizzardBg: string;
  baseFogDensity: number;
  blizzardFogDensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  dirColor: string;
  dirIntensity: number;
  dirOffset: [number, number, number];
  emissiveBoost: number;
  starOpacity: number;
  auroraOpacity: number;
  moonColor: string;
  snowTint: string;
  roadTint: string;
  curbTint: string;
  plazaTint: string;
  defaultHeavySnow: boolean;
}

/**
 * 3 cinematic twilight/night moods (daytime mode removed):
 * - 16:00–18:59: dusk (Chiều – Chạng vạng: hoàng hôn ấm, trời tím sâu)
 * - 19:00–22:59 (and daytime fallback 06:00–15:59): evening (Buổi tối cực quang)
 * - 23:00–05:59: lateNight (Đêm khuya tuyết dày, ánh trăng xanh dịu)
 */
export function getRealtimeLightingMode(date = new Date()): LightingMode {
  const h = date.getHours();
  if (h >= 16 && h < 19) return 'dusk';
  if (h >= 23 || h < 6) return 'lateNight';
  return 'evening';
}

export function isDaytimeMode(mode: LightingMode): boolean {
  return mode === 'dusk';
}

/** Always twilight/night now — characters carry the glowing handheld lantern. */
export function isLanternTime(_mode: LightingMode): boolean {
  return true;
}

export function isTouchMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua)) return true;
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const fine = window.matchMedia?.('(any-pointer: fine)').matches ?? false;
  return coarse && !fine;
}

export function isMobilePortraitViewport(): boolean {
  if (!isTouchMobileDevice()) return false;
  return window.innerHeight > window.innerWidth;
}

export function detectIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  if (isTouchMobileDevice()) return true;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth < 768;
  return coarse || narrow;
}

export const GRAPHICS_PRESETS: Record<QualityMode, GraphicsPreset> = {
  low: {
    dpr: [1, 1.5],
    chunkRadius: 1,
    shadows: false,
    shadowMapSize: 512,
    snowCount: 950,
    blizzardSnowCount: 1400,
    bloom: false,
    fogDensityScale: 0.58,
    snowArea: 84,
  },
  high: {
    dpr: [1, 2],
    chunkRadius: 2,
    shadows: true,
    shadowMapSize: 1024,
    snowCount: 2200,
    blizzardSnowCount: 3800,
    bloom: true,
    fogDensityScale: 0.52,
    snowArea: 86,
  },
};

export const LIGHTING_PRESETS: Record<LightingMode, LightingPreset> = {
  dusk: {
    label: 'Chiều – Chạng vạng',
    timeRange: '16:00–18:59',
    icon: '',
    bg: '#3f2a52',
    skyTop: '#1d183b',
    skyHorizon: '#9b5868',
    blizzardBg: '#4e395e',
    baseFogDensity: 0.0135,
    blizzardFogDensity: 0.022,
    hemiSky: '#f7b29c',
    hemiGround: '#32395c',
    hemiIntensity: 1.08,
    dirColor: '#ffbe82',
    dirIntensity: 1.42,
    dirOffset: [-28, 17, -22],
    emissiveBoost: 1.95,
    starOpacity: 0.45,
    auroraOpacity: 0.16,
    moonColor: '#ffe3bd',
    snowTint: '#f7ebf2',
    roadTint: '#4d4661',
    curbTint: '#e3d0df',
    plazaTint: '#635775',
    defaultHeavySnow: false,
  },
  evening: {
    label: 'Buổi tối',
    timeRange: '19:00–22:59',
    icon: '',
    bg: '#0c162b',
    skyTop: '#060c1c',
    skyHorizon: '#1c3259',
    blizzardBg: '#14233d',
    baseFogDensity: 0.0155,
    blizzardFogDensity: 0.025,
    hemiSky: '#7ea6e3',
    hemiGround: '#24314d',
    hemiIntensity: 1.02,
    dirColor: '#ffd49e',
    dirIntensity: 1.18,
    dirOffset: [22, 28, 16],
    emissiveBoost: 2.55,
    starOpacity: 0.95,
    auroraOpacity: 0.55,
    moonColor: '#f5f8ff',
    snowTint: '#e8f0ff',
    roadTint: '#3e4a61',
    curbTint: '#c3d3eb',
    plazaTint: '#4f5d78',
    defaultHeavySnow: false,
  },
  lateNight: {
    label: 'Đêm khuya',
    timeRange: '23:00–05:59',
    icon: '',
    bg: '#071020',
    skyTop: '#030814',
    skyHorizon: '#112442',
    blizzardBg: '#0d1b30',
    baseFogDensity: 0.0185,
    blizzardFogDensity: 0.029,
    hemiSky: '#5683c7',
    hemiGround: '#16223a',
    hemiIntensity: 0.9,
    dirColor: '#9ac2ff',
    dirIntensity: 1.05,
    dirOffset: [16, 30, -18],
    emissiveBoost: 2.75,
    starOpacity: 1.0,
    auroraOpacity: 0.24,
    moonColor: '#d9ecff',
    snowTint: '#d6e5fa',
    roadTint: '#333f54',
    curbTint: '#adc2e0',
    plazaTint: '#425069',
    defaultHeavySnow: true,
  },
};
