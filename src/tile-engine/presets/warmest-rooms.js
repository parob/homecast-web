// The warmest rooms, warmest first.
export const settings = { rooms: { kind: 'number', label: 'Rooms', default: 4 } };

export function draw({ home, settings }) {
  const warm = home.rooms
    .map((room) => ({ name: room.name, temp: room.reading('temperature') }))
    .filter((room) => room.temp != null)
    .sort((a, b) => b.temp - a.temp)
    .slice(0, Math.min(4, Math.max(1, settings.rooms || 4)));
  if (!warm.length) return tile({ title: 'Warmest rooms', body: line('No room has a temperature reading', { quiet: true }) });

  return tile({
    title: 'Warmest rooms',
    tone: warm[0].temp > 25 ? 'alert' : 'calm',
    body: bars(warm.map((room) => ({ label: room.name, value: room.temp, text: round(room.temp, 1) + '°' }))),
  });
}
