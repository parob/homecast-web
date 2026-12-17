import type { ElementType } from 'react';
import {
  Activity, CircleDot, Clock, DoorOpen, Globe, Lock, MapPin, Power, Sunrise, Sunset,
  Thermometer, Users, WifiOff, Zap,
} from 'lucide-react';
import type { AutomationGlyph } from './summary';

/** The picture for each kind of trigger. One map, so the list and the editor draw the same thing. */
export const AUTOMATION_GLYPHS: Record<AutomationGlyph, ElementType> = {
  clock: Clock,
  sunrise: Sunrise,
  sunset: Sunset,
  location: MapPin,
  people: Users,
  webhook: Globe,
  motion: Activity,
  contact: DoorOpen,
  power: Power,
  climate: Thermometer,
  lock: Lock,
  offline: WifiOff,
  accessory: CircleDot,
  none: Zap,
};
