/**
 * Where each home is, for its sunrise and sunset.
 *
 * One relay can serve homes in different places, and a relay Homecast runs is
 * in none of them. So a home is where its owner said it is. The relay's own
 * place stands in where nobody has said, and only for a relay that is at home.
 */
export interface Place {
  latitude: number;
  longitude: number;
}

/** As the server sends it. Nulls: this home's owner has not said. */
export interface HomeLocationEntry {
  homeIds: string[];
  latitude: number | null;
  longitude: number | null;
}

const same = (a?: Place, b?: Place) => a?.latitude === b?.latitude && a?.longitude === b?.longitude;

export class HomeLocations {
  private here?: Place;
  private relayAtHome = true;
  private byHome = new Map<string, Place>();
  private listeners = new Set<() => void>();

  /** Undefined until known. Never a default: 0,0 is a real place. */
  get(homeId?: string): Place | undefined {
    return (homeId ? this.byHome.get(homeId.toUpperCase()) : undefined) ?? (this.relayAtHome ? this.here : undefined);
  }

  setHere(latitude: number, longitude: number): void {
    const place = { latitude, longitude };
    if (same(this.here, place)) return;
    this.here = place;
    this.changed();
  }

  setRelayAtHome(atHome: boolean): void {
    if (this.relayAtHome === atHome) return;
    this.relayAtHome = atHome;
    this.changed();
  }

  /** Each entry says where that home is now; homes not named keep theirs. */
  setHomes(entries: HomeLocationEntry[]): void {
    let moved = false;
    for (const { homeIds, latitude, longitude } of entries) {
      const place = typeof latitude === 'number' && typeof longitude === 'number' ? { latitude, longitude } : undefined;
      for (const id of homeIds) {
        const key = id.toUpperCase();
        if (same(this.byHome.get(key), place)) continue;
        moved = true;
        if (place) this.byHome.set(key, place);
        else this.byHome.delete(key);
      }
    }
    if (moved) this.changed();
  }

  onChange(listener: () => void): void {
    this.listeners.add(listener);
  }

  private changed(): void {
    this.listeners.forEach((listener) => listener());
  }
}
