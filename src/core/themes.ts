// SPDX-License-Identifier: AGPL-3.0-or-later
import type { ThemeId, TrackId, TreatKind } from './types';

/** Colours are the ones of JungleKit's scene, brightened where the promo art is brighter. */
export interface Theme {
  id: ThemeId;
  name: string;
  tagline: string;
  track: TrackId;
  sky: { top: string; mid: string; horizon: string };
  fog: string;
  floorA: string;
  floorB: string;
  grout: string;
  /** 0 matt .. 1 mirror. */
  floorGloss: number;
  wallSideA: string;
  wallSideB: string;
  wallTop: string;
  rimA: string;
  rimB: string;
  /** How strongly the wall rims glow, 0..1. */
  rimGlow: number;
  pellet: string;
  pelletGlow: string;
  finial: string;
  finialGlow: string;
  light: string;
  ambientSky: string;
  ambientGround: string;
  bloom: { strength: number; threshold: number; radius: number };
  /** Accent of HUD and menus. */
  accent: string;
  accent2: string;
  treats: TreatKind[];
}

export const THEMES: Record<ThemeId, Theme> = {
  pastel_bakery: {
    id: 'pastel_bakery', name: 'Pastel Bakery', tagline: 'Frosted walls under a berry-peach twilight',
    track: 'bakery',
    sky: { top: '#7a5cc8', mid: '#c58ae0', horizon: '#ffc4d4' }, fog: '#e8a8cc',
    floorA: '#fdeee0', floorB: '#f6b9cf', grout: '#e79bb8', floorGloss: 0.38,
    wallSideA: '#f58fbb', wallSideB: '#7cc8f2', wallTop: '#fff3f7', rimA: '#ffc2dd', rimB: '#bdeaff', rimGlow: 0.12,
    pellet: '#ffd95a', pelletGlow: '#ffc23c', finial: '#ff70b4', finialGlow: '#ffe888',
    light: '#fff0e0', ambientSky: '#e8d0f4', ambientGround: '#d890a8',
    bloom: { strength: 0.32, threshold: 0.86, radius: 0.6 },
    accent: '#ff7db8', accent2: '#7cc8f2',
    treats: ['shortcake', 'donut_pink', 'cupcake', 'macaron_tower', 'cinnamon_roll'],
  },
  neon_arcade: {
    id: 'neon_arcade', name: 'Midnight Arcade DX', tagline: 'Glowing rails above a sleeping city',
    track: 'arcade',
    sky: { top: '#030312', mid: '#120b3c', horizon: '#4a1a8c' }, fog: '#160a38',
    floorA: '#141a44', floorB: '#0d1130', grout: '#2c3a7a', floorGloss: 0.55,
    wallSideA: '#14206e', wallSideB: '#33106e', wallTop: '#101642', rimA: '#34e4ff', rimB: '#ff48cc', rimGlow: 1,
    pellet: '#ffe45c', pelletGlow: '#ff9c38', finial: '#ff4ad0', finialGlow: '#48f6ff',
    light: '#dfe6ff', ambientSky: '#5a68b8', ambientGround: '#2a1c60',
    bloom: { strength: 0.7, threshold: 0.7, radius: 0.7 },
    accent: '#34e4ff', accent2: '#ff48cc',
    treats: ['donut_choco', 'donut_pink', 'cupcake', 'berry_tart', 'shortcake'],
  },
  tea_garden: {
    id: 'tea_garden', name: 'Moonlit Patisserie', tagline: 'Hedges, lanterns and falling petals',
    track: 'garden',
    sky: { top: '#070f26', mid: '#1b3060', horizon: '#5a78a8' }, fog: '#24385a',
    floorA: '#6d8286', floorB: '#566a72', grout: '#3a4a52', floorGloss: 0.3,
    wallSideA: '#2a7a58', wallSideB: '#348a62', wallTop: '#4cab74', rimA: '#ffe6a0', rimB: '#ffc4da', rimGlow: 0.25,
    pellet: '#fff09c', pelletGlow: '#ffb852', finial: '#ffd470', finialGlow: '#ffae44',
    light: '#dfe8ff', ambientSky: '#7890c0', ambientGround: '#3c5048',
    bloom: { strength: 0.5, threshold: 0.78, radius: 0.65 },
    accent: '#ffd470', accent2: '#8fe0a8',
    treats: ['matcha_roll', 'berry_tart', 'macaron_tower', 'cinnamon_roll', 'cupcake'],
  },
};
