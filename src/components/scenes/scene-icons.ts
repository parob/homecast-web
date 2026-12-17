/**
 * Glyphs for scene tiles.
 *
 * The thin lucide layer over `SceneIconId`, kept out of `lib/scene-style.ts`
 * for the reason `actions/icons.ts` gives: that module is a pure leaf the
 * layout types can import, and it stays free of React.
 */

import {
  BedDouble, Blinds, Clapperboard, DoorOpen, House, Leaf, Lightbulb, Lock, Moon,
  Music, PartyPopper, Power, Sofa, Sparkles, Sun, Sunrise, Utensils, Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SCENE_COLOR_SERVICE, type SceneColorId, type SceneIconId } from '@/lib/scene-style';
import { getIconColor } from '@/components/widgets/iconColors';

export const SCENE_ICONS: Record<SceneIconId, LucideIcon> = {
  bolt: Zap,
  sunrise: Sunrise,
  sun: Sun,
  moon: Moon,
  home: House,
  leave: DoorOpen,
  film: Clapperboard,
  lightbulb: Lightbulb,
  blinds: Blinds,
  lock: Lock,
  sofa: Sofa,
  bed: BedDouble,
  utensils: Utensils,
  music: Music,
  party: PartyPopper,
  sparkles: Sparkles,
  power: Power,
  leaf: Leaf,
};

/** What each glyph is called, for the picker's buttons. */
export const SCENE_ICON_NAMES: Record<SceneIconId, string> = {
  bolt: 'Bolt',
  sunrise: 'Sunrise',
  sun: 'Sun',
  moon: 'Moon',
  home: 'Home',
  leave: 'Door',
  film: 'Film',
  lightbulb: 'Light',
  blinds: 'Blinds',
  lock: 'Lock',
  sofa: 'Sofa',
  bed: 'Bed',
  utensils: 'Dining',
  music: 'Music',
  party: 'Party',
  sparkles: 'Sparkles',
  power: 'Power',
  leaf: 'Leaf',
};

export const SCENE_COLOR_NAMES: Record<SceneColorId, string> = {
  amber: 'Amber', yellow: 'Yellow', orange: 'Orange', rose: 'Rose', red: 'Red',
  pink: 'Pink', purple: 'Purple', violet: 'Violet', indigo: 'Indigo', blue: 'Blue',
  cyan: 'Cyan', teal: 'Teal', green: 'Green', zinc: 'Graphite',
};

/** The service type whose palette this colour borrows — what feeds the tile's tint. */
export const sceneColorService = (color: SceneColorId): string => SCENE_COLOR_SERVICE[color];

/** The whole class set for a scene colour: chip on and off, switch, tint. */
export const sceneColors = (color: SceneColorId) => getIconColor(SCENE_COLOR_SERVICE[color]);
