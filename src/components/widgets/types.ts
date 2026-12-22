import type { HomeKitAccessory, HomeKitCharacteristic } from '@/lib/graphql/types';
import type { IconStyle } from './iconColors';
import type { WidgetSize, WidgetSizeCapability } from '@/lib/widget-sizes';

export interface WidgetProps {
  accessory: HomeKitAccessory;
  onToggle: (accessoryId: string, characteristicType: string, currentValue: boolean) => void;
  onSlider: (accessoryId: string, characteristicType: string, value: number) => void;
  /**
   * Write any characteristic value — strings, enums, anything a slider can't
   * express. Optional so existing call sites need no change; widgets that need
   * it fall back to doing nothing rather than silently writing the wrong type.
   */
  onSetValue?: (accessoryId: string, characteristicType: string, value: unknown) => void;
  /** Edit the accessory's own definition — only meaningful for ones we own. */
  onEdit?: () => void;
  editLabel?: string;
  getEffectiveValue: (accessoryId: string, characteristicType: string, serverValue: any) => any;
  compact?: boolean;
  onExpandToggle?: () => void;
  /**
   * "That interaction is finished" — committing an edit, not toggling.
   * Distinct from onExpandToggle, which is wired to clicking the card: a
   * widget that called that to close itself would also make every click on
   * the expanded tile close it.
   */
  onFinishEditing?: () => void;
  /** Callback to show debug info for this accessory (admin only) */
  onDebug?: () => void;
  iconStyle?: IconStyle;
  /** When true, disables hover effects and interactivity (for drag mode) */
  editMode?: boolean;
  /** When true, controls are disabled and show as view-only (for shared view-only mode) */
  disabled?: boolean;
  /** When true, widget renders inside an ExpandedOverlay — larger controls and typography */
  expanded?: boolean;
  /** Current edit mode type for showing appropriate visibility icon */
  editModeType?: 'ui' | null;
  /** Whether device is hidden in UI */
  isHiddenUi?: boolean;
  /** Home name for tooltip display */
  homeName?: string;
  /** When true, disables tooltip (e.g., when any item is being dragged) */
  disableTooltip?: boolean;
  /** Callback to remove accessory from collection/group */
  onRemove?: () => void;
  /** Label for remove action (e.g., "Remove from Collection", "Remove from Group") */
  removeLabel?: string;
  /** Callback to hide accessory */
  onHide?: () => void;
  /** Label for hide action (e.g., "Hide from Room") */
  hideLabel?: string;
  /** Whether the accessory is currently hidden */
  isHidden?: boolean;
  /** Whether hidden items are currently being shown */
  showHiddenItems?: boolean;
  /** Callback to toggle showing hidden items */
  /** Callback to share this accessory */
  onShare?: () => void;
  /** Location subtitle (e.g., "Home · Room") shown after main subtitle in collections */
  locationSubtitle?: string;
  /**
   * How many grid cells this tile currently occupies, and how to change it.
   * See lib/widget-sizes.ts.
   *
   * A widget that ignores these stays 1×1 and is offered no control, which is
   * every widget but the camera today. A widget opts in by reporting what it
   * can do with the room through `onSizeCapability` — the grid does not guess,
   * because a lock at 2×2 is a lock with a lot of empty glass.
   */
  size?: WidgetSize;
  /** The sizes on offer right now, in menu order. Fewer than two means no control. */
  sizeOptions?: WidgetSize[];
  onSizeChange?: (size: WidgetSize) => void;
  /**
   * Tell the grid what sizes this widget can usefully take.
   *
   * A callback rather than a static table because the answer can depend on
   * live data the widget alone holds — a camera's is derived from the shape of
   * the snapshot that actually came back, so it needs no configuration and
   * works for a camera added tomorrow.
   */
  onSizeCapability?: (capability: WidgetSizeCapability) => void;
  /** When true, widget uses translucent blurred background (for when page has a background image) */
}

export interface CharacteristicData {
  type: string;
  value: any;
  isWritable: boolean;
  characteristic: HomeKitCharacteristic;
}

// Service type mapping - all HomeKit service types
export type ServiceType = 
  | 'accessory_information'
  | 'lightbulb'
  | 'switch'
  | 'outlet'
  | 'thermostat'
  | 'lock'
  | 'lock_management'
  | 'door'
  | 'window'
  | 'window_covering'
  | 'fan'
  | 'garage_door'
  | 'motion_sensor'
  | 'occupancy_sensor'
  | 'contact_sensor'
  | 'temperature_sensor'
  | 'humidity_sensor'
  | 'light_sensor'
  | 'smoke_sensor'
  | 'carbon_monoxide_sensor'
  | 'carbon_dioxide_sensor'
  | 'leak_sensor'
  | 'air_quality_sensor'
  | 'battery'
  | 'speaker'
  | 'security_system'
  | 'stateless_programmable_switch'
  | 'filter_maintenance'
  | 'air_purifier'
  | 'heater_cooler'
  | 'humidifier_dehumidifier'
  | 'label'
  | 'irrigation_system'
  | 'valve'
  | 'faucet'
  | 'camera'
  | 'microphone'
  | 'doorbell'
  | 'target_control'
  | 'data_stream'
  | 'siri'
  | 'smart_speaker'
  | 'climate_balanced'; // Virtual type for thermostat at-target state

// Helper to parse JSON-encoded characteristic values
export const parseCharacteristicValue = (value: any): any => {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

// Get characteristics from an accessory by type
export const getCharacteristic = (accessory: HomeKitAccessory, type: string): CharacteristicData | null => {
  for (const service of accessory.services || []) {
    for (const char of service.characteristics || []) {
      if (char.characteristicType === type) {
        return {
          type: char.characteristicType,
          value: parseCharacteristicValue(char.value),
          isWritable: char.isWritable ?? false,
          characteristic: char,
        };
      }
    }
  }
  return null;
};

// Get all characteristics matching types
export const getCharacteristics = (accessory: HomeKitAccessory, types: string[]): CharacteristicData[] => {
  const result: CharacteristicData[] = [];
  for (const service of accessory.services || []) {
    for (const char of service.characteristics || []) {
      if (types.includes(char.characteristicType)) {
        result.push({
          type: char.characteristicType,
          value: parseCharacteristicValue(char.value),
          isWritable: char.isWritable ?? false,
          characteristic: char,
        });
      }
    }
  }
  return result;
};

// Complete UUID to service type mapping (official HomeKit types)
const SERVICE_TYPE_MAP: Record<string, ServiceType> = {
  // Core services
  '0000003E-0000-1000-8000-0026BB765291': 'accessory_information',
  '00000040-0000-1000-8000-0026BB765291': 'fan',
  '00000041-0000-1000-8000-0026BB765291': 'garage_door',
  '00000043-0000-1000-8000-0026BB765291': 'lightbulb',
  // lock_management is the housekeeping side of a lock — control point, logs,
  // auto-relock timeout — and it is NOT the lock. It kept its own type here
  // because calling it 'lock' made it indistinguishable from lock_mechanism,
  // and it sorts first on a Nuki: every lookup for "the lock service" found the
  // management one, whose name is the manufacturer's, not the user's.
  '00000044-0000-1000-8000-0026BB765291': 'lock_management',
  '00000045-0000-1000-8000-0026BB765291': 'lock', // lock_mechanism
  '00000047-0000-1000-8000-0026BB765291': 'outlet',
  '00000049-0000-1000-8000-0026BB765291': 'switch',
  '0000004A-0000-1000-8000-0026BB765291': 'thermostat',
  
  // Security & Sensors
  '0000007E-0000-1000-8000-0026BB765291': 'security_system',
  '0000007F-0000-1000-8000-0026BB765291': 'carbon_monoxide_sensor',
  '00000080-0000-1000-8000-0026BB765291': 'contact_sensor',
  '00000081-0000-1000-8000-0026BB765291': 'door',
  '00000082-0000-1000-8000-0026BB765291': 'humidity_sensor',
  '00000083-0000-1000-8000-0026BB765291': 'leak_sensor',
  '00000084-0000-1000-8000-0026BB765291': 'light_sensor',
  '00000085-0000-1000-8000-0026BB765291': 'motion_sensor',
  '00000086-0000-1000-8000-0026BB765291': 'occupancy_sensor',
  '00000087-0000-1000-8000-0026BB765291': 'smoke_sensor',
  '00000089-0000-1000-8000-0026BB765291': 'stateless_programmable_switch',
  '0000008A-0000-1000-8000-0026BB765291': 'temperature_sensor',
  '0000008B-0000-1000-8000-0026BB765291': 'window',
  '0000008C-0000-1000-8000-0026BB765291': 'window_covering',
  '0000008D-0000-1000-8000-0026BB765291': 'air_quality_sensor',
  
  // Battery & Climate
  '00000096-0000-1000-8000-0026BB765291': 'battery',
  '00000097-0000-1000-8000-0026BB765291': 'carbon_dioxide_sensor',
  '000000B7-0000-1000-8000-0026BB765291': 'fan', // fan_v2
  '000000B9-0000-1000-8000-0026BB765291': 'window_covering', // slats
  '000000BA-0000-1000-8000-0026BB765291': 'filter_maintenance',
  '000000BB-0000-1000-8000-0026BB765291': 'air_purifier',
  '000000BC-0000-1000-8000-0026BB765291': 'heater_cooler',
  '000000BD-0000-1000-8000-0026BB765291': 'humidifier_dehumidifier',
  
  // Irrigation & Water
  '000000CC-0000-1000-8000-0026BB765291': 'label',
  '000000CF-0000-1000-8000-0026BB765291': 'irrigation_system',
  '000000D0-0000-1000-8000-0026BB765291': 'valve',
  '000000D7-0000-1000-8000-0026BB765291': 'faucet',
  
  // Camera & Audio
  '000000D8-0000-1000-8000-0026BB765291': 'camera',
  '00000110-0000-1000-8000-0026BB765291': 'camera',
  '00000111-0000-1000-8000-0026BB765291': 'microphone',
  '00000112-0000-1000-8000-0026BB765291': 'speaker',
  '00000121-0000-1000-8000-0026BB765291': 'doorbell',
  '00000127-0000-1000-8000-0026BB765291': 'target_control',
  '00000128-0000-1000-8000-0026BB765291': 'target_control',
  '00000129-0000-1000-8000-0026BB765291': 'speaker',
  '0000012A-0000-1000-8000-0026BB765291': 'data_stream',
  '00000133-0000-1000-8000-0026BB765291': 'siri',
  '0000022A-0000-1000-8000-0026BB765291': 'smart_speaker',
};

// All known service type names (must match ServiceType union)
const KNOWN_SERVICE_TYPES: ServiceType[] = [
  'accessory_information',
  'lightbulb', 'switch', 'outlet', 'thermostat', 'lock', 'lock_management', 'door', 'window',
  'window_covering', 'fan', 'garage_door',
  'motion_sensor', 'occupancy_sensor', 'contact_sensor', 'temperature_sensor',
  'humidity_sensor', 'light_sensor', 'smoke_sensor', 'carbon_monoxide_sensor',
  'carbon_dioxide_sensor', 'leak_sensor', 'air_quality_sensor',
  'battery', 'speaker', 'security_system', 'stateless_programmable_switch',
  'filter_maintenance', 'air_purifier', 'heater_cooler', 'humidifier_dehumidifier',
  'label', 'irrigation_system', 'valve', 'faucet',
  'camera', 'microphone', 'doorbell', 'target_control', 'data_stream', 'siri', 'smart_speaker'
];

/**
 * Readable spellings that are not the canonical name.
 *
 * HomeKit's own constants are HMServiceTypeLockMechanism and friends, so a
 * source that sends readable names rather than UUIDs lands here. Unrecognised
 * types fall through to the switch widget, which is why a lock could show up as
 * a plain on/off toggle instead of a lock.
 */
const SERVICE_TYPE_ALIASES: Record<string, ServiceType> = {
  lock_mechanism: 'lock',
  lockmechanism: 'lock',
  garage_door_opener: 'garage_door',
  window_covering_service: 'window_covering',
  humidifier: 'humidifier_dehumidifier',
  dehumidifier: 'humidifier_dehumidifier',
};

// Normalize service type (handles UUID or readable name)
export const normalizeServiceType = (serviceType: string): ServiceType | null => {
  // If it's already a readable name
  if (KNOWN_SERVICE_TYPES.includes(serviceType as ServiceType)) {
    return serviceType as ServiceType;
  }

  const alias = SERVICE_TYPE_ALIASES[serviceType.toLowerCase()];
  if (alias) return alias;

  // Try UUID mapping (case-insensitive)
  return SERVICE_TYPE_MAP[serviceType.toUpperCase()] || null;
};

/**
 * Services that describe how an accessory is plumbed in rather than what it
 * does. Skipped when deciding the primary service, and — the reason the list
 * matters more than it looks — when deciding what the user called the thing:
 * these are the services that keep the manufacturer's name after a rename.
 *
 * Compared after normalisation, so a UUID and its readable spelling both hit.
 */
const AUXILIARY_SERVICE_TYPES = [
  'accessory_information',
  'battery',
  'protocol_information',
  'accessory_runtime_information',
  'pairing',
  'label',              // Service Label — numbers the buttons, isn't one
  'lock_management',    // logs and auto-relock, not the lock
  'thread_transport',
  'wifi_transport',
  'data_stream',
  'siri',
  'eve_history',        // Eve's own logging service, on every Eve accessory
  'e863f007-079e-48ff-8f27-9c2605a29f52', // eve_history, unmapped
];

/** True for a service that exists to support the accessory, not to be it. */
const isAuxiliaryService = (serviceType: string): boolean => {
  if (AUXILIARY_SERVICE_TYPES.includes(serviceType.toLowerCase())) return true;
  const normalized = normalizeServiceType(serviceType);
  return normalized !== null && AUXILIARY_SERVICE_TYPES.includes(normalized);
};

/** The Accessory Information service, which holds the accessory's first name. */
const isInformationService = (serviceType: string): boolean =>
  normalizeServiceType(serviceType) === 'accessory_information';

// Service type priority - higher priority services should be used as primary
// even if other services appear first in the list
const SERVICE_TYPE_PRIORITY: Record<string, number> = {
  // High priority - these define the device's main purpose
  'security_system': 100,
  'thermostat': 95,
  'heater_cooler': 95,
  'lock': 90,
  'garage_door': 90,
  'doorbell': 85,
  'camera': 85,
  'irrigation_system': 80,
  'air_purifier': 75,
  'humidifier_dehumidifier': 75,
  // Medium priority - common device types
  'lightbulb': 50,
  'fan': 50,
  'window_covering': 50,
  'valve': 45,
  'faucet': 45,
  'outlet': 40,
  // Lower priority - generic types often used alongside specific types
  'switch': 20,
  'speaker': 30,
  'microphone': 25,
  // Sensors
  'motion_sensor': 35,
  'occupancy_sensor': 35,
  'contact_sensor': 35,
  'temperature_sensor': 30,
  'humidity_sensor': 30,
  'light_sensor': 30,
  'smoke_sensor': 40,
  'carbon_monoxide_sensor': 40,
  'carbon_dioxide_sensor': 35,
  'leak_sensor': 40,
  'air_quality_sensor': 35,
  // Buttons
  'stateless_programmable_switch': 60,
};

// Get primary service type from accessory
export const getPrimaryServiceType = (accessory: HomeKitAccessory): ServiceType | null => {
  let bestService: ServiceType | null = null;
  let bestPriority = -1;

  for (const service of accessory.services || []) {
    // Skip auxiliary services that don't define the device's primary function
    if (isAuxiliaryService(service.serviceType)) continue;
    const normalized = normalizeServiceType(service.serviceType);
    if (normalized && normalized !== 'battery') {
      const priority = SERVICE_TYPE_PRIORITY[normalized] ?? 10;
      if (priority > bestPriority) {
        bestPriority = priority;
        bestService = normalized;
      }
    }
  }
  return bestService;
};

/**
 * The least an accessory has to be for us to name it. Stated structurally so
 * the native bridge, which has its own copy of these interfaces, can call the
 * resolver without importing the GraphQL ones.
 */
export interface NameableAccessory {
  name: string;
  services?: Array<{ name?: string; serviceType: string }>;
}

/**
 * The name the user actually set.
 *
 * HomeKit puts the name on the service, not the accessory. Renaming a blind in
 * the Home app sets the window_covering service's name — "Bedroom 2 Blinds" —
 * and leaves the accessory called whatever the manufacturer shipped, "Eve
 * MotionBlinds 29BB". Tiles read accessory.name, so the user's own name never
 * reached them. Apple Home shows the service name for a single-purpose
 * accessory; this does the same, falling back when the service is unnamed.
 *
 * The trap is that it also goes the other way, and taking the service name
 * every time renames good accessories badly — a Nest Cam called "Front Yard
 * Camera" has a motion service called "Motion", and a Hue pendant the user
 * called "Living Room Pendant" still has a lightbulb service called "Hue
 * Bulb". Across 645 real accessories the two conditions below are what
 * separate the cases, and they leave every already-correct name alone:
 *
 *  1. The functional services agree on ONE name that isn't the accessory's.
 *     Disagreement means a multi-purpose accessory — a Nest Protect with
 *     separate smoke, CO and occupancy services, a Tado with two switches —
 *     and only the accessory has a name for the whole of it.
 *  2. The accessory itself was never renamed. accessory_information keeps the
 *     accessory's first name, so information ≠ accessory means someone
 *     deliberately set the accessory name, and that beats anything a service
 *     says. Information == accessory means nobody did, and the service name
 *     is the only rename that happened.
 *
 * Idempotent, deliberately: the relay resolves it and the bridge resolves it
 * again on the way through, so the answer has to survive being asked twice.
 */
export const getAccessoryDisplayName = (accessory: NameableAccessory): string => {
  const services = accessory.services || [];

  const functional = new Set<string>();
  for (const service of services) {
    if (isAuxiliaryService(service.serviceType)) continue;
    const name = service.name?.trim();
    if (name) functional.add(name);
  }
  if (functional.size !== 1) return accessory.name;

  const [serviceName] = functional;
  if (serviceName === accessory.name) return accessory.name;

  const informationName = services
    .find(s => isInformationService(s.serviceType))?.name?.trim();
  if (informationName && informationName !== accessory.name) return accessory.name;

  return serviceName;
};

// Get a specific service by type from an accessory
export const getServiceByType = (accessory: HomeKitAccessory, type: ServiceType | string) => {
  for (const service of accessory.services || []) {
    const normalized = normalizeServiceType(service.serviceType);
    if (normalized === type || service.serviceType === type) {
      return service;
    }
  }
  return null;
};

// Check if accessory has a specific service type
export const hasServiceType = (accessory: HomeKitAccessory, type: ServiceType | string): boolean => {
  return getServiceByType(accessory, type) !== null;
};

// Get all characteristics from an accessory for display
export const getAllCharacteristics = (accessory: HomeKitAccessory): CharacteristicData[] => {
  const result: CharacteristicData[] = [];
  const hiddenTypes = ['name', 'manufacturer', 'model', 'serial_number', 'firmware_revision', 'hardware_revision', 'identify'];
  
  for (const service of accessory.services || []) {
    if (service.serviceType === 'accessory_information' || 
        service.serviceType === '0000003E-0000-1000-8000-0026BB765291') continue;
    
    for (const char of service.characteristics || []) {
      if (!hiddenTypes.includes(char.characteristicType)) {
        result.push({
          type: char.characteristicType,
          value: parseCharacteristicValue(char.value),
          isWritable: char.isWritable ?? false,
          characteristic: char,
        });
      }
    }
  }
  return result;
};

// Format characteristic type for display
export const formatCharacteristicType = (type: string): string => {
  // Handle UUID types
  if (type.includes('-')) {
    return 'Unknown';
  }
  return type
    .replace(/_/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
};

// Format characteristic value for display
export const formatCharacteristicValue = (type: string, value: any): string => {
  if (value === null || value === undefined) return '—';
  
  // Boolean values
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  
  // Specific type formatting
  switch (type) {
    case 'current_temperature':
    case 'target_temperature':
    case 'heating_threshold':
    case 'cooling_threshold':
      return `${Number(value).toFixed(1)}°C`;
    case 'relative_humidity':
    case 'brightness':
    case 'battery_level':
    case 'rotation_speed':
    case 'volume':
    case 'current_position':
    case 'target_position':
      return `${value}%`;
    case 'hue':
      return `${value}°`;
    case 'lock_current_state':
      const lockStates = ['Unlocked', 'Locked', 'Jammed', 'Unknown'];
      return lockStates[value] || 'Unknown';
    case 'current_door_state':
    case 'target_door_state':
      return ['Open', 'Closed', 'Opening', 'Closing', 'Stopped'][Number(value)] ?? 'Unknown';
    case 'heating_cooling_current':
      const hvacModes = ['Off', 'Heating', 'Cooling'];
      return hvacModes[value] || 'Unknown';
    default:
      return String(value);
  }
};
