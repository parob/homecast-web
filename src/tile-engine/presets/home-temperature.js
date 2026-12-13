// The whole home's temperature: what it is now, and how the last day went,
// with the coolest and the warmest room either side of the average.
export const history = {
  day: { reading: 'temperature', of: 'home', span: '24 h', as: 'average' },
};

export function draw({ home, history }) {
  const day = history.day;
  // Match home history: each room counts once, and unassigned sensors
  // make up a separate group. Use the room ID even before rooms load.
  const groups = new Map();
  for (const sensor of home.accessories) {
    const temperature = sensor.reading('temperature');
    if (typeof temperature !== 'number' || !Number.isFinite(temperature)) continue;
    const id = (sensor.roomId ?? '').toLowerCase();
    const group = groups.get(id) ?? { sum: 0, count: 0 };
    group.sum += temperature;
    group.count++;
    groups.set(id, group);
  }
  const rooms = Array.from(groups.values(), group => group.sum / group.count);
  const now = rooms.length ? rooms.reduce((sum, temp) => sum + temp, 0) / rooms.length : day.last;
  if (now == null) return tile({ title: 'Home temperature', body: line('No temperature reading', { quiet: true }) });

  const of = rooms.length;
  const caption = !of ? 'Last recorded average'
    : groups.has('') ? of === 1 ? 'Unassigned sensors' : 'Room average incl. unassigned'
    : of > 1 ? 'Average of ' + of + ' rooms' : 'One room';
  return tile({
    title: 'Room average',
    right: '24 hours',
    body: [
      side(cells([{ value: round(now, 1) + '°' }]), line(caption, { quiet: true })),
      day.points.length ? graph(day, { unit: '°', places: 1, height: 10 }) : noHistory(day),
    ],
  });
}
