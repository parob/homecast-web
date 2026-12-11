// The time and the date, dim at night.
export function draw({ home, now }) {
  const night = now.hour >= 22 || now.hour < 6;
  return tile({ title: home.name, tone: night ? 'night' : 'calm', body: [figure(now.time), line(now.date, { quiet: true })] });
}
