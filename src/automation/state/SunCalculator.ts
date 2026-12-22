// Homecast Automation Engine - Sun Calculator
// Calculates sunrise/sunset times from latitude/longitude
// Uses the standard NOAA solar position algorithm

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export interface SunTimes {
  sunrise: Date;
  sunset: Date;
}

/**
 * Calculate sunrise and sunset times for a given date and location.
 * Based on NOAA's solar calculator algorithm.
 */
export function calculateSunTimes(date: Date, latitude: number, longitude: number): SunTimes {
  const jd = julianDay(date);
  const jc = julianCentury(jd);

  const sunriseMins = calcSunriseSet(true, jc, latitude, longitude);
  const sunsetMins = calcSunriseSet(false, jc, latitude, longitude);

  const sunrise = minutesToDate(date, sunriseMins);
  const sunset = minutesToDate(date, sunsetMins);

  return { sunrise, sunset };
}

/**
 * Sunrise and sunset of a calendar day, counted from today.
 *
 * `calculateSunTimes` works from the UTC date it is handed, and "now" is on a
 * different UTC date from the wall clock for part of every day away from
 * Greenwich: an evening in California is already tomorrow in UTC, so asking
 * about now gave tomorrow's sunset and "after sunset" was false all evening.
 * This hands it the wall clock's own date.
 *
 * Both are Invalid Dates where the sun does not rise or set that day.
 */
export function sunTimesOnDay(now: Date, dayOffset: number, latitude: number, longitude: number): SunTimes {
  const noon = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + dayOffset, 12));
  return calculateSunTimes(noon, latitude, longitude);
}

/** One edge of a stretch of the day: an event, moved by an offset. */
export interface SunEdge {
  event: 'sunrise' | 'sunset';
  offsetMs: number;
}

/**
 * Is `now` between two sun events? From `after` up to, not including, `before`.
 *
 * The stretch belongs to the day it starts on, so one that runs past midnight
 * ("after sunset and before sunrise") is a single stretch, tried for yesterday
 * and today alike. Comparing both edges with today's events instead asked for a
 * moment that is after this evening's sunset and before this morning's sunrise,
 * and there is none.
 *
 * The two events are paired before the offsets move them. An offset that puts
 * the end before the start leaves nothing in between.
 */
export function isBetweenSunEvents(
  now: Date, after: SunEdge, before: SunEdge, latitude: number, longitude: number,
): boolean {
  // Which day the end falls on, against the day of the start.
  const endsNextDay = after.event === before.event
    ? before.offsetMs <= after.offsetMs
    : after.event === 'sunset';
  // Two days either side: an offset can move an edge by most of a day.
  for (let day = -2; day <= 2; day++) {
    const start = sunTimesOnDay(now, day, latitude, longitude)[after.event].getTime() + after.offsetMs;
    const end = sunTimesOnDay(now, day + (endsNextDay ? 1 : 0), latitude, longitude)[before.event].getTime() + before.offsetMs;
    if (now.getTime() >= start && now.getTime() < end) return true;
  }
  return false;
}

/**
 * The next occurrence of sunrise or sunset, moved by the offset. Undefined
 * where there is none in the next two days (a polar summer or winter).
 */
export function getNextSunEvent(
  event: 'sunrise' | 'sunset',
  latitude: number,
  longitude: number,
  offsetMs: number = 0,
): Date | undefined {
  const now = new Date();
  // From yesterday's: moved hours later, it can still be to come.
  for (let day = -1; day <= 2; day++) {
    const at = sunTimesOnDay(now, day, latitude, longitude)[event].getTime() + offsetMs;
    // False for an event that does not happen, which has no time.
    if (at > now.getTime()) return new Date(at);
  }
  return undefined;
}

/**
 * Check if the sun is currently above the horizon.
 */
export function isSunUp(latitude: number, longitude: number): boolean {
  const now = new Date();
  const times = calculateSunTimes(now, latitude, longitude);
  return now >= times.sunrise && now <= times.sunset;
}

// ============================================================
// NOAA Solar Position Algorithm
// ============================================================

function julianDay(date: Date): number {
  const y = date.getUTCFullYear();
  const m = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  const h = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;

  let jy = y;
  let jm = m;
  if (m <= 2) { jy--; jm += 12; }

  const A = Math.floor(jy / 100);
  const B = 2 - A + Math.floor(A / 4);

  return Math.floor(365.25 * (jy + 4716)) + Math.floor(30.6001 * (jm + 1)) + d + h / 24 + B - 1524.5;
}

function julianCentury(jd: number): number {
  return (jd - 2451545.0) / 36525.0;
}

function geomMeanLongSun(t: number): number {
  let L0 = 280.46646 + t * (36000.76983 + 0.0003032 * t);
  while (L0 > 360) L0 -= 360;
  while (L0 < 0) L0 += 360;
  return L0;
}

function geomMeanAnomalySun(t: number): number {
  return 357.52911 + t * (35999.05029 - 0.0001537 * t);
}

function eccentricityEarthOrbit(t: number): number {
  return 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
}

function sunEqOfCenter(t: number): number {
  const m = geomMeanAnomalySun(t) * DEG_TO_RAD;
  return Math.sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + Math.sin(2 * m) * (0.019993 - 0.000101 * t)
    + Math.sin(3 * m) * 0.000289;
}

function sunTrueLong(t: number): number {
  return geomMeanLongSun(t) + sunEqOfCenter(t);
}

function sunApparentLong(t: number): number {
  const omega = 125.04 - 1934.136 * t;
  return sunTrueLong(t) - 0.00569 - 0.00478 * Math.sin(omega * DEG_TO_RAD);
}

function meanObliquityOfEcliptic(t: number): number {
  const seconds = 21.448 - t * (46.815 + t * (0.00059 - t * 0.001813));
  return 23 + (26 + seconds / 60) / 60;
}

function obliquityCorrection(t: number): number {
  const omega = 125.04 - 1934.136 * t;
  return meanObliquityOfEcliptic(t) + 0.00256 * Math.cos(omega * DEG_TO_RAD);
}

function sunDeclination(t: number): number {
  const e = obliquityCorrection(t) * DEG_TO_RAD;
  const lambda = sunApparentLong(t) * DEG_TO_RAD;
  return Math.asin(Math.sin(e) * Math.sin(lambda)) * RAD_TO_DEG;
}

function equationOfTime(t: number): number {
  const epsilon = obliquityCorrection(t) * DEG_TO_RAD;
  const l0 = geomMeanLongSun(t) * DEG_TO_RAD;
  const e = eccentricityEarthOrbit(t);
  const m = geomMeanAnomalySun(t) * DEG_TO_RAD;

  let y = Math.tan(epsilon / 2);
  y *= y;

  const sin2l0 = Math.sin(2 * l0);
  const sin4l0 = Math.sin(4 * l0);
  const cos2l0 = Math.cos(2 * l0);
  const sinm = Math.sin(m);
  const sin2m = Math.sin(2 * m);

  const eot = y * sin2l0 - 2 * e * sinm + 4 * e * y * sinm * cos2l0
    - 0.5 * y * y * sin4l0 - 1.25 * e * e * sin2m;

  return eot * 4 * RAD_TO_DEG; // in minutes
}

function hourAngleSunrise(lat: number, solarDec: number): number {
  const latRad = lat * DEG_TO_RAD;
  const decRad = solarDec * DEG_TO_RAD;

  const HA = Math.acos(
    Math.cos(90.833 * DEG_TO_RAD) / (Math.cos(latRad) * Math.cos(decRad))
    - Math.tan(latRad) * Math.tan(decRad),
  );

  return HA * RAD_TO_DEG; // in degrees
}

function calcSunriseSet(isRise: boolean, jc: number, latitude: number, longitude: number): number {
  const eqTime = equationOfTime(jc);
  const solarDec = sunDeclination(jc);
  const ha = hourAngleSunrise(latitude, solarDec);

  // NOAA: solarNoonUTC = 720 - 4*longitude - eqTime, then
  //   sunrise = solarNoon - 4*HA  ->  720 - 4*(longitude + HA) - eqTime
  //   sunset  = solarNoon + 4*HA  ->  720 - 4*(longitude - HA) - eqTime
  // These signs were previously inverted, which swapped sunrise and sunset:
  // every 'sunrise' trigger fired at sunset and vice versa.
  const haMinutes = isRise ? ha : -ha;
  // Time in minutes from midnight UTC
  const timeUTC = 720 - 4 * (longitude + haMinutes) - eqTime;

  return timeUTC;
}

function minutesToDate(date: Date, minutesUTC: number): Date {
  const result = new Date(date);
  result.setUTCHours(0, 0, 0, 0);
  result.setUTCMinutes(Math.round(minutesUTC));
  return result;
}
