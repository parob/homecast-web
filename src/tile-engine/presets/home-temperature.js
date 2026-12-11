// The whole home's temperature: what it is now, and how the last day went,
// with the coolest and the warmest room either side of the average.
export const history = {
  day: { reading: 'temperature', of: 'home', span: '24 h', as: 'average' },
};

export function draw({ home, history }) {
  const day = history.day;
  const rooms = home.rooms.map((room) => room.reading('temperature')).filter((temp) => temp != null);
  const now = rooms.length ? rooms.reduce((sum, temp) => sum + temp, 0) / rooms.length : day.last;
  if (now == null) return tile({ title: 'Home temperature', body: line('No room has a temperature reading', { quiet: true }) });

  const of = rooms.length || day.count;
  return tile({
    title: 'Home temperature',
    right: '24 hours',
    body: [
      side(cells([{ value: round(now, 1) + '°' }]), line(of > 1 ? 'Average of ' + of + ' rooms' : 'One room', { quiet: true })),
      day.points.length ? graph(day, { unit: '°', places: 1, height: 10 }) : noHistory(day),
    ],
  });
}
